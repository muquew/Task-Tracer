import { create } from 'zustand';
import type { SavedView, Task } from '../data/types';
import { openTaskRepository, type TaskRepository } from '../data/repository';
import { normalizeLoadedTasks } from '../data/normalize';
import { parseTaskBackup, parseSavedViewsBackup } from '../data/backup';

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

let repository: TaskRepository | null = null;
let observedRevision = 0;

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

export const useTaskStore = create<TaskState>((set, get) => ({
  status: 'loading',
  tasks: [],
  savedViews: [],
  lastBackupAt: null,

  load: async () => {
    try {
      const repo = await ensureRepository();
      const snapshot = await repo.readTaskSnapshot();
      observedRevision = snapshot.taskRevision;
      const { tasks, changed } = normalizeLoadedTasks(snapshot.tasks);
      if (changed) {
        const receipt = await repo.updateTasks(tasks, observedRevision);
        observedRevision = receipt.taskRevision;
      }
      const [savedViews, backupStatus] = await Promise.all([
        repo.getSavedViews(),
        repo.getTaskBackupStatus(),
      ]);
      set({
        status: 'ready',
        tasks,
        savedViews,
        lastBackupAt: backupStatus.lastBackupAt
          ? new Date(backupStatus.lastBackupAt).getTime()
          : null,
      });
    } catch {
      set({ status: 'unavailable' });
    }
  },

  toggleComplete: async (id) => {
    const task = get().tasks.find((t) => t.id === id);
    if (!task) return;
    const updated: Task = {
      ...task,
      completed: !task.completed,
      completedAt: task.completed ? null : new Date().toISOString(),
    };
    // Optimistic; roll back by reloading on conflict.
    set({ tasks: get().tasks.map((t) => (t.id === id ? updated : t)) });
    try {
      const repo = await ensureRepository();
      const receipt = await repo.updateTask(updated, observedRevision);
      observedRevision = receipt.taskRevision;
    } catch {
      await get().load();
    }
  },

  seedDevFixture: async () => {
    if (!import.meta.env.DEV) return;
    // Fetched (not imported) so fixture JSON never enters the prod bundle;
    // Vite dev server serves /src files directly.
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
    await get().load();
  },
}));

/** Deterministic project color from the muted palette in tokens.css. */
export function projectColor(name: string): string {
  // FNV-1a with final mix — plain polynomial hash collides on short CJK names.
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
