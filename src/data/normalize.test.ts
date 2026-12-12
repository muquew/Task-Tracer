import { describe, expect, it } from 'vitest';
import {
  getRepeatDeletionUpdates,
  normalizeImportedTasks,
  normalizeLoadedTasks,
} from './normalize';
import type { Task } from '../domain/types';

const NOW = Date.parse('2026-12-11T00:00:00.000Z');
let randomSeq = 0;
const opts = { now: () => NOW, random: () => (randomSeq = (randomSeq + 0.001) % 1), timeZone: 'Asia/Tokyo' };

function canonicalTask(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 1000,
    name: 'Task',
    description: '',
    project: 'Work',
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
    ...overrides,
  };
}

describe('normalizeLoadedTasks (§2.8)', () => {
  it('leaves a canonical task unchanged', () => {
    const { tasks, changed } = normalizeLoadedTasks([canonicalTask()], opts);
    expect(changed).toBe(false);
    expect(tasks[0]).toEqual(canonicalTask());
  });

  it('preserves unknown top-level and subtask fields', () => {
    const raw = canonicalTask({
      futureField: { nested: [1, 2] },
      subtasks: [{ id: 7, text: 'Sub', completed: false, futureSub: 'x' }],
    });
    const { tasks, changed } = normalizeLoadedTasks([raw], opts);
    expect(changed).toBe(false);
    expect(tasks[0]?.futureField).toEqual({ nested: [1, 2] });
    expect(tasks[0]?.subtasks[0]?.futureSub).toBe('x');
  });

  it('coerces malformed identity fields; absent reminderOffset stays absent', () => {
    const raw = canonicalTask({ id: '123', order: undefined, reminderOffset: undefined });
    delete raw.order;
    delete raw.reminderOffset;
    const { tasks, changed } = normalizeLoadedTasks([raw], opts);
    expect(changed).toBe(true);
    expect(tasks[0]?.id).toBe(123);
    expect(tasks[0]?.order).toBe(10000);
    expect(tasks[0] && 'reminderOffset' in tasks[0]).toBe(false);
  });

  it('repairs duplicate/missing ids, object name/description, bad createdAt, huge order', () => {
    const { tasks, changed } = normalizeLoadedTasks(
      [
        canonicalTask({ id: 1, name: { nested: true }, description: [1, 2], createdAt: 'junk', order: 1e308 }),
        canonicalTask({ id: '1', name: '  ', nextRepeatTaskId: 1 }),
        canonicalTask({ id: undefined, name: 42 }),
      ],
      opts,
    );
    expect(changed).toBe(true);
    const ids = tasks.map((task) => task.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toBe(1);
    expect(tasks[0]?.name).toBe('Imported task 1');
    expect(tasks[0]?.description).toBe('');
    expect(tasks[0]?.createdAt).toBe(new Date(NOW).toISOString());
    expect(tasks[0]?.order).toBe(4_000_000_000_000_000);
    expect(tasks[1]?.name).toBe('Imported task 2');
    // Reference to the duplicated id is ambiguous and nulled.
    expect(tasks[1]?.nextRepeatTaskId).toBeNull();
    expect(tasks[2]?.name).toBe('42');
  });

  it("blank reminder strings are off; absent reminderRepeat stays absent", () => {
    const blank = canonicalTask({ id: 1, reminderOffset: '', reminderRepeat: '  ' });
    const absent = canonicalTask({ id: 2 });
    delete absent.reminderOffset;
    delete absent.reminderRepeat;
    const { tasks, changed } = normalizeLoadedTasks([blank, absent], opts);
    expect(tasks[0]?.reminderOffset).toBe(-1);
    expect(tasks[0]?.reminderRepeat).toBe(-1);
    expect(tasks[1] && 'reminderOffset' in tasks[1]).toBe(false);
    expect(tasks[1] && 'reminderRepeat' in tasks[1]).toBe(false);
    expect(changed).toBe(true); // only the blank record needed repair
    // Absent-only record round-trips with no write-back.
    expect(normalizeLoadedTasks([absent], opts).changed).toBe(false);
  });

  it('clamps load reminder magnitudes like import', () => {
    const { tasks } = normalizeLoadedTasks(
      [
        canonicalTask({ id: 1, reminderOffset: 1e15, reminderRepeat: 0.0001 }),
        canonicalTask({ id: 2, reminderOffset: -1e15, reminderRepeat: 1e15 }),
        canonicalTask({ id: 3, reminderOffset: 'junk', reminderRepeat: '30' }),
        canonicalTask({ id: 4, reminderOffset: '15', reminderRepeat: -5 }),
      ],
      opts,
    );
    expect(tasks.map((task) => [task.reminderOffset, task.reminderRepeat])).toEqual([
      [10080, 1],
      [-10080, 10080],
      [-1, 30],
      [15, -5],
    ]);
  });

  it('repairs subtask ids/completed, keeps empty-text subtasks', () => {
    const raw = canonicalTask({
      subtasks: [
        { id: 5, text: '', completed: 'true' },
        { id: 5, text: 'dup', completed: 0 },
        { text: 'no id' },
        'garbage',
      ],
    });
    const { tasks, changed } = normalizeLoadedTasks([raw], opts);
    expect(changed).toBe(true);
    const subs = tasks[0]?.subtasks ?? [];
    expect(subs).toHaveLength(4);
    expect(subs[0]).toMatchObject({ id: 5, text: '', completed: true });
    expect(subs[1]?.completed).toBe(false);
    expect(new Set(subs.map((s) => s.id)).size).toBe(4);
    expect(subs.every((s) => typeof s.id === 'number')).toBe(true);
  });

  it('coerces booleans, dates, project, tags, reminderRepeat (null → 0)', () => {
    const raw = canonicalTask({
      completed: 'true',
      archived: 1,
      completedAt: 'not a date',
      project: '  Deep   work ',
      tags: ['#Work', 'work', ' Home '],
      reminderRepeat: null,
      focusDate: '2026-02-30',
    });
    delete raw.snoozedUntil;
    const { tasks, changed } = normalizeLoadedTasks([raw], opts);
    expect(changed).toBe(true);
    expect(tasks[0]).toMatchObject({
      completed: true,
      archived: true,
      completedAt: null,
      project: 'Deep work',
      tags: ['Work', 'Home'],
      reminderRepeat: 0,
      focusDate: '2026-02-30', // regex-only validation
      snoozedUntil: null,
    });
  });

  it('dueAt wins and re-derives local fields in the stored zone', () => {
    const raw = canonicalTask({
      dueAt: '2026-12-18T14:59:00.000Z',
      dueDate: '2020-01-01T00:00:00.000Z',
      dueLocalDate: '2020-01-01',
      dueLocalTime: '00:00',
      dueTimeZone: 'Asia/Tokyo',
    });
    const { tasks } = normalizeLoadedTasks([raw], opts);
    expect(tasks[0]).toMatchObject({
      dueDate: '2026-12-18T14:59:00.000Z',
      dueAt: '2026-12-18T14:59:00.000Z',
      dueLocalDate: '2026-12-18',
      dueLocalTime: '23:59',
      dueTimeZone: 'Asia/Tokyo',
    });
  });

  it('dueLocalDate only: instant computed from wall time, default 23:59', () => {
    const raw = canonicalTask({ dueLocalDate: '2026-12-18', dueTimeZone: 'Asia/Tokyo' });
    const { tasks } = normalizeLoadedTasks([raw], opts);
    expect(tasks[0]).toMatchObject({
      dueAt: '2026-12-18T14:59:00.000Z',
      dueDate: '2026-12-18T14:59:00.000Z',
      dueLocalTime: '23:59',
    });
  });

  it('invalid zone falls back to the device zone', () => {
    const raw = canonicalTask({ dueAt: '2026-12-18T14:59:00.000Z', dueTimeZone: 'Bogus/Zone' });
    const { tasks } = normalizeLoadedTasks([raw], opts);
    expect(tasks[0]?.dueTimeZone).toBe('Asia/Tokyo');
    expect(tasks[0]?.dueLocalTime).toBe('23:59');
  });

  it('no due fields → all five null', () => {
    const raw = canonicalTask({ dueLocalDate: 'garbage', dueLocalTime: '25:00' });
    const { tasks } = normalizeLoadedTasks([raw], opts);
    expect(tasks[0]).toMatchObject({
      dueDate: null, dueAt: null, dueLocalDate: null, dueLocalTime: null, dueTimeZone: null,
    });
  });

  it('weekly-days with empty list falls back to due weekday on load', () => {
    // 2026-12-18 is a Friday (5).
    const raw = canonicalTask({
      repeatType: 'weekly-days',
      repeatWeekdays: [],
      dueAt: '2026-12-18T14:59:00.000Z',
      dueTimeZone: 'Asia/Tokyo',
    });
    const { tasks } = normalizeLoadedTasks([raw], opts);
    expect(tasks[0]?.repeatWeekdays).toEqual([5]);
  });

  it('repeat interval forced to 1 unless custom; clamped for custom', () => {
    const { tasks } = normalizeLoadedTasks(
      [
        canonicalTask({ id: 1, repeatType: 'weekly', repeatInterval: 9 }),
        canonicalTask({ id: 2, repeatType: 'custom', repeatInterval: 9999 }),
        canonicalTask({ id: 3, repeatType: 'bogus', repeatPaused: 'true' }),
      ],
      opts,
    );
    expect(tasks.map((t) => [t.repeatType, t.repeatInterval, t.repeatPaused])).toEqual([
      ['weekly', 1, false],
      ['custom', 365, false],
      ['none', 1, false], // load: repeatPaused only literal true
    ]);
  });
});

describe('optional 6.0.0 fields (repeatAnchorDay / reminderRepeatCount)', () => {
  it('load keeps valid values, drops invalid, absent stays absent', () => {
    const { tasks, changed } = normalizeLoadedTasks(
      [
        canonicalTask({ id: 1, repeatType: 'monthly', repeatAnchorDay: 31, reminderRepeatCount: 4 }),
        canonicalTask({ id: 2, repeatType: 'monthly', repeatAnchorDay: 99, reminderRepeatCount: -3 }),
        canonicalTask({ id: 3, repeatType: 'daily', repeatAnchorDay: 15 }),
        canonicalTask({ id: 4 }),
      ],
      opts,
    );
    expect(tasks[0]?.repeatAnchorDay).toBe(31);
    expect(tasks[0]?.reminderRepeatCount).toBe(4);
    expect(tasks[1] && 'repeatAnchorDay' in tasks[1]).toBe(false);
    expect(tasks[1] && 'reminderRepeatCount' in tasks[1]).toBe(false);
    expect(tasks[2] && 'repeatAnchorDay' in tasks[2]).toBe(false);
    expect(tasks[3] && 'repeatAnchorDay' in tasks[3]).toBe(false);
    expect(changed).toBe(true);
  });

  it('import whitelists valid optional fields and clamps the count', () => {
    const [monthly, daily] = normalizeImportedTasks(
      [
        canonicalTask({ id: 1, repeatType: 'monthly', repeatAnchorDay: 31, reminderRepeatCount: 999 }),
        canonicalTask({ id: 2, repeatType: 'daily', repeatAnchorDay: 31, reminderRepeatCount: 0 }),
      ],
      opts,
    );
    expect(monthly?.repeatAnchorDay).toBe(31);
    expect(monthly?.reminderRepeatCount).toBe(10);
    expect(daily && 'repeatAnchorDay' in daily).toBe(false);
    expect(daily && 'reminderRepeatCount' in daily).toBe(false);
  });
});

describe('per-task reminder sound/vibration opt-in (decision 5)', () => {
  it('load keeps only literal true; false/invalid drop to absent', () => {
    const { tasks } = normalizeLoadedTasks(
      [
        canonicalTask({ id: 1, reminderSound: true, reminderVibration: true }),
        canonicalTask({ id: 2, reminderSound: false, reminderVibration: 'yes' }),
        canonicalTask({ id: 3 }),
      ],
      opts,
    );
    expect(tasks[0]?.reminderSound).toBe(true);
    expect(tasks[0]?.reminderVibration).toBe(true);
    expect(tasks[1] && 'reminderSound' in tasks[1]).toBe(false);
    expect(tasks[1] && 'reminderVibration' in tasks[1]).toBe(false);
    expect(tasks[2] && 'reminderSound' in tasks[2]).toBe(false);
  });

  it('import whitelists true opt-ins and drops everything else', () => {
    const [on, off] = normalizeImportedTasks(
      [
        canonicalTask({ id: 1, reminderSound: true, reminderVibration: 1 }),
        canonicalTask({ id: 2, reminderSound: false }),
      ],
      opts,
    );
    expect(on?.reminderSound).toBe(true);
    expect(on && 'reminderVibration' in on).toBe(false);
    expect(off && 'reminderSound' in off).toBe(false);
  });
});

describe('returnedFromFocusDate carryover marker (optional field)', () => {
  it('load keeps a valid date, drops invalid to absent, absent stays absent', () => {
    const { tasks } = normalizeLoadedTasks(
      [
        canonicalTask({ id: 1, returnedFromFocusDate: '2026-12-10' }),
        canonicalTask({ id: 2, returnedFromFocusDate: 'yesterday' }),
        canonicalTask({ id: 3, returnedFromFocusDate: 20261210 }),
        canonicalTask({ id: 4 }),
      ],
      opts,
    );
    expect(tasks[0]?.returnedFromFocusDate).toBe('2026-12-10');
    expect(tasks[1] && 'returnedFromFocusDate' in tasks[1]).toBe(false);
    expect(tasks[2] && 'returnedFromFocusDate' in tasks[2]).toBe(false);
    expect(tasks[3] && 'returnedFromFocusDate' in tasks[3]).toBe(false);
  });

  it('import whitelists a valid marker so backups round-trip it', () => {
    const [kept, dropped, absent] = normalizeImportedTasks(
      [
        canonicalTask({ id: 1, returnedFromFocusDate: '2026-12-10' }),
        canonicalTask({ id: 2, returnedFromFocusDate: 'nope' }),
        canonicalTask({ id: 3 }),
      ],
      opts,
    );
    expect(kept?.returnedFromFocusDate).toBe('2026-12-10');
    expect(dropped && 'returnedFromFocusDate' in dropped).toBe(false);
    expect(absent && 'returnedFromFocusDate' in absent).toBe(false);
    expect(Object.keys(absent as Task)).toHaveLength(29);
  });
});

describe('normalizeImportedTasks (§6.3)', () => {
  it('whitelists to exactly 29 fields, dropping unknown fields', () => {
    const [task] = normalizeImportedTasks(
      [canonicalTask({ futureField: 1, subtasks: [{ id: 1, text: 'a', completed: false, extra: 2 }] })],
      opts,
    );
    expect(Object.keys(task as Task)).toHaveLength(29);
    expect(task && 'futureField' in task).toBe(false);
    expect(task?.subtasks[0]).toEqual({ id: 1, text: 'a', completed: false });
  });

  it('subtask text field: name-only subtasks are dropped, empty text dropped', () => {
    const [task] = normalizeImportedTasks(
      [canonicalTask({
        subtasks: [
          { id: 1, name: 'wrong field', completed: false },
          { id: 2, text: '  keep  ', completed: true },
          { id: 3, text: '   ', completed: false },
        ],
      })],
      opts,
    );
    expect(task?.subtasks).toEqual([{ id: 2, text: 'keep', completed: true }]);
  });

  it('reminder defaults: missing → 15 / -1, null → 0 / 0, blank → off', () => {
    const missing = canonicalTask({ id: 1 });
    delete missing.reminderOffset;
    delete missing.reminderRepeat;
    const nulled = canonicalTask({ id: 2, reminderOffset: null, reminderRepeat: null });
    const blank = canonicalTask({ id: 3, reminderOffset: '', reminderRepeat: ' ' });
    const [a, b, c] = normalizeImportedTasks([missing, nulled, blank], opts);
    expect([a?.reminderOffset, a?.reminderRepeat]).toEqual([15, -1]);
    expect([b?.reminderOffset, b?.reminderRepeat]).toEqual([0, 0]);
    expect([c?.reminderOffset, c?.reminderRepeat]).toEqual([-1, -1]);
  });

  it('empty name gets fallback; description untrimmed; order null → 0, missing → step', () => {
    const a = canonicalTask({ id: 1, name: '  ', description: '  spaced  ', order: null });
    const b = canonicalTask({ id: 2 });
    delete b.order;
    const [ta, tb] = normalizeImportedTasks([a, b], opts);
    expect(ta?.name).toBe('Imported task 1');
    expect(ta?.description).toBe('  spaced  ');
    expect(ta?.order).toBe(0);
    expect(tb?.order).toBe(20000);
  });

  it('duplicate ids: first keeps, later fresh; lineage to duplicated id nulled', () => {
    const tasks = normalizeImportedTasks(
      [
        canonicalTask({ id: 10, name: 'first', nextRepeatTaskId: 10 }),
        canonicalTask({ id: 10, name: 'second' }),
        canonicalTask({ id: '30', name: 'string id', repeatCreatedFrom: 10 }),
        canonicalTask({ name: 'no id', repeatSourceId: 999 }),
      ],
      opts,
    );
    expect(tasks[0]?.id).toBe(10);
    expect(tasks[1]?.id).not.toBe(10);
    expect(tasks[2]?.id).toBe(30);
    expect(new Set(tasks.map((t) => t.id)).size).toBe(4);
    expect(tasks[0]?.nextRepeatTaskId).toBeNull();
    expect(tasks[2]?.repeatCreatedFrom).toBeNull();
    expect(tasks[3]?.repeatSourceId).toBeNull(); // dangling
  });

  it('weekly-days empty list → [1] on import (diverges from load)', () => {
    const [task] = normalizeImportedTasks(
      [canonicalTask({
        repeatType: 'weekly-days',
        repeatWeekdays: [],
        dueAt: '2026-12-18T14:59:00.000Z',
        dueTimeZone: 'Asia/Tokyo',
      })],
      opts,
    );
    expect(task?.repeatWeekdays).toEqual([1]);
  });

  it('non-object entries become fallback tasks; createdAt repaired to now', () => {
    const tasks = normalizeImportedTasks([null, canonicalTask({ id: 5, createdAt: 'junk' })], opts);
    expect(tasks[0]?.name).toBe('Imported task 1');
    expect(tasks[0]?.createdAt).toBe(new Date(NOW).toISOString());
    expect(tasks[1]?.createdAt).toBe(new Date(NOW).toISOString());
  });
});

describe('getRepeatDeletionUpdates (§2.5)', () => {
  const chain = () =>
    normalizeImportedTasks(
      [
        canonicalTask({ id: 1, name: 'a', nextRepeatTaskId: 2 }),
        canonicalTask({ id: 2, name: 'b', repeatCreatedFrom: 1, nextRepeatTaskId: 3 }),
        canonicalTask({ id: 3, name: 'c', repeatCreatedFrom: 2 }),
      ],
      opts,
    );

  it('splices neighbours when the middle is deleted', () => {
    const updates = getRepeatDeletionUpdates(chain(), [2]);
    const byId = new Map(updates.map((t) => [t.id, t]));
    expect(byId.get(1)?.nextRepeatTaskId).toBe(3);
    expect(byId.get(3)?.repeatCreatedFrom).toBe(1);
  });

  it('nulls references when the whole chain is deleted', () => {
    expect(getRepeatDeletionUpdates(chain(), [1, 2, 3])).toEqual([]);
    const updates = getRepeatDeletionUpdates(chain(), [3]);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.nextRepeatTaskId).toBeNull();
  });
});
