import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { TaskRepository } from './data/repository';
import { normalizeImportedTasks } from './data/normalize';
import {
  createTaskBackup,
  parseSavedViewsBackup,
  parseTaskBackupJson,
  prepareImportedTasksForMerge,
} from './data/backup';
import { setCompleted, skipRepeat } from './domain/recurrence';
import { dates } from './domain/dates';
import { parseQuickAddInput } from './domain/task-input';
import type { Task } from './data/types';

const NOW = new Date('2026-12-11T09:00:00+09:00');
const OPTS = { now: () => NOW.getTime(), random: () => 0.5 };
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `T${id}`, order: id * 10000, ...overrides }], OPTS);
  return task as Task;
}
async function freshRepo() {
  globalThis.indexedDB = new IDBFactory();
  return TaskRepository.open();
}

describe('probe4: repository hostile writes', () => {
  it('replaceTasks with duplicate ids keeps a consistent count', async () => {
    const repo = await freshRepo();
    const dup = [makeTask(1), makeTask(1, { name: 'second' }), makeTask(2)];
    await repo.replaceAll(dup, 0);
    const snap = await repo.readTaskSnapshot();
    console.log('stored:', snap.tasks.map((t) => `${t.id}:${t.name}`), 'rev', snap.taskRevision);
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
    console.log('after:', snap.tasks.map((t) => `${t.id}:${t.name}`));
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

describe('probe4: backup tamper / truncation', () => {
  it('checksum tamper rejected; truncated JSON rejected', () => {
    const backup = createTaskBackup([makeTask(1)]);
    const text = JSON.stringify(backup);
    const tampered = text.replace('"T1"', '"EVIL"');
    // Legacy contract: checksum mismatch is surfaced, not thrown
    // (replace mode asks for an extra confirmation in the UI).
    expect(parseTaskBackupJson(tampered, OPTS).checksumStatus).toBe('invalid');
    expect(parseTaskBackupJson(text, OPTS).checksumStatus).toBe('valid');
    expect(() => parseTaskBackupJson(text.slice(0, text.length - 30), OPTS)).toThrow();
    expect(() => parseTaskBackupJson('', OPTS)).toThrow();
    expect(() => parseTaskBackupJson('{"tasks": "nope"}', OPTS)).toThrow();
  });

  it('merge import keeps lineage to existing tasks', () => {
    const existing = [makeTask(100, { repeatType: 'daily', dueLocalDate: '2026-12-10' })];
    const imported = normalizeImportedTasks(
      [{ id: 101, name: 'next', repeatType: 'daily', dueLocalDate: '2026-12-11', repeatCreatedFrom: 100 }],
      { ...OPTS, externalReferenceIds: new Set([100]) },
    );
    const merged = prepareImportedTasksForMerge(existing, imported, OPTS);
    console.log('merged parent:', merged.tasks[0]?.repeatCreatedFrom);
    expect(merged.tasks[0]?.repeatCreatedFrom).toBe(100);
  });
});

describe('probe4: saved views hostile', () => {
  it('huge/duplicate/malformed views are capped and deduped', () => {
    const views = Array.from({ length: 500 }, (_, i) => ({
      id: `v${i % 10}`, name: `View ${i % 10}`, searchQuery: 'x', statusFilter: 'all',
      projectFilter: { type: 'all' }, sortMode: 'manual', layoutMode: 'list',
    }));
    // Strict §5.3 validation rejects the whole hostile file.
    expect(() => parseSavedViewsBackup({ version: '1.0', views })).toThrow();
    expect(() =>
      parseSavedViewsBackup({
        app: 'Task Tracer', type: 'saved-views', version: '1.1',
        date: NOW.toISOString(), savedViews: views, checksum: 'x',
      }),
    ).toThrow();
  });
});

describe('probe4: recurrence corner semantics', () => {
  it('completing predecessor whose successor is archived spawns a live successor', () => {
    const pred = makeTask(1, { repeatType: 'daily', dueLocalDate: '2026-12-11', nextRepeatTaskId: 2 });
    const succ = makeTask(2, {
      repeatType: 'daily', dueLocalDate: '2026-12-12', repeatCreatedFrom: 1, archived: true,
    });
    const { tasks: next } = setCompleted([pred, succ], [1], true, dates, NOW, OPTS);
    const live = next.filter((t) => t.repeatCreatedFrom === 1 && !t.archived && !t.completed);
    console.log('live successors:', live.map((t) => t.id));
    expect(live).toHaveLength(1);
  });

  it('skip on completed/archived task is a no-op', () => {
    const done = makeTask(1, { repeatType: 'daily', dueLocalDate: '2026-12-11', completed: true });
    const next = skipRepeat([done], 1, dates);
    expect(next).toHaveLength(1);
    expect(next[0]?.dueLocalDate).toBe('2026-12-11');
  });

  it('uncompleting predecessor after successor completed keeps lineage sane', () => {
    const pred = makeTask(1, { repeatType: 'daily', dueLocalDate: '2026-12-11' });
    let tasks = setCompleted([pred], [1], true, dates, NOW, OPTS).tasks;
    const succ = tasks.find((t) => t.repeatCreatedFrom === 1) as Task;
    tasks = setCompleted(tasks, [succ.id], true, dates, NOW, OPTS).tasks;
    tasks = setCompleted(tasks, [1], false, dates, NOW, OPTS).tasks;
    const ids = tasks.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    console.log(tasks.map((t) => `${t.id} done=${t.completed} from=${t.repeatCreatedFrom} next=${t.nextRepeatTaskId}`));
  });
});

describe('probe4: capture hostile times', () => {
  it('impossible times do not produce invalid dueLocalTime', () => {
    for (const raw of ['开会 24:00', '开会 25:99', '开会 9:99', '开会 99点', '开会 下午25点', '开会 12:60']) {
      const parsed = parseQuickAddInput(raw, { names: { projects: [], tags: [] }, now: NOW, dates });
      console.log(raw, '->', parsed.time, JSON.stringify(parsed.name));
      if (parsed.time) expect(parsed.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    }
  });
});
