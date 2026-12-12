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
  TASK_FIELD_LIMITS,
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
  /** Called once per imported task whose fields were truncated to
   * TASK_FIELD_LIMITS, so the import preview can warn. */
  onTruncated?: (index: number) => void;
}

const DEFAULT_TIME = '23:59';
export const ORDER_STEP = 10000;
/** Orders clamp inside this magnitude so max+step arithmetic stays finite and exact. */
export const MAX_TASK_ORDER = 4_000_000_000_000_000;

export function clampTaskOrder(value: number): number {
  return Math.min(MAX_TASK_ORDER, Math.max(-MAX_TASK_ORDER, value));
}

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

/** Blank reminder strings mean off, never 0 (Number('') === 0 would arm
 * a reminder at the due instant). Other values coerce as before. */
function isBlankReminder(value: unknown): boolean {
  return typeof value === 'string' && value.trim() === '';
}

function reminderNumeric(value: unknown): number {
  if (typeof value === 'string' && value.trim() === '') return Number.NaN;
  return typeof value === 'number' || typeof value === 'string'
    ? Number(value)
    : Number.NaN;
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
// Due-date field group (§2.3) — single-sourced from domain/task-dates.
// This module used to carry a second copy of the whole date engine;
// the copies drifted (year padding, UTC year mapping). Now every
// due-field decision delegates to createTaskDates, configured with
// the caller's device zone / default time.
// ---------------------------------------------------------------------------

function deviceTimeZone(options: NormalizeOptions): string {
  return options.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

const datesCache = new Map<string, ReturnType<typeof createTaskDates>>();
function datesFor(options: NormalizeOptions = {}): ReturnType<typeof createTaskDates> {
  const timeZone = deviceTimeZone(options);
  const defaultTime = options.defaultTime || DEFAULT_TIME;
  const key = `${timeZone}|${defaultTime}`;
  let dates = datesCache.get(key);
  if (!dates) {
    if (datesCache.size >= 16) datesCache.clear();
    dates = createTaskDates({ defaultTime, getCurrentTimeZone: () => timeZone });
    datesCache.set(key, dates);
  }
  return dates;
}

/**
 * Due quintuple precedence (§2.3), applied on load and import:
 * valid dueAt wins; else dueLocalDate (+dueDate as instant if present);
 * else legacy dueDate-only via the verbatim legacy shift algorithm.
 * A due group that cannot resolve (hostile instants) clears instead
 * of throwing into load/import.
 */
function normalizeDueFields(
  task: Record<string, unknown>,
  options: NormalizeOptions = {},
): ReturnType<ReturnType<typeof createTaskDates>['normalizeTaskDueFields']> {
  try {
    return datesFor(options).normalizeTaskDueFields(task);
  } catch {
    return datesFor(options).clearDueFields();
  }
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
  const localDate = repeatDates.normalizeDueDateValue(task.dueLocalDate);
  const dateKey = dueAt
    ? repeatDates.getInstantWallPartsInTimeZone(dueAt, task.dueTimeZone)?.date || ''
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
    // Non-scalar text would crash rendering; coerce like import does.
    const text =
      typeof source.text === 'string' || typeof source.text === 'number'
        ? String(source.text)
        : '';
    if (source.id !== id) changed = true;
    if (source.completed !== completed) changed = true;
    if (source.text !== text) changed = true;
    return { ...source, id, text, completed } as Subtask;
  });
  return { subtasks: normalized, changed };
}

/**
 * §2.8: repair stored records, preserving unknown fields. Malformed
 * identity fields (id, name, description, createdAt, order) and
 * reminder magnitudes are coerced/clamped: a string id, object name
 * or 1e15 reminder offset written by another build must not crash
 * rendering or arm an immediate reminder. `changed` tells the caller
 * to write the set back (replaceAll when ids moved, so stale keys
 * under the old id type do not linger).
 */
export function normalizeLoadedTasks(
  tasks: readonly unknown[],
  options: NormalizeOptions = {},
): { tasks: Task[]; changed: boolean } {
  let changed = false;
  // Identity first: numeric-string ids coerce to numbers (IndexedDB
  // keys "1" and 1 are different records), missing/invalid/duplicate
  // ids get fresh ones. Subtask ids share the namespace, so seed the
  // used set with every original id before minting anything.
  const usedIds = new Set<number>();
  const idCounts = new Map<number, number>();
  for (const raw of tasks) {
    const id = normalizeReferenceId(
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>).id : undefined,
    );
    if (id !== null) {
      usedIds.add(id);
      idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    }
  }
  const duplicateIds = new Set(
    [...idCounts].filter(([, count]) => count > 1).map(([id]) => id),
  );
  const assignedIds = new Set<number>();
  const assignId = (value: unknown): number => {
    const id = normalizeReferenceId(value);
    if (id !== null && !assignedIds.has(id)) {
      assignedIds.add(id);
      return id;
    }
    const fresh = createUniqueNumericId(usedIds, options);
    assignedIds.add(fresh);
    return fresh;
  };
  const now = options.now ?? Date.now;
  const fallbackName = options.importedTaskName ?? ((i: number) => `Imported task ${i + 1}`);
  const normalizedTasks = tasks.map((raw, index) => {
    const task: Record<string, unknown> =
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const subtaskResult = normalizeLoadedSubtasks(task.subtasks, options, usedIds);
    const normalized: Record<string, unknown> = { ...task, subtasks: subtaskResult.subtasks };
    if (subtaskResult.changed) changed = true;

    const id = assignId(task.id);
    if (normalized.id !== id) changed = true;
    normalized.id = id;
    const name =
      (typeof task.name === 'string' || typeof task.name === 'number'
        ? String(task.name)
        : ''
      ).trim()
        ? String(task.name)
        : fallbackName(index);
    if (normalized.name !== name) changed = true;
    normalized.name = name;
    const description =
      typeof task.description === 'string' || typeof task.description === 'number'
        ? String(task.description)
        : '';
    if (normalized.description !== description) changed = true;
    normalized.description = description;
    const createdAt = normalizeStoredDate(task.createdAt) || new Date(now()).toISOString();
    if (normalized.createdAt !== createdAt) changed = true;
    normalized.createdAt = createdAt;
    const order = Number.isFinite(Number(task.order))
      ? clampTaskOrder(Number(task.order))
      : (index + 1) * ORDER_STEP;
    if (normalized.order !== order) changed = true;
    normalized.order = order;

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

    // Reminder magnitudes clamp like import (±7 days; repeat at
    // least a minute when positive): a hostile 1e15 offset would
    // otherwise fire immediately for a far-future task, and a
    // sub-minute repeat would spin the reminder engine. Absent
    // fields stay absent (legacy round-trip); present-but-malformed
    // reads as off (-1), except reminderRepeat null → 0 (legacy).
    if ('reminderOffset' in normalized) {
      const raw = normalized.reminderOffset;
      const numeric = reminderNumeric(raw);
      const reminderOffset = Number.isFinite(numeric)
        ? Math.min(10080, Math.max(-10080, numeric))
        : -1;
      if (raw !== reminderOffset) changed = true;
      normalized.reminderOffset = reminderOffset;
    }
    if ('reminderRepeat' in normalized) {
      const raw = normalized.reminderRepeat;
      const numeric = raw === null ? 0 : reminderNumeric(raw);
      const reminderRepeat = !Number.isFinite(numeric)
        ? -1
        : numeric > 0
          ? Math.min(10080, Math.max(1, numeric))
          : numeric;
      if (raw !== reminderRepeat) changed = true;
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
    // Carryover marker: absent stays absent; a valid date string is
    // kept verbatim, anything else drops (never guessed).
    if ('returnedFromFocusDate' in normalized) {
      const returnedFrom = normalizeFocusDate(normalized.returnedFromFocusDate);
      if (returnedFrom === null) {
        if (normalized.returnedFromFocusDate !== undefined) changed = true;
        delete normalized.returnedFromFocusDate;
      } else if (normalized.returnedFromFocusDate !== returnedFrom) {
        normalized.returnedFromFocusDate = returnedFrom;
        changed = true;
      }
    }

    for (const key of ['repeatSourceId', 'repeatCreatedFrom', 'nextRepeatTaskId'] as const) {
      const reference = normalizeReferenceId(normalized[key]);
      // References to a duplicated id are ambiguous; null them
      // rather than chaining onto whichever copy kept the id.
      const value = reference !== null && duplicateIds.has(reference) ? null : reference;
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
): { subtasks: Subtask[]; truncated: boolean } {
  if (!Array.isArray(rawSubtasks)) return { subtasks: [], truncated: false };
  let truncated = false;
  const kept = rawSubtasks
    .map((rawSubtask) => {
      const subtask: Record<string, unknown> =
        rawSubtask && typeof rawSubtask === 'object' ? (rawSubtask as Record<string, unknown>) : {};
      const text = String(subtask.text || '').trim();
      if (text.length > TASK_FIELD_LIMITS.subtaskText) truncated = true;
      return {
        id: normalizeUniqueNumericId(subtask.id, usedIds, options),
        // The text field is `text`, not `name` — empty-text subtasks drop out.
        text: text.slice(0, TASK_FIELD_LIMITS.subtaskText),
        completed: normalizeBoolean(subtask.completed),
      };
    })
    .filter((subtask) => subtask.text);
  if (kept.length > TASK_FIELD_LIMITS.subtasksPerTask) truncated = true;
  return {
    subtasks: kept.slice(0, TASK_FIELD_LIMITS.subtasksPerTask),
    truncated,
  };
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
  // Per-task field caps truncate instead of rejecting the whole
  // file: a backup this app exported (or a legacy record with an
  // overlong field) must always re-import. The preview warns via
  // onTruncated; aggregate caps still reject in data/backup.
  const rawName =
    typeof task.name === 'string' || typeof task.name === 'number'
      ? String(task.name).trim()
      : '';
  const rawDescription =
    typeof task.description === 'string' || typeof task.description === 'number'
      ? String(task.description)
      : '';
  const rawProject = normalizeProject(task.project);
  const rawTags = normalizeTags(task.tags);
  const tags = normalizeTags(
    rawTags.map((tag) => tag.slice(0, TASK_FIELD_LIMITS.tag)),
  ).slice(0, TASK_FIELD_LIMITS.tagsPerTask);
  // Task id first: subtask ids share the namespace and must not win
  // a collision against the task's own id (lineage points at it).
  const id = normalizeId(task.id);
  const subtaskResult = normalizeImportedSubtasks(task.subtasks, options, usedIds);
  if (
    rawName.length > TASK_FIELD_LIMITS.name ||
    rawDescription.length > TASK_FIELD_LIMITS.description ||
    rawProject.length > TASK_FIELD_LIMITS.project ||
    rawTags.length > TASK_FIELD_LIMITS.tagsPerTask ||
    rawTags.some((tag) => tag.length > TASK_FIELD_LIMITS.tag) ||
    subtaskResult.truncated
  ) {
    options.onTruncated?.(index);
  }
  return {
    id,
    // Only scalar names/descriptions survive; objects/arrays would
    // stringify to "[object Object]" / "1,2" in the UI.
    name: rawName.slice(0, TASK_FIELD_LIMITS.name) || fallbackName(index),
    description: rawDescription.slice(0, TASK_FIELD_LIMITS.description),
    project: rawProject.slice(0, TASK_FIELD_LIMITS.project),
    tags,
    ...dueFields,
    // Missing → 15, null → 0 (Number(null) === 0 is finite, preserved
    // quirk), but ''/blank → off (-1): an empty field is "no reminder",
    // not "remind at the due instant". Magnitudes clamp to ±7 days: a
    // hostile 1e15 offset would otherwise fire a reminder immediately
    // for a far-future task, and a sub-minute repeat would spin the
    // reminder engine.
    reminderOffset: isBlankReminder(task.reminderOffset)
      ? -1
      : Number.isFinite(Number(task.reminderOffset))
        ? Math.min(10080, Math.max(-10080, Number(task.reminderOffset)))
        : 15,
    reminderRepeat: isBlankReminder(task.reminderRepeat)
      ? -1
      : Number.isFinite(Number(task.reminderRepeat))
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
    subtasks: subtaskResult.subtasks,
    completed: normalizeBoolean(task.completed),
    completedAt: normalizeStoredDate(task.completedAt),
    archived: normalizeBoolean(task.archived),
    archivedAt: normalizeStoredDate(task.archivedAt),
    focusDate: normalizeFocusDate(task.focusDate),
    ...(normalizeFocusDate(task.returnedFromFocusDate) !== null
      ? { returnedFromFocusDate: normalizeFocusDate(task.returnedFromFocusDate) as string }
      : {}),
    createdAt: normalizeStoredDate(task.createdAt) || new Date(now()).toISOString(),
    // null → 0; missing/NaN → (index + 1) * 10000.
    order: Number.isFinite(Number(task.order)) ? clampTaskOrder(Number(task.order)) : (index + 1) * ORDER_STEP,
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
