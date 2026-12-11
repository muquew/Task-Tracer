import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { normalizeImportedTasks } from './normalize';
import {
  openTaskRepository,
  ProjectNameConflictError,
  RecoveryHistoryConflictError,
  TaskConflictError,
  type TaskRepository,
} from './repository';
import type { Task } from '../domain/types';

let clock = Date.parse('2026-12-11T00:00:00.000Z');
let checkpointSeq = 0;

async function openRepo(): Promise<TaskRepository> {
  return openTaskRepository({
    indexedDB: new IDBFactory(),
    now: () => clock,
    createId: () => `checkpoint-${++checkpointSeq}`,
  });
}

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `Task ${id}`, order: id * 10000, ...overrides }], {
    now: () => clock,
    random: () => 0.5,
  });
  return task as Task;
}

beforeEach(() => {
  clock = Date.parse('2026-12-11T00:00:00.000Z');
  checkpointSeq = 0;
});

describe('open / schema (§1)', () => {
  it('creates TaskTrackerDB v2 with tasks+dueDate index and config', async () => {
    const repo = await openRepo();
    expect(repo.db.name).toBe('TaskTrackerDB');
    expect(repo.db.version).toBe(2);
    expect([...repo.db.objectStoreNames].sort()).toEqual(['config', 'tasks']);
    const tx = repo.db.transaction('tasks', 'readonly');
    const store = tx.objectStore('tasks');
    expect(store.keyPath).toBe('id');
    expect([...store.indexNames]).toEqual(['dueDate']);
    expect(store.index('dueDate').keyPath).toBe('dueDate');
    repo.close();
  });

  it('fresh DB snapshot is empty with revision 0', async () => {
    const repo = await openRepo();
    expect(await repo.readTaskSnapshot()).toEqual({ tasks: [], taskRevision: 0 });
    repo.close();
  });
});

describe('CRUD + revision (§3.2)', () => {
  it('add/update/delete bump revision by 1 each and persist', async () => {
    const repo = await openRepo();
    expect(await repo.addTask(makeTask(1), 0)).toEqual({ taskRevision: 1 });
    expect(await repo.addTask(makeTask(2), 1)).toEqual({ taskRevision: 2 });
    expect(await repo.updateTask({ ...makeTask(1), name: 'Renamed' }, 2)).toEqual({ taskRevision: 3 });
    const snapshot = await repo.readTaskSnapshot();
    expect(snapshot.taskRevision).toBe(3);
    expect(snapshot.tasks.map((t) => t.name).sort()).toEqual(['Renamed', 'Task 2']);
    expect(await repo.deleteTasks([1], 3)).toEqual({ taskRevision: 4 });
    expect((await repo.readTaskSnapshot()).tasks.map((t) => t.id)).toEqual([2]);
    repo.close();
  });

  it('stale expectedRevision → TaskConflictError, nothing written', async () => {
    const repo = await openRepo();
    await repo.addTask(makeTask(1), 0);
    await expect(repo.addTask(makeTask(2), 0)).rejects.toBeInstanceOf(TaskConflictError);
    await expect(repo.replaceAll([], 0)).rejects.toMatchObject({ name: 'TaskConflictError' });
    const snapshot = await repo.readTaskSnapshot();
    expect(snapshot.taskRevision).toBe(1);
    expect(snapshot.tasks.map((t) => t.id)).toEqual([1]);
    // No checkpoint from the aborted writes: only the first add's checkpoint.
    expect(await repo.getRecoveryHistory()).toHaveLength(1);
    repo.close();
  });

  it('duplicate id on add aborts and keeps revision', async () => {
    const repo = await openRepo();
    await repo.addTask(makeTask(1), 0);
    await expect(repo.addTask(makeTask(1), 1)).rejects.toMatchObject({ name: 'ConstraintError' });
    expect((await repo.readTaskSnapshot()).taskRevision).toBe(1);
    repo.close();
  });

  it('unknown fields round-trip through storage untouched', async () => {
    const repo = await openRepo();
    const task = { ...makeTask(1), futureField: { x: [1] } } as Task;
    await repo.addTask(task, 0);
    const [stored] = (await repo.readTaskSnapshot()).tasks;
    expect(stored?.futureField).toEqual({ x: [1] });
    repo.close();
  });

  it('replaceAll swaps the whole set atomically', async () => {
    const repo = await openRepo();
    await repo.updateTasks([makeTask(1), makeTask(2)], 0);
    await repo.replaceAll([makeTask(3)], 1);
    expect((await repo.readTaskSnapshot()).tasks.map((t) => t.id)).toEqual([3]);
    repo.close();
  });

  it('deleteTasks splices repeat lineage of survivors', async () => {
    const repo = await openRepo();
    await repo.updateTasks(
      [
        { ...makeTask(1), nextRepeatTaskId: 2 },
        { ...makeTask(2), repeatCreatedFrom: 1, nextRepeatTaskId: 3 },
        { ...makeTask(3), repeatCreatedFrom: 2 },
      ],
      0,
    );
    await repo.deleteTasks([2], 1);
    const tasks = (await repo.readTaskSnapshot()).tasks;
    expect(tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
    expect(tasks.find((t) => t.id === 3)?.repeatCreatedFrom).toBe(1);
    repo.close();
  });
});

describe('recovery checkpoints (§3.3)', () => {
  it('first write checkpoints the pre-write set; ordinary writes wait 5 minutes', async () => {
    const repo = await openRepo();
    await repo.addTask(makeTask(1), 0);
    let history = await repo.getRecoveryHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.tasks).toEqual([]); // pre-write set

    clock += 60_000;
    await repo.addTask(makeTask(2), 1);
    expect(await repo.getRecoveryHistory()).toHaveLength(1);

    clock += 300_000;
    await repo.addTask(makeTask(3), 2);
    history = await repo.getRecoveryHistory();
    expect(history).toHaveLength(2);
    expect(history[0]?.tasks.map((t) => t.id).sort()).toEqual([1, 2]);
    repo.close();
  });

  it('forced checkpoint on delete/replace regardless of interval; cap 10, newest first', async () => {
    const repo = await openRepo();
    let revision = 0;
    for (let i = 1; i <= 12; i++) {
      revision = (await repo.replaceAll([makeTask(i)], revision)).taskRevision;
    }
    const history = await repo.getRecoveryHistory();
    expect(history).toHaveLength(10);
    // Newest checkpoint holds the set before the last replace (task 11).
    expect(history[0]?.tasks.map((t) => t.id)).toEqual([11]);
    expect(history[9]?.tasks.map((t) => t.id)).toEqual([2]);
    repo.close();
  });

  it('clearReviewedRecoveryHistory requires an exact id-list match', async () => {
    const repo = await openRepo();
    await repo.addTask(makeTask(1), 0);
    const [entry] = await repo.getRecoveryHistory();
    await expect(repo.clearReviewedRecoveryHistory(['nope']))
      .rejects.toBeInstanceOf(RecoveryHistoryConflictError);
    await repo.clearReviewedRecoveryHistory([entry?.id as string]);
    expect(await repo.getRecoveryHistory()).toEqual([]);
    repo.close();
  });
});

describe('mergeImport (§6.2)', () => {
  it('plans inside the transaction: replace conflict, fresh ids, appended order', async () => {
    const repo = await openRepo();
    await repo.updateTasks([makeTask(1, { name: 'Report' }), makeTask(2, { name: 'Keep' })], 0);
    const imported = [makeTask(1, { name: 'report' }), makeTask(3, { name: 'Fresh' })];
    const receipt = await repo.mergeImport(imported, 1, { conflictDefault: 'replace' });
    expect(receipt.taskRevision).toBe(2);
    expect(receipt.idsToDelete).toEqual([1]);
    const tasks = (await repo.readTaskSnapshot()).tasks;
    expect(tasks.map((t) => t.name).sort()).toEqual(['Fresh', 'Keep', 'report']);
    const report = tasks.find((t) => t.name === 'report');
    expect(report?.id).not.toBe(1);
    expect(Math.min(...receipt.tasks.map((t) => t.order))).toBeGreaterThan(20000);
    repo.close();
  });

  it('stale revision aborts the whole merge', async () => {
    const repo = await openRepo();
    await repo.addTask(makeTask(1), 0);
    await expect(repo.mergeImport([makeTask(2)], 0)).rejects.toBeInstanceOf(TaskConflictError);
    expect((await repo.readTaskSnapshot()).tasks.map((t) => t.id)).toEqual([1]);
    repo.close();
  });
});

describe('renameProject (§3.4)', () => {
  it('renames tasks and saved-view references atomically', async () => {
    const repo = await openRepo();
    await repo.updateTasks(
      [makeTask(1, { project: 'Work' }), makeTask(2, { project: 'Home' })],
      0,
    );
    await repo.setConfig('savedViews', [
      {
        id: 'v1', name: 'Work view', searchQuery: 'project:work', filter: 'active',
        projectFilter: 'Work', sort: 'smart', viewMode: 'list',
      },
      {
        id: 'v2', name: 'Home view', searchQuery: 'project:home', filter: 'all',
        projectFilter: { kind: 'project', name: 'Home' }, sort: 'smart', viewMode: 'list',
      },
    ]);
    const receipt = await repo.renameProject('Work', 'Deep Work', 1);
    expect(receipt.taskRevision).toBe(2);
    // Receipt before/after are the FULL task set, not just affected tasks:
    // consumers replace their in-memory set with afterTasks.
    expect(receipt.beforeTasks.map((t) => t.id).sort()).toEqual([1, 2]);
    expect(receipt.afterTasks.map((t) => t.id).sort()).toEqual([1, 2]);
    expect(receipt.afterTasks.find((t) => t.id === 1)?.project).toBe('Deep Work');
    expect(receipt.afterTasks.find((t) => t.id === 2)?.project).toBe('Home');
    expect(receipt.viewChanges).toHaveLength(1);
    const tasks = (await repo.readTaskSnapshot()).tasks;
    expect(tasks.find((t) => t.id === 1)?.project).toBe('Deep Work');
    const views = await repo.getSavedViews();
    expect(views[0]?.projectFilter).toEqual({ kind: 'project', name: 'Deep Work' });
    expect(views[0]?.searchQuery).toBe('project:"deep work"');
    expect(views[1]?.projectFilter).toEqual({ kind: 'project', name: 'Home' });
    repo.close();
  });

  it('conflicts abort everything: existing target, missing source, stale revision', async () => {
    const repo = await openRepo();
    await repo.updateTasks([makeTask(1, { project: 'Work' }), makeTask(2, { project: 'Home' })], 0);
    await repo.setConfig('savedViews', [
      {
        id: 'v1', name: 'W', searchQuery: 'project:work', filter: 'active',
        projectFilter: { kind: 'project', name: 'Work' }, sort: 'smart', viewMode: 'list',
      },
    ]);
    await expect(repo.renameProject('Work', 'Home', 1)).rejects.toBeInstanceOf(ProjectNameConflictError);
    await expect(repo.renameProject('Nope', 'New', 1)).rejects.toBeInstanceOf(TaskConflictError);
    await expect(repo.renameProject('Work', 'New', 0)).rejects.toBeInstanceOf(TaskConflictError);
    const snapshot = await repo.readTaskSnapshot();
    expect(snapshot.taskRevision).toBe(1);
    expect(snapshot.tasks.find((t) => t.id === 1)?.project).toBe('Work');
    expect((await repo.getSavedViews())[0]?.searchQuery).toBe('project:work');
    repo.close();
  });
});

describe('config + saved views + backup status (§3)', () => {
  it('config get/set/delete round-trips; missing → null', async () => {
    const repo = await openRepo();
    expect(await repo.getConfig('language')).toBeNull();
    await repo.setConfig('language', 'en');
    expect(await repo.getConfig('language')).toBe('en');
    await repo.deleteConfig('language');
    expect(await repo.getConfig('language')).toBeNull();
    repo.close();
  });

  it('updateSavedViews is a read-modify-write preserving legacy string filters, capped at 12', async () => {
    const repo = await openRepo();
    await repo.setConfig('savedViews', [
      {
        id: 'legacy', name: 'Legacy', searchQuery: '', filter: 'active',
        projectFilter: 'Work', sort: 'smart', viewMode: 'list',
      },
    ]);
    const committed = await repo.updateSavedViews((current) => [
      ...current,
      ...Array.from({ length: 15 }, (_, i) => ({
        id: `v${i}`, name: `V${i}`, searchQuery: `q${i}`, filter: 'all' as const,
        projectFilter: { kind: 'all' as const }, sort: 'smart' as const, viewMode: 'list' as const,
      })),
    ]);
    expect(committed).toHaveLength(12);
    expect(committed[0]?.projectFilter).toBe('Work');
    expect(await repo.getSavedViews()).toEqual(committed);
    // Config writes do not touch the task revision.
    expect((await repo.readTaskSnapshot()).taskRevision).toBe(0);
    repo.close();
  });

  it('recordTaskBackup writes both keys and never moves backwards', async () => {
    const repo = await openRepo();
    await repo.addTask(makeTask(1), 0);
    expect(await repo.recordTaskBackup('2026-12-11T01:00:00.000Z', 1)).toEqual({ recorded: true });
    expect(await repo.recordTaskBackup('2026-12-10T01:00:00.000Z', 1)).toEqual({ recorded: false });
    expect(await repo.getTaskBackupStatus()).toEqual({
      taskCount: 1,
      taskRevision: 1,
      lastBackupAt: '2026-12-11T01:00:00.000Z',
      lastTaskBackup: { date: '2026-12-11T01:00:00.000Z', taskRevision: 1 },
    });
    repo.close();
  });

  it('recordReminderDelivery records only when state still matches', async () => {
    const repo = await openRepo();
    const task = makeTask(1, {
      dueAt: '2026-12-12T00:00:00.000Z', dueDate: '2026-12-12T00:00:00.000Z',
      dueLocalDate: '2026-12-12', dueLocalTime: '09:00', dueTimeZone: 'Asia/Tokyo',
      reminderOffset: 15,
    });
    await repo.addTask(task, 0);
    const key = (t: Task) => `${t.id}|${t.dueAt}|${t.reminderOffset}`;
    const expected = { id: 1, key: key(task), snoozedUntil: null, lastReminderAt: null };
    expect(await repo.recordReminderDelivery(expected, '2026-12-11T23:45:00.000Z', key))
      .toEqual({ recorded: true, taskRevision: 2 });
    // Second delivery with the stale expectation does not record or bump.
    expect(await repo.recordReminderDelivery(expected, '2026-12-11T23:46:00.000Z', key))
      .toEqual({ recorded: false, taskRevision: 2 });
    const [stored] = (await repo.readTaskSnapshot()).tasks;
    expect(stored?.lastReminderAt).toBe('2026-12-11T23:45:00.000Z');
    // First delivery: repeat budget untouched.
    expect(stored?.reminderRepeatCount).toBe(0);
    // A repeat delivery increments the persisted count.
    const repeatExpected = {
      id: 1, key: key(task), snoozedUntil: null,
      lastReminderAt: '2026-12-11T23:45:00.000Z',
    };
    expect(await repo.recordReminderDelivery(repeatExpected, '2026-12-11T23:50:00.000Z', key))
      .toEqual({ recorded: true, taskRevision: 3 });
    const [afterRepeat] = (await repo.readTaskSnapshot()).tasks;
    expect(afterRepeat?.reminderRepeatCount).toBe(1);
    repo.close();
  });
});

describe('replaceAllWithViews (undo single transaction)', () => {
  const view = {
    id: 'view-1',
    name: 'Focus',
    searchQuery: 'focus',
    filter: 'active' as const,
    projectFilter: { kind: 'all' } as const,
    sort: 'smart' as const,
    viewMode: 'list' as const,
  };

  it('replaces tasks and views together, revision +1', async () => {
    const repo = await openRepo();
    await repo.replaceAll([makeTask(1)], 0);
    await repo.updateSavedViews(() => [view]);
    const receipt = await repo.replaceAllWithViews(
      [makeTask(2)],
      [{ ...view, name: 'Restored' }],
      1,
    );
    expect(receipt.taskRevision).toBe(2);
    expect(receipt.views?.map((v) => v.name)).toEqual(['Restored']);
    expect((await repo.readTaskSnapshot()).tasks.map((t) => t.id)).toEqual([2]);
    expect((await repo.getSavedViews()).map((v) => v.name)).toEqual(['Restored']);
    repo.close();
  });

  it('views: null leaves stored views untouched', async () => {
    const repo = await openRepo();
    await repo.replaceAll([makeTask(1)], 0);
    await repo.updateSavedViews(() => [view]);
    const receipt = await repo.replaceAllWithViews([makeTask(2)], null, 1);
    expect(receipt.views).toBeNull();
    expect((await repo.getSavedViews()).map((v) => v.name)).toEqual(['Focus']);
    repo.close();
  });

  it('revision conflict writes neither tasks nor views', async () => {
    const repo = await openRepo();
    await repo.replaceAll([makeTask(1)], 0);
    await repo.updateSavedViews(() => [view]);
    await expect(
      repo.replaceAllWithViews([makeTask(2)], [{ ...view, name: 'Nope' }], 99),
    ).rejects.toThrowError(/another window/);
    expect((await repo.readTaskSnapshot()).tasks.map((t) => t.id)).toEqual([1]);
    expect((await repo.getSavedViews()).map((v) => v.name)).toEqual(['Focus']);
    repo.close();
  });
});

describe('corrupt config validation', () => {
  it('malformed revision reads as 0 and the next write re-establishes it', async () => {
    const repo = await openRepo();
    await repo.replaceAll([makeTask(1)], 0);
    for (const corrupt of ['7', -3, 1.5, null, { rev: 9 }, Number.NaN]) {
      await repo.setConfig('taskRevision', corrupt);
      expect(await repo.readTaskRevision()).toBe(0);
      expect((await repo.readTaskSnapshot()).taskRevision).toBe(0);
      expect((await repo.getTaskBackupStatus()).taskRevision).toBe(0);
    }
    const receipt = await repo.updateTask(makeTask(1, { name: 'repaired' }), 0);
    expect(receipt.taskRevision).toBe(1);
    expect(await repo.readTaskRevision()).toBe(1);
    repo.close();
  });

  it('malformed recovery entries are dropped, valid ones kept in order', async () => {
    const repo = await openRepo();
    await repo.setConfig('recoveryHistory', [
      null,
      'junk',
      { id: 42, createdAt: '2026-12-11T00:00:00.000Z', tasks: [] },
      { id: 'bad-date', createdAt: 'not a date', tasks: [] },
      { id: 'no-tasks', createdAt: '2026-12-11T00:00:00.000Z', tasks: 'nope' },
      {
        id: 'good',
        createdAt: '2026-12-11T00:00:00.000Z',
        tasks: [makeTask(1), null, 'junk', makeTask(2)],
      },
      { id: 'good', createdAt: '2026-12-10T00:00:00.000Z', tasks: [] },
    ]);
    const history = await repo.getRecoveryHistory();
    expect(history.map((entry) => entry.id)).toEqual(['good']);
    expect(history[0]?.tasks.map((task) => task.id)).toEqual([1, 2]);
    // Clearing with the reviewed (validated) id list works even
    // though corrupt entries are still stored underneath.
    await repo.clearReviewedRecoveryHistory(['good']);
    expect(await repo.getRecoveryHistory()).toEqual([]);
    repo.close();
  });

  it('corrupt recovery head does not block checkpointing on write', async () => {
    const repo = await openRepo();
    await repo.setConfig('recoveryHistory', [{ id: 'x', createdAt: 'junk', tasks: [] }]);
    await repo.replaceAll([makeTask(1)], 0);
    const history = await repo.getRecoveryHistory();
    expect(history).toHaveLength(1);
    expect(history[0]?.id).toBe('checkpoint-1');
    repo.close();
  });

  it('malformed backup coverage reads as null; invalid backup record refused', async () => {
    const repo = await openRepo();
    await repo.setConfig('lastTaskBackup', { date: 'junk', taskRevision: '3' });
    expect((await repo.getTaskBackupStatus()).lastTaskBackup).toBeNull();
    expect(await repo.recordTaskBackup('not a date', 1)).toEqual({ recorded: false });
    expect(await repo.recordTaskBackup('2026-12-11T00:00:00.000Z', -1)).toEqual({
      recorded: false,
    });
    repo.close();
  });
});
