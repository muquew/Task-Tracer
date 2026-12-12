/**
 * Canonical record shapes shared with Task Tracer v5.3.0.
 * Lives in domain/ (not data/) so domain logic and the persistence
 * layer share one definition with a one-way dependency: data/
 * imports these types, domain/ never imports from data/.
 * Contract: task-tracer-audit/data-compat.md. The rewrite reads and
 * writes the same IndexedDB database (TaskTrackerDB v2) and the same
 * backup format (2.4), so these types are a compatibility surface —
 * do not rename fields.
 */

export type RepeatType =
  | 'none'
  | 'daily'
  | 'weekly'
  | 'weekly-days'
  | 'monthly'
  | 'monthly-last'
  | 'custom';

export interface Subtask {
  id: number;
  text: string;
  completed: boolean;
  /** Unknown fields from other builds round-trip untouched. */
  [key: string]: unknown;
}

/** The 29-field task record, always fully present on v5.3.0 records,
 * plus optional fields added since (repeatAnchorDay,
 * reminderRepeatCount, reminderSound, reminderVibration,
 * returnedFromFocusDate).
 * Optional fields are absent when unset, so 5.3.0 backups round-trip
 * byte-identical and 5.3.0 reads newer records ignoring them. */
export interface Task {
  id: number;
  name: string;
  description: string;
  /** Plain name string; '' = unassigned / Inbox. No project entity. */
  project: string;
  tags: string[];
  /** Legacy mirror of dueAt (identical string when set). Indexed in IDB. */
  dueDate: string | null;
  dueAt: string | null;
  dueLocalDate: string | null; // YYYY-MM-DD in dueTimeZone
  dueLocalTime: string | null; // HH:MM 24h in dueTimeZone
  dueTimeZone: string | null; // IANA zone
  /** Minutes before due instant; -1 = off. */
  reminderOffset: number;
  /** Re-remind interval in minutes; <= 0 = once. */
  reminderRepeat: number;
  repeatType: RepeatType;
  /** 1–365, only meaningful for repeatType 'custom'. */
  repeatInterval: number;
  /** 0 = Sunday … 6 = Saturday; only for 'weekly-days'. */
  repeatWeekdays: number[];
  repeatPaused: boolean;
  /** Monthly anchor day-of-month (1–31); absent = derive from due date.
   * Preserved across clamped months: Jan 31 → Feb 28 → Mar 31. */
  repeatAnchorDay?: number | undefined;
  repeatSourceId: number | null;
  repeatCreatedFrom: number | null;
  nextRepeatTaskId: number | null;
  snoozedUntil: string | null;
  lastReminderAt: string | null;
  /** Repeat deliveries already made (first delivery excluded); absent = 0.
   * Repeats stop after 10 or 24h past due, whichever comes first. */
  reminderRepeatCount?: number | undefined;
  /** Per-task reminder sound opt-in (decision 5); only `true` is
   * stored, absent = off. The global setting can also enable sound
   * for every task — either one turns this task's chime on. */
  reminderSound?: boolean | undefined;
  /** Per-task reminder vibration opt-in; same contract as above. */
  reminderVibration?: boolean | undefined;
  subtasks: Subtask[];
  completed: boolean;
  completedAt: string | null;
  archived: boolean;
  archivedAt: string | null;
  /** Today-plan date, device-local YYYY-MM-DD. */
  focusDate: string | null;
  /** Planned date a stale plan was returned from at day rollover
   * (focusDate cleared, decision 4). Present only while the task
   * waits unplanned after having been planned before, so the
   * choose sheet can surface it as carryover; cleared when the
   * user plans/unplans it again. Absent = never returned. */
  returnedFromFocusDate?: string | undefined;
  createdAt: string;
  /** Manual-sort position; new tasks get max + 10000. */
  order: number;
  /** Unknown fields from other builds round-trip untouched. */
  [key: string]: unknown;
}

export type SavedViewFilter =
  | 'all'
  | 'active'
  | 'completed'
  | 'archived'
  | 'overdue'
  | 'no-deadline';

export type SavedViewSort = 'smart' | 'created-desc' | 'due-asc' | 'alpha-asc' | 'manual';

/** Legacy 'timeline'/'stats' values normalize to 'list' on read. */
export type SavedViewMode = 'list' | 'calendar';

export type ProjectFilter =
  | { kind: 'all' }
  | { kind: 'unassigned' }
  | { kind: 'project'; name: string };

export interface SavedView {
  id: string;
  name: string;
  searchQuery: string;
  filter: SavedViewFilter;
  /** Object form; legacy builds stored a bare string — readers accept both. */
  projectFilter: ProjectFilter | string;
  sort: SavedViewSort;
  viewMode: SavedViewMode;
  /** Unknown fields from other builds round-trip untouched. */
  [key: string]: unknown;
}

export interface SavedViewInput {
  name: string;
  searchQuery: string;
  filter: SavedViewFilter;
  projectFilter: ProjectFilter | string;
  sort: SavedViewSort;
  viewMode: SavedViewMode;
}
