import { describe, expect, it } from 'vitest';
import type { Task } from './types';
import {
  capturePlan,
  isTodayFull,
  parseReturnedNote,
  plannedTodayCount,
  returnOverduePlanned,
  TODAY_FULL_THRESHOLD,
} from './planning';

const TODAY = '2026-12-12';

function task(partial: Partial<Task>): Task {
  return {
    id: 1,
    name: '任务',
    description: '',
    project: '',
    tags: [],
    dueDate: null,
    dueAt: null,
    dueLocalDate: null,
    dueLocalTime: null,
    dueTimeZone: null,
    reminderOffset: -1,
    reminderRepeat: -1,
    repeatType: 'none',
    repeatInterval: 1,
    repeatWeekdays: [],
    repeatPaused: false,
    repeatSourceId: null,
    repeatCreatedFrom: null,
    nextRepeatTaskId: null,
    snoozedUntil: null,
    lastReminderAt: null,
    subtasks: [],
    completed: false,
    completedAt: null,
    archived: false,
    archivedAt: null,
    focusDate: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    order: 10000,
    ...partial,
  };
}

describe('capturePlan (decision 1)', () => {
  it('future-dated Today capture plans for that date in the library', () => {
    expect(capturePlan(true, '2026-12-15', TODAY)).toEqual({
      focusDate: '2026-12-15',
      reroutedToLibrary: true,
    });
    expect(capturePlan(true, '2026-12-13', TODAY).reroutedToLibrary).toBe(true);
  });

  it('no date / today / past date stays on today’s desk', () => {
    for (const date of [null, TODAY, '2026-12-11', '2020-01-01']) {
      expect(capturePlan(true, date, TODAY)).toEqual({
        focusDate: TODAY,
        reroutedToLibrary: false,
      });
    }
  });

  it('library capture stays unplanned whatever the date', () => {
    for (const date of [null, TODAY, '2026-12-15']) {
      expect(capturePlan(false, date, TODAY)).toEqual({
        focusDate: null,
        reroutedToLibrary: false,
      });
    }
  });
});

describe('returnOverduePlanned (decision 4)', () => {
  it('returns stale active plans, keeps every other field', () => {
    const stale = task({
      id: 1,
      focusDate: '2026-12-11',
      dueLocalDate: '2026-12-20',
      project: '实验室',
      tags: ['重要'],
      subtasks: [{ id: 9, text: '子', completed: true }],
    });
    const { tasks, returned } = returnOverduePlanned([stale], TODAY);
    expect(returned.map((t) => t.id)).toEqual([1]);
    expect(tasks[0]).toEqual({ ...stale, focusDate: null });
  });

  it('leaves today/future/unplanned/completed/archived untouched', () => {
    const keep = [
      task({ id: 1, focusDate: TODAY }),
      task({ id: 2, focusDate: '2026-12-13' }),
      task({ id: 3, focusDate: null }),
      task({ id: 4, focusDate: '2026-12-11', completed: true }),
      task({ id: 5, focusDate: '2026-12-01', archived: true }),
    ];
    const { tasks, returned } = returnOverduePlanned(keep, TODAY);
    expect(returned).toEqual([]);
    expect(tasks).toEqual(keep);
  });

  it('is idempotent', () => {
    const once = returnOverduePlanned([task({ focusDate: '2026-12-10' })], TODAY);
    const twice = returnOverduePlanned(once.tasks, TODAY);
    expect(once.returned).toHaveLength(1);
    expect(twice.returned).toEqual([]);
    expect(twice.tasks).toEqual(once.tasks);
  });
});

describe('today-full threshold (decision 10)', () => {
  const planned = (n: number) =>
    Array.from({ length: n }, (_, i) => task({ id: i + 1, focusDate: TODAY }));

  it('full only beyond the threshold, counting active planned only', () => {
    expect(isTodayFull(planned(TODAY_FULL_THRESHOLD), TODAY)).toBe(false);
    expect(isTodayFull(planned(TODAY_FULL_THRESHOLD + 1), TODAY)).toBe(true);
    const mixed = [
      ...planned(TODAY_FULL_THRESHOLD),
      task({ id: 100, focusDate: TODAY, completed: true }),
      task({ id: 101, focusDate: '2026-12-13' }),
      task({ id: 102, focusDate: null }),
    ];
    expect(plannedTodayCount(mixed, TODAY)).toBe(TODAY_FULL_THRESHOLD);
    expect(isTodayFull(mixed, TODAY)).toBe(false);
  });
});

describe('parseReturnedNote (decision 4 seen flag)', () => {
  it('reads a same-day record, rejects stale/corrupt/empty', () => {
    expect(
      parseReturnedNote(JSON.stringify({ date: TODAY, count: 3, seen: false }), TODAY),
    ).toEqual({ date: TODAY, count: 3, seen: false });
    expect(
      parseReturnedNote(JSON.stringify({ date: TODAY, count: 3, seen: true }), TODAY)
        ?.seen,
    ).toBe(true);
    expect(
      parseReturnedNote(
        JSON.stringify({ date: '2026-12-11', count: 3, seen: false }),
        TODAY,
      ),
    ).toBeNull();
    expect(parseReturnedNote('not json', TODAY)).toBeNull();
    expect(parseReturnedNote(null, TODAY)).toBeNull();
    expect(
      parseReturnedNote(JSON.stringify({ date: TODAY, count: 0 }), TODAY),
    ).toBeNull();
  });
});
