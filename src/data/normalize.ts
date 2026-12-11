/**
 * Task record normalization, ported from the v5.3.0 legacy code
 * (legacy-src/app/application.js, domain/task-dates.js, domain/task-input.js,
 * platform/local-calendar.js). Contract: task-tracer-audit/data-compat.md §2.
 *
 * Two deliberately different paths:
 * - load normalization (§2.8) repairs stored records in place and preserves
 *   unknown fields (top-level and on subtasks);
 * - import normalization (§6.3) is a whitelist producing the 29 canonical
 *   fields (plus the two optional 6.0.0 fields when valid) and dropping
 *   everything else.
 */
import type { RepeatType, Subtask, Task } from '../domain/types';
import {
  normalizeSearchQuery as domainNormalizeSearchQuery,
  normalizeTaskProject,
  normalizeTaskTags,
  renameProjectQuery as domainRenameProjectQuery,
} from '../domain/task-input';
import { createTaskDates, normalizeRepeatAnchorDay } from '../domain/task-dates';
import { MAX_REMINDER_REPEATS } from '../domain/reminders';
import { createUniqueNumericId } from '../domain/ids';

// Small field normalizers live in the domain layer; re-exported here under
// their data-layer names so existing imports keep working.
export const normalizeProject = normalizeTaskProject;
const normalizeTags = normalizeTaskTags;
export const normalizeSearchQuery = domainNormalizeSearchQuery;
export const renameProjectQuery = (
  query: string,
  previous: string,
  next: string,
  names: string[],
): string => domainRenameProjectQuery(query, previous, next, names);

export interface NormalizeOptions {
  /** Default wall-clock due time when none is stored. Legacy: '23:59'. */
  defaultTime?: string;
  /**
   * Zone treated as the "current device zone" for fallbacks (invalid/missing
   * stored zone, legacy dueDate-only records). Defaults to the device zone.
   */
  timeZone?: string;
  /** Clock for generated ids / imported createdAt. Defaults to Date.now. */
  now?: () => number;
  /** Random source for generated ids. Defaults to Math.random. */
  random?: () => number;
  /** Fallback name for nameless imported tasks (localized in the app). */
  importedTaskName?: (index: number) => string;
  /**
   * Ids of tasks already in the database that imported lineage may
   * legitimately point at (merge import of a partial repeat chain).
   * References to these survive normalization; truly dangling ones
   * are still nulled. Replace-mode callers must re-sanitize without
   * this set before writing.
   */
  externalReferenceIds?: ReadonlySet<number>;
}

const DEFAULT_TIME = '23:59';
export const ORDER_STEP = 10000;

// ---------------------------------------------------------------------------
// Small field normalizers
// ---------------------------------------------------------------------------

function normalizeBoolean(value: unknown, defaultValue = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  return defaultValue;
}

/** Parseable date strings are kept verbatim; anything else becomes null. */
export function normalizeStoredDate(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

/**
 * Reference-id coercion (§2.2): numbers and numeric strings pass (including
 * 0, negatives, non-integers); empty strings / other types / non-finite → null.
 */
function normalizeReferenceId(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Regex-only (§2.4): impossible dates like 2026-02-30 pass through. */
function normalizeFocusDate(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

export function normalizeUniqueNumericId(
  value: unknown,
  usedIds: Set<number>,
  options: NormalizeOptions = {},
): number {
  const id = normalizeReferenceId(value);
  if (id !== null && !usedIds.has(id)) {
    usedIds.add(id);
    return id;
  }
  return createUniqueNumericId(usedIds, options);
}

// ---------------------------------------------------------------------------
// Due-date field group (§2.3) — ported from domain/task-dates.js
// ---------------------------------------------------------------------------

interface DueFields {
  dueDate: string | null;
  dueAt: string | null;
  dueLocalDate: string | null;
  dueLocalTime: string | null;
  dueTimeZone: string | null;
}

function clearDueFields(): DueFields {
  return { dueDate: null, dueAt: null, dueLocalDate: null, dueLocalTime: null, dueTimeZone: null };
}

function normalizeDueDateValue(value: unknown): string {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return '';
  const [year, month, day] = text.split('-').map(Number) as [number, number, number];
  if (year < 100) return '';
  const date = new Date(`${text}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return '';
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  return text;
}

function normalizeDueTimeValue(value: unknown): string {
  const text = String(value || '').trim();
  if (!/^\d{2}:\d{2}$/.test(text)) return '';
  const [hours, minutes] = text.split(':').map(Number) as [number, number];
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return '';
  return text;
}

function deviceTimeZone(options: NormalizeOptions): string {
  return options.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

const timeZoneValidity = new Map<string, boolean>();
const timeZonePartFormatters = new Map<string, Intl.DateTimeFormat>();

function isValidTimeZoneName(value: unknown): boolean {
  if (typeof value !== 'string' || !value || value.length > 128) return false;
  const cached = timeZoneValidity.get(value);
  if (cached !== undefined) return cached;
  let valid = false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    valid = true;
  } catch {
    valid = false;
  }
  if (timeZoneValidity.size >= 128) {
    const oldest = timeZoneValidity.keys().next().value;
    if (oldest !== undefined) timeZoneValidity.delete(oldest);
  }
  timeZoneValidity.set(value, valid);
  return valid;
}

function normalizeTimeZoneName(value: unknown, options: NormalizeOptions = {}): string {
  const timeZone = typeof value === 'string' && value.trim() ? value.trim() : deviceTimeZone(options);
  return isValidTimeZoneName(timeZone) ? timeZone : deviceTimeZone(options);
}

function getInstantWallPartsInTimeZone(
  iso: string,
  timeZoneName: unknown,
  options: NormalizeOptions = {},
): { date: string; time: string } | null {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  const timeZone = normalizeTimeZoneName(timeZoneName, options);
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
  const parts = formatter.formatToParts(instant).reduce<Record<string, string>>((acc, part) => {
    if (part.type !== 'literal') acc[part.type] = part.value;
    return acc;
  }, {});
  if (!parts.year || !parts.month || !parts.day || !parts.hour || !parts.minute) return null;
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function getTimeZoneOffsetMs(instant: Date, timeZoneName: string, options: NormalizeOptions): number {
  const parts = getInstantWallPartsInTimeZone(instant.toISOString(), timeZoneName, options);
  if (!parts) return 0;
  const [year, month, day] = parts.date.split('-').map(Number) as [number, number, number];
  const [hours, minutes] = parts.time.split(':').map(Number) as [number, number];
  return Date.UTC(year, month - 1, day, hours, minutes, 0, 0) - instant.getTime();
}

/**
 * Wall time in a zone → instant. DST-gap wall times shift forward to the
 * first valid instant; ambiguous fall-back times take the earlier occurrence.
 */
function localDateTimeToInstantISO(
  dateValue: unknown,
  timeValue: unknown,
  timeZoneName?: unknown,
  options: NormalizeOptions = {},
): string {
  const date = normalizeDueDateValue(dateValue);
  const time = normalizeDueTimeValue(timeValue) || options.defaultTime || DEFAULT_TIME;
  const timeZone = normalizeTimeZoneName(timeZoneName ?? deviceTimeZone(options), options);
  const wallTime = new Date(`${date}T${time}:00.000Z`).getTime();
  const offsets = new Set(
    [-172800000, 0, 172800000].map((delta) => getTimeZoneOffsetMs(new Date(wallTime + delta), timeZone, options)),
  );
  const candidates: { instant: number; delta: number }[] = [];
  for (const offset of offsets) {
    const instant = wallTime - offset;
    const actualOffset = getTimeZoneOffsetMs(new Date(instant), timeZone, options);
    offsets.add(actualOffset);
    candidates.push({ instant, delta: instant + actualOffset - wallTime });
  }
  const exact = candidates.filter((c) => c.delta === 0).sort((a, b) => a.instant - b.instant);
  const forward = candidates
    .filter((c) => c.delta > 0)
    .sort((a, b) => a.delta - b.delta || a.instant - b.instant);
  const selected = exact[0] || forward[0];
  if (!selected) throw new RangeError('Could not resolve the selected local deadline');
  return new Date(selected.instant).toISOString();
}

function createDueFieldsFromInstant(
  iso: string,
  timeZoneName?: unknown,
  options: NormalizeOptions = {},
): DueFields {
  const dueTimeZone = normalizeTimeZoneName(timeZoneName ?? deviceTimeZone(options), options);
  const parts = getInstantWallPartsInTimeZone(iso, dueTimeZone, options);
  if (!parts) return clearDueFields();
  return { dueDate: iso, dueAt: iso, dueLocalDate: parts.date, dueLocalTime: parts.time, dueTimeZone };
}

function createDueFields(
  dateValue: unknown,
  timeValue: unknown,
  timeZoneName?: unknown,
  options: NormalizeOptions = {},
): DueFields {
  const dueLocalDate = normalizeDueDateValue(dateValue);
  if (!dueLocalDate) return clearDueFields();
  const dueLocalTime = normalizeDueTimeValue(timeValue) || options.defaultTime || DEFAULT_TIME;
  const dueTimeZone = normalizeTimeZoneName(timeZoneName ?? deviceTimeZone(options), options);
  const dueAt = localDateTimeToInstantISO(dueLocalDate, dueLocalTime, dueTimeZone, options);
  return createDueFieldsFromInstant(dueAt, dueTimeZone, options);
}

function formatLocalDateInputValue(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatLocalTimeInputValue(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * Due quintuple precedence (§2.3), applied on load and import:
 * valid dueAt wins; else dueLocalDate (+dueDate as instant if present);
 * else legacy dueDate-only via the verbatim legacy shift algorithm.
 */
function normalizeDueFields(
  task: Record<string, unknown>,
  options: NormalizeOptions = {},
): DueFields {
  const localDate = normalizeDueDateValue(task.dueLocalDate);
  const localTime = normalizeDueTimeValue(task.dueLocalTime);
  const dueAt = normalizeStoredDate(task.dueAt);
  const dueDate = normalizeStoredDate(task.dueDate);
  if (!localDate && !dueAt && !dueDate) return clearDueFields();
  const dueTimeZone = normalizeTimeZoneName(task.dueTimeZone, options);
  if (dueAt) return createDueFieldsFromInstant(dueAt, dueTimeZone, options);
  if (localDate) {
    const dueLocalTime = localTime || options.defaultTime || DEFAULT_TIME;
    if (dueDate) return createDueFieldsFromInstant(dueDate, dueTimeZone, options);
    return createDueFields(localDate, dueLocalTime, dueTimeZone, options);
  }
  if (dueDate) {
    // Oldest legacy shape: shift by -getTimezoneOffset(), format device-local,
    // re-encode in the current zone. Reproduced verbatim — do not "fix".
    const parsed = new Date(dueDate);
    const legacy = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000);
    return createDueFields(
      formatLocalDateInputValue(legacy),
      formatLocalTimeInputValue(legacy),
      undefined,
      options,
    );
  }
  return clearDueFields();
}

// ---------------------------------------------------------------------------
// Repeat fields (§2.5)
// ---------------------------------------------------------------------------

const repeatDates = createTaskDates();

function normalizeRepeatType(value: unknown): RepeatType {
  return repeatDates.normalizeTaskRepeatType(value);
}

function normalizeRepeatInterval(type: RepeatType, value: unknown): number {
  return repeatDates.normalizeTaskRepeatInterval(type, value);
}

function normalizeRepeatWeekdays(value: unknown): number[] {
  return repeatDates.normalizeTaskRepeatWeekdays(value);
}

/** Load-path weekdays: empty weekly-days list falls back to the due weekday, else Monday. */
function loadRepeatWeekdays(task: Record<string, unknown>): number[] {
  const weekdays = normalizeRepeatWeekdays(task.repeatWeekdays);
  if (weekdays.length > 0) return weekdays;
  const dueAt = normalizeStoredDate(task.dueAt) || normalizeStoredDate(task.dueDate);
  const localDate = normalizeDueDateValue(task.dueLocalDate);
  const dateKey = dueAt
    ? getInstantWallPartsInTimeZone(dueAt, task.dueTimeZone)?.date || ''
    : localDate;
  return [dateKey ? new Date(`${dateKey}T00:00:00.000Z`).getUTCDay() : 1];
}

// ---------------------------------------------------------------------------
// Load normalization (§2.8) — preserves unknown fields
// ---------------------------------------------------------------------------

function normalizeLoadedSubtasks(
  subtasks: unknown,
  options: NormalizeOptions,
  usedIds: Set<number> = new Set(),
): { subtasks: Subtask[]; changed: boolean } {
  if (!Array.isArray(subtasks)) return { subtasks: [], changed: Boolean(subtasks) };
  let changed = false;
  const normalized = subtasks.map((subtask) => {
    const source: Record<string, unknown> =
      subtask && typeof subtask === 'object' ? (subtask as Record<string, unknown>) : {};
    const id = normalizeUniqueNumericId(source.id, usedIds, options);
    const completed = normalizeBoolean(source.completed);
    if (source.id !== id) changed = true;
    if (source.completed !== completed) changed = true;
    return { ...source, id, completed } as Subtask;
  });
  return { subtasks: normalized, changed };
}

/**
 * §2.8: repair stored records. Does NOT repair id, name, description,
 * createdAt, order, or reminderOffset, and does not enforce cross-field
 * consistency. `changed` tells the caller to write the set back.
 */
export function normalizeLoadedTasks(
  tasks: readonly unknown[],
  options: NormalizeOptions = {},
): { tasks: Task[]; changed: boolean } {
  let changed = false;
  // Subtask ids share one namespace with task ids (drafts, lineage and
  // minting all key on it): repair cross-task subtask collisions on
  // load instead of letting duplicates persist.
  const usedIds = new Set<number>();
  for (const raw of tasks) {
    const id = normalizeReferenceId(
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>).id : undefined,
    );
    if (id !== null) usedIds.add(id);
  }
  const normalizedTasks = tasks.map((raw) => {
    const task: Record<string, unknown> =
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const subtaskResult = normalizeLoadedSubtasks(task.subtasks, options, usedIds);
    const normalized: Record<string, unknown> = { ...task, subtasks: subtaskResult.subtasks };
    if (subtaskResult.changed) changed = true;

    const dueFields = normalizeDueFields(normalized, options);
    for (const key of ['dueDate', 'dueAt', 'dueLocalDate', 'dueLocalTime', 'dueTimeZone'] as const) {
      if (normalized[key] !== dueFields[key]) {
        normalized[key] = dueFields[key];
        changed = true;
      }
    }

    for (const key of ['completed', 'archived'] as const) {
      const value = normalizeBoolean(normalized[key]);
      if (normalized[key] !== value) {
        normalized[key] = value;
        changed = true;
      }
    }
    for (const key of ['archivedAt', 'completedAt', 'snoozedUntil', 'lastReminderAt'] as const) {
      if (normalized[key] && !normalizeStoredDate(normalized[key])) {
        normalized[key] = null;
        changed = true;
      }
      if (!(key in normalized)) {
        normalized[key] = null;
        changed = true;
      }
    }

    const project = normalizeProject(normalized.project);
    if (normalized.project !== project) {
      normalized.project = project;
      changed = true;
    }
    const tags = normalizeTags(normalized.tags);
    if (!Array.isArray(normalized.tags) || JSON.stringify(normalized.tags) !== JSON.stringify(tags)) {
      normalized.tags = tags;
      changed = true;
    }

    // reminderRepeat is number-coerced (null → 0); reminderOffset untouched.
    if (!Number.isFinite(Number(normalized.reminderRepeat))) {
      normalized.reminderRepeat = -1;
      changed = true;
    } else {
      const reminderRepeat = Number(normalized.reminderRepeat);
      if (normalized.reminderRepeat !== reminderRepeat) changed = true;
      normalized.reminderRepeat = reminderRepeat;
    }

    const repeatType = normalizeRepeatType(normalized.repeatType);
    if (normalized.repeatType !== repeatType) {
      normalized.repeatType = repeatType;
      changed = true;
    }
    const repeatInterval = normalizeRepeatInterval(repeatType, normalized.repeatInterval);
    if (normalized.repeatInterval !== repeatInterval) {
      normalized.repeatInterval = repeatInterval;
      changed = true;
    }
    const repeatWeekdays = repeatType === 'weekly-days' ? loadRepeatWeekdays(normalized) : [];
    if (
      !Array.isArray(normalized.repeatWeekdays) ||
      JSON.stringify(normalized.repeatWeekdays) !== JSON.stringify(repeatWeekdays)
    ) {
      normalized.repeatWeekdays = repeatWeekdays;
      changed = true;
    }
    const repeatPaused = normalized.repeatPaused === true;
    if (normalized.repeatPaused !== repeatPaused) {
      normalized.repeatPaused = repeatPaused;
      changed = true;
    }
    // Optional 6.0.0 fields: absent stays absent (5.3.0 round-trip);
    // present-but-invalid is dropped, never repaired into a guess.
    if ('repeatAnchorDay' in normalized) {
      const anchor = normalizeRepeatAnchorDay(normalized.repeatAnchorDay);
      if (anchor === null || repeatType !== 'monthly') {
        // undefined is how patches clear the field; it is absent-equivalent
        // and must not trigger a load write-back (revision bump).
        if (normalized.repeatAnchorDay !== undefined) changed = true;
        delete normalized.repeatAnchorDay;
      } else if (normalized.repeatAnchorDay !== anchor) {
        normalized.repeatAnchorDay = anchor;
        changed = true;
      }
    }
    if ('reminderRepeatCount' in normalized) {
      const count = normalized.reminderRepeatCount;
      if (!Number.isInteger(count) || (count as number) <= 0) {
        if (count !== undefined) changed = true;
        delete normalized.reminderRepeatCount;
      } else if ((count as number) > MAX_REMINDER_REPEATS) {
        normalized.reminderRepeatCount = MAX_REMINDER_REPEATS;
        changed = true;
      }
    }
    // Per-task sound/vibration opt-in: only literal true is stored;
    // false/invalid/undefined all mean off and are dropped so the
    // field stays absent-when-off (old backups round-trip).
    for (const key of ['reminderSound', 'reminderVibration'] as const) {
      if (key in normalized && normalized[key] !== true) {
        if (normalized[key] !== undefined) changed = true;
        delete normalized[key];
      }
    }

    const focusDate = normalizeFocusDate(normalized.focusDate);
    if (normalized.focusDate !== focusDate) {
      normalized.focusDate = focusDate;
      changed = true;
    }

    for (const key of ['repeatSourceId', 'repeatCreatedFrom', 'nextRepeatTaskId'] as const) {
      const value = normalizeReferenceId(normalized[key]);
      if (normalized[key] !== value) changed = true;
      normalized[key] = value;
    }

    return normalized as Task;
  });
  return { tasks: normalizedTasks, changed };
}

// ---------------------------------------------------------------------------
// Import normalization (§6.3) — whitelist, unknown fields dropped
// ---------------------------------------------------------------------------

function normalizeImportedSubtasks(
  rawSubtasks: unknown,
  options: NormalizeOptions,
  usedIds: Set<number>,
): Subtask[] {
  if (!Array.isArray(rawSubtasks)) return [];
  return rawSubtasks
    .map((rawSubtask) => {
      const subtask: Record<string, unknown> =
        rawSubtask && typeof rawSubtask === 'object' ? (rawSubtask as Record<string, unknown>) : {};
      return {
        id: normalizeUniqueNumericId(subtask.id, usedIds, options),
        // The text field is `text`, not `name` — empty-text subtasks drop out.
        text: String(subtask.text || '').trim(),
        completed: normalizeBoolean(subtask.completed),
      };
    })
    .filter((subtask) => subtask.text);
}

function normalizeImportedTask(
  rawTask: unknown,
  index: number,
  normalizeId: (value: unknown) => number,
  options: NormalizeOptions,
  usedIds: Set<number>,
): Task {
  const task: Record<string, unknown> =
    rawTask && typeof rawTask === 'object' ? (rawTask as Record<string, unknown>) : {};
  const repeatType = normalizeRepeatType(task.repeatType);
  const dueFields = normalizeDueFields(task, options);
  const now = options.now ?? Date.now;
  const fallbackName = options.importedTaskName ?? ((i: number) => `Imported task ${i + 1}`);
  const weekdays = normalizeRepeatWeekdays(task.repeatWeekdays);
  return {
    id: normalizeId(task.id),
    // Only scalar names/descriptions survive; objects/arrays would
    // stringify to "[object Object]" / "1,2" in the UI.
    name:
      (typeof task.name === 'string' || typeof task.name === 'number'
        ? String(task.name).trim()
        : '') || fallbackName(index),
    description:
      typeof task.description === 'string' || typeof task.description === 'number'
        ? String(task.description)
        : '',
    project: normalizeProject(task.project),
    tags: normalizeTags(task.tags),
    ...dueFields,
    // Missing → 15, null/'' → 0 (Number(null) === 0 is finite). Preserved
    // quirk. Magnitudes clamp to ±7 days: a hostile 1e15 offset would
    // otherwise fire a reminder immediately for a far-future task, and
    // a sub-minute repeat would spin the reminder engine.
    reminderOffset: Number.isFinite(Number(task.reminderOffset))
      ? Math.min(10080, Math.max(-10080, Number(task.reminderOffset)))
      : 15,
    reminderRepeat: Number.isFinite(Number(task.reminderRepeat))
      ? Number(task.reminderRepeat) > 0
        ? Math.min(10080, Math.max(1, Number(task.reminderRepeat)))
        : Number(task.reminderRepeat)
      : -1,
    repeatType,
    repeatInterval: normalizeRepeatInterval(repeatType, task.repeatInterval),
    // Import substitutes [1] unconditionally (load uses the due weekday).
    repeatWeekdays: repeatType === 'weekly-days' ? (weekdays.length ? weekdays : [1]) : [],
    repeatPaused: normalizeBoolean(task.repeatPaused),
    ...(repeatType === 'monthly' && normalizeRepeatAnchorDay(task.repeatAnchorDay) !== null
      ? { repeatAnchorDay: normalizeRepeatAnchorDay(task.repeatAnchorDay) as number }
      : {}),
    ...(Number.isInteger(task.reminderRepeatCount) &&
    (task.reminderRepeatCount as number) > 0
      ? {
          reminderRepeatCount: Math.min(
            MAX_REMINDER_REPEATS,
            task.reminderRepeatCount as number,
          ),
        }
      : {}),
    ...(task.reminderSound === true ? { reminderSound: true } : {}),
    ...(task.reminderVibration === true ? { reminderVibration: true } : {}),
    repeatSourceId: normalizeReferenceId(task.repeatSourceId),
    repeatCreatedFrom: normalizeReferenceId(task.repeatCreatedFrom),
    nextRepeatTaskId: normalizeReferenceId(task.nextRepeatTaskId),
    snoozedUntil: normalizeStoredDate(task.snoozedUntil),
    lastReminderAt: normalizeStoredDate(task.lastReminderAt),
    subtasks: normalizeImportedSubtasks(task.subtasks, options, usedIds),
    completed: normalizeBoolean(task.completed),
    completedAt: normalizeStoredDate(task.completedAt),
    archived: normalizeBoolean(task.archived),
    archivedAt: normalizeStoredDate(task.archivedAt),
    focusDate: normalizeFocusDate(task.focusDate),
    createdAt: normalizeStoredDate(task.createdAt) || new Date(now()).toISOString(),
    // null → 0; missing/NaN → (index + 1) * 10000.
    order: Number.isFinite(Number(task.order)) ? Number(task.order) : (index + 1) * ORDER_STEP,
  };
}

/** Null lineage references that point outside the given task set. */
export function sanitizeDanglingReferences(
  tasks: readonly Task[],
  externalIds: ReadonlySet<number> = new Set(),
): Task[] {
  const ids = new Set(tasks.map((task) => Number(task.id)).filter(Number.isFinite));
  for (const id of externalIds) ids.add(id);
  return tasks.map((task) => {
    const sanitized = { ...task };
    for (const key of ['repeatSourceId', 'repeatCreatedFrom', 'nextRepeatTaskId'] as const) {
      if (sanitized[key] === null || sanitized[key] === undefined) {
        sanitized[key] = null;
        continue;
      }
      const value = normalizeReferenceId(sanitized[key]);
      sanitized[key] = value !== null && ids.has(value) ? value : null;
    }
    return sanitized;
  });
}

/**
 * §6.3: whitelist-normalize a raw imported task array. First occurrence of a
 * duplicated id keeps it; later duplicates and missing/invalid ids get fresh
 * ids. Lineage references to duplicated or absent ids are nulled
 * (absent = neither in the file nor in options.externalReferenceIds).
 */
export function normalizeImportedTasks(
  rawTasks: readonly unknown[],
  options: NormalizeOptions = {},
): Task[] {
  const counts = new Map<number, number>();
  for (const rawTask of rawTasks) {
    if (!rawTask || typeof rawTask !== 'object') continue;
    const id = normalizeReferenceId((rawTask as Record<string, unknown>).id);
    if (id === null) continue;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const duplicateIds = new Set([...counts.entries()].filter(([, count]) => count > 1).map(([id]) => id));
  const usedIds = new Set<number>();
  for (const rawTask of rawTasks) {
    const id = normalizeReferenceId(
      rawTask && typeof rawTask === 'object' ? (rawTask as Record<string, unknown>).id : undefined,
    );
    if (id !== null) usedIds.add(id);
  }
  const assignedOriginalIds = new Set<number>();
  const normalizeId = (value: unknown): number => {
    const originalId = normalizeReferenceId(value);
    if (originalId !== null && !assignedOriginalIds.has(originalId)) {
      assignedOriginalIds.add(originalId);
      return originalId;
    }
    return createUniqueNumericId(usedIds, options);
  };
  const tasks = rawTasks.map((rawTask, index) => normalizeImportedTask(rawTask, index, normalizeId, options, usedIds));
  const unambiguous =
    duplicateIds.size === 0
      ? tasks
      : tasks.map((task) => {
          const sanitized = { ...task };
          for (const key of ['repeatSourceId', 'repeatCreatedFrom', 'nextRepeatTaskId'] as const) {
            if (duplicateIds.has(normalizeReferenceId(sanitized[key]) as number)) sanitized[key] = null;
          }
          return sanitized;
        });
  return sanitizeDanglingReferences(unambiguous, options.externalReferenceIds);
}

// ---------------------------------------------------------------------------
// Repeat-lineage repair on deletion (§2.5)
// ---------------------------------------------------------------------------

/**
 * Survivor updates after deleting `ids`: nextRepeatTaskId / repeatCreatedFrom
 * pointing at deleted tasks splice to the next surviving neighbour or null.
 * Ambiguous or cyclic chains are left untouched. repeatSourceId not repaired.
 */
export function getRepeatDeletionUpdates(
  tasks: readonly Task[],
  ids: readonly (number | string)[],
): Task[] {
  const deleted = new Set(
    ids.map(normalizeReferenceId).filter((id): id is number => id !== null),
  );
  const byId = new Map<number, Task>();
  for (const task of tasks) {
    const id = normalizeReferenceId(task.id);
    if (id !== null) byId.set(id, task);
  }
  const next = new Map<number, Set<number>>([...byId.keys()].map((id) => [id, new Set()]));
  const previous = new Map<number, Set<number>>([...byId.keys()].map((id) => [id, new Set()]));
  const addLink = (from: number | null, to: number | null) => {
    if (from === null || to === null || !byId.has(from) || !byId.has(to)) return;
    next.get(from)?.add(to);
    previous.get(to)?.add(from);
  };
  byId.forEach((task, id) => {
    addLink(id, normalizeReferenceId(task.nextRepeatTaskId));
    addLink(normalizeReferenceId(task.repeatCreatedFrom), id);
  });
  const degree = new Map([...previous].map(([id, links]) => [id, links.size]));
  const order = [...degree].filter(([, count]) => count === 0).map(([id]) => id);
  for (let offset = 0; offset < order.length; offset++) {
    const current = order[offset] as number;
    next.get(current)?.forEach((id) => {
      degree.set(id, (degree.get(id) as number) - 1);
      if (degree.get(id) === 0) order.push(id);
    });
  }
  const blocked = new Set([...degree].filter(([, count]) => count > 0).map(([id]) => id));
  const pending = [...blocked];
  while (pending.length) {
    const id = pending.pop() as number;
    [...(next.get(id) ?? []), ...(previous.get(id) ?? [])].forEach((neighbor) => {
      if (blocked.has(neighbor)) return;
      blocked.add(neighbor);
      pending.push(neighbor);
    });
  }
  const resolve = (links: Map<number, Set<number>>, sequence: number[]) => {
    const resolved = new Map<number, number | null | undefined>();
    sequence.forEach((id) => {
      if (!deleted.has(id) || blocked.has(id)) return;
      const candidates = new Set<number>();
      let ambiguous = false;
      links.get(id)?.forEach((neighbor) => {
        const candidate = deleted.has(neighbor) ? resolved.get(neighbor) : neighbor;
        if (candidate === undefined) ambiguous = true;
        else if (candidate !== null) candidates.add(candidate);
      });
      resolved.set(
        id,
        ambiguous || candidates.size > 1 ? undefined : (candidates.values().next().value ?? null),
      );
    });
    return resolved;
  };
  const successors = resolve(next, [...order].reverse());
  const predecessors = resolve(previous, order);
  const updates: Task[] = [];
  byId.forEach((task, id) => {
    if (deleted.has(id) || blocked.has(id)) return;
    const updated = { ...task };
    const fields = [
      ['nextRepeatTaskId', successors],
      ['repeatCreatedFrom', predecessors],
    ] as const;
    for (const [field, resolved] of fields) {
      const reference = normalizeReferenceId(task[field]);
      if (reference !== null && deleted.has(reference) && resolved.has(reference)) {
        const value = resolved.get(reference);
        if (value !== undefined) updated[field] = value;
      }
    }
    if (updated.nextRepeatTaskId !== task.nextRepeatTaskId ||
        updated.repeatCreatedFrom !== task.repeatCreatedFrom) {
      updates.push(updated);
    }
  });
  return updates;
}
