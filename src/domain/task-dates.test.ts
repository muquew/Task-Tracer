import { describe, expect, it } from 'vitest';
import {
  createTaskDates,
  systemLocalCalendar,
  type DueFields,
  type LocalCalendarPort,
  type RepeatRule,
} from './task-dates';

/** Device zone pinned to UTC; explicit zones are passed per call. */
const dates = createTaskDates({ getCurrentTimeZone: () => 'UTC' });

const CLEARED: DueFields = {
  dueDate: null,
  dueAt: null,
  dueLocalDate: null,
  dueLocalTime: null,
  dueTimeZone: null,
};

function expectConsistentGroup(fields: DueFields): void {
  expect(fields.dueDate).toBe(fields.dueAt);
  if (fields.dueAt === null) {
    expect(fields).toEqual(CLEARED);
    return;
  }
  // Wall fields must be exactly the instant read back in the stored zone.
  const parts = dates.getInstantWallPartsInTimeZone(fields.dueAt, fields.dueTimeZone);
  expect(parts).toEqual({ date: fields.dueLocalDate, time: fields.dueLocalTime });
}

describe('normalizeDueDateValue / normalizeDueTimeValue', () => {
  it('accepts real calendar dates, rejects impossible or malformed ones', () => {
    expect(dates.normalizeDueDateValue('2024-02-29')).toBe('2024-02-29');
    expect(dates.normalizeDueDateValue(' 2026-03-01 ')).toBe('2026-03-01');
    expect(dates.normalizeDueDateValue('2026-02-29')).toBe('');
    expect(dates.normalizeDueDateValue('2100-02-29')).toBe('');
    expect(dates.normalizeDueDateValue('2026-13-01')).toBe('');
    expect(dates.normalizeDueDateValue('2026-3-1')).toBe('');
    expect(dates.normalizeDueDateValue('0099-01-01')).toBe('');
    expect(dates.normalizeDueDateValue(null)).toBe('');
  });

  it('accepts HH:MM within 00:00–23:59 only', () => {
    expect(dates.normalizeDueTimeValue('23:59')).toBe('23:59');
    expect(dates.normalizeDueTimeValue('00:00')).toBe('00:00');
    expect(dates.normalizeDueTimeValue('24:00')).toBe('');
    expect(dates.normalizeDueTimeValue('9:05')).toBe('');
    expect(dates.normalizeDueTimeValue('09:60')).toBe('');
    expect(dates.normalizeDueTimeValue(undefined)).toBe('');
  });
});

describe('timezone name normalization', () => {
  it('keeps valid zones (trimmed), falls back to the device zone otherwise', () => {
    expect(dates.normalizeTimeZoneName(' America/New_York ')).toBe('America/New_York');
    expect(dates.normalizeTimeZoneName('Bogus/Zone')).toBe('UTC');
    expect(dates.normalizeTimeZoneName('')).toBe('UTC');
    expect(dates.normalizeTimeZoneName(null)).toBe('UTC');
    expect(dates.isValidTimeZoneName('Asia/Kathmandu')).toBe(true);
    expect(dates.isValidTimeZoneName('x'.repeat(129))).toBe(false);
    expect(dates.isValidTimeZoneName(42)).toBe(false);
  });
});

describe('createDueFields', () => {
  it('builds a consistent group; dueDate === dueAt byte-for-byte', () => {
    const fields = dates.createDueFields('2026-03-01', '20:00', 'Asia/Tokyo');
    expect(fields).toEqual({
      dueDate: '2026-03-01T11:00:00.000Z',
      dueAt: '2026-03-01T11:00:00.000Z',
      dueLocalDate: '2026-03-01',
      dueLocalTime: '20:00',
      dueTimeZone: 'Asia/Tokyo',
    });
    expectConsistentGroup(fields);
  });

  it('defaults a missing or invalid time to 23:59', () => {
    expect(dates.createDueFields('2026-03-01', '', 'UTC').dueLocalTime).toBe('23:59');
    expect(dates.createDueFields('2026-03-01', '24:00', 'UTC').dueAt).toBe(
      '2026-03-01T23:59:00.000Z',
    );
    expect(dates.createDueFields('2026-03-01').dueAt).toBe('2026-03-01T23:59:00.000Z');
  });

  it('an invalid date clears the whole group', () => {
    expect(dates.createDueFields('2026-02-30', '10:00', 'UTC')).toEqual(CLEARED);
    expect(dates.createDueFields('', '10:00', 'UTC')).toEqual(CLEARED);
    expect(dates.clearDueFields()).toEqual(CLEARED);
  });

  it('an invalid zone falls back to the device zone', () => {
    expect(dates.createDueFields('2026-03-01', '10:00', 'Bogus/Zone').dueTimeZone).toBe('UTC');
  });
});

describe('DST and offset conversion (legacy dst_wall_time cases)', () => {
  // [zone, entered date, entered time, expected instant, stored date, stored time]
  const cases: [string, string, string, string, string, string][] = [
    // Spring-forward gap: wall time shifts forward by the gap.
    ['America/New_York', '2026-03-08', '02:30', '2026-03-08T07:30:00.000Z', '2026-03-08', '03:30'],
    ['Europe/Berlin', '2026-03-29', '02:30', '2026-03-29T01:30:00.000Z', '2026-03-29', '03:30'],
    ['Australia/Lord_Howe', '2026-10-04', '02:15', '2026-10-03T15:45:00.000Z', '2026-10-04', '02:45'],
    // Fall-back fold: the earlier occurrence wins.
    ['America/New_York', '2026-11-01', '01:30', '2026-11-01T05:30:00.000Z', '2026-11-01', '01:30'],
    ['Europe/Berlin', '2026-10-25', '02:30', '2026-10-25T00:30:00.000Z', '2026-10-25', '02:30'],
    ['Australia/Lord_Howe', '2026-04-05', '01:45', '2026-04-04T14:45:00.000Z', '2026-04-05', '01:45'],
    // Quarter-hour offset.
    ['Asia/Kathmandu', '2026-01-16', '00:15', '2026-01-15T18:30:00.000Z', '2026-01-16', '00:15'],
    // Whole skipped day (Apia 2011-12-30): shifts to the next civil day.
    ['Pacific/Apia', '2011-12-30', '12:00', '2011-12-30T22:00:00.000Z', '2011-12-31', '12:00'],
  ];

  it.each(cases)('%s %s %s', (zone, date, time, instant, storedDate, storedTime) => {
    const fields = dates.createDueFields(date, time, zone);
    expect(fields.dueAt).toBe(instant);
    expect(fields.dueDate).toBe(instant);
    expect(fields.dueLocalDate).toBe(storedDate);
    expect(fields.dueLocalTime).toBe(storedTime);
    expect(fields.dueTimeZone).toBe(zone);
    expectConsistentGroup(fields);
    expect(dates.localDateTimeToInstantISO(date, time, zone)).toBe(instant);
  });

  it('getInstantWallPartsInTimeZone reads an instant back in a zone', () => {
    expect(dates.getInstantWallPartsInTimeZone('2026-03-08T07:30:00.000Z', 'America/New_York')).toEqual({
      date: '2026-03-08',
      time: '03:30',
    });
    expect(dates.getInstantWallPartsInTimeZone('garbage', 'UTC')).toBeNull();
  });

  it('getTimeZoneOffsetMs is wall-minus-instant', () => {
    expect(dates.getTimeZoneOffsetMs(new Date('2026-01-15T00:00:00.000Z'), 'Asia/Tokyo')).toBe(
      9 * 3600000,
    );
    expect(dates.getTimeZoneOffsetMs(new Date('2026-01-15T00:00:00.000Z'), 'America/New_York')).toBe(
      -5 * 3600000,
    );
  });
});

describe('createDueFieldsFromInstant / FromDate', () => {
  it('keeps the instant string verbatim and derives wall fields', () => {
    const fields = dates.createDueFieldsFromInstant('2026-03-01T11:00:00.000Z', 'Asia/Tokyo');
    expect(fields).toEqual({
      dueDate: '2026-03-01T11:00:00.000Z',
      dueAt: '2026-03-01T11:00:00.000Z',
      dueLocalDate: '2026-03-01',
      dueLocalTime: '20:00',
      dueTimeZone: 'Asia/Tokyo',
    });
    expect(dates.createDueFieldsFromInstant('garbage', 'UTC')).toEqual(CLEARED);
  });

  it('FromDate formats via the calendar port, then interprets in the given zone', () => {
    const utcCalendar: LocalCalendarPort = {
      formatDateInputValue: (d) => d.toISOString().slice(0, 10),
      formatTimeInputValue: (d) => d.toISOString().slice(11, 16),
      createWallDate: (date, time) => new Date(`${date}T${time}:00.000Z`),
      legacyStoredDueDateToLocalDate: (iso) => new Date(iso),
    };
    const withUtcCalendar = createTaskDates({
      getCurrentTimeZone: () => 'UTC',
      localCalendar: utcCalendar,
    });
    // Wall 2026-03-08 12:00 in New York (EDT, UTC-4) = 16:00Z.
    expect(
      withUtcCalendar.createDueFieldsFromDate(new Date('2026-03-08T12:00:00.000Z'), 'America/New_York'),
    ).toMatchObject({ dueAt: '2026-03-08T16:00:00.000Z', dueLocalTime: '12:00' });
    expect(withUtcCalendar.createDueFieldsFromDate(new Date(Number.NaN))).toEqual(CLEARED);
    expect(withUtcCalendar.createDueFieldsFromDate('2026-03-08')).toEqual(CLEARED);
  });
});

describe('normalizeTaskDueFields precedence (data-compat §2.3)', () => {
  it('no valid due data clears the group', () => {
    expect(dates.normalizeTaskDueFields({})).toEqual(CLEARED);
    expect(
      dates.normalizeTaskDueFields({ dueLocalDate: 'bad', dueAt: 'bad', dueDate: 'bad' }),
    ).toEqual(CLEARED);
  });

  it('a valid dueAt wins outright; local fields are re-derived', () => {
    const fields = dates.normalizeTaskDueFields({
      dueAt: '2026-03-01T11:00:00.000Z',
      dueLocalDate: '2020-01-01',
      dueLocalTime: '00:00',
      dueTimeZone: 'Asia/Tokyo',
    });
    expect(fields).toMatchObject({ dueLocalDate: '2026-03-01', dueLocalTime: '20:00' });
    expectConsistentGroup(fields);
  });

  it('dueLocalDate + dueDate: dueDate is treated as the instant', () => {
    const fields = dates.normalizeTaskDueFields({
      dueLocalDate: '2026-03-08',
      dueLocalTime: '02:30',
      dueDate: '2026-03-09T00:00:00.000Z',
      dueTimeZone: 'UTC',
    });
    expect(fields).toMatchObject({
      dueAt: '2026-03-09T00:00:00.000Z',
      dueLocalDate: '2026-03-09',
      dueLocalTime: '00:00',
    });
  });

  it('dueLocalDate alone: instant computed from wall fields (time defaults to 23:59)', () => {
    expect(
      dates.normalizeTaskDueFields({ dueLocalDate: '2026-03-08', dueTimeZone: 'America/New_York' }),
    ).toMatchObject({ dueLocalTime: '23:59', dueAt: '2026-03-09T03:59:00.000Z' });
  });

  it('dueDate alone: legacy offset-shift path through the calendar port', () => {
    const seen: string[] = [];
    const identityCalendar: LocalCalendarPort = {
      formatDateInputValue: (d) => d.toISOString().slice(0, 10),
      formatTimeInputValue: (d) => d.toISOString().slice(11, 16),
      createWallDate: (date, time) => new Date(`${date}T${time}:00.000Z`),
      legacyStoredDueDateToLocalDate: (iso) => {
        seen.push(iso);
        return new Date(iso);
      },
    };
    const withPort = createTaskDates({
      getCurrentTimeZone: () => 'UTC',
      localCalendar: identityCalendar,
    });
    const fields = withPort.normalizeTaskDueFields({ dueDate: '2026-03-08T07:30:00.000Z' });
    expect(seen).toEqual(['2026-03-08T07:30:00.000Z']);
    expect(fields).toMatchObject({
      dueAt: '2026-03-08T07:30:00.000Z',
      dueLocalDate: '2026-03-08',
      dueLocalTime: '07:30',
      dueTimeZone: 'UTC',
    });
  });

  it('an invalid stored zone becomes the device zone, shifting wall fields', () => {
    const fields = dates.normalizeTaskDueFields({
      dueAt: '2026-03-01T11:00:00.000Z',
      dueTimeZone: 'Bogus/Zone',
    });
    expect(fields).toMatchObject({ dueTimeZone: 'UTC', dueLocalTime: '11:00' });
  });
});

describe('due readers', () => {
  const task = dates.createDueFields('2026-03-08', '02:30', 'America/New_York');

  it('prefer the instant, re-derived in the task zone', () => {
    expect(dates.getTaskDueInstant(task)).toBe('2026-03-08T07:30:00.000Z');
    expect(dates.getTaskDueDateKey(task)).toBe('2026-03-08');
    expect(dates.getTaskDueTimeValue(task)).toBe('03:30');
    expect(dates.getTaskDueTimeZone(task)).toBe('America/New_York');
    expect(dates.hasTaskDueDate(task)).toBe(true);
    expect(dates.getTaskDueSortValue(task)).toBe(Date.parse('2026-03-08T07:30:00.000Z'));
  });

  it('fall back to stored local fields when no instant exists', () => {
    const localOnly = { dueLocalDate: '2026-03-08', dueLocalTime: '09:15' };
    expect(dates.getTaskDueDateKey(localOnly)).toBe('2026-03-08');
    expect(dates.getTaskDueTimeValue(localOnly)).toBe('09:15');
    expect(dates.getTaskDueTimeValue({ dueLocalDate: '2026-03-08' })).toBe('23:59');
    expect(dates.getTaskDueInstant(localOnly)).toBeNull();
  });

  it('tolerate null/undefined tasks', () => {
    expect(dates.getTaskDueDateKey(null)).toBe('');
    expect(dates.hasTaskDueDate(undefined)).toBe(false);
    expect(dates.getTaskDueSortValue(null)).toBeNull();
    expect(dates.calculateTaskTimeLeft(null, 0)).toBeNull();
  });

  it('calculateTaskTimeLeft returns minutes until due (negative when overdue)', () => {
    const now = Date.parse('2026-03-08T06:30:00.000Z');
    expect(dates.calculateTaskTimeLeft(task, now)).toBe(60);
    expect(dates.calculateTaskTimeLeft(task, new Date(now + 2 * 3600000))).toBe(-60);
  });

  it('normalizeStoredDate keeps parseable strings verbatim', () => {
    expect(dates.normalizeStoredDate('2026-01-01')).toBe('2026-01-01');
    expect(dates.normalizeStoredDate('garbage')).toBeNull();
    expect(dates.normalizeStoredDate(123)).toBeNull();
    expect(dates.isValidDate(new Date())).toBe(true);
    expect(dates.isValidDate(new Date(Number.NaN))).toBe(false);
  });
});

describe('repeat normalization (data-compat §2.5)', () => {
  it('unknown repeat types normalize to none', () => {
    expect(dates.normalizeTaskRepeatType('weekly-days')).toBe('weekly-days');
    expect(dates.normalizeTaskRepeatType('bogus')).toBe('none');
    expect(dates.normalizeTaskRepeatType(null)).toBe('none');
  });

  it('interval is forced to 1 except for custom, where it floors and clamps to 1–365', () => {
    expect(dates.normalizeTaskRepeatInterval('daily', 30)).toBe(1);
    expect(dates.normalizeTaskRepeatInterval('none', 30)).toBe(1);
    expect(dates.normalizeTaskRepeatInterval('custom', 3)).toBe(3);
    expect(dates.normalizeTaskRepeatInterval('custom', 2.9)).toBe(2);
    expect(dates.normalizeTaskRepeatInterval('custom', 0)).toBe(1);
    expect(dates.normalizeTaskRepeatInterval('custom', 999)).toBe(365);
    expect(dates.normalizeTaskRepeatInterval('custom', 'x')).toBe(1);
  });

  it('weekdays dedupe, drop out-of-range, and sort Monday-first', () => {
    expect(dates.normalizeTaskRepeatWeekdays([0, 6, 1, 1, 3])).toEqual([1, 3, 6, 0]);
    expect(dates.normalizeTaskRepeatWeekdays([3, '2', 9, -1, 2.5])).toEqual([2, 3]);
    expect(dates.normalizeTaskRepeatWeekdays('1,3,0')).toEqual([1, 3, 0]);
    expect(dates.normalizeTaskRepeatWeekdays([])).toEqual([]);
    // Legacy quirk, preserved: a non-array empty value splits to [''] → [0].
    expect(dates.normalizeTaskRepeatWeekdays('')).toEqual([0]);
    expect(dates.normalizeTaskRepeatWeekdays(null)).toEqual([0]);
  });

  it('getTaskRepeatRule clears weekdays for non-weekly-days and forces interval', () => {
    expect(
      dates.getTaskRepeatRule({
        repeatType: 'daily',
        repeatInterval: 30,
        repeatWeekdays: [1, 3],
        repeatPaused: true,
      }),
    ).toEqual({ type: 'daily', interval: 1, weekdays: [], paused: true, anchorDay: null });
    expect(dates.getTaskRepeatRule({ repeatType: 'none', repeatPaused: 'yes' })).toEqual({
      type: 'none',
      interval: 1,
      weekdays: [],
      paused: false,
      anchorDay: null,
    });
  });

  it('weekly-days with no stored weekdays falls back to the due weekday, else Monday', () => {
    const friday = dates.createDueFields('2026-03-06', '09:00', 'UTC');
    expect(
      dates.getTaskRepeatRule({ ...friday, repeatType: 'weekly-days', repeatWeekdays: [] })
        .weekdays,
    ).toEqual([5]);
    expect(
      dates.getTaskRepeatRule({ repeatType: 'weekly-days', repeatWeekdays: [] }).weekdays,
    ).toEqual([1]);
  });

  it('hasTaskRepeat reflects the normalized type', () => {
    expect(dates.hasTaskRepeat({ repeatType: 'monthly' })).toBe(true);
    expect(dates.hasTaskRepeat({ repeatType: 'bogus' })).toBe(false);
  });
});

describe('calculateNextRepeatDueFields', () => {
  function next(
    start: string,
    time: string,
    zone: string,
    rule: Partial<RepeatRule> & Pick<RepeatRule, 'type'>,
  ): DueFields {
    const task = dates.createDueFields(start, time, zone);
    return dates.calculateNextRepeatDueFields(task, {
      interval: 1,
      weekdays: [],
      paused: false,
      anchorDay: null,
      ...rule,
    });
  }

  it('daily / weekly / custom advance by whole wall days, keeping time and zone', () => {
    expect(next('2026-03-01', '09:00', 'UTC', { type: 'daily' })).toMatchObject({
      dueLocalDate: '2026-03-02',
      dueLocalTime: '09:00',
    });
    expect(next('2025-12-29', '09:00', 'UTC', { type: 'weekly' }).dueLocalDate).toBe('2026-01-05');
    expect(next('2026-03-05', '09:00', 'UTC', { type: 'custom', interval: 3 }).dueLocalDate).toBe(
      '2026-03-08',
    );
  });

  it('weekly-days lands on the next selected weekday within 1–7 days', () => {
    // 2026-03-06 is a Friday; next Sunday is 2026-03-08.
    expect(
      next('2026-03-06', '09:00', 'UTC', { type: 'weekly-days', weekdays: [0] }).dueLocalDate,
    ).toBe('2026-03-08');
    // Same weekday selected: a full week later, never today.
    expect(
      next('2026-03-06', '09:00', 'UTC', { type: 'weekly-days', weekdays: [5] }).dueLocalDate,
    ).toBe('2026-03-13');
    expect(
      next('2026-03-06', '09:00', 'UTC', { type: 'weekly-days', weekdays: [1, 3] }).dueLocalDate,
    ).toBe('2026-03-09');
  });

  it('monthly clamps to the target month length, including leap years', () => {
    expect(next('2026-01-31', '09:00', 'UTC', { type: 'monthly' }).dueLocalDate).toBe('2026-02-28');
    expect(next('2024-01-31', '09:00', 'UTC', { type: 'monthly' }).dueLocalDate).toBe('2024-02-29');
    expect(next('2026-03-31', '09:00', 'UTC', { type: 'monthly' }).dueLocalDate).toBe('2026-04-30');
    expect(next('2026-12-15', '09:00', 'UTC', { type: 'monthly' }).dueLocalDate).toBe('2027-01-15');
  });

  it('monthly anchor day is preserved across clamped months', () => {
    // Feb 28 occurrence carrying anchor 31 advances to Mar 31, not Mar 28.
    expect(
      next('2026-02-28', '09:00', 'UTC', { type: 'monthly', anchorDay: 31 }).dueLocalDate,
    ).toBe('2026-03-31');
    expect(
      next('2026-04-30', '09:00', 'UTC', { type: 'monthly', anchorDay: 31 }).dueLocalDate,
    ).toBe('2026-05-31');
    expect(
      next('2025-02-28', '09:00', 'UTC', { type: 'monthly', anchorDay: 29 }).dueLocalDate,
    ).toBe('2025-03-29');
    // No anchor: current day is the anchor (first occurrence semantics).
    expect(next('2026-02-28', '09:00', 'UTC', { type: 'monthly' }).dueLocalDate).toBe(
      '2026-03-28',
    );
    expect(dates.getMonthlyAnchorDay({ dueLocalDate: '2026-02-28', repeatAnchorDay: 31 })).toBe(31);
    expect(dates.getMonthlyAnchorDay({ dueLocalDate: '2026-02-28' })).toBe(28);
    expect(
      dates.getTaskRepeatRule({ repeatType: 'monthly', repeatAnchorDay: 99 }).anchorDay,
    ).toBeNull();
  });

  it('monthly-last lands on the last day of next month regardless of start day', () => {
    expect(next('2026-02-28', '09:00', 'UTC', { type: 'monthly-last' }).dueLocalDate).toBe(
      '2026-03-31',
    );
    expect(next('2026-01-15', '09:00', 'UTC', { type: 'monthly-last' }).dueLocalDate).toBe(
      '2026-02-28',
    );
    expect(next('2026-12-15', '09:00', 'UTC', { type: 'monthly-last' }).dueLocalDate).toBe(
      '2027-01-31',
    );
  });

  it('recurrence across a DST transition keeps wall time; gap times shift forward', () => {
    // Daily into the New York spring-forward gap: 02:30 → 03:30 local.
    const gap = next('2026-03-07', '02:30', 'America/New_York', { type: 'daily' });
    expect(gap).toMatchObject({
      dueLocalDate: '2026-03-08',
      dueLocalTime: '03:30',
      dueAt: '2026-03-08T07:30:00.000Z',
      dueTimeZone: 'America/New_York',
    });
    expectConsistentGroup(gap);
    // Daily into the fall-back fold: earlier 01:30 occurrence.
    const fold = next('2026-10-31', '01:30', 'America/New_York', { type: 'daily' });
    expect(fold).toMatchObject({
      dueLocalDate: '2026-11-01',
      dueLocalTime: '01:30',
      dueAt: '2026-11-01T05:30:00.000Z',
    });
    // Ordinary wall time is preserved across the transition (offset changes).
    const ordinary = next('2026-03-07', '10:30', 'America/New_York', { type: 'daily' });
    expect(ordinary).toMatchObject({
      dueLocalDate: '2026-03-08',
      dueLocalTime: '10:30',
      dueAt: '2026-03-08T14:30:00.000Z',
    });
  });

  it('half-hour and quarter-hour zones keep wall time across transitions', () => {
    expect(next('2026-04-04', '10:30', 'Australia/Lord_Howe', { type: 'daily' })).toMatchObject({
      dueLocalDate: '2026-04-05',
      dueLocalTime: '10:30',
      dueAt: '2026-04-05T00:00:00.000Z',
    });
    expect(next('2026-01-15', '00:15', 'Asia/Kathmandu', { type: 'daily' })).toMatchObject({
      dueLocalDate: '2026-01-16',
      dueLocalTime: '00:15',
      dueAt: '2026-01-15T18:30:00.000Z',
    });
  });

  it('an undated task yields cleared fields', () => {
    expect(
      dates.calculateNextRepeatDueFields(
        {},
        { type: 'daily', interval: 1, weekdays: [], paused: false, anchorDay: null },
      ),
    ).toEqual(CLEARED);
  });

});

describe('systemLocalCalendar port', () => {
  it('formats device-local dates/times and builds wall dates', () => {
    const local = new Date(2026, 2, 8, 9, 5);
    expect(systemLocalCalendar.formatDateInputValue(local)).toBe('2026-03-08');
    expect(systemLocalCalendar.formatTimeInputValue(local)).toBe('09:05');
    expect(systemLocalCalendar.createWallDate('2026-03-08', '09:05')?.getTime()).toBe(
      local.getTime(),
    );
    expect(systemLocalCalendar.createWallDate('garbage', '09:05')).toBeNull();
    expect(typeof systemLocalCalendar.getCurrentTimeZone()).toBe('string');
  });

  it('legacyStoredDueDateToLocalDate shifts by the device offset (verbatim legacy)', () => {
    const iso = '2026-03-08T07:30:00.000Z';
    const shifted = systemLocalCalendar.legacyStoredDueDateToLocalDate(iso);
    expect(shifted.getTime()).toBe(
      Date.parse(iso) - new Date(iso).getTimezoneOffset() * 60000,
    );
  });
});

describe('years 0100–0999 and the 9999 boundary', () => {
  it('pads years to 4 digits in every date key', () => {
    const local = new Date(0);
    local.setFullYear(100, 0, 15);
    expect(systemLocalCalendar.formatDateInputValue(local)).toBe('0100-01-15');
    local.setFullYear(999, 11, 31);
    expect(systemLocalCalendar.formatDateInputValue(local)).toBe('0999-12-31');
    expect(dates.normalizeDueDateValue('0100-01-15')).toBe('0100-01-15');
    const fields = dates.createDueFields('0100-01-15', '10:00', 'UTC');
    expect(fields.dueLocalDate).toBe('0100-01-15');
    expectConsistentGroup(fields);
    expect(
      dates.getInstantWallPartsInTimeZone('0999-06-15T12:00:00.000Z', 'UTC'),
    ).toEqual({ date: '0999-06-15', time: '12:00' });
  });

  it('getDaysInMonth treats years 0–99 literally (setUTCFullYear, not Date.UTC)', () => {
    // Year 0 is a leap year proleptically; Date.UTC(0, …) would read
    // it as 1900 (not leap) and answer 28.
    expect(dates.getDaysInMonth(0, 1)).toBe(29);
    expect(dates.getDaysInMonth(100, 1)).toBe(28);
    expect(dates.getDaysInMonth(400, 1)).toBe(29);
  });

  it('next-repeat past 9999-12-31 clamps instead of clearing the due group', () => {
    const task = dates.createDueFields('9999-12-31', '09:00', 'UTC');
    const next = dates.calculateNextRepeatDueFields(task, {
      type: 'daily', interval: 1, weekdays: [], paused: false, anchorDay: null,
    });
    expect(next.dueLocalDate).toBe('9999-12-31');
    expectConsistentGroup(next);
    const monthly = dates.calculateNextRepeatDueFields(
      dates.createDueFields('9999-12-15', '09:00', 'UTC'),
      { type: 'monthly', interval: 1, weekdays: [], paused: false, anchorDay: null },
    );
    expect(monthly.dueLocalDate).toBe('9999-12-31');
  });
});
