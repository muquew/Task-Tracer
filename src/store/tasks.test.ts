import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createTaskBackup } from '../data/backup';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from '../domain/types';
import { openTaskRepository } from '../data/repository';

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

describe('id minting (blocker 2)', () => {
  const LEGACY_ID = 1_760_000_000_000_000;

  it('createTask beside a legacy-scale id mints a unique safe integer, not max+1', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(LEGACY_ID)]);
    const created = await useTaskStore.getState().createTask({ name: 'New' });
    expect(created).not.toBeNull();
    expect(Number.isSafeInteger(created?.id)).toBe(true);
    expect(created?.id).not.toBe(LEGACY_ID);
    expect(created?.id).not.toBe(LEGACY_ID + 1);
  });

  it('delete-then-create does not reuse the deleted id', async () => {
    const useTaskStore = await freshStore();
    const first = await useTaskStore.getState().createTask({ name: 'First' });
    expect(first).not.toBeNull();
    await useTaskStore.getState().deleteMany([first?.id as number]);
    expect(useTaskStore.getState().tasks).toHaveLength(0);
    const second = await useTaskStore.getState().createTask({ name: 'Second' });
    expect(second?.id).not.toBe(first?.id);
  });

  it('createTask re-mints colliding subtask ids instead of keeping duplicates', async () => {
    const useTaskStore = await freshStore();
    const created = await useTaskStore.getState().createTask({
      name: 'With subtasks',
      subtasks: [
        { id: LEGACY_ID, text: 'a', completed: false },
        { id: LEGACY_ID, text: 'b', completed: false },
      ],
    });
    const ids = created?.subtasks.map((s) => s.id) ?? [];
    expect(new Set(ids).size).toBe(2);
    expect(ids.every((id) => Number.isSafeInteger(id) && id !== created?.id)).toBe(true);
  });
});

describe('stale editor save refused (blocker 3)', () => {
  it('revision bump between open and save refuses, remote data intact, retry still refused', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { name: 'Original' })]);
    const baselineRevision = useTaskStore.getState().revision;
    // Another tab saves a newer version; this tab refreshes from storage.
    const otherTab = await openTaskRepository();
    const snapshot = await otherTab.readTaskSnapshot();
    await otherTab.updateTask(
      { ...(snapshot.tasks[0] as Task), name: 'Remote newer' },
      snapshot.taskRevision,
    );
    otherTab.close();
    await useTaskStore.getState().refreshFromStorage();
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Remote newer');

    const result = await useTaskStore
      .getState()
      .saveEditorTask(1, { name: 'Local stale edit' }, baselineRevision);
    expect(result).toBe('stale');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Remote newer');
    // Retry without reloading the latest is still refused.
    const retry = await useTaskStore
      .getState()
      .saveEditorTask(1, { name: 'Local stale edit' }, baselineRevision);
    expect(retry).toBe('stale');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Remote newer');
    // Persisted record is the remote version too.
    const verify = await openTaskRepository();
    expect((await verify.readTaskSnapshot()).tasks[0]?.name).toBe('Remote newer');
    verify.close();
  });

  it('after reloading latest (new baseline) the save succeeds', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { name: 'Original' })]);
    const baselineRevision = useTaskStore.getState().revision;
    const otherTab = await openTaskRepository();
    const snapshot = await otherTab.readTaskSnapshot();
    await otherTab.updateTask(
      { ...(snapshot.tasks[0] as Task), name: 'Remote newer' },
      snapshot.taskRevision,
    );
    otherTab.close();
    await useTaskStore.getState().refreshFromStorage();
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'Stale' }, baselineRevision),
    ).toBe('stale');
    // Reload-latest re-baselines the editor at the current revision.
    const reloadedBaseline = useTaskStore.getState().revision;
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'After reload' }, reloadedBaseline),
    ).toBe('ok');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('After reload');
  });

  it('remote delete between open and save is refused, not resurrected', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1)]);
    const baselineRevision = useTaskStore.getState().revision;
    const otherTab = await openTaskRepository();
    const snapshot = await otherTab.readTaskSnapshot();
    await otherTab.deleteTasks([1], snapshot.taskRevision);
    otherTab.close();
    await useTaskStore.getState().refreshFromStorage();
    expect(useTaskStore.getState().tasks).toHaveLength(0);
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'Zombie' }, baselineRevision),
    ).toBe('stale');
    expect(useTaskStore.getState().tasks).toHaveLength(0);
  });

  it('unchanged baseline saves normally', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { name: 'Original' })]);
    const baselineRevision = useTaskStore.getState().revision;
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'Edited' }, baselineRevision),
    ).toBe('ok');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Edited');
  });
});

describe('recurrence chain repair (blocker 4)', () => {
  function chain() {
    const due = { repeatType: 'daily', dueLocalTime: '10:00' };
    // Lineage applied after makeTask: single-task import normalization
    // would sanitize the (then dangling) references to null.
    return [
      {
        ...makeTask(1, {
          ...due, name: 'A', dueLocalDate: '2026-12-11', completed: true,
          completedAt: '2026-12-11T01:00:00.000Z',
        }),
        nextRepeatTaskId: 2,
      },
      {
        ...makeTask(2, { ...due, name: 'B', dueLocalDate: '2026-12-12' }),
        repeatSourceId: 1, repeatCreatedFrom: 1, nextRepeatTaskId: 3,
      },
      {
        ...makeTask(3, { ...due, name: 'C', dueLocalDate: '2026-12-13' }),
        repeatSourceId: 1, repeatCreatedFrom: 2,
      },
    ];
  }

  it('deleting the middle instance repairs lineage in memory and persisted', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit(chain());
    await useTaskStore.getState().deleteMany([2]);
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 3]);
    expect(tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
    expect(tasks.find((t) => t.id === 3)?.repeatCreatedFrom).toBe(1);
    const verify = await openTaskRepository();
    const stored = (await verify.readTaskSnapshot()).tasks;
    expect(stored.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
    expect(stored.find((t) => t.id === 3)?.repeatCreatedFrom).toBe(1);
    verify.close();
  });

  it('re-completing the predecessor after middle deletion creates no duplicate successor', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit(chain());
    await useTaskStore.getState().deleteMany([2]);
    await useTaskStore.getState().toggleComplete(1); // reopen A
    await useTaskStore.getState().toggleComplete(1); // re-complete A
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 3]);
    expect(tasks.find((t) => t.id === 3)?.dueLocalDate).toBe('2026-12-13');
    expect(tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
  });

  it('deleting the terminal future clears the predecessor next link in memory', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit(chain().slice(0, 2));
    await useTaskStore.getState().deleteMany([2]);
    expect(useTaskStore.getState().tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBeNull();
  });

  it('skip with a future instance scheduled is blocked with a warning, zero writes', async () => {
    const useTaskStore = await freshStore();
    const [a, b] = chain();
    await useTaskStore.getState().commit([{ ...(a as Task), completed: false, completedAt: null }, b as Task]);
    const revisionBefore = useTaskStore.getState().revision;
    await useTaskStore.getState().skip(1);
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.find((t) => t.id === 1)?.dueLocalDate).toBe('2026-12-11');
    expect(useTaskStore.getState().revision).toBe(revisionBefore);
    const { useToastStore } = await import('./toast');
    expect(useToastStore.getState().toast?.message).toMatch(/already has a later|已有后续/);
  });
});
