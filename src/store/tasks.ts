import { create } from 'zustand';
import type { SavedView, Task } from '../data/types';

export type LoadStatus = 'loading' | 'ready' | 'unavailable';

interface TaskState {
  status: LoadStatus;
  tasks: Task[];
  savedViews: SavedView[];
  /** Epoch ms of last successful backup export, if known. */
  lastBackupAt: number | null;
  load: () => Promise<void>;
  toggleComplete: (id: number) => Promise<void>;
  /** Dev-only: import the 5.3.0 rich fixture so the shell shows real data. */
  seedDevFixture: () => Promise<void>;
}

/**
 * Store shell for M0; repository wiring replaces the stub actions in M1
 * without changing this interface.
 */
export const useTaskStore = create<TaskState>(() => ({
  status: 'loading',
  tasks: [],
  savedViews: [],
  lastBackupAt: null,
  load: async () => {},
  toggleComplete: async () => {},
  seedDevFixture: async () => {},
}));

/** Deterministic project color from the muted palette in tokens.css. */
export function projectColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return `var(--proj-${h % 8})`;
}

export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export interface ProjectSummary {
  name: string;
  activeCount: number;
}

export function summarizeProjects(tasks: Task[]): ProjectSummary[] {
  const counts = new Map<string, number>();
  for (const t of tasks) {
    if (t.archived || t.completed || !t.project) continue;
    counts.set(t.project, (counts.get(t.project) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, activeCount]) => ({ name, activeCount }))
    .sort((a, b) => b.activeCount - a.activeCount || a.name.localeCompare(b.name));
}

export function isActive(t: Task): boolean {
  return !t.completed && !t.archived;
}

export function isOverdue(t: Task, now: Date): boolean {
  return isActive(t) && t.dueAt !== null && new Date(t.dueAt).getTime() < now.getTime();
}
