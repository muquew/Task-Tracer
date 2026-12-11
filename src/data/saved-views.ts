/**
 * Saved views (§3.4): normalization, snapshot identity, merge planning, and
 * project-rename reference rewriting. Storage lives in repository.ts; the
 * transfer file format (1.1) lives in backup.ts.
 */
import {
  normalizeProject,
  normalizeSearchQuery,
  renameProjectQuery,
  type NormalizeOptions,
} from './normalize';
import type { ProjectFilter, SavedView, SavedViewFilter, SavedViewMode, SavedViewSort } from '../domain/types';

export const MAX_SAVED_VIEWS = 12;

export interface SavedViewOptions extends NormalizeOptions {
  /** Localized default name for nameless views; receives the view index. */
  defaultName?: (index: number) => string;
}

const VALID_FILTERS = new Set<string>(['all', 'active', 'completed', 'archived', 'overdue', 'no-deadline']);
const VALID_SORTS = new Set<string>(['smart', 'created-desc', 'due-asc', 'alpha-asc', 'manual']);
// 'timeline'/'stats' are dead legacy modes: anything but 'calendar'
// (including those) normalizes to 'list' on read.
const VALID_MODES = new Set<string>(['list', 'calendar']);

/** Canonical decoder for both object and legacy string project filters. */
function normalizeProjectFilter(value: unknown): ProjectFilter {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (record.kind === 'unassigned') return { kind: 'unassigned' };
    if (record.kind === 'project') {
      const name = normalizeProject(record.name);
      if (name) return { kind: 'project', name };
    }
    return { kind: 'all' };
  }
  if (value === '__none__') return { kind: 'unassigned' };
  if (value === 'all' || !value) return { kind: 'all' };
  const name = normalizeProject(value);
  return name ? { kind: 'project', name } : { kind: 'all' };
}

export function isValidProjectFilter(value: unknown): value is ProjectFilter {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.kind === 'all' || record.kind === 'unassigned') return Object.keys(record).length === 1;
  return (
    record.kind === 'project' &&
    Object.keys(record).length === 2 &&
    typeof record.name === 'string' &&
    !!record.name &&
    record.name === normalizeProject(record.name)
  );
}

function projectFilterKey(value: unknown): string {
  return JSON.stringify(normalizeProjectFilter(value));
}

interface SavedViewSnapshot {
  searchQuery: string;
  filter: SavedViewFilter;
  projectFilter: ProjectFilter;
  sort: SavedViewSort;
  viewMode: SavedViewMode;
}

/** Snapshot fields with projectFilter always in object form. */
export function normalizeSavedViewSnapshot(view: Record<string, unknown>): SavedViewSnapshot {
  return {
    searchQuery: normalizeSearchQuery(view.searchQuery || ''),
    filter: (VALID_FILTERS.has(view.filter as string) ? view.filter : 'active') as SavedViewFilter,
    projectFilter: normalizeProjectFilter(view.projectFilter),
    sort: (VALID_SORTS.has(view.sort as string) ? view.sort : 'smart') as SavedViewSort,
    viewMode: (VALID_MODES.has(view.viewMode as string) ? view.viewMode : 'list') as SavedViewMode,
  };
}

function createSavedViewId(options: SavedViewOptions = {}): string {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  return `view-${now()}-${random().toString(36).slice(2, 8)}`;
}

function normalizeSavedViewId(value: unknown, usedIds: Set<string>, options: SavedViewOptions): string {
  const base = String(value || '').trim() || createSavedViewId(options);
  let id = base;
  let counter = 2;
  while (usedIds.has(id)) id = `${base}-${counter++}`;
  usedIds.add(id);
  return id;
}

function normalizeSavedView(
  view: unknown,
  index: number,
  usedIds: Set<string>,
  options: SavedViewOptions,
): SavedView | null {
  if (!view || typeof view !== 'object') return null;
  const record = view as Record<string, unknown>;
  const id = normalizeSavedViewId(record.id, usedIds, options);
  const defaultName = options.defaultName ?? ((i: number) => `Saved view ${i + 1}`);
  const name =
    String(record.name || '').trim().replace(/\s+/g, ' ').slice(0, 48) || defaultName(index);
  const snapshot = normalizeSavedViewSnapshot(record);
  // Legacy quirk: a non-empty string projectFilter round-trips as a string
  // through load/re-save; it only becomes an object on export or rename.
  const projectFilter =
    typeof record.projectFilter === 'string' && record.projectFilter
      ? record.projectFilter
      : snapshot.projectFilter;
  return { ...record, id, name, ...snapshot, projectFilter };
}

/** Non-array → []; non-object entries dropped; capped at 12. */
export function normalizeSavedViews(rawViews: unknown, options: SavedViewOptions = {}): SavedView[] {
  if (!Array.isArray(rawViews)) return [];
  const usedIds = new Set<string>();
  return rawViews
    .map((view, index) => normalizeSavedView(view, index, usedIds, options))
    .filter((view): view is SavedView => view !== null)
    .slice(0, MAX_SAVED_VIEWS);
}

/** Snapshot identity (name and id do not participate). */
export function isSameSavedView(
  a: Pick<SavedView, 'searchQuery' | 'filter' | 'projectFilter' | 'sort' | 'viewMode'>,
  b: Pick<SavedView, 'searchQuery' | 'filter' | 'projectFilter' | 'sort' | 'viewMode'>,
): boolean {
  return (
    a.searchQuery === b.searchQuery &&
    a.filter === b.filter &&
    projectFilterKey(a.projectFilter) === projectFilterKey(b.projectFilter) &&
    a.sort === b.sort &&
    a.viewMode === b.viewMode
  );
}

export interface SavedViewsMergePlan {
  views: SavedView[];
  added: number;
  duplicate: number;
  capacity: number;
}

/**
 * §5.3 merge: snapshot duplicates (against existing or earlier incoming)
 * skipped, total capped at 12, added views get fresh ids. No replace mode.
 */
export function planSavedViewsMerge(
  existing: readonly SavedView[],
  incoming: readonly SavedView[],
  options: SavedViewOptions = {},
): SavedViewsMergePlan {
  const merged = [...existing];
  const seen = [...existing];
  const usedIds = new Set(existing.map((view) => view.id));
  let added = 0;
  let duplicate = 0;
  let capacity = 0;
  for (const view of incoming) {
    if (seen.some((current) => isSameSavedView(current, view))) {
      duplicate++;
      continue;
    }
    seen.push(view);
    if (merged.length >= MAX_SAVED_VIEWS) {
      capacity++;
      continue;
    }
    const normalized = normalizeSavedView(
      { ...view, id: createSavedViewId(options) },
      merged.length,
      usedIds,
      options,
    );
    if (normalized) merged.push(normalized);
    added++;
  }
  return { views: merged, added, duplicate, capacity };
}

/**
 * Rewrite project references inside one saved view (or any object carrying
 * projectFilter / query fields): projectFilter scope and `project:` search
 * terms. `names` is every current project name, longest first.
 */
export function renameProjectReferences<T extends Record<string, unknown>>(
  value: T,
  previous: string,
  next: string,
  names: string[],
): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const updated: Record<string, unknown> = { ...value };
  if ('projectFilter' in value) {
    const scope = normalizeProjectFilter(value.projectFilter);
    if (scope.kind === 'project' && scope.name === previous) {
      updated.projectFilter = { kind: 'project', name: next };
    }
  }
  for (const key of ['rawQuery', 'searchQuery', 'calendarSearchQuery', 'query']) {
    if (typeof value[key] !== 'string') continue;
    const query = renameProjectQuery(value[key] as string, previous, next, names);
    if (query !== value[key]) {
      updated[key] = key === 'rawQuery' ? query : normalizeSearchQuery(query);
    }
  }
  return updated as T;
}
