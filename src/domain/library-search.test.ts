/**
 * User harm prevented: search that silently misses tasks (uppercase
 * queries, projects literally named all/__none__/Unassigned) makes
 * users believe work is lost; a slow query makes the library unusable
 * at real scale.
 */
import { describe, expect, it } from 'vitest';
import { dates } from './dates';
import { queryLibrary } from './library';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from './types';

const NOW = new Date('2026-12-11T09:00:00+09:00');
const OPTS = { now: () => NOW.getTime(), random: () => 0.5 };
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `T${id}`, order: id * 10000, ...overrides }],
    OPTS,
  );
  return task as Task;
}

const base = { searchQuery: '', filter: 'all' as const, projectFilter: { kind: 'all' } as const, sort: 'smart' as const };

describe('library search case + sentinel projects', () => {
  const tasks = [
    makeTask(1, { name: 'Buy ABC milk', project: 'Lab', tags: ['Work'] }),
    makeTask(2, { name: 'plain', project: 'all', tags: [] }),
    makeTask(3, { name: 'none proj', project: '__none__' }),
    makeTask(4, { name: 'unassigned proj', project: 'Unassigned' }),
    makeTask(5, { name: 'no proj', project: '' }),
  ];
  const q = (searchQuery: string) =>
    queryLibrary(tasks, { ...base, searchQuery }, dates, NOW, 'en').map((t) => t.id);
  it('uppercase term matches', () => { expect(q('ABC')).toEqual([1]); });
  it('uppercase qualifier matches', () => { expect(q('Project:Lab')).toEqual([1]); });
  it('uppercase tag matches', () => { expect(q('#WORK')).toEqual([1]); });
  it('project:all finds project literally named all (or everything?)', () => {
    expect(q('project:"all"')).toEqual([2]);
  });
  it('project filter kind project finds sentinel names', () => {
    const byName = (name: string) =>
      queryLibrary(tasks, { ...base, projectFilter: { kind: 'project', name } }, dates, NOW, 'en').map((t) => t.id);
    expect(byName('all')).toEqual([2]);
    expect(byName('__none__')).toEqual([3]);
    expect(byName('Unassigned')).toEqual([4]);
  });
});

describe('library query at 5,000 tasks', () => {
  it('queryLibrary + filterCounts over 5000 tasks is fast', () => {
    const tasks = Array.from({ length: 5000 }, (_, i) =>
      makeTask(i + 1, {
        name: `Task ${i} 任务`,
        project: `P${i % 37}`,
        tags: [`t${i % 53}`],
        dueLocalDate: i % 3 ? '2026-12-12' : null,
        dueLocalTime: '10:00',
      }),
    );
    const start = performance.now();
    const result = queryLibrary(tasks, { ...base, searchQuery: '任务 project:p3' }, dates, NOW, 'zh-CN');
    const elapsed = performance.now() - start;
    expect(result.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(500);
  });
});

describe('search precompute caches', () => {
  it('taskInputNames is memoized by task-set identity', async () => {
    const { taskInputNames } = await import('./library');
    const tasks = [makeTask(1, { project: 'Lab', tags: ['Work'] })];
    expect(taskInputNames(tasks)).toBe(taskInputNames(tasks));
    expect(taskInputNames([...tasks])).not.toBe(taskInputNames(tasks));
    expect(taskInputNames(tasks)).toEqual({ projects: ['Lab'], tags: ['Work'] });
  });

  it('repeated multi-term search stays correct through the haystack cache', () => {
    const tasks = [
      makeTask(1, {
        name: 'Alpha report', description: 'quarterly numbers', project: 'Lab',
        tags: ['Work'], subtasks: [{ id: 50, text: 'check totals', completed: false }],
      }),
      makeTask(2, { name: 'Alpha other', project: 'Home' }),
    ];
    const q = (searchQuery: string) =>
      queryLibrary(tasks, { ...base, searchQuery }, dates, NOW, 'en').map((t) => t.id);
    expect(q('alpha quarterly totals')).toEqual([1]);
    expect(q('alpha quarterly totals')).toEqual([1]);
    expect(q('alpha project:home')).toEqual([2]);
  });
});
