import type { Task } from '../domain/types';
import { stringsFor, useLanguageStore } from '../i18n/ui';

/**
 * Browser-side IO helpers for the task store: file download, backup
 * file notes, session preferences, and the task-set diff used by
 * commit(). No store state lives here.
 */

export function downloadText(fileName: string, text: string, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function backupNotes(
  mode: 'backup' | 'emergency-backup' | 'pre-import-backup',
): string[] {
  const s = stringsFor(useLanguageStore.getState().language);
  const notes = [s.backupNoteMain, s.backupNoteImporter];
  if (mode === 'emergency-backup') {
    notes.push(s.backupNoteEmergency);
  }
  return notes;
}

// Session preferences live in localStorage via the shared wrapper;
// re-exported here so store modules keep one IO import surface.
export { readLocal, writeLocal } from '../local-storage';

export function diffTasks(before: readonly Task[], after: readonly Task[]) {
  const beforeById = new Map(before.map((t) => [t.id, t]));
  const afterIds = new Set(after.map((t) => t.id));
  const put = after.filter((t) => {
    const prev = beforeById.get(t.id);
    // Reference fast path: untouched tasks keep object identity
    // through every store action, so only edited tasks pay the
    // JSON comparison.
    return !prev || (prev !== t && JSON.stringify(prev) !== JSON.stringify(t));
  });
  const deleteIds = before.filter((t) => !afterIds.has(t.id)).map((t) => t.id);
  return { put, deleteIds };
}

/** All task + subtask ids currently in use (id minting must avoid both). */
export function usedTaskIds(tasks: readonly Task[]): Set<number> {
  const used = new Set<number>();
  for (const task of tasks) {
    used.add(task.id);
    for (const subtask of task.subtasks) used.add(subtask.id);
  }
  return used;
}
