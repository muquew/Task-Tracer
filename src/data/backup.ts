/**
 * Backup / export file formats (§5) and task-import semantics (§6).
 *
 * Task backup: version "2.4" JSON envelope + FNV-1a checksum (checksum.ts).
 * Saved views: separate "1.1" file, retained for data round-trip
 * compatibility (no UI entry points).
 *
 * createTaskBackup is a pure payload builder like the legacy one:
 * pass load-normalized tasks (normalizeLoadedTasks), as the legacy
 * export path does.
 */
import { createChecksum } from './checksum';
import {
  clampTaskOrder,
  MAX_TASK_ORDER,
  normalizeImportedTasks,
  normalizeUniqueNumericId,
  sanitizeDanglingReferences,
  ORDER_STEP,
  type NormalizeOptions,
} from './normalize';
import {
  isValidProjectFilter,
  normalizeSavedViewSnapshot,
  normalizeSavedViews,
  MAX_SAVED_VIEWS,
  type SavedViewOptions,
} from './saved-views';
import type { SavedView, Task } from '../domain/types';

export { createChecksum, createStableHash, stableStringify } from './checksum';

export const BACKUP_FILE_VERSION = '2.4';
export const SAVED_VIEWS_FILE_VERSION = '1.1';
export const SAVED_VIEWS_MAX_BYTES = 1024 * 1024;
/**
 * Import size cap for task backups. A pretty-printed backup runs
 * ~1 KB/task, so 32 MiB covers ~30k tasks while refusing files
 * whose JSON.parse + normalize would freeze/OOM the tab. Checked
 * on the raw text before parsing (the file itself is already read
 * by the caller; this bounds parse/normalize work and memory).
 */
export const TASK_BACKUP_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Structural import caps, checked before normalization so a hostile
 * or accidental mega-file fails with a clear error instead of
 * freezing the tab in normalize/render. Generous against real data:
 * the 32 MiB byte cap already bounds a pretty-printed backup to
 * roughly MAX_IMPORT_TASKS tasks.
 */
export const MAX_IMPORT_TASKS = 30_000;
export const MAX_IMPORT_SUBTASKS_PER_TASK = 1_000;
export const MAX_IMPORT_SUBTASKS_TOTAL = 100_000;
export const MAX_IMPORT_TAGS_PER_TASK = 200;
export const IMPORT_FIELD_LIMITS = {
  name: 5_000,
  description: 50_000,
  project: 1_000,
  tag: 1_000,
  subtaskText: 5_000,
} as const;

function assertImportCaps(rawTasks: readonly unknown[]): void {
  const tooBig = (what: string, max: number): never => {
    throw new BackupFormatError(
      `Task backup exceeds the import limit for ${what} (max ${max})`,
    );
  };
  if (rawTasks.length > MAX_IMPORT_TASKS) tooBig('tasks', MAX_IMPORT_TASKS);
  let subtaskTotal = 0;
  const checkField = (value: unknown, what: string, max: number) => {
    if (
      (typeof value === 'string' || typeof value === 'number') &&
      String(value).length > max
    ) {
      tooBig(what, max);
    }
  };
  for (const raw of rawTasks) {
    if (!raw || typeof raw !== 'object') continue;
    const task = raw as Record<string, unknown>;
    checkField(task.name, 'task name length', IMPORT_FIELD_LIMITS.name);
    checkField(task.description, 'description length', IMPORT_FIELD_LIMITS.description);
    checkField(task.project, 'project name length', IMPORT_FIELD_LIMITS.project);
    if (Array.isArray(task.tags)) {
      if (task.tags.length > MAX_IMPORT_TAGS_PER_TASK) {
        tooBig('tags per task', MAX_IMPORT_TAGS_PER_TASK);
      }
      for (const tag of task.tags) checkField(tag, 'tag length', IMPORT_FIELD_LIMITS.tag);
    }
    if (Array.isArray(task.subtasks)) {
      if (task.subtasks.length > MAX_IMPORT_SUBTASKS_PER_TASK) {
        tooBig('subtasks per task', MAX_IMPORT_SUBTASKS_PER_TASK);
      }
      subtaskTotal += task.subtasks.length;
      if (subtaskTotal > MAX_IMPORT_SUBTASKS_TOTAL) {
        tooBig('subtasks', MAX_IMPORT_SUBTASKS_TOTAL);
      }
      for (const rawSubtask of task.subtasks) {
        if (rawSubtask && typeof rawSubtask === 'object') {
          checkField(
            (rawSubtask as Record<string, unknown>).text,
            'subtask text length',
            IMPORT_FIELD_LIMITS.subtaskText,
          );
        }
      }
    }
  }
}

export type BackupMode = 'backup' | 'emergency-backup' | 'pre-import-backup';

export interface TaskBackupPayload {
  version: string;
  type: string;
  exportId: string;
  date: string;
  app: string;
  schema: { version: string; storage: string; includes: string[] };
  versionNotes: string[];
  tasks: Task[];
  checksum: string;
}

const SCHEMA_INCLUDES = [
  'tasks', 'subtasks', 'projects', 'tags', 'localDueDates', 'exactDueInstants',
  'reminders', 'repeatRules', 'completionDates', 'archiveState', 'todayPlan',
];

// English defaults; the app passes localized notes (they are checksummed).
const DEFAULT_VERSION_NOTES = [
  'Backup 2.4 includes an integrity checksum, export ID, local due dates, exact reminder instants, tasks, subtasks, projects, tags, advanced repeat rules, completion dates, archive state, and today’s plan.',
  'The importer reads the tasks array; older export files remain importable through compatibility rules.',
];
const DEFAULT_EMERGENCY_NOTE =
  'This file was created from an in-memory snapshot in protected storage-unavailable mode. Restore browser storage and import it as soon as practical.';

export interface CreateTaskBackupOptions {
  /** ISO instant of export. Defaults to now. */
  date?: string;
  /** 'indexeddb' normally; 'memory-fallback' for emergency backups. */
  storage?: string;
  /** Localized version notes (2, or 3 for emergency). */
  versionNotes?: string[];
  random?: () => number;
}

export function createTaskBackup(
  tasks: readonly Task[],
  mode: BackupMode = 'backup',
  options: CreateTaskBackupOptions = {},
): TaskBackupPayload {
  const date = options.date ?? new Date().toISOString();
  const random = options.random ?? Math.random;
  const versionNotes = options.versionNotes
    ? [...options.versionNotes]
    : mode === 'emergency-backup'
      ? [...DEFAULT_VERSION_NOTES, DEFAULT_EMERGENCY_NOTE]
      : [...DEFAULT_VERSION_NOTES];
  const payload: Omit<TaskBackupPayload, 'checksum'> = {
    version: BACKUP_FILE_VERSION,
    type: mode,
    exportId: `${mode}-${date.replace(/[^0-9]/g, '').slice(0, 14)}-${random().toString(36).slice(2, 10)}`,
    date,
    app: 'Task Tracer',
    schema: {
      version: BACKUP_FILE_VERSION,
      storage: options.storage ?? (mode === 'emergency-backup' ? 'memory-fallback' : 'indexeddb'),
      includes: [...SCHEMA_INCLUDES],
    },
    versionNotes,
    tasks: [...tasks],
  };
  return { ...payload, checksum: createChecksum(payload) };
}

export function taskBackupFilename(mode: string, date: string): string {
  const stamp = date.replace(/[:.]/g, '-').replace('T', '_').replace('Z', '');
  return `task-tracer_${mode}_${stamp}.json`;
}

// ---------------------------------------------------------------------------
// Task backup import (§6.1 envelopes, §6.3 normalization)
// ---------------------------------------------------------------------------

export class BackupFormatError extends Error {
  constructor(message = 'Unrecognized task backup format') {
    super(message);
    this.name = 'BackupFormatError';
  }
}

export type ChecksumStatus = 'valid' | 'invalid' | 'missing' | 'unavailable';

export interface ParsedTaskBackup {
  /** Import-normalized tasks (whitelist, §6.3). */
  tasks: Task[];
  rawTasks: unknown[];
  envelope: 'array' | 'object';
  /** schema.version ?? version, '' when absent. Any version is accepted. */
  sourceVersion: string;
  compatibilitySteps: { from: string; to: string }[];
  /**
   * invalid/missing never blocks import in the legacy app (replace mode asks
   * for one extra confirmation); the caller decides how to surface it.
   */
  checksumStatus: ChecksumStatus;
  type: string;
  app: string;
}

function getImportTaskArray(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object' && Array.isArray((data as Record<string, unknown>).tasks)) {
    return (data as Record<string, unknown>).tasks as unknown[];
  }
  return null;
}

export function parseTaskBackup(data: unknown, options: NormalizeOptions = {}): ParsedTaskBackup {
  const rawTasks = getImportTaskArray(data);
  if (!rawTasks) throw new BackupFormatError();
  assertImportCaps(rawTasks);
  const tasks = normalizeImportedTasks(rawTasks, options);
  if (Array.isArray(data)) {
    return {
      tasks,
      rawTasks,
      envelope: 'array',
      sourceVersion: '',
      compatibilitySteps: [{ from: 'legacy-array', to: BACKUP_FILE_VERSION }],
      checksumStatus: 'unavailable',
      type: 'legacy-array',
      app: '',
    };
  }
  const source = data as Record<string, unknown>;
  const schema =
    source.schema && typeof source.schema === 'object'
      ? (source.schema as Record<string, unknown>)
      : null;
  const rawVersion = schema?.version ?? source.version ?? '';
  const sourceVersion = rawVersion === undefined || rawVersion === null ? '' : String(rawVersion);
  const compatibilitySteps: { from: string; to: string }[] = [];
  if (sourceVersion && sourceVersion !== BACKUP_FILE_VERSION) {
    compatibilitySteps.push({ from: sourceVersion, to: BACKUP_FILE_VERSION });
  }
  if (!sourceVersion) compatibilitySteps.push({ from: 'unversioned', to: BACKUP_FILE_VERSION });
  const checksum =
    source.checksum !== undefined && source.checksum !== null ? String(source.checksum) : '';
  const checksumStatus: ChecksumStatus = checksum
    ? checksum === createChecksum(source)
      ? 'valid'
      : 'invalid'
    : 'missing';
  return {
    tasks,
    rawTasks,
    envelope: 'object',
    sourceVersion,
    compatibilitySteps,
    checksumStatus,
    type: source.type !== undefined ? String(source.type) : '',
    app: source.app !== undefined && source.app !== null ? String(source.app) : '',
  };
}

export function parseTaskBackupJson(text: string, options: NormalizeOptions = {}): ParsedTaskBackup {
  if (new Blob([text]).size > TASK_BACKUP_MAX_BYTES) {
    throw new BackupFormatError('Task backup file is too large');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupFormatError('Task backup is not valid JSON');
  }
  return parseTaskBackup(data, options);
}

// ---------------------------------------------------------------------------
// Merge preparation (§6.2): conflict key = normalized name
// ---------------------------------------------------------------------------

export type ImportConflictAction = 'keep' | 'skip' | 'replace';

export function normalizeTaskNameForCompare(name: unknown): string {
  return String(name || '').trim().toLowerCase();
}

export interface MergePreparation {
  /** Tasks to put (fresh ids where colliding, order appended, lineage remapped). */
  tasks: Task[];
  /** Existing task ids to delete ('replace' conflicts). */
  idsToDelete: number[];
}

export interface PrepareMergeOptions extends NormalizeOptions {
  /** Per-imported-task-index action overrides. */
  conflictActions?: ReadonlyMap<number, ImportConflictAction>;
  conflictDefault?: ImportConflictAction;
}

/**
 * Pure merge planning against the existing task set. The repository runs
 * this inside the write transaction (mergeImport) so the plan always
 * matches the stored state; it is exported for import previews.
 */
export function prepareImportedTasksForMerge(
  existingTasks: readonly Task[],
  importedTasks: readonly Task[],
  options: PrepareMergeOptions = {},
): MergePreparation {
  const usedIds = new Set<number>();
  for (const task of existingTasks) {
    if (Number.isFinite(Number(task.id))) usedIds.add(Number(task.id));
    for (const subtask of task.subtasks ?? []) {
      if (Number.isFinite(Number(subtask.id))) usedIds.add(Number(subtask.id));
    }
  }
  const existingByName = new Map<string, Task[]>();
  for (const task of existingTasks) {
    const key = normalizeTaskNameForCompare(task.name);
    if (!key) continue;
    const list = existingByName.get(key);
    if (list) list.push(task);
    else existingByName.set(key, [task]);
  }
  const conflictDefault: ImportConflictAction = ['keep', 'skip', 'replace'].includes(
    options.conflictDefault as string,
  )
    ? (options.conflictDefault as ImportConflictAction)
    : 'keep';
  const idsToDelete = new Set<number>();
  const tasksToImport = importedTasks.filter((task, index) => {
    const key = normalizeTaskNameForCompare(task.name);
    const existing = key ? existingByName.get(key) || [] : [];
    if (existing.length === 0) return true;
    const action = options.conflictActions?.get(index) || conflictDefault;
    if (action === 'skip') return false;
    if (action === 'replace') existing.forEach((item) => idsToDelete.add(item.id));
    return true;
  });
  const idMap = new Map<number, number>();
  const remapped = tasksToImport.map((task) => {
    const originalId = Number(task.id);
    const id = normalizeUniqueNumericId(task.id, usedIds, options);
    if (Number.isFinite(originalId)) idMap.set(originalId, id);
    // Subtask ids share the task-id namespace: remint any that collide
    // with existing tasks/subtasks or with each other.
    const subtasks = (task.subtasks ?? []).map((subtask) => ({
      ...subtask,
      id: normalizeUniqueNumericId(subtask.id, usedIds, options),
    }));
    return { ...task, id, subtasks };
  });
  // Loop, not Math.max(...spread): spreading a huge existing set
  // overflows the call stack. Clamp so appended orders stay finite
  // and increasing even against hostile stored order values.
  let maxOrder = 0;
  for (const task of existingTasks) {
    if (Number.isFinite(task.order) && task.order > maxOrder) maxOrder = task.order;
  }
  const orderHeadroom = remapped.length * ORDER_STEP;
  let order =
    Math.min(clampTaskOrder(maxOrder), MAX_TASK_ORDER - orderHeadroom) + ORDER_STEP;
  const survivingExistingIds = new Set(
    existingTasks.map((task) => task.id).filter((id) => !idsToDelete.has(id)),
  );
  const tasks = sanitizeDanglingReferences(
    remapped.map((task) => {
      const mergedTask = { ...task, order };
      order += ORDER_STEP;
      for (const key of ['repeatSourceId', 'repeatCreatedFrom', 'nextRepeatTaskId'] as const) {
        const reference = mergedTask[key];
        if (reference !== null && idMap.has(reference)) mergedTask[key] = idMap.get(reference) as number;
      }
      return mergedTask;
    }),
    survivingExistingIds,
  );
  return { tasks, idsToDelete: [...idsToDelete] };
}

// ---------------------------------------------------------------------------
// Saved-views transfer file (§5.3)
// ---------------------------------------------------------------------------

export interface SavedViewsPayload {
  app: string;
  type: string;
  version: string;
  date: string;
  savedViews: SavedView[];
  checksum: string;
}

export class SavedViewsFormatError extends Error {
  constructor(message = 'Unrecognized saved-views file format') {
    super(message);
    this.name = 'SavedViewsFormatError';
  }
}

/**
 * Export payload with projectFilter always in object form. Throws
 * SavedViewsFormatError if the serialized file would exceed 1 MiB.
 */
export function createSavedViewsBackup(
  views: readonly SavedView[],
  options: { date?: string } & SavedViewOptions = {},
): SavedViewsPayload {
  const savedViews = normalizeSavedViews(views, options).map((view) => ({
    ...view,
    ...normalizeSavedViewSnapshot(view as unknown as Record<string, unknown>),
  }));
  const payload: Omit<SavedViewsPayload, 'checksum'> = {
    app: 'Task Tracer',
    type: 'saved-views',
    version: SAVED_VIEWS_FILE_VERSION,
    date: options.date ?? new Date().toISOString(),
    savedViews,
  };
  const withChecksum: SavedViewsPayload = { ...payload, checksum: createChecksum(payload) };
  if (new Blob([JSON.stringify(withChecksum, null, 2)]).size > SAVED_VIEWS_MAX_BYTES) {
    throw new SavedViewsFormatError('Saved-views file exceeds 1 MiB');
  }
  return withChecksum;
}

export function savedViewsBackupFilename(date: string): string {
  return `task-tracer-saved-views-${date.replace(/[:.]/g, '-')}.json`;
}

/**
 * Strict validation (§5.3): exactly 6 top-level keys, exact app/type,
 * version 1.0 (string projectFilter) or 1.1 (object), parseable date,
 * ≤ 12 views, checksum must verify, each view exactly 7 fields with valid
 * enums. Any failure rejects the whole file. Returns incoming views with
 * snapshot fields normalized (projectFilter in object form).
 */
export function parseSavedViewsBackup(data: unknown): SavedView[] {
  const invalid = (): never => {
    throw new SavedViewsFormatError();
  };
  const fields = ['app', 'type', 'version', 'date', 'savedViews', 'checksum'];
  if (!data || typeof data !== 'object' || Array.isArray(data)) invalid();
  const payload = data as Record<string, unknown>;
  if (Object.keys(payload).length !== fields.length || fields.some((key) => !Object.hasOwn(payload, key))) {
    invalid();
  }
  if (payload.app !== 'Task Tracer' || payload.type !== 'saved-views') invalid();
  if (!['1.0', '1.1'].includes(payload.version as string)) invalid();
  if (typeof payload.date !== 'string' || Number.isNaN(Date.parse(payload.date))) invalid();
  if (!Array.isArray(payload.savedViews) || payload.savedViews.length > MAX_SAVED_VIEWS) invalid();
  if (typeof payload.checksum !== 'string' || payload.checksum !== createChecksum(payload)) invalid();
  const viewFields = ['id', 'name', 'searchQuery', 'filter', 'projectFilter', 'sort', 'viewMode'];
  const incoming: SavedView[] = [];
  for (const rawView of payload.savedViews as unknown[]) {
    if (!rawView || typeof rawView !== 'object' || Array.isArray(rawView)) invalid();
    const view = rawView as Record<string, unknown>;
    if (Object.keys(view).length !== viewFields.length || viewFields.some((key) => !Object.hasOwn(view, key))) {
      invalid();
    }
    if (typeof view.id !== 'string' || !view.id.trim()) invalid();
    if (typeof view.name !== 'string' || !view.name.trim() || view.name.length > 48) invalid();
    if (typeof view.searchQuery !== 'string') invalid();
    if (payload.version === '1.0') {
      if (typeof view.projectFilter !== 'string' || !view.projectFilter.trim()) invalid();
    } else if (!isValidProjectFilter(view.projectFilter)) {
      invalid();
    }
    const snapshot = normalizeSavedViewSnapshot(view);
    // Legacy 'timeline'/'stats' viewModes normalize to 'list' on read
    // instead of rejecting the file; other enums stay strict.
    const legacyMode = view.viewMode === 'timeline' || view.viewMode === 'stats';
    if (
      snapshot.filter !== view.filter ||
      snapshot.sort !== view.sort ||
      (!legacyMode && snapshot.viewMode !== view.viewMode)
    ) {
      invalid();
    }
    incoming.push({
      ...(view as unknown as SavedView),
      name: (view.name as string).trim().replace(/\s+/g, ' '),
      ...snapshot,
    });
  }
  return incoming;
}

export function parseSavedViewsBackupJson(text: string): SavedView[] {
  if (new Blob([text]).size > SAVED_VIEWS_MAX_BYTES) {
    throw new SavedViewsFormatError('Saved-views file exceeds 1 MiB');
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SavedViewsFormatError('Saved-views file is not valid JSON');
  }
  return parseSavedViewsBackup(data);
}
