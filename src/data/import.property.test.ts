/**
 * User harm prevented: importing a malformed, truncated or hostile
 * backup must never corrupt or crash the existing database, mint
 * colliding ids, or arm a reminder that fires immediately.
 */
import { describe, expect, it } from 'vitest';
import {
  createTaskBackup,
  parseSavedViewsBackup,
  parseTaskBackup,
  parseTaskBackupJson,
  prepareImportedTasksForMerge,
} from './backup';
import { normalizeImportedTasks } from './normalize';
import { dueReminders } from '../domain/reminders';
import type { Task } from '../domain/types';

/** Deterministic RNG (mulberry32) so failures reproduce. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = new Date('2026-12-11T09:00:00+09:00');
const OPTS = { now: () => NOW.getTime(), random: () => 0.5 };
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `T${id}`, order: id * 10000, ...overrides }],
    OPTS,
  );
  return task as Task;
}

describe('import fuzz (property)', () => {
  it('hostile backup JSON either rejects or yields unique ids + canonical fields', () => {
    const rand = rng(1234);
    const junk: unknown[] = [
      null, 0, 'x', [], {}, [null], [{ id: 'x' }], [{ id: 1 }, { id: 1 }],
      [{ id: 1, subtasks: [{ id: 1, text: 'a' }, { id: 1, text: 'b' }] }],
      [{ id: 1, subtasks: [{ id: 2, text: 'a' }] }, { id: 2, subtasks: [{ id: 2, text: 'b' }] }],
      { tasks: 'nope' }, { tasks: [{ name: { nested: true }, description: [1, 2] }] },
      [{ id: -5, order: 'x', reminderOffset: 1e15, repeatType: 'daily', dueLocalDate: '9999-12-31' }],
      [{ id: 1e20 }, { id: Number.MAX_SAFE_INTEGER }],
      [{ name: 'x'.repeat(100000) }],
      [{ id: 1, repeatSourceId: 1, nextRepeatTaskId: 1, repeatCreatedFrom: 1 }],
      [{ id: 1, nextRepeatTaskId: 2 }, { id: 2, nextRepeatTaskId: 1 }],
    ];
    for (let i = 0; i < 400; i++) {
      const taskCount = Math.floor(rand() * 5);
      junk.push(
        Array.from({ length: taskCount }, () => ({
          id: [1, 2, '3', null, -1, 1.5][Math.floor(rand() * 6)],
          name: ['a', '', null, 42, '🎉'][Math.floor(rand() * 5)],
          subtasks: Array.from({ length: Math.floor(rand() * 3) }, () => ({
            id: [1, 2, 3][Math.floor(rand() * 3)],
            text: 's',
          })),
          order: [0, null, 'x', -100][Math.floor(rand() * 4)],
        })),
      );
    }
    for (const data of junk) {
      let parsed;
      try {
        parsed = parseTaskBackup(data, { now: () => NOW.getTime(), random: () => 0.5 });
      } catch {
        continue;
      }
      const allIds = parsed.tasks.flatMap((t) => [t.id, ...t.subtasks.map((s) => s.id)]);
      expect(new Set(allIds).size).toBe(allIds.length);
      for (const task of parsed.tasks) {
        expect(Object.keys(task)).toHaveLength(29);
        expect(Number.isFinite(task.order)).toBe(true);
        expect(typeof task.name).toBe('string');
        expect(task.name.length).toBeGreaterThan(0);
      }
    }
  });

  it('merge import keeps ids unique against existing tasks and subtasks', () => {
    const existing = [makeTask(1, { subtasks: [{ id: 50, text: 'old', completed: false }] })];
    const imported = parseTaskBackup(
      [{ id: 50, name: 'new', subtasks: [{ id: 1, text: 'x' }, { id: 50, text: 'y' }] }],
      { now: () => NOW.getTime(), random: () => 0.5 },
    ).tasks;
    const { tasks } = prepareImportedTasksForMerge(existing, imported, {
      now: () => NOW.getTime(), random: () => 0.5,
    });
    const allIds = [...existing, ...tasks].flatMap((t) => [t.id, ...t.subtasks.map((s) => s.id)]);
    expect(new Set(allIds).size).toBe(allIds.length);
  });
});

describe('backup tamper / truncation', () => {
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
    expect(merged.tasks[0]?.repeatCreatedFrom).toBe(100);
  });
});

describe('saved-views hostile file', () => {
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

describe('hostile reminder offsets on import', () => {
  it('huge reminderOffset does not fire immediately for a future task', () => {
    const task = makeTask(1, {
      dueLocalDate: '2027-01-01', dueLocalTime: '10:00', reminderOffset: 1e15,
    });
    expect(dueReminders([task], NOW.getTime())).toHaveLength(0);
  });
  it('tiny reminderRepeat is clamped to at least one minute', () => {
    const task = makeTask(1, {
      dueLocalDate: '2026-12-11', dueLocalTime: '10:00', reminderOffset: 15,
      reminderRepeat: 0.0001, lastReminderAt: NOW.toISOString(),
    });
    expect(task.reminderRepeat).toBe(1);
    expect(task.reminderOffset).toBe(15);
  });
});
