import { create } from 'zustand';
import type { SavedView, Task } from '../data/types';
import {
  openTaskRepository,
  TaskConflictError,
  type TaskRepository,
} from '../data/repository';
import { normalizeLoadedTasks, ORDER_STEP } from '../data/normalize';
import {
  createTaskBackup,
  parseTaskBackup,
  parseSavedViewsBackup,
  taskBackupFilename,
} from '../data/backup';
import { MAX_SAVED_VIEWS } from '../data/saved-views';
import { parseQuickAddInput, type QuickAddResult } from '../domain/task-input';
import { taskInputNames } from '../domain/library';
import { setCompleted, skipRepeat } from '../domain/recurrence';
import { dates } from '../domain/dates';
import { stringsFor, useLanguageStore } from '../i18n/ui';
import { showToast } from './toast';

export type LoadStatus = 'loading' | 'ready' | 'unavailable';

interface UndoEntry {
  beforeTasks: Task[];
  beforeViews: SavedView[] | null;
  /** Revision right after the action; undo refuses if data moved on. */
  afterRevision: number;
}

export interface NewTaskFields {
  name: string;
  description?: string;
  project?: string;
  tags?: string[];
  dueLocalDate?: string | null;
  dueLocalTime?: string | null;
  reminderOffset?: number;
  reminderRepeat?: number;
  repeatType?: Task['repeatType'];
  repeatInterval?: number;
  repeatWeekdays?: number[];
  repeatPaused?: boolean;
  subtasks?: Task['subtasks'];
  focusDate?: string | null;
}

interface TaskState {
  status: LoadStatus;
  tasks: Task[];
  savedViews: SavedView[];
  lastBackupAt: number | null;
  canUndo: boolean;
  load: () => Promise<void>;
  /** Core mutation: diff-write nextTasks in one revision, record undo. */
  commit: (
    nextTasks: Task[],
    options?: { toast?: string | undefined; undoable?: boolean; silent?: boolean },
  ) => Promise<boolean>;
  undo: () => Promise<void>;
  addFromCapture: (raw: string, focusToday: boolean) => Promise<QuickAddResult | null>;
  createTask: (fields: NewTaskFields) => Promise<Task | null>;
  updateTask: (id: number, patch: Partial<Task>, toast?: string) => Promise<boolean>;
  toggleComplete: (id: number) => Promise<void>;
  completeMany: (ids: number[], completed: boolean) => Promise<void>;
  planToggle: (id: number) => Promise<void>;
  planMany: (ids: number[], planned: boolean) => Promise<void>;
  archiveMany: (ids: number[], archived: boolean) => Promise<void>;
  deleteMany: (ids: number[]) => Promise<void>;
  moveMany: (ids: number[], project: string) => Promise<void>;
  snooze: (id: number) => Promise<void>;
  skip: (id: number) => Promise<void>;
  reorder: (orderedIds: number[]) => Promise<void>;
  renameProject: (previous: string, next: string) => Promise<'ok' | 'exists' | 'conflict'>;
  saveView: (view: Omit<SavedView, 'id'>) => Promise<'ok' | 'limit'>;
  deleteView: (id: string) => Promise<void>;
  exportBackup: () => Promise<void>;
  seedDevFixture: () => Promise<void>;
}

let repository: TaskRepository | null = null;
let observedRevision = 0;
let undoEntry: UndoEntry | null = null;

async function ensureRepository(): Promise<TaskRepository> {
  if (!repository) {
    repository = await openTaskRepository({
      onVersionChange: () => {
        repository = null;
        useTaskStore.setState({ status: 'unavailable' });
      },
    });
  }
  return repository;
}

function s() {
  return stringsFor(useLanguageStore.getState().language);
}

function diffTasks(before: readonly Task[], after: readonly Task[]) {
  const beforeById = new Map(before.map((t) => [t.id, t]));
  const afterIds = new Set(after.map((t) => t.id));
  const put = after.filter((t) => {
    const prev = beforeById.get(t.id);
    return !prev || JSON.stringify(prev) !== JSON.stringify(t);
  });
  const deleteIds = before.filter((t) => !afterIds.has(t.id)).map((t) => t.id);
  return { put, deleteIds };
}

export const useTaskStore = create<TaskState>((set, get) => ({
  status: 'loading',
  tasks: [],
  savedViews: [],
  lastBackupAt: null,
  canUndo: false,

  load: async () => {
    try {
      const repo = await ensureRepository();
      const snapshot = await repo.readTaskSnapshot();
      observedRevision = snapshot.taskRevision;
      const { tasks, changed } = normalizeLoadedTasks(snapshot.tasks);
      if (changed) {
        const receipt = await repo.updateTasks(tasks, observedRevision);
        observedRevision = receipt.taskRevision;
      }
      const [savedViews, backupStatus] = await Promise.all([
        repo.getSavedViews(),
        repo.getTaskBackupStatus(),
      ]);
      set({
        status: 'ready',
        tasks,
        savedViews,
        lastBackupAt: backupStatus.lastBackupAt
          ? new Date(backupStatus.lastBackupAt).getTime()
          : null,
      });
    } catch {
      set({ status: 'unavailable' });
    }
  },

  commit: async (nextTasks, options) => {
    const before = get().tasks;
    const { put, deleteIds } = diffTasks(before, nextTasks);
    if (put.length === 0 && deleteIds.length === 0) return true;
    const beforeViews = get().savedViews;
    set({ tasks: nextTasks });
    try {
      const repo = await ensureRepository();
      const receipt = await repo.applyTaskChanges({ put, deleteIds }, observedRevision);
      observedRevision = receipt.taskRevision;
      if (options?.undoable !== false) {
        undoEntry = {
          beforeTasks: before,
          beforeViews: null,
          afterRevision: observedRevision,
        };
        set({ canUndo: true });
      }
      if (options?.toast) {
        if (options.undoable === false) {
          showToast(options.toast);
        } else {
          showToast(options.toast, {
            actionLabel: s().undo,
            onAction: () => void get().undo(),
          });
        }
      }
      void beforeViews;
      return true;
    } catch (error) {
      await get().load();
      if (!options?.silent) {
        showToast(
          error instanceof TaskConflictError ? s().conflictToast : s().storageUnavailable,
          { tone: 'error' },
        );
      }
      return false;
    }
  },

  undo: async () => {
    const entry = undoEntry;
    if (!entry) return;
    if (observedRevision !== entry.afterRevision) {
      undoEntry = null;
      set({ canUndo: false });
      showToast(s().undoConflict, { tone: 'error' });
      await get().load();
      return;
    }
    undoEntry = null;
    set({ canUndo: false, tasks: entry.beforeTasks });
    try {
      const repo = await ensureRepository();
      const receipt = await repo.replaceAll(entry.beforeTasks, observedRevision);
      observedRevision = receipt.taskRevision;
      if (entry.beforeViews) {
        const views = await repo.updateSavedViews(() => entry.beforeViews as SavedView[]);
        set({ savedViews: views });
      }
      showToast(s().undone);
    } catch {
      await get().load();
      showToast(s().undoConflict, { tone: 'error' });
    }
  },

  addFromCapture: async (raw, focusToday) => {
    const now = new Date();
    const parsed = parseQuickAddInput(raw, {
      names: taskInputNames(get().tasks),
      now,
      dates,
    });
    if (!parsed.name.trim()) {
      showToast(s().nameRequired, { tone: 'error' });
      return null;
    }
    const task = await get().createTask({
      name: parsed.name,
      project: parsed.project,
      tags: parsed.tags,
      dueLocalDate: parsed.date || null,
      dueLocalTime: parsed.time || null,
      focusDate: focusToday ? localDateKey(now) : null,
    });
    return task ? parsed : null;
  },

  createTask: async (fields) => {
    const tasks = get().tasks;
    const now = new Date();
    const due =
      fields.dueLocalDate != null
        ? dates.createDueFields(fields.dueLocalDate, fields.dueLocalTime ?? undefined)
        : dates.clearDueFields();
    const task: Task = {
      id: tasks.reduce((m, t) => Math.max(m, t.id), 0) + 1,
      name: fields.name.trim(),
      description: fields.description ?? '',
      project: fields.project ?? '',
      tags: fields.tags ?? [],
      ...due,
      reminderOffset: fields.reminderOffset ?? (fields.dueLocalDate ? 15 : -1),
      reminderRepeat: fields.reminderRepeat ?? -1,
      repeatType: fields.repeatType ?? 'none',
      repeatInterval: fields.repeatInterval ?? 1,
      repeatWeekdays: fields.repeatWeekdays ?? [],
      repeatPaused: fields.repeatPaused ?? false,
      repeatSourceId: null,
      repeatCreatedFrom: null,
      nextRepeatTaskId: null,
      snoozedUntil: null,
      lastReminderAt: null,
      subtasks: fields.subtasks ?? [],
      completed: false,
      completedAt: null,
      archived: false,
      archivedAt: null,
      focusDate: fields.focusDate ?? null,
      createdAt: now.toISOString(),
      order: tasks.reduce((m, t) => Math.max(m, t.order), 0) + ORDER_STEP,
    };
    const ok = await get().commit([...tasks, task], { toast: s().taskAdded });
    return ok ? task : null;
  },

  updateTask: async (id, patch, toast) => {
    const tasks = get().tasks;
    if (!tasks.some((t) => t.id === id)) return false;
    return get().commit(
      tasks.map((t) => (t.id === id ? { ...t, ...patch, id } : t)),
      { toast },
    );
  },

  toggleComplete: async (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    await get().completeMany([id], !task.completed);
  },

  completeMany: async (ids, completed) => {
    const { tasks: next, successors } = setCompleted(
      get().tasks,
      ids,
      completed,
      dates,
      new Date(),
    );
    let toast: string | undefined;
    if (completed && successors.length === 1) {
      const succ = successors[0] as Task;
      toast = `${s().completedToast} · ${s().nextOccurrence} ${succ.dueLocalDate ?? ''}`;
    } else if (completed) {
      toast = s().completedToast;
    }
    await get().commit(next, { toast });
  },

  planToggle: async (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    const planned = task.focusDate === localDateKey(new Date());
    await get().planMany([id], !planned);
  },

  planMany: async (ids, planned) => {
    const todayKey = localDateKey(new Date());
    const idSet = new Set(ids);
    await get().commit(
      get().tasks.map((t) =>
        idSet.has(t.id) ? { ...t, focusDate: planned ? todayKey : null } : t,
      ),
      { toast: planned ? s().plannedToast : s().unplannedToast },
    );
  },

  archiveMany: async (ids, archived) => {
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    await get().commit(
      get().tasks.map((t) =>
        idSet.has(t.id)
          ? { ...t, archived, archivedAt: archived ? now : null }
          : t,
      ),
      { toast: archived ? s().archivedToast : s().restoredToast },
    );
  },

  deleteMany: async (ids) => {
    const idSet = new Set(ids);
    await get().commit(
      get().tasks.filter((t) => !idSet.has(t.id)),
      { toast: s().deletedToast },
    );
  },

  moveMany: async (ids, project) => {
    const idSet = new Set(ids);
    await get().commit(
      get().tasks.map((t) => (idSet.has(t.id) ? { ...t, project } : t)),
      { toast: s().savedToast },
    );
  },

  snooze: async (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    const base = Math.max(
      Date.now(),
      task.snoozedUntil ? Date.parse(task.snoozedUntil) : 0,
    );
    await get().updateTask(
      id,
      { snoozedUntil: new Date(base + 3600_000).toISOString() },
      s().snoozedToast,
    );
  },

  skip: async (id) => {
    await get().commit(skipRepeat(get().tasks, id, dates), { toast: s().skippedToast });
  },

  reorder: async (orderedIds) => {
    const tasks = get().tasks;
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const visible = orderedIds
      .map((id) => byId.get(id))
      .filter((t): t is Task => Boolean(t));
    if (visible.length < 2) return;
    // Preserve hidden tasks' slots: reuse the visible tasks' existing
    // order values, reassigned in the new sequence.
    const slots = visible.map((t) => t.order).sort((a, b) => a - b);
    const reassigned = new Map(visible.map((t, i) => [t.id, slots[i] as number]));
    await get().commit(
      tasks.map((t) =>
        reassigned.has(t.id) ? { ...t, order: reassigned.get(t.id) as number } : t,
      ),
      { undoable: true },
    );
  },

  renameProject: async (previous, next) => {
    const beforeTasks = get().tasks;
    const beforeViews = get().savedViews;
    try {
      const repo = await ensureRepository();
      const receipt = await repo.renameProject(previous, next, observedRevision);
      observedRevision = receipt.taskRevision;
      undoEntry = { beforeTasks, beforeViews, afterRevision: observedRevision };
      set({
        tasks: receipt.afterTasks,
        savedViews: receipt.views ?? beforeViews,
        canUndo: true,
      });
      showToast(s().savedToast, {
        actionLabel: s().undo,
        onAction: () => void get().undo(),
      });
      return 'ok';
    } catch (error) {
      if (error instanceof Error && error.name === 'ProjectNameConflictError') return 'exists';
      await get().load();
      return 'conflict';
    }
  },

  saveView: async (view) => {
    if (get().savedViews.length >= MAX_SAVED_VIEWS) {
      showToast(s().viewLimitReached, { tone: 'error' });
      return 'limit';
    }
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) => [
      ...current,
      { ...view, id: `view-${Date.now().toString(36)}-${current.length}` },
    ]);
    set({ savedViews: views });
    showToast(s().savedToast);
    return 'ok';
  },

  deleteView: async (id) => {
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.filter((v) => v.id !== id),
    );
    set({ savedViews: views });
    showToast(s().deletedToast);
  },

  exportBackup: async () => {
    const repo = await ensureRepository();
    const payload = createTaskBackup(get().tasks, 'backup');
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = taskBackupFilename('backup', payload.date);
    a.click();
    URL.revokeObjectURL(url);
    await repo.recordTaskBackup(payload.date, observedRevision);
    set({ lastBackupAt: Date.parse(payload.date) });
    showToast(s().backupExported);
  },

  seedDevFixture: async () => {
    if (!import.meta.env.DEV) return;
    const [richFixture, viewsFixture] = await Promise.all([
      fetch('/src/dev/rich-fixture.json').then((r) => r.json() as Promise<unknown>),
      fetch('/src/dev/saved-views-fixture.json').then((r) => r.json() as Promise<unknown>),
    ]);
    const repo = await ensureRepository();
    const parsed = parseTaskBackup(richFixture);
    const receipt = await repo.replaceAll(parsed.tasks, observedRevision);
    observedRevision = receipt.taskRevision;
    const views = parseSavedViewsBackup(viewsFixture);
    await repo.updateSavedViews(() => views);
    undoEntry = null;
    set({ canUndo: false });
    await get().load();
  },
}));

/** Deterministic project color from the muted palette in tokens.css. */
export function projectColor(name: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return `var(--proj-${(h >>> 0) % 8})`;
}

export function localDateKey(d: Date): string {
  return dates.formatDateInputValue(d);
}

export interface ProjectSummary {
  name: string;
  activeCount: number;
  completedCount: number;
  totalCount: number;
}

export function summarizeProjects(tasks: Task[]): ProjectSummary[] {
  const map = new Map<string, ProjectSummary>();
  for (const t of tasks) {
    if (!t.project || t.archived) continue;
    const entry =
      map.get(t.project) ??
      { name: t.project, activeCount: 0, completedCount: 0, totalCount: 0 };
    entry.totalCount += 1;
    if (t.completed) entry.completedCount += 1;
    else entry.activeCount += 1;
    map.set(t.project, entry);
  }
  return [...map.values()].sort(
    (a, b) => b.activeCount - a.activeCount || a.name.localeCompare(b.name),
  );
}

export function isActive(t: Task): boolean {
  return !t.completed && !t.archived;
}

export function isOverdue(t: Task, now: Date): boolean {
  return isActive(t) && t.dueAt !== null && Date.parse(t.dueAt) < now.getTime();
}
