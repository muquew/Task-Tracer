import type { SavedView, Task } from '../data/types';
import { openTaskRepository, type TaskRepository } from '../data/repository';
import { stringsFor, useLanguageStore } from '../i18n/ui';

export interface UndoEntry {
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
  observedRevision: number;
  undoEntry: UndoEntry | null;
  /** Set by tasks.ts: another tab upgraded the DB; mark unavailable. */
  onVersionChange: (() => void) | null;
} = {
  repository: null,
  observedRevision: 0,
  undoEntry: null,
  onVersionChange: null,
};

export async function ensureRepository(): Promise<TaskRepository> {
  if (!session.repository) {
    session.repository = await openTaskRepository({
      onVersionChange: () => {
        session.repository = null;
        session.onVersionChange?.();
      },
    });
  }
  return session.repository;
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

export function enqueueWrite<T>(action: () => Promise<T>): Promise<T> {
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
