import type { SavedView, Task } from '../domain/types';
import { openTaskRepository, type TaskRepository } from '../data/repository';
import { stringsFor, useLanguageStore } from '../i18n/ui';
import { localizedNormalizeOptions } from './task-io';

interface UndoEntry {
  beforeTasks: Task[];
  beforeViews: SavedView[] | null;
  /** Revision right after the action; undo refuses if data moved on. */
  afterRevision: number;
}

/**
 * Mutable session state shared by the core task actions (tasks.ts)
 * and the transfer actions (task-transfer.ts): the open repository,
 * the last revision this tab observed, and the single undo slot.
 * One object, mutated in place, so both modules always agree.
 */
export const session: {
  repository: TaskRepository | null;
  repositoryPromise: Promise<TaskRepository> | null;
  /** Bumped on close/reopen; stale connection handlers check it. */
  repositoryGeneration: number;
  observedRevision: number;
  undoEntry: UndoEntry | null;
  /** Set by tasks.ts: another tab upgraded the DB; mark unavailable. */
  onVersionChange: (() => void) | null;
  /**
   * Unqueued load implementation, registered by task-lifecycle.
   * Actions already inside the write queue must reload through this,
   * never the public queued load (which would deadlock on itself).
   */
  loadImpl: (() => Promise<void>) | null;
} = {
  repository: null,
  repositoryPromise: null,
  repositoryGeneration: 0,
  observedRevision: 0,
  undoEntry: null,
  onVersionChange: null,
  loadImpl: null,
};

/**
 * Open (once) and memoize the repository connection. Concurrent
 * callers share one in-flight open instead of racing several
 * connections; a failed open clears the memo so retry can reopen.
 * The generation guard keeps a superseded connection's
 * version-change handler from nulling its replacement.
 */
export function ensureRepository(): Promise<TaskRepository> {
  if (session.repository) return Promise.resolve(session.repository);
  if (session.repositoryPromise) return session.repositoryPromise;
  const generation = ++session.repositoryGeneration;
  const promise = openTaskRepository({
    normalizeOptions: localizedNormalizeOptions(),
    onVersionChange: () => {
      if (generation !== session.repositoryGeneration) return;
      session.repository = null;
      session.repositoryPromise = null;
      session.repositoryGeneration += 1;
      session.onVersionChange?.();
    },
  }).then(
    (repository) => {
      if (generation !== session.repositoryGeneration) {
        // Closed/superseded while opening: do not leak the connection.
        repository.close();
        throw new Error('Repository connection superseded');
      }
      session.repository = repository;
      if (session.repositoryPromise === promise) session.repositoryPromise = null;
      return repository;
    },
    (error: unknown) => {
      if (session.repositoryPromise === promise) session.repositoryPromise = null;
      throw error;
    },
  );
  session.repositoryPromise = promise;
  return promise;
}

/** Close the current connection (retry path) and invalidate handlers. */
export function closeRepository(): void {
  session.repositoryGeneration += 1;
  session.repository?.close();
  session.repository = null;
  session.repositoryPromise = null;
}

/** Strings in the current UI language, for toasts outside React. */
export function currentStrings() {
  return stringsFor(useLanguageStore.getState().language);
}

/**
 * Serializes every mutating store action in this tab. Actions compute
 * their next state from get() and write revision-checked; two actions
 * overlapping in flight (rapid capture, bulk complete, reminder
 * delivery racing an edit) would otherwise both base on the same
 * revision — the second write conflicts, reloads, and its change is
 * silently lost. Queued actions observe the previous action's result,
 * giving sequential consistency within the tab; cross-tab writes
 * still conflict-and-reload as before.
 *
 * Internal sibling calls must use the unwrapped implementations
 * (commitImpl etc. in task-core.ts), never the queued store actions, or
 * the queue would deadlock waiting on itself.
 */
let writeChain: Promise<unknown> = Promise.resolve();

function enqueueWrite<T>(action: () => Promise<T>): Promise<T> {
  const result = writeChain.then(action, action);
  writeChain = result.catch(() => undefined);
  return result;
}

/** Wrap an async store action so it runs through the write queue. */
export function queuedWrite<A extends unknown[], R>(
  action: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return (...args: A) => enqueueWrite(() => action(...args));
}
