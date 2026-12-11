import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createTaskBackup } from '../data/backup';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from '../data/types';

let downloads: Blob[] = [];

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `Task ${id}`, order: id * 10000, ...overrides }],
    { now: () => Date.parse('2026-12-11T00:00:00.000Z'), random: () => 0.5 },
  );
  return task as Task;
}

/** Fresh store module + fresh IndexedDB + download capture, loaded & ready. */
async function freshStore() {
  vi.resetModules();
  downloads = [];
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  vi.stubGlobal('document', {
    createElement: () => ({ href: '', download: '', click: () => undefined }),
    documentElement: { dataset: {} },
  });
  URL.createObjectURL = (blob: Blob) => {
    downloads.push(blob);
    return 'blob:test';
  };
  URL.revokeObjectURL = () => undefined;
  const { useTaskStore } = await import('./tasks');
  await useTaskStore.getState().load();
  expect(useTaskStore.getState().status).toBe('ready');
  return useTaskStore;
}

async function seedMultiProject(useTaskStore: Awaited<ReturnType<typeof freshStore>>) {
  await useTaskStore.getState().commit([
    makeTask(1, { project: 'Work' }),
    makeTask(2, { project: 'Home' }),
    makeTask(3, { project: '' }),
  ]);
}

describe('project rename keeps the full in-memory task set (blocker 1)', () => {
  it('rename with tasks in multiple projects leaves every task in the store', async () => {
    const useTaskStore = await freshStore();
    await seedMultiProject(useTaskStore);
    expect(await useTaskStore.getState().renameProject('Work', 'Deep Work')).toBe('ok');
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 2, 3]);
    expect(tasks.find((t) => t.id === 1)?.project).toBe('Deep Work');
    expect(tasks.find((t) => t.id === 2)?.project).toBe('Home');
    expect(tasks.find((t) => t.id === 3)?.project).toBe('');
  });

  it('import + undo after rename loses no task', async () => {
    const useTaskStore = await freshStore();
    await seedMultiProject(useTaskStore);
    await useTaskStore.getState().renameProject('Work', 'Deep Work');
    const preview = useTaskStore
      .getState()
      .prepareImport('in.json', JSON.stringify(createTaskBackup([makeTask(9)], 'backup')));
    expect(await useTaskStore.getState().applyImport(preview, 'replace', 'keep')).toBe('ok');
    expect(useTaskStore.getState().tasks.map((t) => t.id)).toEqual([9]);
    await useTaskStore.getState().undo();
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 2, 3]);
    expect(tasks.find((t) => t.id === 1)?.project).toBe('Deep Work');
    expect(tasks.find((t) => t.id === 2)?.project).toBe('Home');
  });

  it('emergency backup after rename contains all tasks', async () => {
    const useTaskStore = await freshStore();
    await seedMultiProject(useTaskStore);
    await useTaskStore.getState().renameProject('Work', 'Deep Work');
    useTaskStore.getState().exportEmergencyBackup();
    expect(downloads).toHaveLength(1);
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as { tasks: Task[] };
    expect(payload.tasks.map((t) => t.id).sort()).toEqual([1, 2, 3]);
  });
});
