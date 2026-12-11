import { create } from 'zustand';
import type { SavedView, SavedViewInput, Task } from '../data/types';
import {
  openTaskRepository,
  TaskConflictError,
  type TaskRepository,
} from '../data/repository';
import { getRepeatDeletionUpdates, normalizeLoadedTasks, ORDER_STEP } from '../data/normalize';
import {
  createSavedViewsBackup,
  createTaskBackup,
  exportTasksCsv,
  normalizeTaskNameForCompare,
  parseSavedViewsBackup,
  parseSavedViewsBackupJson,
  parseTaskBackup,
  parseTaskBackupJson,
  savedViewsBackupFilename,
  taskBackupFilename,
  tasksCsvFilename,
  type ImportConflictAction,
  type ParsedTaskBackup,
} from '../data/backup';
import {
  isSameSavedView,
  MAX_SAVED_VIEWS,
  planSavedViewsMerge,
  type SavedViewsMergePlan,
} from '../data/saved-views';
import { backupFreshness, buildDiagnostics, type BackupCoverage } from '../domain/settings';
import { reminderKey, type ReminderCandidate } from '../domain/reminders';
import { parseQuickAddInput, type QuickAddResult } from '../domain/task-input';
import { taskInputNames } from '../domain/library';
import { findExistingRepeatSuccessor, hasRepeat, setCompleted, skipRepeat } from '../domain/recurrence';
import { createUniqueNumericId } from '../domain/ids';
import { dates } from '../domain/dates';
import { stringsFor, useLanguageStore, type Language } from '../i18n/ui';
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

export interface ImportPreview {
  parsed: ParsedTaskBackup;
  fileName: string;
  reviewedRevision: number;
  currentCount: number;
  conflictIndexes: number[];
  duplicateIds: number[];
  duplicateNames: string[];
}

export type ImportApplyResult = 'ok' | 'stale' | 'failed';

interface TaskState {
  status: LoadStatus;
  tasks: Task[];
  savedViews: SavedView[];
  revision: number;
  lastBackupAt: number | null;
  backupCoverage: BackupCoverage | null;
  accent: string;
  notificationsEnabled: boolean;
  reminderSound: boolean;
  reminderVibration: boolean;
  canUndo: boolean;
  quotaWarning: boolean;
  dismissQuotaWarning: () => void;
  load: () => Promise<void>;
  retryStorage: () => Promise<void>;
  refreshFromStorage: () => Promise<void>;
  setLanguage: (language: Language) => Promise<boolean>;
  setAccent: (accent: string) => void;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  setReminderSound: (enabled: boolean) => void;
  setReminderVibration: (enabled: boolean) => void;
  /** Core mutation: diff-write nextTasks in one revision, record undo. */
  commit: (
    nextTasks: Task[],
    options?: { toast?: string | undefined; undoable?: boolean; silent?: boolean },
  ) => Promise<boolean>;
  undo: () => Promise<void>;
  addFromCapture: (raw: string, focusToday: boolean, description?: string) => Promise<QuickAddResult | null>;
  createTask: (fields: NewTaskFields) => Promise<Task | null>;
  updateTask: (id: number, patch: Partial<Task>, toast?: string) => Promise<boolean>;
  /**
   * Editor save gated on the revision observed when the editor opened.
   * Any revision movement since (another tab, refresh) refuses the save
   * as 'stale' and writes nothing; retrying with the same baseline keeps
   * refusing until the editor reloads the latest version.
   */
  saveEditorTask: (
    id: number,
    patch: Partial<Task>,
    baselineRevision: number | null,
    toast?: string,
  ) => Promise<'ok' | 'stale' | 'failed'>;
  toggleComplete: (id: number) => Promise<void>;
  completeMany: (ids: number[], completed: boolean) => Promise<void>;
  planToggle: (id: number) => Promise<void>;
  planMany: (ids: number[], planned: boolean) => Promise<void>;
  archiveMany: (ids: number[], archived: boolean) => Promise<void>;
  deleteMany: (ids: number[]) => Promise<void>;
  moveMany: (ids: number[], project: string) => Promise<void>;
  snooze: (id: number, minutes?: number) => Promise<void>;
  skip: (id: number) => Promise<void>;
  reorder: (orderedIds: number[]) => Promise<void>;
  renameProject: (previous: string, next: string) => Promise<'ok' | 'exists' | 'conflict'>;
  saveView: (view: SavedViewInput) => Promise<'ok' | 'limit'>;
  deleteView: (id: string) => Promise<void>;
  renameView: (id: string, name: string) => Promise<void>;
  reorderView: (id: string, direction: -1 | 1) => Promise<void>;
  exportBackup: () => Promise<void>;
  exportEmergencyBackup: () => void;
  exportCsv: () => Promise<void>;
  exportSavedViews: () => Promise<void>;
  prepareImport: (fileName: string, text: string) => ImportPreview;
  downloadPreImportSnapshot: () => Promise<void>;
  applyImport: (
    preview: ImportPreview,
    mode: 'replace' | 'merge',
    conflictDefault: ImportConflictAction,
    conflictActions?: ReadonlyMap<number, ImportConflictAction>,
  ) => Promise<ImportApplyResult>;
  prepareSavedViewsImport: (text: string) => {
    incoming: SavedView[];
    plan: SavedViewsMergePlan;
    reviewedViewsJson: string;
  };
  applySavedViewsImport: (
    incoming: SavedView[],
    reviewedViewsJson: string,
  ) => Promise<'ok' | 'stale' | 'failed'>;
  getRecoveryPoints: () => Promise<import('../data/repository').RecoveryCheckpoint[]>;
  restoreRecoveryPoint: (
    id: string,
    reviewedRevision: number,
    reviewedHistoryIds: readonly (string | null)[],
  ) => Promise<'ok' | 'stale' | 'failed'>;
  exportRecoveryPoint: (point: import('../data/repository').RecoveryCheckpoint) => void;
  clearRecoveryHistory: (
    reviewedHistoryIds: readonly (string | null)[],
  ) => Promise<'ok' | 'stale' | 'failed'>;
  archiveCompleted: () => Promise<void>;
  clearCompleted: () => Promise<void>;
  clearAllData: () => Promise<boolean>;
  addExampleTasks: () => Promise<boolean>;
  deliverReminder: (candidate: ReminderCandidate) => Promise<boolean>;
  collectDiagnostics: () => Promise<ReturnType<typeof buildDiagnostics>>;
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

function downloadText(fileName: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function backupNotes(mode: 'backup' | 'emergency-backup' | 'pre-import-backup'): string[] {
  const zh = useLanguageStore.getState().language === 'zh-CN';
  const notes = zh
    ? [
        '备份 2.4 包含完整性校验和、导出 ID、本地截止日期、精确提醒时刻、任务、子任务、项目、标签、高级重复规则、完成日期、归档状态与今日计划。',
        '导入器读取 tasks 数组；旧导出文件仍可通过兼容规则导入。',
      ]
    : [
        'Backup 2.4 includes an integrity checksum, export ID, local due dates, exact reminder instants, tasks, subtasks, projects, tags, advanced repeat rules, completion dates, archive state, and today’s plan.',
        'The importer reads the tasks array; older export files remain importable through compatibility rules.',
      ];
  if (mode === 'emergency-backup') {
    notes.push(
      zh
        ? '此文件由存储不可用模式下的内存快照创建。请尽快恢复浏览器存储并导入。'
        : 'This file was created from an in-memory snapshot in protected storage-unavailable mode. Restore browser storage and import it as soon as practical.',
    );
  }
  return notes;
}

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* session-only preference */
  }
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

/** All task + subtask ids currently in use (id minting must avoid both). */
function usedTaskIds(tasks: readonly Task[]): Set<number> {
  const used = new Set<number>();
  for (const task of tasks) {
    used.add(task.id);
    for (const subtask of task.subtasks) used.add(subtask.id);
  }
  return used;
}

export const useTaskStore = create<TaskState>((set, get) => ({
  status: 'loading',
  tasks: [],
  savedViews: [],
  revision: 0,
  lastBackupAt: null,
  backupCoverage: null,
  accent: readLocal('accent') ?? 'iris',
  notificationsEnabled: false,
  reminderSound: readLocal('reminderSound') !== 'false',
  reminderVibration: readLocal('reminderVibration') !== 'false',
  canUndo: false,
  quotaWarning: false,
  dismissQuotaWarning: () => set({ quotaWarning: false }),

  load: async () => {
    try {
      const repo = await ensureRepository();
      await repo.probeWrite();
      const snapshot = await repo.readTaskSnapshot();
      observedRevision = snapshot.taskRevision;
      const { tasks, changed } = normalizeLoadedTasks(snapshot.tasks);
      if (changed) {
        const receipt = await repo.updateTasks(tasks, observedRevision);
        observedRevision = receipt.taskRevision;
      }
      const [savedViews, backupStatus, storedLanguage, storedNotifications] =
        await Promise.all([
          repo.getSavedViews(),
          repo.getTaskBackupStatus(),
          repo.getConfig<unknown>('language'),
          repo.getConfig<unknown>('notifications_enabled'),
        ]);
      const language: Language =
        storedLanguage === 'zh-CN' || storedLanguage === 'en'
          ? storedLanguage
          : navigator.language.toLowerCase().startsWith('zh')
            ? 'zh-CN'
            : 'en';
      useLanguageStore.setState({ language });
      if (storedLanguage !== language) {
        void repo.setConfig('language', language).catch(() => undefined);
      }
      const permission =
        typeof Notification !== 'undefined' ? Notification.permission : 'denied';
      const notificationsEnabled = storedNotifications === true && permission === 'granted';
      if (storedNotifications === true && !notificationsEnabled) {
        void repo.setConfig('notifications_enabled', false).catch(() => undefined);
      }
      set({
        status: 'ready',
        tasks,
        savedViews,
        revision: observedRevision,
        lastBackupAt: backupStatus.lastBackupAt
          ? new Date(backupStatus.lastBackupAt).getTime()
          : null,
        backupCoverage: backupStatus.lastTaskBackup,
        notificationsEnabled,
      });
    } catch {
      set({ status: 'unavailable' });
    }
  },

  retryStorage: async () => {
    repository = null;
    await get().load();
    if (get().status !== 'ready') {
      showToast(s().storageUnavailable, { tone: 'error' });
    }
  },

  refreshFromStorage: async () => {
    if (get().status !== 'ready') return;
    try {
      const repo = await ensureRepository();
      const snapshot = await repo.readTaskSnapshot();
      const [savedViews, backupStatus] = await Promise.all([
        repo.getSavedViews(),
        repo.getTaskBackupStatus(),
      ]);
      if (
        snapshot.taskRevision === observedRevision &&
        JSON.stringify(savedViews) === JSON.stringify(get().savedViews)
      ) {
        return;
      }
      observedRevision = snapshot.taskRevision;
      set({
        tasks: normalizeLoadedTasks(snapshot.tasks).tasks,
        savedViews,
        revision: observedRevision,
        lastBackupAt: backupStatus.lastBackupAt
          ? new Date(backupStatus.lastBackupAt).getTime()
          : null,
        backupCoverage: backupStatus.lastTaskBackup,
      });
    } catch {
      set({ status: 'unavailable' });
    }
  },

  setLanguage: async (language) => {
    const previous = useLanguageStore.getState().language;
    useLanguageStore.setState({ language });
    try {
      const repo = await ensureRepository();
      await repo.setConfig('language', language);
      return true;
    } catch {
      useLanguageStore.setState({ language: previous });
      showToast(s().storageUnavailable, { tone: 'error' });
      return false;
    }
  },

  setAccent: (accent) => {
    writeLocal('accent', accent);
    document.documentElement.dataset.accent = accent;
    set({ accent });
  },

  setNotificationsEnabled: async (enabled) => {
    const granted =
      typeof Notification !== 'undefined' && Notification.permission === 'granted';
    const next = enabled && granted;
    set({ notificationsEnabled: next });
    try {
      const repo = await ensureRepository();
      await repo.setConfig('notifications_enabled', next);
    } catch {
      set({ notificationsEnabled: false });
    }
  },

  setReminderSound: (enabled) => {
    writeLocal('reminderSound', String(enabled));
    set({ reminderSound: enabled });
  },

  setReminderVibration: (enabled) => {
    writeLocal('reminderVibration', String(enabled));
    set({ reminderVibration: enabled });
  },

  commit: async (nextTasks, options) => {
    const before = get().tasks;
    // Deletions splice repeat lineage of survivors in memory too (the
    // repository does the same persisted-side); otherwise a dangling
    // nextRepeatTaskId lets re-completion duplicate the successor.
    // Field-wise: a survivor the caller already edited keeps its fields.
    const nextIds = new Set(nextTasks.map((t) => t.id));
    const removedIds = before.filter((t) => !nextIds.has(t.id)).map((t) => t.id);
    if (removedIds.length) {
      const repairs = new Map(
        getRepeatDeletionUpdates(before, removedIds).map((t) => [t.id, t]),
      );
      if (repairs.size) {
        const beforeById = new Map(before.map((t) => [t.id, t]));
        nextTasks = nextTasks.map((task) => {
          const repair = repairs.get(task.id);
          const previous = beforeById.get(task.id);
          if (!repair || !previous) return task;
          const merged = { ...task };
          if (task.nextRepeatTaskId === previous.nextRepeatTaskId) {
            merged.nextRepeatTaskId = repair.nextRepeatTaskId;
          }
          if (task.repeatCreatedFrom === previous.repeatCreatedFrom) {
            merged.repeatCreatedFrom = repair.repeatCreatedFrom;
          }
          return merged;
        });
      }
    }
    const { put, deleteIds } = diffTasks(before, nextTasks);
    if (put.length === 0 && deleteIds.length === 0) return true;
    const beforeViews = get().savedViews;
    set({ tasks: nextTasks });
    try {
      const repo = await ensureRepository();
      const receipt = await repo.applyTaskChanges({ put, deleteIds }, observedRevision);
      observedRevision = receipt.taskRevision;
      set({ revision: observedRevision, status: 'ready' });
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
      if (error instanceof TaskConflictError) {
        await get().load();
        if (!options?.silent) showToast(s().conflictToast, { tone: 'error' });
      } else {
        // Runtime storage failure: keep the in-memory snapshot so the
        // emergency-backup path can still export it.
        const quota =
          error instanceof DOMException && error.name === 'QuotaExceededError';
        set({ status: 'unavailable', quotaWarning: quota || get().quotaWarning });
        if (!options?.silent) showToast(s().storageUnavailable, { tone: 'error' });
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
      set({ revision: observedRevision });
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

  addFromCapture: async (raw, focusToday, description) => {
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
      ...(description ? { description } : {}),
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
    const usedIds = usedTaskIds(tasks);
    const task: Task = {
      id: createUniqueNumericId(usedIds),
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
      // Keep caller-minted subtask ids only when they collide with nothing;
      // duplicates / task-id collisions get fresh ids.
      subtasks: (fields.subtasks ?? []).map((subtask) => {
        if (Number.isSafeInteger(subtask.id) && !usedIds.has(subtask.id)) {
          usedIds.add(subtask.id);
          return subtask;
        }
        return { ...subtask, id: createUniqueNumericId(usedIds) };
      }),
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

  saveEditorTask: async (id, patch, baselineRevision, toast) => {
    if (baselineRevision === null || baselineRevision !== observedRevision) return 'stale';
    const tasks = get().tasks;
    if (!tasks.some((t) => t.id === id)) return 'stale';
    const ok = await get().commit(
      tasks.map((t) => (t.id === id ? { ...t, ...patch, id } : t)),
      { toast, silent: true },
    );
    if (ok) return 'ok';
    // A write race lost to another tab reloads latest in commit(); that is
    // a stale edit too, not a storage failure.
    return observedRevision !== baselineRevision ? 'stale' : 'failed';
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

  snooze: async (id, minutes = 10) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    const base = Math.max(
      Date.now(),
      task.snoozedUntil ? Date.parse(task.snoozedUntil) : 0,
    );
    await get().updateTask(
      id,
      { snoozedUntil: new Date(base + minutes * 60_000).toISOString() },
      minutes === 60 ? s().snoozedToast : `${s().snooze} · ${minutes} ${s().minutes}`,
    );
  },

  skip: async (id) => {
    const tasks = get().tasks;
    const task = tasks.find((t) => t.id === id);
    if (
      task && hasRepeat(task) && !task.completed && !task.archived &&
      findExistingRepeatSuccessor(tasks, task)
    ) {
      showToast(s().repeatAlreadyScheduled, { tone: 'error' });
      return;
    }
    await get().commit(skipRepeat(tasks, id, dates), { toast: s().skippedToast });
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
      set({ revision: observedRevision });
      undoEntry = { beforeTasks, beforeViews, afterRevision: observedRevision };
      set({
        // Receipt carries the full post-rename set; never narrow the
        // in-memory set to just the renamed project's tasks.
        tasks: normalizeLoadedTasks(receipt.afterTasks).tasks,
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
    const repo = await ensureRepository();
    const resultRef: { value: 'ok' | 'limit' } = { value: 'ok' };
    const views = await repo.updateSavedViews((current) => {
      const existing = current.find((v) => isSameSavedView(v, view));
      if (existing) {
        // Same snapshot: update in place, identity and order preserved.
        return current.map((v) => (v.id === existing.id ? { ...v, ...view, id: v.id } : v));
      }
      if (current.length >= MAX_SAVED_VIEWS) {
        resultRef.value = 'limit';
        return current;
      }
      // Legacy inserts new views at the front.
      return [{ ...view, id: `view-${Date.now().toString(36)}-${current.length}` }, ...current];
    });
    set({ savedViews: views });
    if (resultRef.value === 'limit') {
      showToast(s().viewLimitReached, { tone: 'error' });
    } else {
      showToast(s().savedToast);
    }
    return resultRef.value;
  },

  deleteView: async (id) => {
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.filter((v) => v.id !== id),
    );
    set({ savedViews: views });
    showToast(s().deletedToast);
  },

  renameView: async (id, name) => {
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 48);
    if (!clean) return;
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.map((v) => (v.id === id ? { ...v, name: clean } : v)),
    );
    set({ savedViews: views });
    showToast(s().savedToast);
  },

  reorderView: async (id, direction) => {
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) => {
      const index = current.findIndex((v) => v.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved as SavedView);
      return next;
    });
    set({ savedViews: views });
  },

  exportBackup: async () => {
    try {
      const repo = await ensureRepository();
      // Always snapshot the latest stored tasks/revision, not this tab's
      // possibly stale in-memory copy.
      const snapshot = await repo.readTaskSnapshot();
      const tasks = normalizeLoadedTasks(snapshot.tasks).tasks;
      const payload = createTaskBackup(tasks, 'backup', {
        versionNotes: backupNotes('backup'),
      });
      downloadText(taskBackupFilename('backup', payload.date), JSON.stringify(payload, null, 2));
      observedRevision = snapshot.taskRevision;
      set({ tasks, revision: observedRevision });
      try {
        await repo.recordTaskBackup(payload.date, snapshot.taskRevision);
        set({
          lastBackupAt: Date.parse(payload.date),
          backupCoverage: { date: payload.date, taskRevision: snapshot.taskRevision },
        });
        showToast(s().backupExported);
      } catch {
        showToast(s().storageUnavailable, { tone: 'error' });
      }
    } catch {
      showToast(s().storageUnavailable, { tone: 'error' });
    }
  },

  exportEmergencyBackup: () => {
    const payload = createTaskBackup(get().tasks, 'emergency-backup', {
      versionNotes: backupNotes('emergency-backup'),
    });
    downloadText(
      taskBackupFilename('emergency-backup', payload.date),
      JSON.stringify(payload, null, 2),
    );
    showToast(s().backupExported);
  },

  exportCsv: async () => {
    try {
      const repo = await ensureRepository();
      const snapshot = await repo.readTaskSnapshot();
      const tasks = normalizeLoadedTasks(snapshot.tasks).tasks;
      const date = new Date().toISOString();
      downloadText(tasksCsvFilename(date), exportTasksCsv(tasks), 'text/csv;charset=utf-8');
      showToast(s().csvExported);
    } catch {
      showToast(s().storageUnavailable, { tone: 'error' });
    }
  },

  exportSavedViews: async () => {
    try {
      const repo = await ensureRepository();
      const views = await repo.getSavedViews();
      const payload = createSavedViewsBackup(views);
      downloadText(savedViewsBackupFilename(payload.date), JSON.stringify(payload, null, 2));
      set({ savedViews: views });
      showToast(s().viewsExported);
    } catch {
      showToast(s().importFailed, { tone: 'error' });
    }
  },

  prepareImport: (fileName, text) => {
    const zh = useLanguageStore.getState().language === 'zh-CN';
    const parsed = parseTaskBackupJson(text, {
      importedTaskName: (i) => (zh ? `导入的任务 ${i + 1}` : `Imported task ${i + 1}`),
    });
    const currentNames = new Set(get().tasks.map((task) => normalizeTaskNameForCompare(task.name)));
    const conflictIndexes = parsed.tasks
      .map((task, index) => ({ task, index }))
      .filter(({ task }) => {
        const key = normalizeTaskNameForCompare(task.name);
        return key !== '' && currentNames.has(key);
      })
      .map(({ index }) => index);
    const idCounts = new Map<number, number>();
    const nameCounts = new Map<string, number>();
    for (const task of parsed.tasks) {
      idCounts.set(task.id, (idCounts.get(task.id) ?? 0) + 1);
      const key = normalizeTaskNameForCompare(task.name);
      if (key) nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    return {
      parsed,
      fileName,
      reviewedRevision: observedRevision,
      currentCount: get().tasks.length,
      conflictIndexes,
      duplicateIds: [...idCounts].filter(([, n]) => n > 1).map(([id]) => id),
      duplicateNames: [...nameCounts].filter(([, n]) => n > 1).map(([name]) => name),
    };
  },

  downloadPreImportSnapshot: async () => {
    const repo = await ensureRepository();
    const snapshot = await repo.readTaskSnapshot();
    const tasks = normalizeLoadedTasks(snapshot.tasks).tasks;
    const payload = createTaskBackup(tasks, 'pre-import-backup', {
      versionNotes: backupNotes('pre-import-backup'),
    });
    downloadText(
      taskBackupFilename('pre-import-backup', payload.date),
      JSON.stringify(payload, null, 2),
    );
    observedRevision = snapshot.taskRevision;
    set({ tasks, revision: observedRevision });
  },

  applyImport: async (preview, mode, conflictDefault, conflictActions) => {
    if (observedRevision !== preview.reviewedRevision) {
      await get().load();
      showToast(s().staleImport, { tone: 'error' });
      return 'stale';
    }
    const beforeTasks = get().tasks;
    const beforeViews = get().savedViews;
    try {
      const repo = await ensureRepository();
      const receipt =
        mode === 'replace'
          ? await repo.replaceAll(preview.parsed.tasks, preview.reviewedRevision)
          : await repo.mergeImport(preview.parsed.tasks, preview.reviewedRevision, {
              conflictDefault,
              ...(conflictActions ? { conflictActions } : {}),
            });
      observedRevision = receipt.taskRevision;
      undoEntry = { beforeTasks, beforeViews, afterRevision: observedRevision };
      const snapshot = await repo.readTaskSnapshot();
      set({
        tasks: normalizeLoadedTasks(snapshot.tasks).tasks,
        revision: observedRevision,
        canUndo: true,
        status: 'ready',
      });
      showToast(s().importedToast, {
        actionLabel: s().undo,
        onAction: () => void get().undo(),
      });
      return 'ok';
    } catch (error) {
      if (error instanceof TaskConflictError) {
        await get().load();
        showToast(s().staleImport, { tone: 'error' });
        return 'stale';
      }
      showToast(s().importFailed, { tone: 'error' });
      return 'failed';
    }
  },

  prepareSavedViewsImport: (text) => {
    const incoming = parseSavedViewsBackupJson(text);
    return {
      incoming,
      plan: planSavedViewsMerge(get().savedViews, incoming),
      reviewedViewsJson: JSON.stringify(get().savedViews),
    };
  },

  applySavedViewsImport: async (incoming, reviewedViewsJson) => {
    try {
      const repo = await ensureRepository();
      let stale = false;
      let skippedOverCap = 0;
      const views = await repo.updateSavedViews((current) => {
        if (JSON.stringify(current) !== reviewedViewsJson) {
          stale = true;
          return current;
        }
        const plan = planSavedViewsMerge(current, incoming);
        skippedOverCap = plan.capacity;
        return plan.views;
      });
      set({ savedViews: views });
      if (stale) {
        showToast(s().staleImport, { tone: 'error' });
        return 'stale';
      }
      // Never silently drop views over the 12 cap: name the count.
      showToast(
        skippedOverCap > 0
          ? s().viewsImportedTruncated.replace('{count}', String(skippedOverCap))
          : s().viewsImported,
      );
      return 'ok';
    } catch {
      showToast(s().importFailed, { tone: 'error' });
      return 'failed';
    }
  },

  getRecoveryPoints: async () => {
    const repo = await ensureRepository();
    return repo.getRecoveryHistory();
  },

  restoreRecoveryPoint: async (id, reviewedRevision, reviewedHistoryIds) => {
    if (observedRevision !== reviewedRevision) {
      await get().load();
      showToast(s().staleImport, { tone: 'error' });
      return 'stale';
    }
    try {
      const repo = await ensureRepository();
      const receipt = await repo.restoreRecoveryPoint(
        id,
        reviewedRevision,
        reviewedHistoryIds,
      );
      observedRevision = receipt.taskRevision;
      undoEntry = null;
      set({
        tasks: normalizeLoadedTasks(receipt.tasks).tasks,
        revision: observedRevision,
        canUndo: false,
        status: 'ready',
      });
      showToast(s().recoveryRestored);
      return 'ok';
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'TaskConflictError' || name === 'RecoveryHistoryConflictError') {
        await get().load();
        showToast(s().staleImport, { tone: 'error' });
        return 'stale';
      }
      showToast(s().storageUnavailable, { tone: 'error' });
      return 'failed';
    }
  },

  exportRecoveryPoint: (point) => {
    const payload = createTaskBackup(normalizeLoadedTasks(point.tasks).tasks, 'backup', {
      versionNotes: backupNotes('backup'),
    });
    downloadText(
      taskBackupFilename('recovery-backup', payload.date),
      JSON.stringify(payload, null, 2),
    );
    showToast(s().backupExported);
  },

  clearRecoveryHistory: async (reviewedHistoryIds) => {
    try {
      const repo = await ensureRepository();
      await repo.clearReviewedRecoveryHistory(reviewedHistoryIds);
      showToast(s().historyCleared);
      return 'ok';
    } catch (error) {
      if (error instanceof Error && error.name === 'RecoveryHistoryConflictError') {
        showToast(s().staleImport, { tone: 'error' });
        return 'stale';
      }
      showToast(s().storageUnavailable, { tone: 'error' });
      return 'failed';
    }
  },

  archiveCompleted: async () => {
    const ids = get()
      .tasks.filter((task) => task.completed && !task.archived)
      .map((task) => task.id);
    if (ids.length === 0) {
      showToast(s().nothingToClean);
      return;
    }
    await get().archiveMany(ids, true);
  },

  clearCompleted: async () => {
    const ids = get()
      .tasks.filter((task) => task.completed && !task.archived)
      .map((task) => task.id);
    if (ids.length === 0) {
      showToast(s().nothingToClean);
      return;
    }
    await get().deleteMany(ids);
  },

  clearAllData: async () => {
    try {
      const repo = await ensureRepository();
      const receipt = await repo.clearWorkspace(observedRevision);
      observedRevision = receipt.taskRevision;
      undoEntry = null;
      set({
        tasks: [],
        savedViews: [],
        revision: observedRevision,
        lastBackupAt: null,
        backupCoverage: null,
        canUndo: false,
        status: 'ready',
      });
      showToast(s().dataCleared);
      return true;
    } catch {
      await get().load();
      showToast(s().conflictToast, { tone: 'error' });
      return false;
    }
  },

  addExampleTasks: async () => {
    if (get().tasks.length > 0 || get().status !== 'ready') return false;
    const strings = s();
    const today = localDateKey(new Date());
    const names = [strings.exampleTask1, strings.exampleTask2, strings.exampleTask3];
    const now = new Date().toISOString();
    const usedIds = usedTaskIds(get().tasks);
    const examples: Task[] = names.map((name, index) => ({
      id: createUniqueNumericId(usedIds),
      name,
      description: '',
      project: '',
      tags: [],
      dueDate: null,
      dueAt: null,
      dueLocalDate: null,
      dueLocalTime: null,
      dueTimeZone: null,
      reminderOffset: -1,
      reminderRepeat: -1,
      repeatType: 'none',
      repeatInterval: 1,
      repeatWeekdays: [],
      repeatPaused: false,
      repeatSourceId: null,
      repeatCreatedFrom: null,
      nextRepeatTaskId: null,
      snoozedUntil: null,
      lastReminderAt: null,
      subtasks: [],
      completed: false,
      completedAt: null,
      archived: false,
      archivedAt: null,
      focusDate: today,
      createdAt: now,
      order: (index + 1) * ORDER_STEP,
    }));
    return get().commit(examples, { toast: s().taskAdded });
  },

  deliverReminder: async (candidate) => {
    try {
      const repo = await ensureRepository();
      const deliveredAt = new Date().toISOString();
      const result = await repo.recordReminderDelivery(
        {
          id: candidate.task.id,
          key: candidate.key,
          snoozedUntil: candidate.snoozedUntil,
          lastReminderAt: candidate.lastReminderAt,
        },
        deliveredAt,
        reminderKey,
      );
      if (!result.recorded) return false;
      observedRevision = result.taskRevision;
      set({
        revision: observedRevision,
        tasks: get().tasks.map((task) =>
          task.id === candidate.task.id
            ? { ...task, lastReminderAt: deliveredAt, snoozedUntil: null }
            : task,
        ),
      });
      return true;
    } catch {
      return false;
    }
  },

  collectDiagnostics: async () => {
    let usageBytes: number | null = null;
    let quotaBytes: number | null = null;
    let persistent: boolean | null = null;
    try {
      if (navigator.storage?.estimate) {
        const estimate = await navigator.storage.estimate();
        usageBytes = estimate.usage ?? null;
        quotaBytes = estimate.quota ?? null;
      }
      if (navigator.storage?.persisted) {
        persistent = await navigator.storage.persisted();
      }
    } catch {
      /* diagnostics stay partial */
    }
    return buildDiagnostics({
      generatedAt: new Date().toISOString(),
      appVersion: '6.0.0',
      resourceVersion: '6.0.0',
      databaseVersion: 2,
      browser: {
        userAgent: navigator.userAgent,
        language: useLanguageStore.getState().language,
        online: navigator.onLine,
        standalone: window.matchMedia('(display-mode: standalone)').matches,
      },
      capabilities: {
        notifications: typeof Notification !== 'undefined',
        serviceWorker: 'serviceWorker' in navigator,
        storageEstimate: Boolean(navigator.storage?.estimate),
        vibration: 'vibrate' in navigator,
      },
      storage: {
        available: get().status === 'ready',
        error: get().status === 'ready' ? null : 'unavailable',
        persistent,
        usageBytes,
        quotaBytes,
      },
      serviceWorker: {
        controlled: Boolean(navigator.serviceWorker?.controller),
      },
    });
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


export function currentBackupFreshness(state: {
  tasks: Task[];
  revision: number;
  lastBackupAt: number | null;
  backupCoverage: BackupCoverage | null;
}) {
  return backupFreshness({
    taskCount: state.tasks.length,
    taskRevision: state.revision,
    lastBackupAt: state.lastBackupAt ? new Date(state.lastBackupAt).toISOString() : null,
    coverage: state.backupCoverage,
    now: Date.now(),
  });
}
