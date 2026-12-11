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
