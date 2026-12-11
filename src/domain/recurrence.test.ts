import { describe, expect, it } from 'vitest';
import type { Task } from './types';
import { setCompleted, skipRepeat } from './recurrence';
import { createTaskDates } from './task-dates';

const dates = createTaskDates({ getCurrentTimeZone: () => 'Asia/Tokyo' });
const now = new Date('2026-12-11T05:00:00.000Z');

/** Legacy-scale id: nextId*1000 arithmetic overflows the safe-integer range. */
const LEGACY_ID = 1_760_000_000_000_000;

function task(partial: Partial<Task>): Task {
  return {
    id: LEGACY_ID,
    name: '健身',
    description: '',
    project: '',
    tags: [],
    ...dates.createDueFields('2026-12-11', '20:00', 'Asia/Tokyo'),
    reminderOffset: -1,
    reminderRepeat: -1,
    repeatType: 'daily',
    repeatInterval: 1,
    repeatWeekdays: [],
    repeatPaused: false,
    repeatSourceId: null,
    repeatCreatedFrom: null,
    nextRepeatTaskId: null,
    snoozedUntil: null,
    lastReminderAt: null,
    subtasks: [
      { id: LEGACY_ID + 1, text: '热身', completed: true },
      { id: LEGACY_ID + 2, text: '拉伸', completed: true },
      { id: LEGACY_ID + 3, text: '放松', completed: false },
    ],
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

describe('recurrence successor id minting (blocker 2)', () => {
  it('legacy-scale ids: successor and copied subtask ids are unique safe integers', () => {
    const t = task({});
    const { successors } = setCompleted([t], [t.id], true, dates, now);
    expect(successors).toHaveLength(1);
    const successor = successors[0] as Task;
    expect(Number.isSafeInteger(successor.id)).toBe(true);
    expect(successor.id).not.toBe(t.id);
    expect(successor.id).not.toBe(t.id + 1);
    const subtaskIds = successor.subtasks.map((s) => s.id);
    expect(new Set(subtaskIds).size).toBe(subtaskIds.length);
    for (const id of subtaskIds) {
      expect(Number.isSafeInteger(id)).toBe(true);
      expect(id).not.toBe(successor.id);
      expect(t.subtasks.map((s) => s.id)).not.toContain(id);
    }
    expect(successor.subtasks.every((s) => !s.completed)).toBe(true);
  });

  it('batch-completing legacy-scale repeats mints distinct successor/subtask ids', () => {
    const a = task({ id: LEGACY_ID, order: 10000 });
    const b = task({ id: LEGACY_ID + 100, order: 20000 });
    const { successors } = setCompleted([a, b], [a.id, b.id], true, dates, now);
    expect(successors).toHaveLength(2);
    const allIds = successors.flatMap((s) => [s.id, ...s.subtasks.map((x) => x.id)]);
    expect(new Set(allIds).size).toBe(allIds.length);
    expect(allIds.every((id) => Number.isSafeInteger(id))).toBe(true);
  });
});

describe('skip / complete future-instance guard (blocker 4)', () => {
  it('skip with a future instance already scheduled changes nothing', () => {
    const future = task({ id: 200, repeatCreatedFrom: LEGACY_ID, repeatSourceId: LEGACY_ID });
    const t = task({ nextRepeatTaskId: 200 });
    const result = skipRepeat([t, future], t.id, dates);
    expect(result).toHaveLength(2);
    expect(result.find((x) => x.id === t.id)?.dueLocalDate).toBe('2026-12-11');
    expect(result.find((x) => x.id === t.id)?.completed).toBe(false);
  });

  it('skip finds the future instance via repeatCreatedFrom even without nextRepeatTaskId', () => {
    const future = task({ id: 200, repeatCreatedFrom: LEGACY_ID, repeatSourceId: LEGACY_ID });
    const t = task({ nextRepeatTaskId: null });
    const result = skipRepeat([t, future], t.id, dates);
    expect(result.find((x) => x.id === t.id)?.dueLocalDate).toBe('2026-12-11');
  });

  it('skip on the tail occurrence still advances its own due date', () => {
    const t = task({});
    const result = skipRepeat([t], t.id, dates);
    expect(result[0]?.dueLocalDate).toBe('2026-12-12');
  });

  it('completing with a ghost future (child link only) creates no duplicate successor', () => {
    const future = task({ id: 200, repeatCreatedFrom: LEGACY_ID, repeatSourceId: LEGACY_ID });
    const t = task({ nextRepeatTaskId: null });
    const { tasks, successors } = setCompleted([t, future], [t.id], true, dates, now);
    expect(successors).toHaveLength(0);
    expect(tasks).toHaveLength(2);
  });

  it('completing with a root-descendant future creates no duplicate successor', () => {
    // Middle occurrence deleted long ago: future only carries the root id.
    const future = task({ id: 200, repeatCreatedFrom: 999, repeatSourceId: LEGACY_ID });
    const t = task({ nextRepeatTaskId: null });
    const { successors } = setCompleted([t, future], [t.id], true, dates, now);
    expect(successors).toHaveLength(0);
  });
});

describe('successor auto-plan (decision 9)', () => {
  it('successor focusDate is its due date, even when predecessor was planned today', () => {
    const t = task({ focusDate: '2026-12-11' });
    const { successors } = setCompleted([t], [t.id], true, dates, now);
    expect(successors[0]?.dueLocalDate).toBe('2026-12-12');
    expect(successors[0]?.focusDate).toBe('2026-12-12');
  });

  it('daily successor due today lands on today’s desk', () => {
    // Completing yesterday's occurrence late: next due is today.
    const t = task({
      focusDate: '2026-12-10',
      ...dates.createDueFields('2026-12-10', '20:00', 'Asia/Tokyo'),
    });
    const { successors } = setCompleted([t], [t.id], true, dates, now);
    expect(successors[0]?.dueLocalDate).toBe('2026-12-11');
    expect(successors[0]?.focusDate).toBe('2026-12-11');
  });

  it('skip moves the plan with the occurrence', () => {
    const t = task({ focusDate: '2026-12-11' });
    const skipped = skipRepeat([t], t.id, dates);
    expect(skipped[0]?.dueLocalDate).toBe('2026-12-12');
    expect(skipped[0]?.focusDate).toBe('2026-12-12');
  });
});

describe('successor focusDate is device-local, not due-zone-local', () => {
  it('converts the due instant to the device calendar day', () => {
    // Device calendar pinned to UTC; the task is due 01:00 Tokyo time,
    // which is still the previous UTC day. focusDate must be the
    // device-local day or the successor lands on the desk a day late.
    const utcDevice = createTaskDates({
      getCurrentTimeZone: () => 'Asia/Tokyo',
      localCalendar: {
        formatDateInputValue: (d) =>
          `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
        formatTimeInputValue: (d) =>
          `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`,
        createWallDate: (date, time) => new Date(`${date}T${time}:00.000Z`),
        legacyStoredDueDateToLocalDate: (iso) => new Date(iso),
      },
    });
    const t = task({
      ...utcDevice.createDueFields('2026-12-11', '01:00', 'Asia/Tokyo'),
    });
    const { successors } = setCompleted([t], [t.id], true, utcDevice, now);
    expect(successors[0]?.dueLocalDate).toBe('2026-12-12');
    expect(successors[0]?.focusDate).toBe('2026-12-11');
    const skipped = skipRepeat([t], t.id, utcDevice);
    expect(skipped[0]?.dueLocalDate).toBe('2026-12-12');
    expect(skipped[0]?.focusDate).toBe('2026-12-11');
  });
});
