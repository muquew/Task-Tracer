/**
 * IndexedDB repository (§1, §3). Same database as v5.3.0: TaskTrackerDB v2,
 * stores `tasks` (keyPath id, dueDate index) and `config` (keyPath key).
 * Opening is create-if-missing only — no version bump, no migration.
 *
 * Every task write runs in one readwrite transaction over both stores,
 * gated by the `taskRevision` optimistic-concurrency counter: the caller
 * (app layer) owns its observed revision and passes it as expectedRevision;
 * a mismatch aborts with TaskConflictError and writes nothing. A committed
 * write increments the revision by exactly 1 and may take a recovery
 * checkpoint of the pre-write task set (§3.3).
 */
import {
  prepareImportedTasksForMerge,
  type ImportConflictAction,
  type MergePreparation,
} from './backup';
import {
  getRepeatDeletionUpdates,
  normalizeProject,
  normalizeStoredDate,
  type NormalizeOptions,
} from './normalize';
import {
  normalizeSavedViews,
  renameProjectReferences,
  type SavedViewOptions,
} from './saved-views';
import type { SavedView, Task } from '../domain/types';
import { reminderRepeatCountAfterDelivery } from '../domain/reminders';

const DB_NAME = 'TaskTrackerDB';
const DB_VERSION = 2;
const RECOVERY_LIMIT = 10;
const RECOVERY_INTERVAL_MS = 300000;

const CONFIG_KEYS = {
  taskRevision: 'taskRevision',
  recoveryHistory: 'recoveryHistory',
  savedViews: 'savedViews',
  language: 'language',
  notificationsEnabled: 'notifications_enabled',
  lastBackupAt: 'lastBackupAt',
  lastTaskBackup: 'lastTaskBackup',
} as const;

export class TaskConflictError extends Error {
  constructor(message = 'Tasks changed in another window') {
    super(message);
    this.name = 'TaskConflictError';
  }
}

class StorageUpgradeBlockedError extends Error {
  constructor(message = 'Close older app windows before retrying the database upgrade') {
    super(message);
    this.name = 'StorageUpgradeBlockedError';
  }
}

class StorageVersionChangedError extends Error {
  constructor(message = 'The database changed in another window') {
    super(message);
    this.name = 'StorageVersionChangedError';
  }
}

export class ProjectNameConflictError extends Error {
  constructor(message = 'Project name already exists') {
    super(message);
    this.name = 'ProjectNameConflictError';
  }
}

export class RecoveryHistoryConflictError extends Error {
  constructor(message = 'Recovery history changed after review') {
    super(message);
    this.name = 'RecoveryHistoryConflictError';
  }
}

export interface RecoveryCheckpoint {
  id: string;
  createdAt: string;
  tasks: Task[];
}

interface TaskSnapshot {
  /** Raw stored records — run normalizeLoadedTasks before use (§2.8). */
  tasks: Task[];
  taskRevision: number;
}

interface TaskBackupStatus {
  taskCount: number;
  taskRevision: number;
  lastBackupAt: string | null;
  lastTaskBackup: { date: string; taskRevision: number } | null;
}

interface WriteReceipt {
  taskRevision: number;
}

interface RenameProjectReceipt extends WriteReceipt {
  previous: string;
  next: string;
  /** Full stored task set before the rename (not just affected tasks). */
  beforeTasks: Task[];
  /** Full stored task set after the rename (not just affected tasks). */
  afterTasks: Task[];
  viewChanges: { before: SavedView; after: SavedView }[];
  /** Saved views after the rename (normalized), or null if none were stored. */
  views: SavedView[] | null;
}

interface RepositoryOptions {
  name?: string;
  version?: number;
  /** Injectable for tests (fake-indexeddb). Defaults to global indexedDB. */
  indexedDB?: IDBFactory;
  now?: () => number;
  /** Checkpoint id generator. Defaults to crypto.randomUUID. */
  createId?: () => string;
  recoveryLimit?: number;
  recoveryIntervalMs?: number;
  /** Called after this connection is closed due to a version change. */
  onVersionChange?: (error: StorageVersionChangedError) => void;
  /** Options forwarded to saved-view normalization / merge id generation. */
  normalizeOptions?: NormalizeOptions & SavedViewOptions;
}

interface WriteContext {
  tasks: IDBObjectStore;
  config: IDBObjectStore;
  beforeTasks: Task[];
  /** Raw stored savedViews value (un-normalized), for rename. */
  rawSavedViews: unknown;
  recoveryHistory: RecoveryCheckpoint[];
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener('success', () => resolve(request.result));
    request.addEventListener('error', () => reject(request.error));
  });
}

/**
 * Corrupt-config guards. Config values written by another build (or a
 * torn write) must not wedge the store: a string/negative/fractional
 * revision reads as 0 so the next write re-establishes the counter,
 * and malformed recovery entries are dropped instead of crashing
 * the recovery panel or blocking checkpoints forever.
 */
function normalizeRevision(value: unknown): number {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : 0;
}

function validateRecoveryHistory(value: unknown, limit: number): RecoveryCheckpoint[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const entries: RecoveryCheckpoint[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    if (typeof entry.id !== 'string' || !entry.id || seen.has(entry.id)) continue;
    if (!normalizeStoredDate(entry.createdAt)) continue;
    if (!Array.isArray(entry.tasks)) continue;
    seen.add(entry.id);
    entries.push({
      id: entry.id,
      createdAt: entry.createdAt as string,
      tasks: entry.tasks.filter(
        (task): task is Task =>
          Boolean(task) && typeof task === 'object' && !Array.isArray(task),
      ),
    });
    if (entries.length >= limit) break;
  }
  return entries;
}

function validateBackupCoverage(
  value: unknown,
): { date: string; taskRevision: number } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const date = normalizeStoredDate(record.date);
  if (!date || !Number.isSafeInteger(record.taskRevision) || (record.taskRevision as number) < 0) {
    return null;
  }
  return { date, taskRevision: record.taskRevision as number };
}

export class TaskRepository {
  readonly db: IDBDatabase;
  private readonly now: () => number;
  private readonly createId: () => string;
  private readonly recoveryLimit: number;
  private readonly recoveryIntervalMs: number;
  private readonly normalizeOptions: NormalizeOptions & SavedViewOptions;

  private constructor(db: IDBDatabase, options: RepositoryOptions) {
    this.db = db;
    this.now = options.now ?? Date.now;
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.recoveryLimit = options.recoveryLimit ?? RECOVERY_LIMIT;
    this.recoveryIntervalMs = options.recoveryIntervalMs ?? RECOVERY_INTERVAL_MS;
    this.normalizeOptions = options.normalizeOptions ?? {};
  }

  static async open(options: RepositoryOptions = {}): Promise<TaskRepository> {
    const name = options.name ?? DB_NAME;
    const version = options.version ?? DB_VERSION;
    const recoveryLimit = options.recoveryLimit ?? RECOVERY_LIMIT;
    const recoveryIntervalMs = options.recoveryIntervalMs ?? RECOVERY_INTERVAL_MS;
    if (typeof name !== 'string' || !name || !Number.isSafeInteger(version) || version < 1) {
      throw new TypeError('A database name and positive integer version are required');
    }
    if (
      !Number.isSafeInteger(recoveryLimit) || recoveryLimit < 1 ||
      !Number.isFinite(recoveryIntervalMs) || recoveryIntervalMs < 0
    ) {
      throw new TypeError('Invalid recovery checkpoint configuration');
    }
    const factory = options.indexedDB ?? globalThis.indexedDB;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      let abandoned = false;
      const request = factory.open(name, version);
      request.onerror = () => reject(request.error);
      request.onblocked = () => {
        abandoned = true;
        reject(new StorageUpgradeBlockedError());
      };
      request.onsuccess = () => {
        const database = request.result;
        if (abandoned) {
          database.close();
          return;
        }
        database.onversionchange = () => {
          database.close();
          options.onVersionChange?.(new StorageVersionChangedError());
        };
        resolve(database);
      };
      request.onupgradeneeded = () => {
        if (abandoned) {
          request.transaction?.abort();
          return;
        }
        const database = request.result;
        if (!database.objectStoreNames.contains('tasks')) {
          const tasks = database.createObjectStore('tasks', { keyPath: 'id' });
          tasks.createIndex('dueDate', 'dueDate', { unique: false });
        }
        if (!database.objectStoreNames.contains('config')) {
          database.createObjectStore('config', { keyPath: 'key' });
        }
      };
    });
    return new TaskRepository(db, options);
  }

  close(): void {
    try {
      this.db.close();
    } catch {
      /* already closed */
    }
  }

  /** Startup write-probe: proves the database accepts writes (private-mode /
   * quota-locked stores can open read-only). Put+delete in one transaction
   * leaves no residue and does not advance taskRevision. */
  async probeWrite(): Promise<void> {
    await this.transaction(['config'], 'readwrite', 'Storage write probe failed', async (tx) => {
      const store = tx.objectStore('config');
      await requestResult(store.put({ key: '__write_probe__', value: this.now() }));
      await requestResult(store.delete('__write_probe__'));
    });
  }

  // -------------------------------------------------------------------------
  // Transaction plumbing
  // -------------------------------------------------------------------------

  /**
   * Run `execute` inside one transaction; resolve with its result on commit.
   * The first recorded failure (typed errors included) wins over AbortError.
   */
  private transaction<T>(
    storeNames: string[],
    mode: IDBTransactionMode,
    abortMessage: string,
    execute: (tx: IDBTransaction, abort: (error: unknown) => void) => Promise<T> | T,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = this.db.transaction(storeNames, mode);
      } catch (error) {
        reject(error);
        return;
      }
      let result: T;
      let failure: unknown;
      const abort = (error: unknown) => {
        failure = failure ?? error;
        try {
          tx.abort();
        } catch (abortError) {
          reject(failure ?? abortError);
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onerror = (event) => {
        const error = (event.target as IDBRequest | null)?.error;
        if (error && error.name !== 'AbortError') failure = failure ?? error;
      };
      tx.onabort = () => reject(failure ?? tx.error ?? new Error(abortMessage));
      // Start synchronously so the first requests are issued while the
      // transaction is unambiguously active; later requests follow awaited
      // request completions (microtasks), which keeps it active.
      let execution: Promise<T>;
      try {
        execution = Promise.resolve(execute(tx, abort));
      } catch (error) {
        execution = Promise.reject(error);
      }
      execution
        .then((value) => {
          result = value;
        })
        .catch(abort);
    });
  }

  /**
   * Revision-checked task write over both stores. Reads revision, recovery
   * history, saved views, and the full pre-write task set inside the
   * transaction, then checkpoints (forced / empty history / ≥ interval),
   * applies the synchronous change, and bumps the revision by 1 — all
   * atomically. A revision mismatch aborts before anything is written.
   */
  private writeTaskTransaction<T>(
    expectedRevision: number,
    forceCheckpoint: boolean,
    abortMessage: string,
    apply: (context: WriteContext) => T,
  ): Promise<{ taskRevision: number; result: T }> {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
      return Promise.reject(new TypeError('An observed task revision is required'));
    }
    return this.transaction(['tasks', 'config'], 'readwrite', abortMessage, async (tx) => {
      const tasksStore = tx.objectStore('tasks');
      const configStore = tx.objectStore('config');
      const [revisionRecord, historyRecord, savedViewsRecord, beforeTasks] = await Promise.all([
        requestResult(configStore.get(CONFIG_KEYS.taskRevision)),
        requestResult(configStore.get(CONFIG_KEYS.recoveryHistory)),
        requestResult(configStore.get(CONFIG_KEYS.savedViews)),
        requestResult(tasksStore.getAll()),
      ]);
      const currentRevision = normalizeRevision(revisionRecord?.value);
      if (currentRevision !== expectedRevision) {
        throw new TaskConflictError();
      }
      const entries = validateRecoveryHistory(historyRecord?.value, this.recoveryLimit);
      const timestamp = this.now();
      const checkpointDue =
        forceCheckpoint ||
        entries.length === 0 ||
        timestamp - Date.parse((entries[0] as RecoveryCheckpoint).createdAt) >= this.recoveryIntervalMs;
      if (checkpointDue) {
        const entry: RecoveryCheckpoint = {
          id: this.createId(),
          createdAt: new Date(timestamp).toISOString(),
          tasks: beforeTasks as Task[],
        };
        configStore.put({
          key: CONFIG_KEYS.recoveryHistory,
          value: [entry, ...entries].slice(0, this.recoveryLimit),
        });
      }
      const result = apply({
        tasks: tasksStore,
        config: configStore,
        beforeTasks: beforeTasks as Task[],
        rawSavedViews: savedViewsRecord?.value,
        recoveryHistory: entries,
      });
      const nextRevision = currentRevision + 1;
      configStore.put({ key: CONFIG_KEYS.taskRevision, value: nextRevision });
      return { taskRevision: nextRevision, result };
    });
  }

  // -------------------------------------------------------------------------
  // Reads
  // -------------------------------------------------------------------------

  /** Tasks + revision in one readonly transaction, so they always match. */
  readTaskSnapshot(): Promise<TaskSnapshot> {
    return this.transaction(['tasks', 'config'], 'readonly', 'Read tasks transaction aborted', async (tx) => {
      const [tasks, revisionRecord] = await Promise.all([
        requestResult(tx.objectStore('tasks').getAll()),
        requestResult(tx.objectStore('config').get(CONFIG_KEYS.taskRevision)),
      ]);
      return { tasks: tasks as Task[], taskRevision: normalizeRevision(revisionRecord?.value) };
    });
  }

  getTaskBackupStatus(): Promise<TaskBackupStatus> {
    return this.transaction(['tasks', 'config'], 'readonly', 'Read backup status transaction aborted', async (tx) => {
      const config = tx.objectStore('config');
      const [count, revisionRecord, dateRecord, backupRecord] = await Promise.all([
        requestResult(tx.objectStore('tasks').count()),
        requestResult(config.get(CONFIG_KEYS.taskRevision)),
        requestResult(config.get(CONFIG_KEYS.lastBackupAt)),
        requestResult(config.get(CONFIG_KEYS.lastTaskBackup)),
      ]);
      return {
        taskCount: count,
        taskRevision: normalizeRevision(revisionRecord?.value),
        lastBackupAt: normalizeStoredDate(dateRecord?.value),
        lastTaskBackup: validateBackupCoverage(backupRecord?.value),
      };
    });
  }

  async getRecoveryHistory(): Promise<RecoveryCheckpoint[]> {
    const value = await this.getConfig<unknown>(CONFIG_KEYS.recoveryHistory);
    return validateRecoveryHistory(value, this.recoveryLimit);
  }

  /** Revision only — the cheap cross-tab freshness probe. */
  async readTaskRevision(): Promise<number> {
    const value = await this.getConfig<unknown>(CONFIG_KEYS.taskRevision);
    return normalizeRevision(value);
  }

  // -------------------------------------------------------------------------
  // Task writes (all revision-checked)
  // -------------------------------------------------------------------------

  async addTask(task: Task, expectedRevision: number): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision, false, 'Add task transaction aborted',
      ({ tasks }) => tasks.add(task),
    );
    return { taskRevision };
  }

  async updateTask(task: Task, expectedRevision: number): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision, false, 'Update task transaction aborted',
      ({ tasks }) => tasks.put(task),
    );
    return { taskRevision };
  }

  async updateTasks(tasks: readonly Task[], expectedRevision: number): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision, false, 'Update tasks transaction aborted',
      ({ tasks: store }) => tasks.forEach((task) => store.put(task)),
    );
    return { taskRevision };
  }

  /**
   * Apply a put+delete diff in one revision-checked transaction
   * (revision +1). Deletions splice repeat lineage of survivors unless
   * the caller already repaired it in `put`. Forces a checkpoint only
   * when deletions are involved, matching deleteTasks.
   */
  async applyTaskChanges(
    changes: { put: readonly Task[]; deleteIds: readonly number[] },
    expectedRevision: number,
  ): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision,
      changes.deleteIds.length > 0,
      'Apply task changes transaction aborted',
      ({ tasks, beforeTasks }) => {
        const putIds = new Set(changes.put.map((t) => t.id));
        changes.deleteIds.forEach((id) => tasks.delete(id));
        if (changes.deleteIds.length) {
          getRepeatDeletionUpdates(beforeTasks, changes.deleteIds)
            .filter((task) => !putIds.has(task.id))
            .forEach((task) => tasks.put(task));
        }
        changes.put.forEach((task) => tasks.put(task));
      },
    );
    return { taskRevision };
  }

  /**
   * Delete tasks and splice repeat lineage of survivors, atomically.
   * Forces a recovery checkpoint.
   */
  async deleteTasks(ids: readonly number[], expectedRevision: number): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision, true, 'Delete tasks transaction aborted',
      ({ tasks, beforeTasks }) => {
        ids.forEach((id) => tasks.delete(id));
        if (ids.length) {
          getRepeatDeletionUpdates(beforeTasks, ids).forEach((task) => tasks.put(task));
        }
      },
    );
    return { taskRevision };
  }

  /** Clear + put all (replace import, recovery restore, undo). Forces a checkpoint. */
  async replaceAll(tasks: readonly Task[], expectedRevision: number): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision, true, 'Replace tasks transaction aborted',
      ({ tasks: store }) => {
        store.clear();
        tasks.forEach((task) => store.put(task));
      },
    );
    return { taskRevision };
  }

  /**
   * Undo restore: replace all tasks AND saved views in one
   * transaction (writeTaskTransaction already spans both stores).
   * `views: null` leaves stored views untouched. Returns the
   * normalized views actually stored, or null when untouched.
   * Forces a checkpoint, like replaceAll.
   */
  async replaceAllWithViews(
    tasks: readonly Task[],
    views: readonly SavedView[] | null,
    expectedRevision: number,
  ): Promise<WriteReceipt & { views: SavedView[] | null }> {
    const { taskRevision, result } = await this.writeTaskTransaction(
      expectedRevision, true, 'Replace tasks and views transaction aborted',
      ({ tasks: store, config }) => {
        store.clear();
        tasks.forEach((task) => store.put(task));
        if (views === null) return null;
        const committed = normalizeSavedViews(views, this.normalizeOptions);
        config.put({ key: CONFIG_KEYS.savedViews, value: committed });
        return committed;
      },
    );
    return { taskRevision, views: result };
  }

  /**
   * Merge import (§6.2): plan against the stored set inside the transaction
   * (name-conflict actions, id remapping, order append), delete 'replace'
   * conflicts with lineage repair, put the rest. Forces a checkpoint.
   */
  async mergeImport(
    importedTasks: readonly Task[],
    expectedRevision: number,
    options: {
      conflictActions?: ReadonlyMap<number, ImportConflictAction>;
      conflictDefault?: ImportConflictAction;
    } = {},
  ): Promise<WriteReceipt & MergePreparation> {
    const { taskRevision, result } = await this.writeTaskTransaction(
      expectedRevision, true, 'Merge imported tasks transaction aborted',
      ({ tasks, beforeTasks }) => {
        const prepared = prepareImportedTasksForMerge(beforeTasks, importedTasks, {
          ...this.normalizeOptions,
          ...options,
        });
        prepared.idsToDelete.forEach((id) => tasks.delete(id));
        if (prepared.idsToDelete.length) {
          getRepeatDeletionUpdates(beforeTasks, prepared.idsToDelete).forEach((task) => tasks.put(task));
        }
        prepared.tasks.forEach((task) => tasks.put(task));
        return prepared;
      },
    );
    return { taskRevision, ...result };
  }

  /**
   * Rename a project across tasks and saved views in one transaction.
   * Throws TaskConflictError if no task has the old project,
   * ProjectNameConflictError if the new name already exists. Forces a checkpoint.
   */
  async renameProject(
    previousName: string,
    nextName: string,
    expectedRevision: number,
  ): Promise<RenameProjectReceipt> {
    const previous = normalizeProject(previousName);
    const next = normalizeProject(nextName);
    const { taskRevision, result } = await this.writeTaskTransaction(
      expectedRevision, true, 'Rename project transaction aborted',
      ({ tasks, config, beforeTasks, rawSavedViews }) => {
        const affected = beforeTasks.filter((task) => normalizeProject(task.project) === previous);
        if (!affected.length) throw new TaskConflictError('Project changed before rename');
        if (beforeTasks.some((task) => normalizeProject(task.project) === next)) {
          throw new ProjectNameConflictError();
        }
        const names = [...new Set(beforeTasks.map((task) => normalizeProject(task.project)).filter(Boolean))]
          .sort((a, b) => b.length - a.length);
        const viewChanges: { before: SavedView; after: SavedView }[] = [];
        let views: SavedView[] | null = null;
        if (Array.isArray(rawSavedViews)) {
          // Rename against the raw stored views, as legacy does, so legacy
          // string projectFilters become objects only when actually renamed.
          const renamed = (rawSavedViews as SavedView[]).map((view) => {
            const updated = renameProjectReferences(
              view as unknown as Record<string, unknown>, previous, next, names,
            ) as unknown as SavedView;
            if (JSON.stringify(updated) !== JSON.stringify(view)) {
              viewChanges.push({ before: view, after: updated });
            }
            return updated;
          });
          if (viewChanges.length) {
            config.put({ key: CONFIG_KEYS.savedViews, value: renamed });
          }
          views = normalizeSavedViews(renamed, this.normalizeOptions);
        }
        const affectedIds = new Set(affected.map((task) => task.id));
        const afterTasks = beforeTasks.map((task) =>
          affectedIds.has(task.id) ? { ...task, project: next } : task,
        );
        afterTasks
          .filter((task) => affectedIds.has(task.id))
          .forEach((task) => tasks.put(task));
        return { previous, next, beforeTasks, afterTasks, viewChanges, views };
      },
    );
    return { taskRevision, ...result };
  }

  /**
   * Reminder delivery (§3.2 exception): no expectedRevision; records only
   * if the task still exists, is not completed/archived, and its
   * notification key / snoozedUntil / lastReminderAt still match. Bumps
   * the revision only when recorded.
   */
  recordReminderDelivery(
    expected: { id: number; key: string; snoozedUntil: string | null; lastReminderAt: string | null },
    lastReminderAt: string,
    getNotificationKey: (task: Task) => string,
  ): Promise<{ recorded: boolean; taskRevision: number }> {
    if (typeof getNotificationKey !== 'function') {
      return Promise.reject(new TypeError('A notification identity function is required'));
    }
    return this.transaction(
      ['tasks', 'config'], 'readwrite', 'Record reminder delivery transaction aborted',
      async (tx) => {
        const tasks = tx.objectStore('tasks');
        const config = tx.objectStore('config');
        const [revisionRecord, current] = await Promise.all([
          requestResult(config.get(CONFIG_KEYS.taskRevision)),
          requestResult(tasks.get(expected.id)),
        ]);
        const currentRevision = normalizeRevision(revisionRecord?.value);
        const task = current as Task | undefined;
        if (!task || task.completed || task.archived) {
          return { recorded: false, taskRevision: currentRevision };
        }
        if (getNotificationKey(task) !== expected.key) {
          return { recorded: false, taskRevision: currentRevision };
        }
        if ((task.snoozedUntil || null) !== expected.snoozedUntil) {
          return { recorded: false, taskRevision: currentRevision };
        }
        if ((task.lastReminderAt || null) !== expected.lastReminderAt) {
          return { recorded: false, taskRevision: currentRevision };
        }
        tasks.put({
          ...task,
          lastReminderAt,
          snoozedUntil: null,
          reminderRepeatCount: reminderRepeatCountAfterDelivery(
            task,
            Date.parse(lastReminderAt),
          ),
        });
        config.put({ key: CONFIG_KEYS.taskRevision, value: currentRevision + 1 });
        return { recorded: true, taskRevision: currentRevision + 1 };
      },
    );
  }

  // -------------------------------------------------------------------------
  // Config-only writes (no revision check/bump, §3.2)
  // -------------------------------------------------------------------------

  async getConfig<T>(key: string): Promise<T | null> {
    const record = await this.transaction(['config'], 'readonly', 'Read config transaction aborted', (tx) =>
      requestResult(tx.objectStore('config').get(key)),
    );
    return record ? (record.value as T) : null;
  }

  async setConfig(key: string, value: unknown): Promise<void> {
    await this.transaction(['config'], 'readwrite', 'Write config transaction aborted', (tx) =>
      requestResult(tx.objectStore('config').put({ key, value })),
    );
  }

  async deleteConfig(key: string): Promise<void> {
    await this.transaction(['config'], 'readwrite', 'Delete config transaction aborted', (tx) =>
      requestResult(tx.objectStore('config').delete(key)),
    );
  }

  /** Record a successful user backup (§3.5); never moves the date backwards. */
  recordTaskBackup(date: string, taskRevision: number): Promise<{ recorded: boolean }> {
    if (!normalizeStoredDate(date) || !Number.isSafeInteger(taskRevision) || taskRevision < 0) {
      return Promise.resolve({ recorded: false });
    }
    return this.transaction(['config'], 'readwrite', 'Record backup transaction aborted', async (tx) => {
      const config = tx.objectStore('config');
      const previous = await requestResult(config.get(CONFIG_KEYS.lastBackupAt));
      const previousDate = normalizeStoredDate(previous?.value);
      if (previousDate && previousDate > date) return { recorded: false };
      config.put({ key: CONFIG_KEYS.lastBackupAt, value: date });
      config.put({ key: CONFIG_KEYS.lastTaskBackup, value: { date, taskRevision } });
      return { recorded: true };
    });
  }

  async getSavedViews(): Promise<SavedView[]> {
    const raw = await this.getConfig<unknown>(CONFIG_KEYS.savedViews);
    return normalizeSavedViews(raw, this.normalizeOptions);
  }

  /**
   * Saved-views read-modify-write in one config transaction, independent of
   * taskRevision. `change` receives normalized current views; its result is
   * normalized again (cap 12, legacy string projectFilters preserved).
   */
  updateSavedViews(change: (current: SavedView[]) => SavedView[]): Promise<SavedView[]> {
    return this.transaction(['config'], 'readwrite', 'Saved views transaction aborted', async (tx) => {
      const config = tx.objectStore('config');
      const record = await requestResult(config.get(CONFIG_KEYS.savedViews));
      const current = normalizeSavedViews(record?.value, this.normalizeOptions);
      const committed = normalizeSavedViews(change(current), this.normalizeOptions);
      config.put({ key: CONFIG_KEYS.savedViews, value: committed });
      return committed;
    });
  }


  /**
   * Restore one reviewed recovery point atomically. The pre-restore state
   * is checkpointed by writeTaskTransaction (forceCheckpoint), so restore
   * itself is reversible. Stale reviews (revision or history ids moved)
   * abort without writes.
   */
  async restoreRecoveryPoint(
    id: string,
    expectedRevision: number,
    expectedHistoryIds: readonly (string | null)[],
  ): Promise<WriteReceipt & { tasks: Task[] }> {
    const { taskRevision, result } = await this.writeTaskTransaction(
      expectedRevision, true, 'Restore recovery point transaction aborted',
      ({ tasks: store, recoveryHistory }) => {
        const currentIds = recoveryHistory.map((entry) =>
          entry && typeof entry.id === 'string' ? entry.id : null,
        );
        if (JSON.stringify(currentIds) !== JSON.stringify(expectedHistoryIds)) {
          throw new RecoveryHistoryConflictError();
        }
        const point = recoveryHistory.find((entry) => entry.id === id);
        if (!point) throw new RecoveryHistoryConflictError();
        store.clear();
        point.tasks.forEach((task) => store.put(task));
        return point.tasks;
      },
    );
    return { taskRevision, tasks: result };
  }

  /**
   * Clear workspace data atomically: tasks, saved views, recovery history
   * and backup metadata. Language/notification preferences survive.
   * Revision still advances by exactly 1 so other windows notice.
   */
  async clearWorkspace(expectedRevision: number): Promise<WriteReceipt> {
    const { taskRevision } = await this.writeTaskTransaction(
      expectedRevision, false, 'Clear workspace transaction aborted',
      ({ tasks, config }) => {
        tasks.clear();
        config.delete(CONFIG_KEYS.savedViews);
        config.delete(CONFIG_KEYS.recoveryHistory);
        config.delete(CONFIG_KEYS.lastBackupAt);
        config.delete(CONFIG_KEYS.lastTaskBackup);
      },
    );
    return { taskRevision };
  }

  /** Clear recovery history only if it still matches the reviewed id list. */
  async clearReviewedRecoveryHistory(expectedIds: readonly (string | null)[]): Promise<void> {
    const reviewed = JSON.stringify(expectedIds);
    await this.transaction(['config'], 'readwrite', 'Clear recovery history transaction aborted', async (tx) => {
      const config = tx.objectStore('config');
      const record = await requestResult(config.get(CONFIG_KEYS.recoveryHistory));
      const current = validateRecoveryHistory(record?.value, this.recoveryLimit).map(
        (entry) => entry.id,
      );
      if (JSON.stringify(current) !== reviewed) {
        throw new RecoveryHistoryConflictError();
      }
      config.delete(CONFIG_KEYS.recoveryHistory);
    });
  }
}

export function openTaskRepository(options: RepositoryOptions = {}): Promise<TaskRepository> {
  return TaskRepository.open(options);
}
