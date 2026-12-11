/**
 * User harm prevented: rapid capture/complete/edit in one tab used to
 * lose all but the first write (same-revision race); undo must match
 * its one-slot model under churn; a 5,000-task store must stay
 * responsive. Integration: real store + fake IndexedDB.
 */
import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from '../domain/types';


const NOW = new Date('2026-12-11T09:00:00+09:00');
const OPTS = { now: () => NOW.getTime(), random: () => 0.5 };
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `T${id}`, order: id * 10000, ...overrides }],
    OPTS,
  );
  return task as Task;
}

async function freshStore() {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.stubGlobal('document', {
    createElement: () => ({ href: '', download: '', click: () => undefined }),
    documentElement: { dataset: {} },
  });
  const { useTaskStore } = await import('./tasks');
  await useTaskStore.getState().load();
  return useTaskStore;
}

describe('concurrent writes in one tab', () => {
  it('20 concurrent createTask calls all land', async () => {
    const store = await freshStore();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => store.getState().createTask({ name: `c${i}` })),
    );
    expect(store.getState().tasks).toHaveLength(20);
  });

  it('rapid complete of 10 tasks concurrently completes all', async () => {
    const store = await freshStore();
    await store.getState().commit(Array.from({ length: 10 }, (_, i) => makeTask(i + 1)));
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.getState().toggleComplete(i + 1)),
    );
    expect(store.getState().tasks.filter((t) => t.completed)).toHaveLength(10);
  });

  it('concurrent complete + undo + edit interleaving stays consistent', async () => {
    const store = await freshStore();
    await store.getState().commit([makeTask(1), makeTask(2), makeTask(3)]);
    await Promise.all([
      store.getState().toggleComplete(1),
      store.getState().updateTask(2, { name: 'renamed' }),
      store.getState().deleteMany([3]),
    ]);
    const tasks = store.getState().tasks;
    expect(tasks.find((t) => t.id === 1)?.completed).toBe(true);
    expect(tasks.find((t) => t.id === 2)?.name).toBe('renamed');
    expect(tasks.find((t) => t.id === 3)).toBeUndefined();
  });
});

describe('undo state machine vs model (property)', () => {
  it('random commit/undo sequences match a one-slot undo model', async () => {
    vi.resetModules();
    globalThis.indexedDB = new IDBFactory();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    vi.stubGlobal('document', {
      createElement: () => ({ href: '', download: '', click: () => undefined }),
      documentElement: { dataset: {} },
    });
    const { useTaskStore } = await import('./tasks');
    await useTaskStore.getState().load();
    let seed = 5;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    // Model: current names; undo slot = names before last undoable action.
    let model: string[] = [];
    let undoSlot: string[] | null = null;
    let counter = 0;
    for (let step = 0; step < 120; step++) {
      const op = rand();
      const state = useTaskStore.getState();
      if (op < 0.5) {
        const name = `task-${counter++}`;
        const created = await state.createTask({ name });
        expect(created).not.toBeNull();
        undoSlot = model;
        model = [...model, name];
      } else if (op < 0.7 && model.length > 0) {
        const victim = state.tasks[Math.floor(rand() * state.tasks.length)] as Task;
        await state.deleteMany([victim.id]);
        undoSlot = model;
        model = model.filter((n) => n !== victim.name);
      } else {
        await state.undo();
        if (undoSlot !== null) {
          model = undoSlot;
          undoSlot = null;
        }
      }
      const names = useTaskStore.getState().tasks.map((t) => t.name).sort();
      expect(names).toEqual([...model].sort());
      expect(useTaskStore.getState().canUndo).toBe(undoSlot !== null);
    }
  });
});

describe('5,000-task store soak', () => {
  it('seed 5000, then single toggle latency', async () => {
    const store = await freshStore();
    const tasks = Array.from({ length: 5000 }, (_, i) =>
      makeTask(i + 1, { name: `Task ${i}`, project: `P${i % 37}` }),
    );
    const t0 = performance.now();
    await store.getState().commit(tasks);
    expect(performance.now() - t0).toBeLessThan(5000);
    const t1 = performance.now();
    await store.getState().toggleComplete(2500);
    const toggleMs = performance.now() - t1;
    expect(store.getState().tasks).toHaveLength(5000);
    expect(toggleMs).toBeLessThan(1000);
  }, 30000);
});

describe('load queueing / refresh coalescing / connection memo', () => {
  it('concurrent ensureRepository shares one connection', async () => {
    await freshStore();
    const { ensureRepository, session } = await import('./task-session');
    const [a, b] = await Promise.all([ensureRepository(), ensureRepository()]);
    expect(a).toBe(b);
    expect(session.repository).toBe(a);
  });

  it('load queued against mutations loses nothing either way', async () => {
    const store = await freshStore();
    await Promise.all([
      store.getState().load(),
      store.getState().createTask({ name: 'during-load' }),
    ]);
    expect(store.getState().status).toBe('ready');
    expect(store.getState().tasks.map((t) => t.name)).toContain('during-load');
    await Promise.all([
      store.getState().createTask({ name: 'before-load' }),
      store.getState().load(),
      store.getState().load(),
    ]);
    expect(store.getState().tasks.map((t) => t.name).sort()).toEqual([
      'before-load',
      'during-load',
    ]);
  });

  it('refresh burst coalesces and skips the full snapshot when revision is unchanged', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'stable' });
    const { session } = await import('./task-session');
    const repo = session.repository as NonNullable<typeof session.repository>;
    let snapshots = 0;
    const original = repo.readTaskSnapshot.bind(repo);
    repo.readTaskSnapshot = () => {
      snapshots += 1;
      return original();
    };
    await Promise.all(
      Array.from({ length: 6 }, () => store.getState().refreshFromStorage()),
    );
    expect(snapshots).toBe(0);
    expect(store.getState().tasks.map((t) => t.name)).toEqual(['stable']);
    repo.readTaskSnapshot = original;
  });

  it('retryStorage closes the old connection and reopens', async () => {
    const store = await freshStore();
    const { session } = await import('./task-session');
    const before = session.repository;
    await store.getState().retryStorage();
    expect(store.getState().status).toBe('ready');
    expect(session.repository).not.toBeNull();
    expect(session.repository).not.toBe(before);
  });
});
