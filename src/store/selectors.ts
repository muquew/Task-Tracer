import type { Task } from '../domain/types';
import { backupFreshness } from '../domain/settings';
import { dates } from '../domain/dates';

/**
 * Pure read-side helpers over task snapshots. Kept out of tasks.ts so
 * views/components can derive display state without importing the
 * store (and its repository) — the dependency arrow points one way.
 */

/**
 * Project color from the muted palette in tokens.css: the user's
 * chosen palette index when given, else a deterministic hash of
 * the name (stable across devices for unchosen projects).
 */
export function projectColor(name: string, chosenIndex?: number): string {
  if (chosenIndex !== undefined) return `var(--proj-${chosenIndex})`;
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
  lastBackupAt: number | null;
}) {
  return backupFreshness({
    taskCount: state.tasks.length,
    lastBackupAt: state.lastBackupAt ? new Date(state.lastBackupAt).toISOString() : null,
    now: Date.now(),
  });
}
