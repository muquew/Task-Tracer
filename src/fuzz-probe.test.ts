import { describe, expect, it } from 'vitest';
import { dates } from './domain/dates';
import {
  formatTagsInput,
  normalizeTaskTags,
  parseQuickAddInput,
  parseSearchQuery,
  parseTagsInput,
  tokenizeTaskInput,
} from './domain/task-input';
import { setCompleted, skipRepeat } from './domain/recurrence';
import { createUniqueNumericId } from './domain/ids';
import { parseTaskBackup, prepareImportedTasksForMerge } from './data/backup';
import { getRepeatDeletionUpdates, normalizeImportedTasks } from './data/normalize';
import type { Task } from './data/types';

/** Deterministic RNG (mulberry32) so failures reproduce. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = new Date('2026-12-11T09:00:00+09:00');
const NAMES = { projects: ['实验室', 'Deep Work', 'all', '__none__'], tags: ['工作', 'two words', 'life'] };

describe('probe: quick-capture parser fuzz', () => {
  it('never crashes; date/time/tags always well-formed', () => {
    const rand = rng(42);
    const pieces = [
      '开会', '明天', '后天', '昨天', '周五', '下周一', '上周日', '12/31', '2/29', '2026-02-30',
      '10:00', '24:00', '3点半', '3点30分', '25点', '#工作', '#two', 'words', '/实验室', '/Deep',
      'Work', '"quoted title"', '#"a b"', '/"x y"', '#', '/', '""', '"unclosed', 'a"b', '\\\\',
      '🎉', '任务😀', '13月40日', '0:00', '23:59', '1/1', 'today', 'tomorrow', 'due:本周',
      'project:实验室', '　', '\t', '​', 'é', 'ＡＢＣ', '#工作#生活', '//x', '##x',
    ];
    for (let i = 0; i < 6000; i++) {
      const n = 1 + Math.floor(rand() * 6);
      const input = Array.from({ length: n }, () => pieces[Math.floor(rand() * pieces.length)]).join(
        rand() < 0.2 ? '　' : ' ',
      );
      const result = parseQuickAddInput(input, { names: NAMES, now: NOW, dates });
      expect(typeof result.name).toBe('string');
      if (result.date) {
        expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(dates.normalizeDueDateValue(result.date)).toBe(result.date);
      }
      if (result.time) expect(result.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      const tagKeys = result.tags.map((t) => t.toLowerCase());
      expect(new Set(tagKeys).size).toBe(tagKeys.length);
      expect(result.project).toBe(result.project.trim());
      // search grammar + tokenizer on the same input must not crash either
      parseSearchQuery(input.toLowerCase(), NAMES);
      tokenizeTaskInput(input);
    }
  });

  it('tags input round-trips through format/parse', () => {
    const rand = rng(7);
    const alphabet = ['a', '工', ' ', ',', '"', '#', '🎉', 'x y', ''];
    for (let i = 0; i < 3000; i++) {
      const tags = Array.from({ length: Math.floor(rand() * 4) }, () =>
        Array.from({ length: Math.floor(rand() * 5) }, () => alphabet[Math.floor(rand() * alphabet.length)]).join(''),
      );
      const normalized = normalizeTaskTags(tags);
      expect(parseTagsInput(formatTagsInput(normalized))).toEqual(normalized);
    }
  });
});

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `T${id}`, order: id * 10000, ...overrides }], {
    now: () => NOW.getTime(),
    random: () => 0.5,
  });
  return task as Task;
}

describe('probe: recurrence interleavings', () => {
  it('ids stay unique and successors advance under complete/skip/delete/archive churn', () => {
    const rand = rng(99);
    let tasks: Task[] = [
      makeTask(1, {
        repeatType: 'daily', dueLocalDate: '2026-12-10', dueLocalTime: '09:00',
        subtasks: [{ id: 101, text: 's', completed: false }],
      }),
      makeTask(2, { repeatType: 'weekly-days', repeatWeekdays: [1, 3], dueLocalDate: '2026-12-09', dueLocalTime: '10:00' }),
      makeTask(3, { repeatType: 'monthly', dueLocalDate: '2026-01-31', dueLocalTime: '23:59' }),
    ];
    for (let step = 0; step < 600; step++) {
      const target = tasks[Math.floor(rand() * tasks.length)];
      if (!target) break;
      const op = rand();
      if (op < 0.45) {
        const before = new Map(tasks.map((t) => [t.id, t.dueLocalDate]));
        const result = setCompleted(tasks, [target.id], rand() < 0.75, dates, NOW);
        for (const succ of result.successors) {
          const predDate = before.get(succ.repeatCreatedFrom as number);
          expect(succ.dueLocalDate && predDate && succ.dueLocalDate > predDate).toBe(true);
          expect(succ.completed).toBe(false);
          expect(succ.focusDate).toBeNull();
        }
        tasks = result.tasks;
      } else if (op < 0.65) {
        tasks = skipRepeat(tasks, target.id, dates);
      } else if (op < 0.8 && tasks.length > 1) {
        const repairs = new Map(getRepeatDeletionUpdates(tasks, [target.id]).map((t) => [t.id, t]));
        tasks = tasks.filter((t) => t.id !== target.id).map((t) => repairs.get(t.id) ?? t);
      } else {
        tasks = tasks.map((t) => (t.id === target.id ? { ...t, archived: !t.archived } : t));
      }
      const allIds = tasks.flatMap((t) => [t.id, ...t.subtasks.map((s) => s.id)]);
      expect(new Set(allIds).size).toBe(allIds.length);
      // No two live occurrences claim the same parent.
      const parents = tasks
        .filter((t) => !t.completed && !t.archived && t.repeatCreatedFrom !== null)
        .map((t) => t.repeatCreatedFrom);
      expect(new Set(parents).size).toBe(parents.length);
    }
  });
});

describe('probe: import fuzz', () => {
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

describe('probe: id minting churn', () => {
  it('constant clock/random still mints unique safe ids', () => {
    const used = new Set<number>();
    for (let i = 0; i < 20000; i++) {
      const id = createUniqueNumericId(used, { now: () => 1_760_000_000_000, random: () => 0 });
      expect(Number.isSafeInteger(id)).toBe(true);
    }
    expect(used.size).toBe(20000);
  });
});
