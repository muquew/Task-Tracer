import type { RepeatType, Subtask } from '../domain/types';

/** Editor draft persisted to localStorage while dirty (draft recovery). */
export interface Draft {
  target: number | 'new';
  /** Store revision when this draft's task version was loaded; save is
   * refused if data moved on since. Null for new tasks / legacy drafts. */
  baselineRevision: number | null;
  name: string;
  description: string;
  project: string;
  tagsInput: string;
  hasDue: boolean;
  dueDate: string;
  dueTime: string;
  /** User (or prefill) actually chose dueTime, vs the 23:59
   * date-only convention. Gates the default reminder: date-only
   * tasks get none (23:59 − 15min would remind at 23:44). */
  dueTimeExplicit: boolean;
  reminderOffset: number;
  /** User actually chose the reminder; an untouched default follows
   * dueTimeExplicit instead of overriding their pick. */
  reminderExplicit: boolean;
  reminderRepeat: number;
  /** Per-task sound/vibration opt-in (decision 5), default off. */
  reminderSound: boolean;
  reminderVibration: boolean;
  repeatType: RepeatType;
  repeatInterval: number;
  repeatWeekdays: number[];
  repeatPaused: boolean;
  focusDate: string;
  subtasks: Subtask[];
  pendingSubtask: string;
}

const REPEAT_TYPES = new Set<string>([
  'none',
  'daily',
  'weekly',
  'weekly-days',
  'monthly',
  'monthly-last',
  'custom',
]);

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Blank reminder string = off (-1), matching load/import normalize. */
function asReminderNumber(value: unknown, fallback: number): number {
  if (typeof value === 'string' && value.trim() === '') return -1;
  return asFiniteNumber(value, fallback);
}

function asSubtasks(value: unknown): Subtask[] {
  if (!Array.isArray(value)) return [];
  const out: Subtask[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== 'number' || !Number.isFinite(record.id)) continue;
    if (typeof record.text !== 'string') continue;
    out.push({ ...record, id: record.id, text: record.text, completed: Boolean(record.completed) } as Subtask);
  }
  return out;
}

/**
 * Validate a stored draft before the editor touches it. localStorage is
 * user-writable and survives across versions, so a corrupt or legacy
 * shape must never reach `draft.name.trim()` etc. Identity fields
 * (target, name) must be intact or the draft is dropped; everything
 * else coerces to the empty-draft defaults.
 */
export function parseStoredDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const target = record.target;
  if (target !== 'new' && !(typeof target === 'number' && Number.isFinite(target))) {
    return null;
  }
  if (typeof record.name !== 'string') return null;
  const weekdays = Array.isArray(record.repeatWeekdays)
    ? [...new Set(record.repeatWeekdays.filter(
        (d): d is number => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6,
      ))]
    : [];
  return {
    target,
    baselineRevision:
      typeof record.baselineRevision === 'number' && Number.isFinite(record.baselineRevision)
        ? record.baselineRevision
        : null,
    name: record.name,
    description: asString(record.description),
    project: asString(record.project),
    tagsInput: asString(record.tagsInput),
    hasDue: Boolean(record.hasDue),
    dueDate: asString(record.dueDate),
    dueTime: asString(record.dueTime, '23:59') || '23:59',
    // Legacy drafts predate the explicit flags: infer from the
    // values (a non-23:59 time / non-default reminder was chosen;
    // 23:59 + 15 is the ambiguous untouched-default pair).
    dueTimeExplicit:
      typeof record.dueTimeExplicit === 'boolean'
        ? record.dueTimeExplicit
        : (asString(record.dueTime, '23:59') || '23:59') !== '23:59',
    reminderOffset: asReminderNumber(record.reminderOffset, 15),
    reminderExplicit:
      typeof record.reminderExplicit === 'boolean'
        ? record.reminderExplicit
        : asReminderNumber(record.reminderOffset, 15) !== 15,
    reminderRepeat: asReminderNumber(record.reminderRepeat, -1),
    reminderSound: record.reminderSound === true,
    reminderVibration: record.reminderVibration === true,
    repeatType: (REPEAT_TYPES.has(record.repeatType as string)
      ? record.repeatType
      : 'none') as RepeatType,
    repeatInterval: Math.max(1, Math.floor(asFiniteNumber(record.repeatInterval, 1))),
    repeatWeekdays: weekdays.length > 0 ? weekdays : [1],
    repeatPaused: Boolean(record.repeatPaused),
    focusDate: asString(record.focusDate),
    subtasks: asSubtasks(record.subtasks),
    pendingSubtask: asString(record.pendingSubtask),
  };
}
