/**
 * User harm prevented: import/merge/undo and saved-view writes are the
 * highest-blast-radius actions in the app — a stale preview applying
 * over newer data, or a view save silently dropping views, destroys
 * user work. Integration: real store + fake IndexedDB.
 */
import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createTaskBackup } from '../data/backup';
import { normalizeImportedTasks } from '../data/normalize';
import { dueReminders } from '../domain/reminders';
import type { Task } from '../data/types';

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
  const { useTaskStore } = await import('./tasks');
  await useTaskStore.getState().load();
  return useTaskStore;
}

function backupText(tasks: Task[]): string {
  return JSON.stringify(createTaskBackup(tasks));
}

describe('import apply', () => {
  it('merge keeps existing tasks and appends imported ones; undo restores', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'existing' });
    const preview = store.getState().prepareImport('b.json', backupText([makeTask(500)]));
    const result = await store.getState().applyImport(preview, 'merge', 'keep');
    expect(result).toBe('ok');
    expect(store.getState().tasks.map((t) => t.name).sort()).toEqual(['T500', 'existing']);
    await store.getState().undo();
    expect(store.getState().tasks.map((t) => t.name)).toEqual(['existing']);
  });

  it('replace swaps the whole set', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'existing' });
    const preview = store.getState().prepareImport('b.json', backupText([makeTask(500)]));
    expect(await store.getState().applyImport(preview, 'replace', 'keep')).toBe('ok');
    expect(store.getState().tasks.map((t) => t.name)).toEqual(['T500']);
  });

  it('a preview reviewed before another write is stale and writes nothing', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'existing' });
    const preview = store.getState().prepareImport('b.json', backupText([makeTask(500)]));
    await store.getState().createTask({ name: 'meanwhile' });
    expect(await store.getState().applyImport(preview, 'merge', 'keep')).toBe('stale');
    expect(store.getState().tasks.map((t) => t.name).sort()).toEqual(['existing', 'meanwhile']);
  });
});

describe('saved views', () => {
  it('save/rename/reorder/delete round-trip through the repository', async () => {
    const store = await freshStore();
    const input = {
      name: 'Focus',
      searchQuery: 'focus',
      filter: 'active' as const,
      projectFilter: { kind: 'all' } as const,
      sort: 'smart' as const,
      viewMode: 'list' as const,
    };
    expect(await store.getState().saveView(input)).toBe('ok');
    expect(await store.getState().saveView({ ...input, name: 'Later', searchQuery: 'later' })).toBe('ok');
    // Newest view first.
    expect(store.getState().savedViews.map((v) => v.name)).toEqual(['Later', 'Focus']);
    const focus = store.getState().savedViews.find((v) => v.name === 'Focus');
    const later = store.getState().savedViews.find((v) => v.name === 'Later');
    await store.getState().renameView(focus?.id as string, 'Focus renamed');
    await store.getState().reorderView(focus?.id as string, -1);
    expect(store.getState().savedViews.map((v) => v.name)).toEqual(['Focus renamed', 'Later']);
    await store.getState().deleteView(later?.id as string);
    expect(store.getState().savedViews.map((v) => v.name)).toEqual(['Focus renamed']);
  });
});

describe('bulk housekeeping', () => {
  it('archiveCompleted archives only completed; clearCompleted deletes them', async () => {
    const store = await freshStore();
    await store.getState().commit([
      makeTask(1, { completed: true }),
      makeTask(2),
      makeTask(3, { completed: true, archived: true }),
    ]);
    await store.getState().archiveCompleted();
    expect(store.getState().tasks.find((t) => t.id === 1)?.archived).toBe(true);
    expect(store.getState().tasks.find((t) => t.id === 2)?.archived).toBe(false);
    // clearCompleted only removes completed tasks still in the active
    // list; archived history is kept.
    const store2 = await freshStore();
    await store2.getState().commit([
      makeTask(1, { completed: true }),
      makeTask(2),
      makeTask(3, { completed: true, archived: true }),
    ]);
    await store2.getState().clearCompleted();
    expect(store2.getState().tasks.map((t) => t.id)).toEqual([2, 3]);
  });

  it('renameProject moves tasks and refuses an existing target', async () => {
    const store = await freshStore();
    await store.getState().commit([
      makeTask(1, { project: 'Old' }),
      makeTask(2, { project: 'Taken' }),
    ]);
    expect(await store.getState().renameProject('Old', 'Taken')).toBe('exists');
    expect(await store.getState().renameProject('Old', 'New')).toBe('ok');
    expect(store.getState().tasks.find((t) => t.id === 1)?.project).toBe('New');
  });
});

describe('reminder delivery', () => {
  it('delivers once; the same candidate never delivers twice', async () => {
    const store = await freshStore();
    const due = makeTask(1, {
      dueLocalDate: '2026-12-11',
      dueLocalTime: '09:10',
      dueTimeZone: 'Asia/Tokyo',
      reminderOffset: 15,
    });
    await store.getState().commit([due]);
    const [candidate] = dueReminders(store.getState().tasks, NOW.getTime());
    expect(candidate).toBeDefined();
    expect(await store.getState().deliverReminder(candidate as never)).toBe(true);
    expect(await store.getState().deliverReminder(candidate as never)).toBe(false);
  });
});
