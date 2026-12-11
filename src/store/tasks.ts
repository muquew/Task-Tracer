import { create } from 'zustand';
import type { SavedView, SavedViewInput, Task } from '../domain/types';
import { TaskConflictError } from '../data/repository';
import { getRepeatDeletionUpdates, normalizeLoadedTasks, ORDER_STEP } from '../data/normalize';
import type { ImportConflictAction } from '../data/backup';
import {
  isSameSavedView,
  MAX_SAVED_VIEWS,
  type SavedViewsMergePlan,
} from '../data/saved-views';
import { buildDiagnostics, type BackupCoverage } from '../domain/settings';
import {
  reminderKey,
  reminderRepeatCountAfterDelivery,
  type ReminderCandidate,
} from '../domain/reminders';
import { parseQuickAddInput, type QuickAddResult } from '../domain/task-input';
import { taskInputNames } from '../domain/library';
import { findExistingRepeatSuccessor, hasRepeat, setCompleted, skipRepeat } from '../domain/recurrence';
import { createUniqueNumericId } from '../domain/ids';
import { dates } from '../domain/dates';
import { useLanguageStore, type Language } from '../i18n/ui';
import { showToast } from './toast';
import { createTransferActions } from './task-transfer';
import { currentStrings as s, ensureRepository, queuedWrite, session } from './task-session';
import { localDateKey } from './selectors';
import {
  diffTasks,
  readLocal,
  usedTaskIds,
  writeLocal,
} from './task-io';
import type {
  ImportApplyResult,
  ImportPreview,
  LoadStatus,
  NewTaskFields,
} from './task-types';

export type { ImportApplyResult, ImportPreview, LoadStatus, NewTaskFields } from './task-types';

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

export const useTaskStore = create<TaskState>((set, get) => {
  let loadConflictRetried = false;
  const commitImpl = async (nextTasks: Task[], options?: { toast?: string | undefined; undoable?: boolean; silent?: boolean }) => {
    // Patches clear optional fields with undefined; strip those keys so
    // they never reach IndexedDB (a stored undefined reads back as a
    // load-normalize "change" and bumps the revision under other tabs).
    nextTasks = nextTasks.map((task) => {
      if (!Object.values(task).includes(undefined)) return task;
      return Object.fromEntries(
        Object.entries(task).filter(([, value]) => value !== undefined),
      ) as Task;
    });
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
    if (get().status === 'readonly') {
      // Read-only degradation: never let memory diverge from storage.
      // The banner offers emergency export + retry instead.
      if (!options?.silent) showToast(s().storageReadOnly, { tone: 'error' });
      return false;
    }
    const beforeViews = get().savedViews;
    set({ tasks: nextTasks });
    try {
      const repo = await ensureRepository();
      const receipt = await repo.applyTaskChanges({ put, deleteIds }, session.observedRevision);
      session.observedRevision = receipt.taskRevision;
      set({ revision: session.observedRevision, status: 'ready' });
      if (options?.undoable !== false) {
        session.undoEntry = {
          beforeTasks: before,
          beforeViews: null,
          afterRevision: session.observedRevision,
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
        set({ status: 'readonly', quotaWarning: quota || get().quotaWarning });
        if (!options?.silent) showToast(s().storageUnavailable, { tone: 'error' });
      }
      return false;
    }
  }
  const createTaskImpl = async (fields: NewTaskFields) => {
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
      ...(fields.repeatType === 'monthly' && fields.dueLocalDate
        ? { repeatAnchorDay: Number(fields.dueLocalDate.slice(8, 10)) }
        : {}),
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
    const ok = await commitImpl([...tasks, task], { toast: s().taskAdded });
    return ok ? task : null;
  }
  const updateTaskImpl = async (id: number, patch: Partial<Task>, toast?: string) => {
    const tasks = get().tasks;
    if (!tasks.some((t) => t.id === id)) return false;
    return commitImpl(
      tasks.map((t) => (t.id === id ? { ...t, ...patch, id } : t)),
      { toast },
    );
  }
  const completeManyImpl = async (ids: number[], completed: boolean) => {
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
    await commitImpl(next, { toast });
  }
  const planManyImpl = async (ids: number[], planned: boolean) => {
    const todayKey = localDateKey(new Date());
    const idSet = new Set(ids);
    await commitImpl(
      get().tasks.map((t) =>
        idSet.has(t.id) ? { ...t, focusDate: planned ? todayKey : null } : t,
      ),
      { toast: planned ? s().plannedToast : s().unplannedToast },
    );
  }
  const archiveManyImpl = async (ids: number[], archived: boolean) => {
    const idSet = new Set(ids);
    const now = new Date().toISOString();
    await commitImpl(
      get().tasks.map((t) =>
        idSet.has(t.id)
          ? { ...t, archived, archivedAt: archived ? now : null }
          : t,
      ),
      { toast: archived ? s().archivedToast : s().restoredToast },
    );
  }
  const deleteManyImpl = async (ids: number[]) => {
    const idSet = new Set(ids);
    await commitImpl(
      get().tasks.filter((t) => !idSet.has(t.id)),
      { toast: s().deletedToast },
    );
  }

  return {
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
    // Read first, probe second. The old order (probeWrite before any
    // read) meant a quota-locked / read-only database never got its
    // tasks into memory: the app showed an empty list and the
    // emergency backup exported that empty list. Now the stored
    // snapshot is published as 'readonly' before any write is
    // attempted, and only a proven-writable store flips to 'ready'.
    let repo;
    try {
      repo = await ensureRepository();
    } catch {
      set({ status: 'unavailable' });
      return;
    }
    let snapshot, savedViews, backupStatus, storedLanguage, storedNotifications;
    try {
      [snapshot, savedViews, backupStatus, storedLanguage, storedNotifications] =
        await Promise.all([
          repo.readTaskSnapshot(),
          repo.getSavedViews(),
          repo.getTaskBackupStatus(),
          repo.getConfig<unknown>('language'),
          repo.getConfig<unknown>('notifications_enabled'),
        ]);
    } catch {
      set({ status: 'unavailable' });
      return;
    }
    session.observedRevision = snapshot.taskRevision;
    const { tasks, changed } = normalizeLoadedTasks(snapshot.tasks);
    // localStorage mirror breaks the reload race: setLanguage
    // writes it synchronously, while the IndexedDB write is async
    // and can lose to an immediate reload on slow storage.
    const mirroredLanguage = readLocal('language');
    // Mirror first: it is written synchronously on every switch,
    // so when it disagrees with IndexedDB it is the newer value;
    // the sync below then repairs IndexedDB.
    const language: Language =
      mirroredLanguage === 'zh-CN' || mirroredLanguage === 'en'
        ? mirroredLanguage
        : storedLanguage === 'zh-CN' || storedLanguage === 'en'
          ? storedLanguage
          : navigator.language.toLowerCase().startsWith('zh')
            ? 'zh-CN'
            : 'en';
    useLanguageStore.setState({ language });
    const permission =
      typeof Notification !== 'undefined' ? Notification.permission : 'denied';
    const notificationsEnabled = storedNotifications === true && permission === 'granted';
    // Publish the read snapshot before attempting any write: from
    // here on, tasks are visible and emergency-exportable even if
    // every write below fails.
    set({
      status: 'readonly',
      tasks,
      savedViews,
      revision: session.observedRevision,
      lastBackupAt: backupStatus.lastBackupAt
        ? new Date(backupStatus.lastBackupAt).getTime()
        : null,
      backupCoverage: backupStatus.lastTaskBackup,
      notificationsEnabled,
    });
    try {
      await repo.probeWrite();
      if (changed) {
        const receipt = await repo.updateTasks(tasks, session.observedRevision);
        session.observedRevision = receipt.taskRevision;
      }
    } catch (error) {
      if (error instanceof TaskConflictError && !loadConflictRetried) {
        // Another tab wrote between our read and the normalize
        // write-back; storage itself is writable. Reload once with
        // a fresh snapshot/revision. A second conflict lands in
        // readonly below, with retry offered in the banner.
        loadConflictRetried = true;
        try {
          await get().load();
        } finally {
          loadConflictRetried = false;
        }
        return;
      }
      const quota =
        error instanceof DOMException && error.name === 'QuotaExceededError';
      set({
        status: 'readonly',
        revision: session.observedRevision,
        quotaWarning: quota || get().quotaWarning,
      });
      return;
    }
    if (storedLanguage !== language) {
      void repo.setConfig('language', language).catch(() => undefined);
    }
    if (storedNotifications === true && !notificationsEnabled) {
      void repo.setConfig('notifications_enabled', false).catch(() => undefined);
    }
    set({ status: 'ready', revision: session.observedRevision });
  },

  retryStorage: queuedWrite(async () => {
    session.repository = null;
    await get().load();
    if (get().status === 'readonly') {
      showToast(s().storageReadOnly, { tone: 'error' });
    } else if (get().status !== 'ready') {
      showToast(s().storageUnavailable, { tone: 'error' });
    }
  }),

  refreshFromStorage: queuedWrite(async () => {
    // Readonly tabs still track other tabs' writes; only 'ready'
    // is gated on the write probe, which refresh does not run.
    if (get().status !== 'ready' && get().status !== 'readonly') return;
    try {
      const repo = await ensureRepository();
      const snapshot = await repo.readTaskSnapshot();
      const [savedViews, backupStatus] = await Promise.all([
        repo.getSavedViews(),
        repo.getTaskBackupStatus(),
      ]);
      if (
        snapshot.taskRevision === session.observedRevision &&
        JSON.stringify(savedViews) === JSON.stringify(get().savedViews)
      ) {
        return;
      }
      session.observedRevision = snapshot.taskRevision;
      set({
        tasks: normalizeLoadedTasks(snapshot.tasks).tasks,
        savedViews,
        revision: session.observedRevision,
        lastBackupAt: backupStatus.lastBackupAt
          ? new Date(backupStatus.lastBackupAt).getTime()
          : null,
        backupCoverage: backupStatus.lastTaskBackup,
      });
    } catch {
      set({ status: 'unavailable' });
    }
  }),

  setLanguage: queuedWrite(async (language) => {
    const previous = useLanguageStore.getState().language;
    useLanguageStore.setState({ language });
    writeLocal('language', language);
    try {
      const repo = await ensureRepository();
      await repo.setConfig('language', language);
      return true;
    } catch {
      useLanguageStore.setState({ language: previous });
      writeLocal('language', previous);
      showToast(s().storageUnavailable, { tone: 'error' });
      return false;
    }
  }),

  setAccent: (accent) => {
    writeLocal('accent', accent);
    document.documentElement.dataset.accent = accent;
    set({ accent });
  },

  setNotificationsEnabled: queuedWrite(async (enabled) => {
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
  }),

  setReminderSound: (enabled) => {
    writeLocal('reminderSound', String(enabled));
    set({ reminderSound: enabled });
  },

  setReminderVibration: (enabled) => {
    writeLocal('reminderVibration', String(enabled));
    set({ reminderVibration: enabled });
  },

  commit: queuedWrite(commitImpl),
  undo: queuedWrite(async () => {
    const entry = session.undoEntry;
    if (!entry) return;
    if (session.observedRevision !== entry.afterRevision) {
      session.undoEntry = null;
      set({ canUndo: false });
      showToast(s().undoConflict, { tone: 'error' });
      await get().load();
      return;
    }
    session.undoEntry = null;
    set({ canUndo: false, tasks: entry.beforeTasks });
    try {
      const repo = await ensureRepository();
      // Tasks + saved views restore in ONE transaction: the old
      // replaceAll-then-updateSavedViews pair could commit the task
      // restore and then fail on views, leaving a half-undone state
      // reported as a conflict.
      const receipt = await repo.replaceAllWithViews(
        entry.beforeTasks,
        entry.beforeViews,
        session.observedRevision,
      );
      session.observedRevision = receipt.taskRevision;
      set({
        revision: session.observedRevision,
        ...(receipt.views ? { savedViews: receipt.views } : {}),
      });
      showToast(s().undone);
    } catch {
      await get().load();
      showToast(s().undoConflict, { tone: 'error' });
    }
  }),

  addFromCapture: queuedWrite(async (raw, focusToday, description) => {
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
    const task = await createTaskImpl({
      name: parsed.name,
      ...(description ? { description } : {}),
      project: parsed.project,
      tags: parsed.tags,
      dueLocalDate: parsed.date || null,
      dueLocalTime: parsed.time || null,
      focusDate: focusToday ? localDateKey(now) : null,
    });
    return task ? parsed : null;
  }),

  createTask: queuedWrite(createTaskImpl),
  updateTask: queuedWrite(updateTaskImpl),
  saveEditorTask: queuedWrite(async (id, patch, baselineRevision, toast) => {
    if (baselineRevision === null || baselineRevision !== session.observedRevision) return 'stale';
    const tasks = get().tasks;
    if (!tasks.some((t) => t.id === id)) return 'stale';
    const ok = await commitImpl(
      tasks.map((t) => (t.id === id ? { ...t, ...patch, id } : t)),
      { toast, silent: true },
    );
    if (ok) return 'ok';
    // A write race lost to another tab reloads latest in commit(); that is
    // a stale edit too, not a storage failure.
    return session.observedRevision !== baselineRevision ? 'stale' : 'failed';
  }),

  toggleComplete: queuedWrite(async (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    await completeManyImpl([id], !task.completed);
  }),

  completeMany: queuedWrite(completeManyImpl),
  planToggle: queuedWrite(async (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    const planned = task.focusDate === localDateKey(new Date());
    await planManyImpl([id], !planned);
  }),

  planMany: queuedWrite(planManyImpl),
  archiveMany: queuedWrite(archiveManyImpl),
  deleteMany: queuedWrite(deleteManyImpl),
  moveMany: queuedWrite(async (ids, project) => {
    const idSet = new Set(ids);
    await commitImpl(
      get().tasks.map((t) => (idSet.has(t.id) ? { ...t, project } : t)),
      { toast: s().savedToast },
    );
  }),

  snooze: queuedWrite(async (id, minutes = 10) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    const base = Math.max(
      Date.now(),
      task.snoozedUntil ? Date.parse(task.snoozedUntil) : 0,
    );
    await updateTaskImpl(
      id,
      {
        snoozedUntil: new Date(base + minutes * 60_000).toISOString(),
        reminderRepeatCount: undefined,
      },
      minutes === 60 ? s().snoozedToast : `${s().snooze} · ${minutes} ${s().minutes}`,
    );
  }),

  skip: queuedWrite(async (id) => {
    const tasks = get().tasks;
    const task = tasks.find((t) => t.id === id);
    if (!task || !hasRepeat(task) || task.completed || task.archived) return;
    if (findExistingRepeatSuccessor(tasks, task)) {
      showToast(s().repeatAlreadyScheduled, { tone: 'error' });
      return;
    }
    await commitImpl(skipRepeat(tasks, id, dates), { toast: s().skippedToast });
  }),

  reorder: queuedWrite(async (orderedIds) => {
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
    await commitImpl(
      tasks.map((t) =>
        reassigned.has(t.id) ? { ...t, order: reassigned.get(t.id) as number } : t,
      ),
      { undoable: true },
    );
  }),

  renameProject: queuedWrite(async (previous, next) => {
    const beforeTasks = get().tasks;
    const beforeViews = get().savedViews;
    try {
      const repo = await ensureRepository();
      const receipt = await repo.renameProject(previous, next, session.observedRevision);
      session.observedRevision = receipt.taskRevision;
      set({ revision: session.observedRevision });
      session.undoEntry = { beforeTasks, beforeViews, afterRevision: session.observedRevision };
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
  }),

  saveView: queuedWrite(async (view) => {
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
  }),

  deleteView: queuedWrite(async (id) => {
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.filter((v) => v.id !== id),
    );
    set({ savedViews: views });
    showToast(s().deletedToast);
  }),

  renameView: queuedWrite(async (id, name) => {
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 48);
    if (!clean) return;
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.map((v) => (v.id === id ? { ...v, name: clean } : v)),
    );
    set({ savedViews: views });
    showToast(s().savedToast);
  }),

  reorderView: queuedWrite(async (id, direction) => {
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
  }),

  ...createTransferActions({ get, set }),
  archiveCompleted: queuedWrite(async () => {
    const ids = get()
      .tasks.filter((task) => task.completed && !task.archived)
      .map((task) => task.id);
    if (ids.length === 0) {
      showToast(s().nothingToClean);
      return;
    }
    await archiveManyImpl(ids, true);
  }),

  clearCompleted: queuedWrite(async () => {
    const ids = get()
      .tasks.filter((task) => task.completed && !task.archived)
      .map((task) => task.id);
    if (ids.length === 0) {
      showToast(s().nothingToClean);
      return;
    }
    await deleteManyImpl(ids);
  }),

  clearAllData: queuedWrite(async () => {
    try {
      const repo = await ensureRepository();
      const receipt = await repo.clearWorkspace(session.observedRevision);
      session.observedRevision = receipt.taskRevision;
      session.undoEntry = null;
      set({
        tasks: [],
        savedViews: [],
        revision: session.observedRevision,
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
  }),

  addExampleTasks: queuedWrite(async () => {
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
    return commitImpl(examples, { toast: s().taskAdded });
  }),

  deliverReminder: queuedWrite(async (candidate) => {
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
      session.observedRevision = result.taskRevision;
      set({
        revision: session.observedRevision,
        tasks: get().tasks.map((task) =>
          task.id === candidate.task.id
            ? {
                ...task,
                lastReminderAt: deliveredAt,
                snoozedUntil: null,
                reminderRepeatCount: reminderRepeatCountAfterDelivery(
                  task,
                  Date.parse(deliveredAt),
                ),
              }
            : task,
        ),
      });
      return true;
    } catch {
      return false;
    }
  }),

  };
});

session.onVersionChange = () => {
  useTaskStore.setState({ status: 'unavailable' });
};
