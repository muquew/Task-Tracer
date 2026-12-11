/**
 * User harm prevented: a write with duplicate ids or a bogus revision
 * must never partially apply or move the revision — the database is
 * the only copy of the user's tasks.
 */
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { TaskRepository } from './repository';
import { normalizeImportedTasks } from './normalize';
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

async function freshRepo() {
  globalThis.indexedDB = new IDBFactory();
  return TaskRepository.open();
}

describe('repository hostile writes', () => {
  it('replaceTasks with duplicate ids keeps a consistent count', async () => {
    const repo = await freshRepo();
    const dup = [makeTask(1), makeTask(1, { name: 'second' }), makeTask(2)];
    await repo.replaceAll(dup, 0);
    const snap = await repo.readTaskSnapshot();
    expect(new Set(snap.tasks.map((t) => t.id)).size).toBe(snap.tasks.length);
  });

  it('applyTaskChanges duplicate upserts + delete same id', async () => {
    const repo = await freshRepo();
    await repo.replaceAll([makeTask(1), makeTask(2)], 0);
    await repo.applyTaskChanges(
      { put: [makeTask(1, { name: 'a' }), makeTask(1, { name: 'b' })], deleteIds: [1] },
      1,
    );
    const snap = await repo.readTaskSnapshot();
    // Put wins over delete in one diff; ids stay unique either way.
    expect(snap.tasks.map((task) => `${task.id}:${task.name}`)).toEqual(['1:b', '2:T2']);
  });

  it('NaN / negative / fractional expectedRevision never writes', async () => {
    const repo = await freshRepo();
    await repo.replaceAll([makeTask(1)], 0);
    for (const rev of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
      await expect(repo.replaceAll([makeTask(9)], rev)).rejects.toThrow();
    }
    const snap = await repo.readTaskSnapshot();
    expect(snap.tasks.map((t) => t.id)).toEqual([1]);
    expect(snap.taskRevision).toBe(1);
  });
});
