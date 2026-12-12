import type { Task } from '../domain/types';
import { TaskConflictError } from '../data/repository';
import { normalizeLoadedTasks, ORDER_STEP } from '../data/normalize';
import {
  reminderKey,
  reminderRepeatCountAfterDelivery,
} from '../domain/reminders';
import { createUniqueNumericId } from '../domain/ids';
import { parseReturnedNote, returnOverduePlanned } from '../domain/planning';
import { useLanguageStore, type Language } from '../i18n/ui';
import { showToast } from './toast';
import {
  closeRepository,
  currentStrings as s,
  ensureRepository,
  queuedWrite,
  session,
} from './task-session';
import { localDateKey } from './selectors';
import { useProjectColorStore } from './project-colors';
import { localizedNormalizeOptions, readLocal, usedTaskIds, writeLocal } from './task-io';
import type { TaskState, TaskStoreHost } from './task-state';

/**
 * Store lifecycle and workspace-level actions: load/refresh/retry,
 * preference setters, undo, project rename, clear/example data, and
 * reminder delivery. Moved verbatim from tasks.ts.
 */
export function createLifecycleActions({
  get,
  set,
  commitImpl,
}: TaskStoreHost & { commitImpl: TaskState['commit'] }): Pick<
  TaskState,
  | 'load' | 'rolloverDay' | 'dismissReturnedNote' | 'retryStorage'
  | 'refreshFromStorage' | 'setLanguage'
  | 'setAccent' | 'setNotificationsEnabled' | 'setReminderSound'
  | 'setReminderVibration' | 'undo' | 'renameProject' | 'clearAllData'
  | 'addExampleTasks' | 'deliverReminder'
> {
  let loadConflictRetried = false;

  // Decision 4: stale plans return to the library at day rollover;
  // a gentle note on Today announces it once. The seen flag is
  // persisted (localStorage, same-day record) so dismissal sticks
  // across reloads and tabs; a new batch later the same day earns
  // a fresh note.
  const RETURNED_NOTE_KEY = 'returnedNote';
  const syncReturnedNote = (todayKey: string) => {
    const note = parseReturnedNote(readLocal(RETURNED_NOTE_KEY), todayKey);
    set({ returnedNoteCount: note && !note.seen ? note.count : 0 });
  };
  const recordReturned = (count: number, todayKey: string) => {
    const existing = parseReturnedNote(readLocal(RETURNED_NOTE_KEY), todayKey);
    const total = existing && !existing.seen ? existing.count + count : count;
    writeLocal(
      RETURNED_NOTE_KEY,
      JSON.stringify({ date: todayKey, count: total, seen: false }),
    );
    set({ returnedNoteCount: total });
  };
  const rolloverImpl = async () => {
    const todayKey = localDateKey(new Date());
    syncReturnedNote(todayKey);
    if (get().status !== 'ready') return;
    const { tasks: next, returned } = returnOverduePlanned(get().tasks, todayKey);
    if (returned.length === 0) return;
    // Not undoable and no toast: the desk simply starts clean, and
    // the Today note (not a transient toast) carries the news.
    const ok = await commitImpl(next, { undoable: false, silent: true });
    if (ok) recordReturned(returned.length, todayKey);
  };

  const loadImpl = async () => {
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
    const { tasks, changed } = normalizeLoadedTasks(snapshot.tasks, localizedNormalizeOptions());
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
    // Day rollover folds into the same write-back as normalization:
    // stale plans return to the library in one revision. Computed
    // here but only applied after the write probe succeeds, so a
    // read-only store never diverges from storage.
    const todayKey = localDateKey(new Date());
    const rollover = returnOverduePlanned(tasks, todayKey);
    try {
      await repo.probeWrite();
      if (changed || rollover.returned.length > 0) {
        // Identity coercion may have moved ids (string "1" → 1,
        // duplicates re-minted): put-only write-back would leave the
        // old-key records behind as ghosts, so replace the set.
        const idsMoved = snapshot.tasks.some(
          (raw, i) => (raw as Task)?.id !== tasks[i]?.id,
        );
        const receipt = idsMoved
          ? await repo.replaceAll(rollover.tasks, session.observedRevision)
          : await repo.updateTasks(rollover.tasks, session.observedRevision);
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
          await loadImpl();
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
      syncReturnedNote(todayKey);
      return;
    }
    if (rollover.returned.length > 0) {
      set({ tasks: rollover.tasks });
      recordReturned(rollover.returned.length, todayKey);
    } else {
      syncReturnedNote(todayKey);
    }
    if (storedLanguage !== language) {
      void repo.setConfig('language', language).catch(() => undefined);
    }
    if (storedNotifications === true && !notificationsEnabled) {
      void repo.setConfig('notifications_enabled', false).catch(() => undefined);
    }
    set({ status: 'ready', revision: session.observedRevision });
  };

  const refreshImpl = async () => {
    // Readonly tabs still track other tabs' writes; only 'ready'
    // is gated on the write probe, which refresh does not run.
    if (get().status !== 'ready' && get().status !== 'readonly') return;
    try {
      const repo = await ensureRepository();
      // Revision first: the common no-change refresh (30s timer,
      // focus, visibility, broadcast echo) must not clone and
      // normalize the whole task set just to learn nothing moved.
      const [revision, savedViews, backupStatus] = await Promise.all([
        repo.readTaskRevision(),
        repo.getSavedViews(),
        repo.getTaskBackupStatus(),
      ]);
      const viewsChanged =
        JSON.stringify(savedViews) !== JSON.stringify(get().savedViews);
      const backupFields = {
        lastBackupAt: backupStatus.lastBackupAt
          ? new Date(backupStatus.lastBackupAt).getTime()
          : null,
        backupCoverage: backupStatus.lastTaskBackup,
      };
      if (revision === session.observedRevision) {
        if (viewsChanged) set({ savedViews, ...backupFields });
        else if (
          backupFields.lastBackupAt !== get().lastBackupAt ||
          JSON.stringify(backupFields.backupCoverage) !==
            JSON.stringify(get().backupCoverage)
        ) {
          set(backupFields);
        }
        // Nothing new from other tabs — but the day may have rolled
        // over while this tab sat open (the 30s/focus refresh is
        // the midnight trigger), and the returned-note may have
        // been recorded/dismissed in another tab.
        await rolloverImpl();
        return;
      }
      const snapshot = await repo.readTaskSnapshot();
      session.observedRevision = snapshot.taskRevision;
      const { tasks: normalized, changed } = normalizeLoadedTasks(snapshot.tasks, localizedNormalizeOptions());
      const todayKey = localDateKey(new Date());
      const rollover = returnOverduePlanned(normalized, todayKey);
      // Write normalization/rollover back BEFORE publishing the
      // rolled set, like load does: publishing first and swallowing
      // a write failure (readonly/quota tab) left memory diverged
      // from storage — plans cleared in memory only, returned-note
      // recorded for a rollover that never persisted. On failure
      // publish the stored snapshot as-is (normalized, un-rolled)
      // and degrade to readonly; a conflict just means another tab
      // moved first and the next refresh resyncs.
      let published = rollover.tasks;
      let rolled = rollover.returned.length > 0;
      if (changed || rolled) {
        try {
          const idsMoved = snapshot.tasks.some(
            (raw, i) => (raw as Task)?.id !== normalized[i]?.id,
          );
          const receipt = idsMoved
            ? await repo.replaceAll(rollover.tasks, session.observedRevision)
            : await repo.updateTasks(rollover.tasks, session.observedRevision);
          session.observedRevision = receipt.taskRevision;
        } catch (error) {
          published = normalized;
          rolled = false;
          if (!(error instanceof TaskConflictError)) {
            const quota =
              error instanceof DOMException && error.name === 'QuotaExceededError';
            set({
              status: 'readonly',
              quotaWarning: quota || get().quotaWarning,
            });
          }
        }
      }
      set({
        tasks: published,
        savedViews,
        revision: session.observedRevision,
        ...backupFields,
      });
      if (rolled) {
        recordReturned(rollover.returned.length, todayKey);
      } else {
        syncReturnedNote(todayKey);
      }
    } catch {
      set({ status: 'unavailable' });
    }
  };

  // Public load goes through the write queue (serialized against
  // mutations) and coalesces concurrent callers onto one run.
  // Internal callers already inside the queue use loadImpl directly.
  session.loadImpl = loadImpl;
  let loadPromise: Promise<void> | null = null;
  const loadQueued = (): Promise<void> => {
    if (loadPromise) return loadPromise;
    loadPromise = queuedWrite(loadImpl)().finally(() => {
      loadPromise = null;
    });
    return loadPromise;
  };

  // Refresh triggers arrive in bursts (broadcast + focus +
  // visibility + timer): coalesce onto one queued run, with at most
  // one trailing run if a trigger landed while refreshing.
  let refreshPromise: Promise<void> | null = null;
  let refreshAgain = false;
  const refreshCoalesced = (): Promise<void> => {
    if (refreshPromise) {
      refreshAgain = true;
      return refreshPromise;
    }
    refreshPromise = (async () => {
      do {
        refreshAgain = false;
        await queuedWrite(refreshImpl)();
      } while (refreshAgain);
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  };

  return {
  load: loadQueued,
  refreshFromStorage: refreshCoalesced,
  rolloverDay: queuedWrite(rolloverImpl),

  dismissReturnedNote: () => {
    const todayKey = localDateKey(new Date());
    const note = parseReturnedNote(readLocal(RETURNED_NOTE_KEY), todayKey);
    writeLocal(
      RETURNED_NOTE_KEY,
      JSON.stringify({
        date: todayKey,
        count: note?.count ?? get().returnedNoteCount,
        seen: true,
      }),
    );
    set({ returnedNoteCount: 0 });
  },

  retryStorage: queuedWrite(async () => {
    closeRepository();
    await loadImpl();
    if (get().status === 'readonly') {
      showToast(s().storageReadOnly, { tone: 'error' });
    } else if (get().status !== 'ready') {
      showToast(s().storageUnavailable, { tone: 'error' });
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

  undo: queuedWrite(async () => {
    const entry = session.undoEntry;
    if (!entry) return;
    if (session.observedRevision !== entry.afterRevision) {
      session.undoEntry = null;
      set({ canUndo: false });
      showToast(s().undoConflict, { tone: 'error' });
      await loadImpl();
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
      await loadImpl();
      showToast(s().undoConflict, { tone: 'error' });
    }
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
        tasks: normalizeLoadedTasks(receipt.afterTasks, localizedNormalizeOptions()).tasks,
        savedViews: receipt.views ?? beforeViews,
        canUndo: true,
      });
      useProjectColorStore.getState().renameProjectColor(previous, next);
      showToast(s().savedToast, {
        actionLabel: s().undo,
        onAction: () => void get().undo(),
      });
      return 'ok';
    } catch (error) {
      if (error instanceof Error && error.name === 'ProjectNameConflictError') return 'exists';
      await loadImpl();
      return 'conflict';
    }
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
      await loadImpl();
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
      // Decision 7: one example on today's desk, the rest wait in
      // the library so the pick-for-today flow is what they teach.
      focusDate: index === 0 ? today : null,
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
}
