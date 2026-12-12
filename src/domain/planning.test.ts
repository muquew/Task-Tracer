import { describe, expect, it } from 'vitest';
import type { Task } from './types';
import {
  calendarEntriesByDay,
  capturePlan,
  chooseSheetGroups,
  isCarryover,
  isTodayFull,
  nextDeadlineToday,
  overduePlannedToday,
  parseReturnedNote,
  plannedOn,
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
    // focusDate clears (back in the library) but the planned date
    // survives as the carryover marker for the choose sheet.
    expect(tasks[0]).toEqual({
      ...stale,
      focusDate: null,
      returnedFromFocusDate: '2026-12-11',
    });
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

  it('marker survives later rollovers until the user re-plans', () => {
    const once = returnOverduePlanned([task({ focusDate: '2026-12-10' })], TODAY);
    const later = returnOverduePlanned(once.tasks, '2026-12-20');
    expect(later.returned).toEqual([]);
    expect(later.tasks[0]?.returnedFromFocusDate).toBe('2026-12-10');
    expect(isCarryover(later.tasks[0] as Task, '2026-12-20')).toBe(true);
  });
});

describe('chooseSheetGroups carryover (previously planned first)', () => {
  it('returned tasks group first, ahead of future-due candidates', () => {
    const { tasks } = returnOverduePlanned(
      [
        task({ id: 1, focusDate: '2026-12-11' }), // returned, no due date
        task({ id: 2, focusDate: '2026-12-10', dueAt: '2027-01-01T00:00:00.000Z', dueLocalDate: '2027-01-01' }),
      ],
      TODAY,
    );
    const groups = chooseSheetGroups(
      [
        ...tasks,
        task({ id: 3, dueAt: '2026-12-13T00:00:00.000Z', dueLocalDate: '2026-12-13' }), // future-due warehouse
        task({ id: 4, order: 20000 }), // plain warehouse
        task({ id: 5, focusDate: TODAY }), // already on the desk
        task({ id: 6, focusDate: '2026-12-13' }), // planned tomorrow: candidate
      ],
      TODAY,
    );
    expect(groups.carryover.map((t) => t.id)).toEqual([2, 1]);
    expect(groups.candidates.map((t) => t.id)).toEqual([3, 6, 4]);
  });

  it('stale focusDate not yet returned still counts as carryover', () => {
    // Read-only storage / fresh import: rollover has not cleared it.
    const stale = task({ id: 1, focusDate: '2026-12-11' });
    expect(isCarryover(stale, TODAY)).toBe(true);
    expect(chooseSheetGroups([stale], TODAY).carryover.map((t) => t.id)).toEqual([1]);
  });

  it('live plans and inactive tasks are never carryover', () => {
    const marker = { returnedFromFocusDate: '2026-12-10' };
    expect(isCarryover(task({ focusDate: TODAY, ...marker }), TODAY)).toBe(false);
    expect(isCarryover(task({ focusDate: '2026-12-13', ...marker }), TODAY)).toBe(false);
    expect(isCarryover(task({ completed: true, ...marker }), TODAY)).toBe(false);
    expect(isCarryover(task({ archived: true, ...marker }), TODAY)).toBe(false);
    expect(isCarryover(task({}), TODAY)).toBe(false);
    // Marker dated today/future is not a past plan (clock skew/import).
    expect(isCarryover(task({ returnedFromFocusDate: TODAY }), TODAY)).toBe(false);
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

describe('rail next/overdue (decision 2)', () => {
  const nowMs = Date.parse('2026-12-12T10:00:00.000Z');
  const due = (id: number, focusDate: string | null, dueAt: string, extra: Partial<Task> = {}) =>
    task({ id, focusDate, dueAt, dueLocalDate: dueAt.slice(0, 10), ...extra });

  it('next deadline considers today-planned active tasks only', () => {
    const tasks = [
      due(1, null, '2026-12-12T11:00:00.000Z'), // warehouse, sooner — ignored
      due(2, '2026-12-13', '2026-12-12T11:30:00.000Z'), // planned tomorrow — ignored
      due(3, TODAY, '2026-12-12T15:00:00.000Z'),
      due(4, TODAY, '2026-12-12T12:00:00.000Z'),
      due(5, TODAY, '2026-12-12T11:00:00.000Z', { completed: true }),
      due(6, TODAY, '2026-12-12T09:00:00.000Z'), // already past
    ];
    expect(nextDeadlineToday(tasks, TODAY, nowMs)?.id).toBe(4);
  });

  it('next is undefined when only warehouse deadlines exist (quiet rail)', () => {
    expect(
      nextDeadlineToday([due(1, null, '2026-12-12T11:00:00.000Z')], TODAY, nowMs),
    ).toBeUndefined();
    expect(nextDeadlineToday([], TODAY, nowMs)).toBeUndefined();
  });

  it('overdue lists today-planned overdue only, earliest first', () => {
    const tasks = [
      due(1, null, '2026-12-01T09:00:00.000Z'), // warehouse overdue — ignored
      due(2, TODAY, '2026-12-12T09:00:00.000Z'),
      due(3, TODAY, '2026-12-11T09:00:00.000Z'),
      due(4, TODAY, '2026-12-12T12:00:00.000Z'), // not yet due
      due(5, TODAY, '2026-12-10T09:00:00.000Z', { archived: true }),
    ];
    expect(overduePlannedToday(tasks, TODAY, nowMs).map((x) => x.id)).toEqual([3, 2]);
  });
});

describe('plannedOn (decision 3 tomorrow preview)', () => {
  it('active tasks planned that day, by due time then order', () => {
    const tasks = [
      task({ id: 1, focusDate: '2026-12-13', dueLocalTime: '14:00' }),
      task({ id: 2, focusDate: '2026-12-13' }),
      task({ id: 3, focusDate: '2026-12-13', dueLocalTime: '09:00' }),
      task({ id: 4, focusDate: TODAY }),
      task({ id: 5, focusDate: '2026-12-13', completed: true }),
    ];
    expect(plannedOn(tasks, '2026-12-13').map((x) => x.id)).toEqual([3, 1, 2]);
  });
});

describe('calendarEntriesByDay (decision 11)', () => {
  it('planned-only, due-only, both-same-day (one entry), split days', () => {
    const map = calendarEntriesByDay([
      task({ id: 1, focusDate: '2026-12-14' }),
      task({ id: 2, dueLocalDate: '2026-12-14' }),
      task({ id: 3, dueLocalDate: '2026-12-15', focusDate: '2026-12-15' }),
      task({ id: 4, dueLocalDate: '2026-12-20', focusDate: '2026-12-16' }),
      task({ id: 5 }),
    ]);
    expect(map.get('2026-12-14')?.map((e) => [e.task.id, e.due, e.planned])).toEqual([
      [2, true, false],
      [1, false, true],
    ]);
    expect(map.get('2026-12-15')).toHaveLength(1);
    expect(map.get('2026-12-15')?.[0]).toMatchObject({ due: true, planned: true });
    expect(map.get('2026-12-16')?.[0]).toMatchObject({ due: false, planned: true });
    expect(map.get('2026-12-20')?.[0]).toMatchObject({ due: true, planned: false });
    expect([...map.values()].flat()).toHaveLength(5);
  });
});
