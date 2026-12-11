/**
 * Read-only degradation (audit P4): when writes fail but reads work
 * (quota-locked / private-mode IndexedDB), load() must still surface
 * the stored tasks, refuse mutations instead of diverging memory
 * from storage, and let the emergency backup export the real data.
 * The old probe-first load showed an empty list and exported that.
 */
import { IDBDatabase, IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeImportedTasks } from '../data/normalize';
import { openTaskRepository } from '../data/repository';
import type { Task } from '../domain/types';

let downloads: Blob[] = [];
const realTransaction = IDBDatabase.prototype.transaction;

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `Task ${id}`, order: id * 10000, ...overrides }],
    { now: () => Date.parse('2026-12-11T00:00:00.000Z'), random: () => 0.5 },
  );
  return task as Task;
}

/** Every readwrite transaction throws QuotaExceededError; reads pass. */
function blockWrites() {
  IDBDatabase.prototype.transaction = function (
    this: IDBDatabase,
    ...args: Parameters<IDBDatabase['transaction']>
  ) {
    if (args[1] === 'readwrite') {
      throw new DOMException('quota', 'QuotaExceededError');
    }
    return realTransaction.apply(this, args);
  } as IDBDatabase['transaction'];
}

function unblockWrites() {
  IDBDatabase.prototype.transaction = realTransaction;
}

afterEach(() => {
  unblockWrites();
  vi.unstubAllGlobals();
});

/** Seed a fresh DB through the repository, then import a fresh store. */
async function seededStore(tasks: Task[]) {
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
  const repo = await openTaskRepository();
  await repo.replaceAll(tasks, 0);
  repo.close();
  const { useTaskStore } = await import('./tasks');
  return useTaskStore;
}

describe('read-only degradation', () => {
  it('write-blocked load shows stored tasks as readonly, emergency backup exports them', async () => {
    const store = await seededStore([makeTask(1), makeTask(2, { project: 'Home' })]);
    blockWrites();
    await store.getState().load();
    expect(store.getState().status).toBe('readonly');
    expect(store.getState().quotaWarning).toBe(true);
    expect(store.getState().tasks.map((t) => t.id).sort()).toEqual([1, 2]);

    store.getState().exportEmergencyBackup();
    expect(downloads).toHaveLength(1);
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as { tasks: Task[] };
    expect(payload.tasks.map((t) => t.id).sort()).toEqual([1, 2]);
  });

  it('mutations are refused while readonly and memory does not diverge', async () => {
    const store = await seededStore([makeTask(1)]);
    blockWrites();
    await store.getState().load();
    expect(store.getState().status).toBe('readonly');

    expect(await store.getState().commit([makeTask(1), makeTask(2)])).toBe(false);
    expect(await store.getState().createTask({ name: 'Nope' })).toBeNull();
    await store.getState().deleteMany([1]);
    expect(store.getState().tasks.map((t) => t.id)).toEqual([1]);
    expect(store.getState().status).toBe('readonly');
  });

  it('retryStorage recovers to ready once writes work again', async () => {
    const store = await seededStore([makeTask(1)]);
    blockWrites();
    await store.getState().load();
    expect(store.getState().status).toBe('readonly');

    unblockWrites();
    await store.getState().retryStorage();
    expect(store.getState().status).toBe('ready');
    const created = await store.getState().createTask({ name: 'Back' });
    expect(created).not.toBeNull();
    expect(store.getState().tasks).toHaveLength(2);
  });

  it('normalize write-back failure still shows the normalized tasks', async () => {
    // Raw record needing load-normalization (due fields inconsistent).
    const raw = {
      ...makeTask(7),
      dueDate: null,
      dueAt: null,
      dueLocalDate: '2026-12-20',
      dueLocalTime: '10:00',
      dueTimeZone: 'Asia/Tokyo',
    } as Task;
    const store = await seededStore([raw]);
    blockWrites();
    await store.getState().load();
    expect(store.getState().status).toBe('readonly');
    const [task] = store.getState().tasks;
    expect(task?.id).toBe(7);
    expect(task?.dueLocalDate).toBe('2026-12-20');
    expect(task?.dueAt).not.toBeNull();
  });

  it('readonly tab still refreshes from another tab\u2019s writes', async () => {
    const store = await seededStore([makeTask(1)]);
    blockWrites();
    await store.getState().load();
    expect(store.getState().status).toBe('readonly');

    unblockWrites();
    const other = await openTaskRepository();
    const snapshot = await other.readTaskSnapshot();
    await other.replaceAll([makeTask(1), makeTask(3)], snapshot.taskRevision);
    other.close();

    blockWrites();
    await store.getState().refreshFromStorage();
    expect(store.getState().tasks.map((t) => t.id).sort()).toEqual([1, 3]);
    expect(store.getState().status).toBe('readonly');
  });

  it('readonly refresh does not apply rollover in memory only', async () => {
    const store = await seededStore([makeTask(1)]);
    blockWrites();
    await store.getState().load();
    expect(store.getState().status).toBe('readonly');

    // Another tab writes a task planned for yesterday (stale plan).
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const pad = (n: number) => String(n).padStart(2, '0');
    const yesterdayKey =
      `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
    unblockWrites();
    const other = await openTaskRepository();
    const snapshot = await other.readTaskSnapshot();
    await other.replaceAll(
      [makeTask(1), makeTask(3, { focusDate: yesterdayKey })],
      snapshot.taskRevision,
    );
    other.close();

    blockWrites();
    await store.getState().refreshFromStorage();
    // The rollover write-back cannot land, so memory must match
    // storage: the stale plan is still there, no returned-note.
    const task = store.getState().tasks.find((t) => t.id === 3);
    expect(task?.focusDate).toBe(yesterdayKey);
    expect(store.getState().returnedNoteCount).toBe(0);
    expect(store.getState().status).toBe('readonly');
  });
});
