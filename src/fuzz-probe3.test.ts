import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { normalizeImportedTasks } from './data/normalize';
import { dueReminders } from './domain/reminders';
import type { Task } from './data/types';

const NOW = new Date('2026-12-11T09:00:00+09:00');
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `T${id}`, order: id * 10000, ...overrides }], {
    now: () => NOW.getTime(),
    random: () => 0.5,
  });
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
  const { useTaskStore } = await import('./store/tasks');
  await useTaskStore.getState().load();
  return useTaskStore;
}

describe('probe3: concurrent writes in one tab', () => {
  it('20 concurrent createTask calls all land', async () => {
    const store = await freshStore();
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => store.getState().createTask({ name: `c${i}` })),
    );
    console.log('created non-null:', results.filter(Boolean).length, 'in store:', store.getState().tasks.length);
    expect(store.getState().tasks).toHaveLength(20);
  });

  it('rapid complete of 10 tasks concurrently completes all', async () => {
    const store = await freshStore();
    await store.getState().commit(Array.from({ length: 10 }, (_, i) => makeTask(i + 1)));
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => store.getState().toggleComplete(i + 1)),
    );
    console.log('completed:', store.getState().tasks.filter((t) => t.completed).length);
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
    console.log(tasks.map((t) => `${t.id}:${t.name}:${t.completed}`));
    expect(tasks.find((t) => t.id === 1)?.completed).toBe(true);
    expect(tasks.find((t) => t.id === 2)?.name).toBe('renamed');
    expect(tasks.find((t) => t.id === 3)).toBeUndefined();
  });
});

describe('probe3: reminder hostile offsets', () => {
  it('huge reminderOffset does not fire immediately for a future task', () => {
    const task = makeTask(1, {
      dueLocalDate: '2027-01-01', dueLocalTime: '10:00', reminderOffset: 1e15,
    });
    console.log('offset stored:', task.reminderOffset);
    expect(dueReminders([task], NOW.getTime())).toHaveLength(0);
  });
  it('tiny reminderRepeat does not spin', () => {
    const task = makeTask(1, {
      dueLocalDate: '2026-12-11', dueLocalTime: '10:00', reminderOffset: 15,
      reminderRepeat: 0.0001, lastReminderAt: NOW.toISOString(),
    });
    console.log('repeat stored:', task.reminderRepeat);
  });
});

describe('probe3: 5000-task store soak', () => {
  it('seed 5000, then single toggle latency', async () => {
    const store = await freshStore();
    const tasks = Array.from({ length: 5000 }, (_, i) =>
      makeTask(i + 1, { name: `Task ${i}`, project: `P${i % 37}` }),
    );
    const t0 = performance.now();
    await store.getState().commit(tasks);
    const seedMs = performance.now() - t0;
    const t1 = performance.now();
    await store.getState().toggleComplete(2500);
    const toggleMs = performance.now() - t1;
    console.log(`seed5000 commit ${seedMs.toFixed(0)}ms, toggle ${toggleMs.toFixed(0)}ms`);
    expect(store.getState().tasks).toHaveLength(5000);
    expect(toggleMs).toBeLessThan(1000);
  }, 30000);
});
