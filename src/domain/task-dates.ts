/**
 * Due-date field group construction, timezone conversion and recurrence
 * arithmetic. Typed port of legacy-src/app/domain/task-dates.js plus the
 * platform port in legacy-src/app/platform/local-calendar.js.
 *
 * Pure domain logic: no DOM, no storage, no globals. The device calendar
 * and current timezone arrive through explicit ports (see
 * {@link createTaskDates}); {@link systemLocalCalendar} is the opt-in
 * platform implementation. Contract: task-tracer-audit/data-compat.md
 * §2.3 (due fields) and §2.5 (repeat).
 */
import type { RepeatType, Task } from './types';

/** Legacy CONFIG.DEFAULTS.TIME: a due date without a time means 23:59 local. */
const DEFAULT_DUE_TIME = '23:59';

/** The five-field due group (data-compat §2.3): all set together or all null. */
export type DueFields = Pick<
  Task,
  'dueDate' | 'dueAt' | 'dueLocalDate' | 'dueLocalTime' | 'dueTimeZone'
>;

/**
 * Anything carrying (possibly legacy/foreign, possibly malformed) due
 * fields. Values are `unknown` because load/import normalization must
 * tolerate records written by other builds; a canonical {@link Task}
 * is assignable as-is.
 */
interface DueFieldSource {
  readonly dueDate?: unknown;
  readonly dueAt?: unknown;
  readonly dueLocalDate?: unknown;
  readonly dueLocalTime?: unknown;
  readonly dueTimeZone?: unknown;
}

/** Anything carrying repeat fields; same tolerance rationale as above. */
interface RepeatFieldSource extends DueFieldSource {
  readonly repeatType?: unknown;
  readonly repeatInterval?: unknown;
  readonly repeatWeekdays?: unknown;
  readonly repeatPaused?: unknown;
  readonly repeatAnchorDay?: unknown;
}

/** Valid monthly anchor day (1–31), or null when absent/malformed. */
export function normalizeRepeatAnchorDay(value: unknown): number | null {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 31
    ? (value as number)
    : null;
}

/** Normalized repeat rule (data-compat §2.5). */
export interface RepeatRule {
  type: RepeatType;
  /** Days between occurrences; meaningful only for 'custom', else 1. */
  interval: number;
  /** 0 = Sunday … 6 = Saturday, Monday-first order; only for 'weekly-days'. */
  weekdays: number[];
  paused: boolean;
  /** Monthly anchor day-of-month; null = derive from the due date. */
  anchorDay: number | null;
}

/** Wall-clock parts of an instant in a zone: `YYYY-MM-DD` + `HH:MM` (24h). */
interface WallParts {
  date: string;
  time: string;
}

/**
 * Device-local calendar port (legacy platform/local-calendar.js). All
 * "local" semantics in this module go through here so tests and foreign
 * zones stay deterministic.
 */
export interface LocalCalendarPort {
  formatDateInputValue(date: Date): string;
  formatTimeInputValue(date: Date): string;
  createWallDate(date: string, time: string): Date | null;
  legacyStoredDueDateToLocalDate(iso: string): Date;
}

/** YYYY-MM-DD with the year zero-padded to 4 (years 0100–0999 stay valid keys). */
export function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Epoch ms for UTC wall parts. Date.UTC maps years 0–99 onto 1900–1999,
 * so build via setUTCFullYear, which takes the year literally.
 */
function utcMs(
  year: number,
  monthIndex: number,
  day: number,
  hours = 0,
  minutes = 0,
): number {
  const date = new Date(0);
  date.setUTCHours(hours, minutes, 0, 0);
  date.setUTCFullYear(year, monthIndex, day);
  return date.getTime();
}

/** Platform implementation of the local-calendar port, verbatim from legacy. */
export const systemLocalCalendar: LocalCalendarPort & {
  getCurrentTimeZone(): string;
} = Object.freeze({
  formatDateInputValue(date: Date): string {
    const d = date instanceof Date ? date : new Date(date);
    return formatDateKey(d.getFullYear(), d.getMonth() + 1, d.getDate());
  },
  formatTimeInputValue(date: Date): string {
    const d = date instanceof Date ? date : new Date(date);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  },
  createWallDate(date: string, time: string): Date | null {
    const value = new Date(`${date}T${time}`);
    return Number.isNaN(value.getTime()) ? null : value;
  },
  legacyStoredDueDateToLocalDate(iso: string): Date {
    const date = new Date(iso);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  },
  getCurrentTimeZone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  },
});

interface TaskDatesOptions {
  /** Wall time used when a due date has no (valid) time. Default '23:59'. */
  defaultTime?: string;
  /** Current device zone, used when a zone is missing/invalid. */
  getCurrentTimeZone?: () => string;
  localCalendar?: LocalCalendarPort;
}

export interface TaskDates {
  normalizeDueDateValue(value: unknown): string;
  normalizeDueTimeValue(value: unknown): string;
  normalizeTimeZoneName(value?: unknown): string;
  isValidTimeZoneName(value: unknown): boolean;
  getInstantWallPartsInTimeZone(iso: string, timeZoneName?: unknown): WallParts | null;
  getTimeZoneOffsetMs(instant: Date, timeZoneName?: unknown): number;
  localDateTimeToInstantISO(dateValue: unknown, timeValue?: unknown, timeZoneName?: unknown): string;
  formatDateInputValue(date: Date): string;
  formatTimeInputValue(date: Date): string;
  createWallDate(dateValue: unknown, timeValue?: unknown): Date | null;
  legacyStoredDueDateToLocalDate(iso: string): Date;
  createDueFields(dateValue: unknown, timeValue?: unknown, timeZoneName?: unknown): DueFields;
  clearDueFields(): DueFields;
  normalizeTaskDueFields(task: DueFieldSource): DueFields;
  createDueFieldsFromDate(date: unknown, timeZoneName?: unknown): DueFields;
  createDueFieldsFromInstant(iso: string, timeZoneName?: unknown): DueFields;
  getTaskDueTimeZone(task: DueFieldSource | null | undefined): string;
  getTaskDueDateKey(task: DueFieldSource | null | undefined): string;
  getTaskDueTimeValue(task: DueFieldSource | null | undefined): string;
  hasTaskDueDate(task: DueFieldSource | null | undefined): boolean;
  getTaskDueLocalDate(task: DueFieldSource | null | undefined): Date | null;
  getTaskDueInstant(task: DueFieldSource | null | undefined): string | null;
  getTaskDueSortValue(task: DueFieldSource | null | undefined): number | null;
  calculateTaskTimeLeft(
    task: DueFieldSource | null | undefined,
    now: Date | number | string,
  ): number | null;
  normalizeStoredDate(value: unknown): string | null;
  isValidDate(date: unknown): date is Date;
  normalizeTaskRepeatType(value: unknown): RepeatType;
  normalizeTaskRepeatInterval(type: string, value: unknown): number;
  normalizeTaskRepeatWeekdays(value: unknown): number[];
  getTaskRepeatRule(task: RepeatFieldSource): RepeatRule;
  getTaskRepeatWeekdays(task: RepeatFieldSource): number[];
  getWeekdayDisplayIndex(day: number): number;
  hasTaskRepeat(task: RepeatFieldSource): boolean;
  calculateNextRepeatDueFields(task: DueFieldSource, rule: RepeatRule): DueFields;
  getNextWeeklyRepeatDate(date: Date, weekdays: readonly number[]): Date;
  getLastDayOfNextMonth(date: Date): Date;
  addMonthsClamped(date: Date, months: number, anchorDay?: number): Date;
  getMonthlyAnchorDay(task: RepeatFieldSource): number;
  getDaysInMonth(year: number, monthIndex: number): number;
}

const REPEAT_TYPES: readonly string[] = [
  'none',
  'daily',
  'weekly',
  'weekly-days',
  'monthly',
  'monthly-last',
  'custom',
];

/**
 * Build the date domain with explicit ports, mirroring the legacy
 * `TaskDates.create({ defaultTime, getCurrentTimeZone, localCalendar })`.
 * Defaults reproduce the legacy app wiring (23:59, device zone/calendar).
 */
export function createTaskDates(options: TaskDatesOptions = {}): TaskDates {
  const defaultTime = options.defaultTime ?? DEFAULT_DUE_TIME;
  const getCurrentTimeZone =
    options.getCurrentTimeZone ?? systemLocalCalendar.getCurrentTimeZone;
  const localCalendar = options.localCalendar ?? systemLocalCalendar;
  const timeZoneValidity = new Map<string, boolean>();
  const timeZonePartFormatters = new Map<string, Intl.DateTimeFormat>();

  function normalizeDueDateValue(value: unknown): string {
    const text = String(value || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
    const [year, month, day] = text.split('-').map(Number) as [number, number, number];
    if (year < 100) return '';
    const date = new Date(`${text}T12:00:00.000Z`);
    if (Number.isNaN(date.getTime())) return '';
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) {
      return '';
    }
    return text;
  }

  function normalizeDueTimeValue(value: unknown): string {
    const text = String(value || '').trim();
    if (!/^\d{2}:\d{2}$/.test(text)) return '';
    const [hours, minutes] = text.split(':').map(Number) as [number, number];
    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return '';
    return text;
  }

  function normalizeTimeZoneName(value?: unknown): string {
    const timeZone =
      typeof value === 'string' && value.trim() ? value.trim() : getCurrentTimeZone();
    return isValidTimeZoneName(timeZone) ? timeZone : getCurrentTimeZone();
  }

  function isValidTimeZoneName(value: unknown): boolean {
    if (typeof value !== 'string' || !value || value.length > 128) return false;
    const cached = timeZoneValidity.get(value);
    if (cached !== undefined) return cached;
    let valid = false;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
      valid = true;
    } catch {
      // Invalid zone name; `valid` stays false, as in legacy.
    }
    if (timeZoneValidity.size >= 128) {
      const oldest = timeZoneValidity.keys().next().value;
      if (oldest !== undefined) timeZoneValidity.delete(oldest);
    }
    timeZoneValidity.set(value, valid);
    return valid;
  }

  function getInstantWallPartsInTimeZone(
    iso: string,
    timeZoneName?: unknown,
  ): WallParts | null {
    const instant = new Date(iso);
    if (Number.isNaN(instant.getTime())) return null;
    const timeZone = normalizeTimeZoneName(timeZoneName);
    let formatter = timeZonePartFormatters.get(timeZone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
      if (timeZonePartFormatters.size >= 64) {
        const oldest = timeZonePartFormatters.keys().next().value;
        if (oldest !== undefined) timeZonePartFormatters.delete(oldest);
      }
      timeZonePartFormatters.set(timeZone, formatter);
    }
    const parts = formatter.formatToParts(instant).reduce<Record<string, string>>(
      (acc, part) => {
        if (part.type !== 'literal') acc[part.type] = part.value;
        return acc;
      },
      {},
    );
    if (!parts.year || !parts.month || !parts.day || !parts.hour || !parts.minute) {
      return null;
    }
    return {
      date: formatDateKey(Number(parts.year), Number(parts.month), Number(parts.day)),
      time: `${parts.hour}:${parts.minute}`,
    };
  }

  function getTimeZoneOffsetMs(instant: Date, timeZoneName?: unknown): number {
    const parts = getInstantWallPartsInTimeZone(instant.toISOString(), timeZoneName);
    if (!parts) return 0;
    const [year, month, day] = parts.date.split('-').map(Number) as [number, number, number];
    const [hours, minutes] = parts.time.split(':').map(Number) as [number, number];
    return utcMs(year, month - 1, day, hours, minutes) - instant.getTime();
  }

  function localDateTimeToInstantISO(
    dateValue: unknown,
    timeValue?: unknown,
    timeZoneName: unknown = getCurrentTimeZone(),
  ): string {
    const date = normalizeDueDateValue(dateValue);
    const time = normalizeDueTimeValue(timeValue) || defaultTime;
    const timeZone = normalizeTimeZoneName(timeZoneName);
    const wallTime = new Date(`${date}T${time}:00.000Z`).getTime();
    const offsets = new Set(
      [-172800000, 0, 172800000].map((delta) =>
        getTimeZoneOffsetMs(new Date(wallTime + delta), timeZone),
      ),
    );
    const candidates: { instant: number; delta: number }[] = [];
    for (const offset of offsets) {
      const instant = wallTime - offset;
      const actualOffset = getTimeZoneOffsetMs(new Date(instant), timeZone);
      offsets.add(actualOffset);
      candidates.push({ instant, delta: instant + actualOffset - wallTime });
    }
    // Exact wall times: earliest occurrence wins (fall-back fold).
    // Gap wall times (spring forward / skipped day): smallest forward
    // shift wins, so 02:30 in a 02:00→03:00 gap lands at 03:30 local.
    const exact = candidates
      .filter((candidate) => candidate.delta === 0)
      .sort((a, b) => a.instant - b.instant);
    const forward = candidates
      .filter((candidate) => candidate.delta > 0)
      .sort((a, b) => a.delta - b.delta || a.instant - b.instant);
    const selected = exact[0] || forward[0];
    if (!selected) throw new RangeError('Could not resolve the selected local deadline');
    return new Date(selected.instant).toISOString();
  }

  function formatDateInputValue(date: Date): string {
    return localCalendar.formatDateInputValue(date);
  }

  function formatTimeInputValue(date: Date): string {
    return localCalendar.formatTimeInputValue(date);
  }

  function createWallDate(dateValue: unknown, timeValue: unknown = defaultTime): Date | null {
    const dueLocalDate = normalizeDueDateValue(dateValue);
    if (!dueLocalDate) return null;
    const dueLocalTime = normalizeDueTimeValue(timeValue) || defaultTime;
    return localCalendar.createWallDate(dueLocalDate, dueLocalTime);
  }

  function legacyStoredDueDateToLocalDate(iso: string): Date {
    return localCalendar.legacyStoredDueDateToLocalDate(iso);
  }

  function createDueFields(
    dateValue: unknown,
    timeValue?: unknown,
    timeZoneName: unknown = getCurrentTimeZone(),
  ): DueFields {
    const dueLocalDate = normalizeDueDateValue(dateValue);
    if (!dueLocalDate) return clearDueFields();
    const dueLocalTime = normalizeDueTimeValue(timeValue) || defaultTime;
    const dueTimeZone = normalizeTimeZoneName(timeZoneName);
    const dueAt = localDateTimeToInstantISO(dueLocalDate, dueLocalTime, dueTimeZone);
    return createDueFieldsFromInstant(dueAt, dueTimeZone);
  }

  function clearDueFields(): DueFields {
    return {
      dueDate: null,
      dueAt: null,
      dueLocalDate: null,
      dueLocalTime: null,
      dueTimeZone: null,
    };
  }

  function normalizeTaskDueFields(task: DueFieldSource): DueFields {
    const localDate = normalizeDueDateValue(task.dueLocalDate);
    const localTime = normalizeDueTimeValue(task.dueLocalTime);
    const dueAt = normalizeStoredDate(task.dueAt);
    const dueDate = normalizeStoredDate(task.dueDate);
    if (!localDate && !dueAt && !dueDate) return clearDueFields();
    const dueTimeZone = normalizeTimeZoneName(task.dueTimeZone);
    if (dueAt) return createDueFieldsFromInstant(dueAt, dueTimeZone);
    if (localDate) {
      const dueLocalTime = localTime || defaultTime;
      if (dueDate) return createDueFieldsFromInstant(dueDate, dueTimeZone);
      return createDueFields(localDate, dueLocalTime, dueTimeZone);
    }
    if (dueDate) {
      // Oldest legacy shape: reproduce the offset-shift algorithm verbatim
      // (data-compat §2.3 rule 5); do not "fix" it or due times move.
      const legacy = legacyStoredDueDateToLocalDate(dueDate);
      return createDueFields(formatDateInputValue(legacy), formatTimeInputValue(legacy));
    }
    return clearDueFields();
  }

  function createDueFieldsFromDate(
    date: unknown,
    timeZoneName: unknown = getCurrentTimeZone(),
  ): DueFields {
    if (!isValidDate(date)) return clearDueFields();
    return createDueFields(formatDateInputValue(date), formatTimeInputValue(date), timeZoneName);
  }

  function createDueFieldsFromInstant(
    iso: string,
    timeZoneName: unknown = getCurrentTimeZone(),
  ): DueFields {
    const dueTimeZone = normalizeTimeZoneName(timeZoneName);
    const parts = getInstantWallPartsInTimeZone(iso, dueTimeZone);
    if (!parts) return clearDueFields();
    // dueDate mirrors dueAt byte-for-byte; the input string is kept as-is.
    return {
      dueDate: iso,
      dueAt: iso,
      dueLocalDate: parts.date,
      dueLocalTime: parts.time,
      dueTimeZone,
    };
  }

  function getTaskDueTimeZone(task: DueFieldSource | null | undefined): string {
    return normalizeTimeZoneName(task?.dueTimeZone);
  }

  function getTaskDueDateKey(task: DueFieldSource | null | undefined): string {
    const dueAt = getTaskDueInstant(task);
    if (dueAt) return getInstantWallPartsInTimeZone(dueAt, getTaskDueTimeZone(task))?.date || '';
    return normalizeDueDateValue(task?.dueLocalDate);
  }

  function getTaskDueTimeValue(task: DueFieldSource | null | undefined): string {
    const dueAt = getTaskDueInstant(task);
    if (dueAt) {
      return getInstantWallPartsInTimeZone(dueAt, getTaskDueTimeZone(task))?.time || defaultTime;
    }
    return normalizeDueTimeValue(task?.dueLocalTime) || defaultTime;
  }

  function hasTaskDueDate(task: DueFieldSource | null | undefined): boolean {
    return Boolean(getTaskDueDateKey(task));
  }

  function getTaskDueLocalDate(task: DueFieldSource | null | undefined): Date | null {
    return createWallDate(getTaskDueDateKey(task), getTaskDueTimeValue(task));
  }

  function getTaskDueInstant(task: DueFieldSource | null | undefined): string | null {
    return normalizeStoredDate(task?.dueAt) || normalizeStoredDate(task?.dueDate);
  }

  function getTaskDueSortValue(task: DueFieldSource | null | undefined): number | null {
    const dueAt = getTaskDueInstant(task);
    if (dueAt) return new Date(dueAt).getTime();
    const date = getTaskDueLocalDate(task);
    return date ? date.getTime() : null;
  }

  function calculateTaskTimeLeft(
    task: DueFieldSource | null | undefined,
    now: Date | number | string,
  ): number | null {
    const dueAt = getTaskDueInstant(task);
    if (dueAt) return (new Date(dueAt).getTime() - new Date(now).getTime()) / 60000;
    const localDate = getTaskDueLocalDate(task);
    return localDate ? (localDate.getTime() - new Date(now).getTime()) / 60000 : null;
  }

  function normalizeStoredDate(value: unknown): string | null {
    return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
  }

  function isValidDate(date: unknown): date is Date {
    return date instanceof Date && !Number.isNaN(date.getTime());
  }

  function normalizeTaskRepeatType(value: unknown): RepeatType {
    return REPEAT_TYPES.includes(value as string) ? (value as RepeatType) : 'none';
  }

  function normalizeTaskRepeatInterval(type: string, value: unknown): number {
    const interval = Math.floor(Number(value));
    if (type !== 'custom') return 1;
    if (!Number.isFinite(interval)) return 1;
    return Math.min(365, Math.max(1, interval));
  }

  function normalizeTaskRepeatWeekdays(value: unknown): number[] {
    const items: unknown[] = Array.isArray(value) ? value : String(value || '').split(',');
    const seen = new Set<number>();
    return items
      .map(Number)
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6)
      .filter((day) => {
        if (seen.has(day)) return false;
        seen.add(day);
        return true;
      })
      .sort((a, b) => getWeekdayDisplayIndex(a) - getWeekdayDisplayIndex(b));
  }

  function getTaskRepeatRule(task: RepeatFieldSource): RepeatRule {
    const type = normalizeTaskRepeatType(task.repeatType);
    const weekdays = type === 'weekly-days' ? getTaskRepeatWeekdays(task) : [];
    return {
      type,
      interval: normalizeTaskRepeatInterval(type, task.repeatInterval),
      weekdays,
      paused: task.repeatPaused === true,
      anchorDay: normalizeRepeatAnchorDay(task.repeatAnchorDay),
    };
  }

  function getTaskRepeatWeekdays(task: RepeatFieldSource): number[] {
    const weekdays = normalizeTaskRepeatWeekdays(task.repeatWeekdays);
    if (weekdays.length > 0) return weekdays;
    const dueDate = getTaskDueDateKey(task);
    return [dueDate ? new Date(`${dueDate}T00:00:00.000Z`).getUTCDay() : 1];
  }

  function getWeekdayDisplayIndex(day: number): number {
    return day === 0 ? 7 : day;
  }

  function hasTaskRepeat(task: RepeatFieldSource): boolean {
    return getTaskRepeatRule(task).type !== 'none';
  }

  function calculateNextRepeatDueFields(task: DueFieldSource, rule: RepeatRule): DueFields {
    const dateKey = getTaskDueDateKey(task);
    if (!dateKey) return clearDueFields();
    const date = new Date(`${dateKey}T00:00:00.000Z`);
    const time = getTaskDueTimeValue(task);
    const timeZone = getTaskDueTimeZone(task);
    let next: Date;
    if (rule.type === 'weekly-days') {
      next = getNextWeeklyRepeatDate(date, rule.weekdays);
    } else if (rule.type === 'monthly') {
      next = addMonthsClamped(date, 1, rule.anchorDay ?? undefined);
    } else if (rule.type === 'monthly-last') {
      next = getLastDayOfNextMonth(date);
    } else {
      const days = rule.type === 'weekly' ? 7 : rule.type === 'custom' ? rule.interval : 1;
      next = new Date(date);
      next.setUTCDate(next.getUTCDate() + days);
    }
    // Clamp at the last representable due date: a successor past
    // 9999-12-31 would format as a 5-digit year, fail validation and
    // silently spawn undated. Clamped, it stays due 9999-12-31 and
    // the completion toast surfaces that date.
    const nextKey =
      next.getUTCFullYear() > 9999
        ? '9999-12-31'
        : formatDateKey(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
    return createDueFields(nextKey, time, timeZone);
  }

  function getNextWeeklyRepeatDate(date: Date, weekdays: readonly number[]): Date {
    const selected = weekdays.length > 0 ? weekdays : [date.getUTCDay()];
    for (let offset = 1; offset <= 7; offset += 1) {
      const next = new Date(date);
      next.setUTCDate(date.getUTCDate() + offset);
      if (selected.includes(next.getUTCDay())) return next;
    }
    const fallback = new Date(date);
    fallback.setUTCDate(date.getUTCDate() + 7);
    return fallback;
  }

  function getLastDayOfNextMonth(date: Date): Date {
    const next = new Date(date);
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + 1);
    next.setUTCDate(getDaysInMonth(next.getUTCFullYear(), next.getUTCMonth()));
    return next;
  }

  function getMonthlyAnchorDay(task: RepeatFieldSource): number {
    const anchor = normalizeRepeatAnchorDay(task.repeatAnchorDay);
    if (anchor !== null) return anchor;
    const dateKey = getTaskDueDateKey(task);
    return dateKey ? Number(dateKey.slice(8, 10)) : 1;
  }

  function addMonthsClamped(date: Date, months: number, anchorDay?: number): Date {
    const next = new Date(date);
    // Anchor day survives clamped months (Jan 31 → Feb 28 → Mar 31);
    // without an anchor the current day is the anchor.
    const day = normalizeRepeatAnchorDay(anchorDay) ?? next.getUTCDate();
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + months);
    next.setUTCDate(Math.min(day, getDaysInMonth(next.getUTCFullYear(), next.getUTCMonth())));
    return next;
  }

  function getDaysInMonth(year: number, monthIndex: number): number {
    // Day 0 of next month; setUTCFullYear keeps years 0–99 literal
    // (Date.UTC would read them as 1900–1999 and misjudge leap years).
    return new Date(utcMs(year, monthIndex + 1, 0)).getUTCDate();
  }

  return Object.freeze({
    normalizeDueDateValue,
    normalizeDueTimeValue,
    normalizeTimeZoneName,
    isValidTimeZoneName,
    getInstantWallPartsInTimeZone,
    getTimeZoneOffsetMs,
    localDateTimeToInstantISO,
    formatDateInputValue,
    formatTimeInputValue,
    createWallDate,
    legacyStoredDueDateToLocalDate,
    createDueFields,
    clearDueFields,
    normalizeTaskDueFields,
    createDueFieldsFromDate,
    createDueFieldsFromInstant,
    getTaskDueTimeZone,
    getTaskDueDateKey,
    getTaskDueTimeValue,
    hasTaskDueDate,
    getTaskDueLocalDate,
    getTaskDueInstant,
    getTaskDueSortValue,
    calculateTaskTimeLeft,
    normalizeStoredDate,
    isValidDate,
    normalizeTaskRepeatType,
    normalizeTaskRepeatInterval,
    normalizeTaskRepeatWeekdays,
    getTaskRepeatRule,
    getTaskRepeatWeekdays,
    getWeekdayDisplayIndex,
    hasTaskRepeat,
    calculateNextRepeatDueFields,
    getNextWeeklyRepeatDate,
    getLastDayOfNextMonth,
    addMonthsClamped,
    getMonthlyAnchorDay,
    getDaysInMonth,
  });
}
