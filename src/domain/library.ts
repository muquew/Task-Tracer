/**
 * Library query logic: search matching, status filters, sorts.
 * Ported from legacy application.js (isTaskVisible / matchesTaskSearch /
 * sortTasks) so saved views and search grammar keep their meaning.
 */
import type { ProjectFilter, SavedViewFilter, SavedViewSort, Task } from './types';
import {
  matchesSearchAlias,
  normalizeSearchQuery,
  normalizeTaskProject,
  normalizeTaskTags,
  parseSearchQuery,
  type ParsedSearchQuery,
  type TaskInputNames,
} from './task-input';
import type { TaskDates } from './task-dates';

interface LibraryQuery {
  searchQuery: string;
  filter: SavedViewFilter;
  projectFilter: ProjectFilter;
  sort: SavedViewSort;
}

const namesCache = new WeakMap<readonly Task[], TaskInputNames>();

/**
 * Known project/tag names for grammar resolution. Cached by task-set
 * identity: capture parsing runs per keystroke and must not rescan
 * every task's project/tags each time. Callers treat it as read-only.
 */
export function taskInputNames(tasks: readonly Task[]): TaskInputNames {
  const cached = namesCache.get(tasks);
  if (cached) return cached;
  const projects = new Set<string>();
  const tags = new Set<string>();
  for (const t of tasks) {
    const p = normalizeTaskProject(t.project);
    if (p) projects.add(p);
    for (const tag of normalizeTaskTags(t.tags)) tags.add(tag);
  }
  const names = { projects: [...projects], tags: [...tags] };
  namesCache.set(tasks, names);
  return names;
}

function relativeDateKey(dates: TaskDates, now: Date, offsetDays: number): string {
  const d = new Date(now);
  d.setDate(d.getDate() + offsetDays);
  return dates.formatDateInputValue(d);
}

/** Minutes until due; null when undated. Negative = overdue. */
function minutesLeft(task: Task, dates: TaskDates, now: Date): number | null {
  return dates.calculateTaskTimeLeft(task, now);
}

function matchesStatus(task: Task, value: string, dates: TaskDates, now: Date): boolean {
  if (matchesSearchAlias(value, ['archived', 'archive', '已归档'])) return task.archived;
  if (matchesSearchAlias(value, ['completed', 'complete', 'done', '已完成']))
    return task.completed && !task.archived;
  if (matchesSearchAlias(value, ['active', 'open', 'todo', '进行中', '未完成']))
    return !task.completed && !task.archived;
  if (matchesSearchAlias(value, ['overdue', 'expired', '已过期', '已逾期', '逾期'])) {
    const left = minutesLeft(task, dates, now);
    return !task.completed && left !== null && left < 0;
  }
  if (matchesSearchAlias(value, ['no-deadline', 'none', 'undated', '无截止日期']))
    return !dates.hasTaskDueDate(task);
  if (matchesSearchAlias(value, ['repeat', 'recurring', '重复']))
    return task.repeatType !== 'none';
  const left = minutesLeft(task, dates, now);
  if (left === null) return false;
  // Legacy status bands: danger ≤3d, warning ≤7d, safe beyond (overdue is
  // its own band and matches none of these three).
  if (matchesSearchAlias(value, ['urgent', 'danger', '紧急'])) return left >= 0 && left <= 4320;
  if (matchesSearchAlias(value, ['warning', 'warn', '警告'])) return left > 4320 && left <= 10080;
  if (matchesSearchAlias(value, ['safe', '安全'])) return left > 10080;
  return false;
}

function matchesDue(task: Task, value: string, dates: TaskDates, now: Date): boolean {
  const dueKey = dates.getTaskDueDateKey(task);
  if (matchesSearchAlias(value, ['no-deadline', 'none', 'undated', '无截止日期'])) return !dueKey;
  if (!dueKey) return false;
  if (matchesSearchAlias(value, ['overdue', 'expired', '已过期', '已逾期', '逾期'])) {
    const left = minutesLeft(task, dates, now);
    return left !== null && left < 0;
  }
  if (matchesSearchAlias(value, ['today', '今天'])) return dueKey === relativeDateKey(dates, now, 0);
  if (matchesSearchAlias(value, ['tomorrow', '明天']))
    return dueKey === relativeDateKey(dates, now, 1);
  if (matchesSearchAlias(value, ['week', '7d', '本周']))
    return dueKey >= relativeDateKey(dates, now, 0) && dueKey <= relativeDateKey(dates, now, 7);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dueKey === value;
  return false;
}

function matchesCompleted(task: Task, value: string, dates: TaskDates, now: Date): boolean {
  if (!task.completed || !task.completedAt) return false;
  const key = dates.formatDateInputValue(new Date(task.completedAt));
  if (value === 'week' || value === '本周')
    return key >= relativeDateKey(dates, now, -6) && key <= relativeDateKey(dates, now, 0);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && key === value;
}

interface PreparedSearch {
  text: string;
  project: string;
  tags: string[];
}

/**
 * Per-task search haystack, precomputed once per task object
 * (tasks are immutable snapshots) instead of rebuilt for every
 * query term on every keystroke.
 */
const searchCache = new WeakMap<Task, PreparedSearch>();
function preparedSearch(task: Task): PreparedSearch {
  const cached = searchCache.get(task);
  if (cached) return cached;
  const tags = normalizeTaskTags(task.tags);
  const prepared: PreparedSearch = {
    text: [
      task.name,
      task.description,
      task.project,
      ...tags,
      ...task.subtasks.map((s) => String(s.text || '').trim()).filter(Boolean),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
    project: normalizeTaskProject(task.project).toLowerCase(),
    tags: tags.map((tag) => tag.toLowerCase()),
  };
  searchCache.set(task, prepared);
  return prepared;
}

function matchesParsedSearch(
  task: Task,
  query: ParsedSearchQuery,
  dates: TaskDates,
  now: Date,
): boolean {
  const { text, project, tags } = preparedSearch(task);
  return (
    query.terms.every((token) => text.includes(token)) &&
    query.projects.every((value) =>
      matchesSearchAlias(value, ['none', 'unassigned', '未分组', '无项目'])
        ? !project
        : project.includes(value),
    ) &&
    query.tags.every((value) => tags.some((tag) => tag.includes(value))) &&
    query.exactProjects.every((value) => project === value) &&
    query.exactTags.every((value) => tags.some((tag) => tag === value)) &&
    query.statuses.every((value) => matchesStatus(task, value, dates, now)) &&
    query.completed.every((value) => matchesCompleted(task, value, dates, now)) &&
    query.due.every((value) => matchesDue(task, value, dates, now))
  );
}

function matchesProjectFilter(task: Task, scope: ProjectFilter): boolean {
  if (scope.kind === 'all') return true;
  const project = normalizeTaskProject(task.project);
  if (scope.kind === 'unassigned') return !project;
  return project === scope.name;
}

/** Legacy isTaskVisible: status/completed search terms override the filter. */
function isTaskVisible(
  task: Task,
  query: LibraryQuery,
  parsed: ParsedSearchQuery | null,
  dates: TaskDates,
  now: Date,
): boolean {
  if (!matchesProjectFilter(task, query.projectFilter)) return false;
  if (parsed && !matchesParsedSearch(task, parsed, dates, now)) return false;
  if (parsed && parsed.statuses.length > 0) {
    const wantsArchived = parsed.statuses.some((v) =>
      matchesSearchAlias(v, ['archived', 'archive', '已归档']),
    );
    return !task.archived || wantsArchived;
  }
  if (parsed && parsed.completed.length > 0 && query.filter === 'all') return true;
  if (query.filter === 'archived') return task.archived;
  if (task.archived) return false;
  switch (query.filter) {
    case 'active':
      return !task.completed;
    case 'completed':
      return task.completed;
    case 'overdue': {
      const left = minutesLeft(task, dates, now);
      return !task.completed && left !== null && left < 0;
    }
    case 'no-deadline':
      return !dates.hasTaskDueDate(task);
    default:
      return true;
  }
}

function sortTasks(
  list: readonly Task[],
  sort: SavedViewSort,
  dates: TaskDates,
  language: string,
): Task[] {
  const l = [...list];
  switch (sort) {
    case 'manual':
      return l.sort((a, b) => a.order - b.order || a.id - b.id);
    case 'created-desc':
      return l.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    case 'due-asc':
      return l.sort((a, b) => {
        const dueA = dates.getTaskDueSortValue(a);
        const dueB = dates.getTaskDueSortValue(b);
        if (dueA === null && dueB !== null) return 1;
        if (dueA !== null && dueB === null) return -1;
        if (dueA === null || dueB === null) return 0;
        return dueA - dueB;
      });
    case 'alpha-asc':
      return l.sort((a, b) => a.name.localeCompare(b.name, language));
    case 'smart':
    default:
      return l.sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const dueA = dates.getTaskDueSortValue(a);
        const dueB = dates.getTaskDueSortValue(b);
        if (dueA === null && dueB !== null) return 1;
        if (dueA !== null && dueB === null) return -1;
        if (dueA !== null && dueB !== null) return dueA - dueB;
        return Date.parse(a.createdAt) - Date.parse(b.createdAt);
      });
  }
}

export function queryLibrary(
  tasks: readonly Task[],
  query: LibraryQuery,
  dates: TaskDates,
  now: Date,
  language: string,
): Task[] {
  // parseSearchQuery expects a lowercased query (field names and terms
  // compare against lowercased task text); saved views were normalized
  // on save, but live typing was not — uppercase searches matched
  // nothing. Normalize here so every caller gets the same semantics.
  const normalizedQuery = normalizeSearchQuery(query.searchQuery);
  const parsed = normalizedQuery
    ? parseSearchQuery(normalizedQuery, taskInputNames(tasks))
    : null;
  return sortTasks(
    tasks.filter((t) => isTaskVisible(t, query, parsed, dates, now)),
    query.sort,
    dates,
    language,
  );
}

/** Counts for the filter chips, scoped to the project filter only. */
export function filterCounts(
  tasks: readonly Task[],
  scope: ProjectFilter,
  dates: TaskDates,
  now: Date,
): Record<SavedViewFilter, number> {
  const scoped = tasks.filter((t) => matchesProjectFilter(t, scope));
  const unarchived = scoped.filter((t) => !t.archived);
  return {
    all: unarchived.length,
    active: unarchived.filter((t) => !t.completed).length,
    completed: unarchived.filter((t) => t.completed).length,
    archived: scoped.filter((t) => t.archived).length,
    overdue: unarchived.filter((t) => {
      const left = minutesLeft(t, dates, now);
      return !t.completed && left !== null && left < 0;
    }).length,
    'no-deadline': unarchived.filter((t) => !dates.hasTaskDueDate(t)).length,
  };
}
