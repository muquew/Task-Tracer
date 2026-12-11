/**
 * User harm prevented: a repeating task that spawns duplicates,
 * resurrects archived occurrences, or drifts across DST/month-end
 * silently corrupts the user's schedule. Interleavings of
 * complete/uncomplete/skip/delete/archive must keep lineage sane.
 */
import { describe, expect, it } from 'vitest';
import { dates } from './dates';
import { setCompleted, skipRepeat } from './recurrence';
import { getRepeatDeletionUpdates, normalizeImportedTasks } from '../data/normalize';
import type { Task } from './types';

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

describe('recurrence interleavings (property)', () => {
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
          // Successor is auto-planned on its own due date.
          expect(succ.focusDate).toBe(succ.dueLocalDate);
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

describe('recurrence corner semantics', () => {
  it('completing predecessor whose successor is archived spawns a live successor', () => {
    const pred = makeTask(1, { repeatType: 'daily', dueLocalDate: '2026-12-11', nextRepeatTaskId: 2 });
    const succ = makeTask(2, {
      repeatType: 'daily', dueLocalDate: '2026-12-12', repeatCreatedFrom: 1, archived: true,
    });
    const { tasks: next } = setCompleted([pred, succ], [1], true, dates, NOW, OPTS);
    const live = next.filter((t) => t.repeatCreatedFrom === 1 && !t.archived && !t.completed);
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
  });
});

describe('DST / month-end / leap successors', () => {
  it('daily across spring-forward keeps wall time', () => {
    const task = makeTask(1, {
      repeatType: 'daily', dueLocalDate: '2026-03-07', dueLocalTime: '02:30', dueTimeZone: 'America/New_York',
    });
    const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
    expect(next.dueLocalDate).toBe('2026-03-08');
  });
  it('monthly anchor day survives clamped months via successors (Jan 31 → Feb 28 → Mar 31)', () => {
    let tasks = [makeTask(1, { repeatType: 'monthly', dueLocalDate: '2026-01-31', dueLocalTime: '10:00' })];
    const seq: (string | null)[] = ['2026-01-31'];
    for (let i = 0; i < 4; i++) {
      const current = tasks.find((t) => !t.completed) as Task;
      const result = setCompleted(tasks, [current.id], true, dates, NOW, OPTS);
      tasks = result.tasks;
      const successor = result.successors[0] as Task;
      seq.push(successor.dueLocalDate);
      expect(successor.repeatAnchorDay).toBe(31);
    }
    expect(seq).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });
  it('monthly anchor survives clamped months via skip, leap year included', () => {
    let tasks = [makeTask(1, { repeatType: 'monthly', dueLocalDate: '2024-01-31', dueLocalTime: '10:00' })];
    const seq: (string | null)[] = ['2024-01-31'];
    for (let i = 0; i < 3; i++) {
      tasks = skipRepeat(tasks, 1, dates);
      seq.push(tasks[0]?.dueLocalDate ?? null);
      expect(tasks[0]?.repeatAnchorDay).toBe(31);
    }
    expect(seq).toEqual(['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30']);
  });
  it('monthly anchored on the 29th returns to the 29th after February', () => {
    let tasks = [makeTask(1, { repeatType: 'monthly', dueLocalDate: '2024-02-29', dueLocalTime: '10:00' })];
    const seq: (string | null)[] = ['2024-02-29'];
    for (let i = 0; i < 12; i++) {
      tasks = skipRepeat(tasks, 1, dates);
      seq.push(tasks[0]?.dueLocalDate ?? null);
    }
    expect(seq[12]).toBe('2025-02-28');
    tasks = skipRepeat(tasks, 1, dates);
    expect(tasks[0]?.dueLocalDate).toBe('2025-03-29');
  });
  it('monthly-last Jan 31 -> Feb 28 -> Mar 31', () => {
    let task = makeTask(1, { repeatType: 'monthly-last', dueLocalDate: '2026-01-31', dueLocalTime: '10:00' });
    const seq: (string | null)[] = [task.dueLocalDate];
    for (let i = 0; i < 3; i++) {
      const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
      seq.push(next.dueLocalDate);
      task = { ...task, ...next };
    }
    expect(seq).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('leap day yearly-ish custom 365', () => {
    const task = makeTask(1, { repeatType: 'custom', repeatInterval: 365, dueLocalDate: '2024-02-29', dueLocalTime: '10:00' });
    const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
    expect(next.dueLocalDate).toBe('2025-02-28');
  });
  it('timezone travel: due instant stable, wall parts in stored zone', () => {
    const fields = dates.createDueFields('2026-12-12', '10:00', 'Asia/Tokyo');
    expect(fields.dueAt).toBe('2026-12-12T01:00:00.000Z');
    const parts = dates.getInstantWallPartsInTimeZone(fields.dueAt as string, 'America/New_York');
    expect(parts).toEqual({ date: '2026-12-11', time: '20:00' });
  });
});
