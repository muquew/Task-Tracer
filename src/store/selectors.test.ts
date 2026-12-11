/**
 * Selectors are pure derivations every view renders from; a wrong
 * count or overdue flag is a wrong UI everywhere. Pin the semantics:
 * archived tasks vanish from project summaries, overdue means
 * active + due instant in the past, colors are stable per name.
 */
import { describe, expect, it } from 'vitest';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from '../domain/types';
import {
  currentBackupFreshness,
  isActive,
  isOverdue,
  localDateKey,
  projectColor,
  summarizeProjects,
} from './selectors';

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `T${id}`, order: id * 10000, ...overrides }],
    { now: () => Date.parse('2026-12-11T00:00:00.000Z'), random: () => 0.5 },
  );
  return task as Task;
}

describe('projectColor', () => {
  it('is deterministic and always a palette slot', () => {
    for (const name of ['Work', 'Home', '研究', '', 'a'.repeat(200)]) {
      const color = projectColor(name);
      expect(color).toMatch(/^var\(--proj-[0-7]\)$/);
      expect(projectColor(name)).toBe(color);
    }
  });

  it('spreads distinct names across the palette', () => {
    const colors = new Set(
      Array.from({ length: 64 }, (_, i) => projectColor(`project-${i}`)),
    );
    expect(colors.size).toBeGreaterThanOrEqual(6);
  });
});

describe('localDateKey', () => {
  it('formats the local calendar date, zero-padded', () => {
    expect(localDateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(localDateKey(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });
});

describe('summarizeProjects', () => {
  it('counts active/completed per project, skips archived and project-less', () => {
    const tasks = [
      makeTask(1, { project: 'Work' }),
      makeTask(2, { project: 'Work', completed: true }),
      makeTask(3, { project: 'Work', archived: true }),
      makeTask(4, { project: 'Home' }),
      makeTask(5, { project: 'Home' }),
      makeTask(6, { project: '' }),
      makeTask(7, { project: 'Done', completed: true }),
    ];
    expect(summarizeProjects(tasks)).toEqual([
      { name: 'Home', activeCount: 2, completedCount: 0, totalCount: 2 },
      { name: 'Work', activeCount: 1, completedCount: 1, totalCount: 2 },
      { name: 'Done', activeCount: 0, completedCount: 1, totalCount: 1 },
    ]);
  });

  it('empty input, empty output; ties break by name', () => {
    expect(summarizeProjects([])).toEqual([]);
    const tasks = [makeTask(1, { project: 'B' }), makeTask(2, { project: 'A' })];
    expect(summarizeProjects(tasks).map((p) => p.name)).toEqual(['A', 'B']);
  });
});

describe('isActive / isOverdue', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');
  const past = { dueLocalDate: '2026-12-10', dueLocalTime: '10:00', dueTimeZone: 'UTC' };
  const future = { dueLocalDate: '2026-12-12', dueLocalTime: '10:00', dueTimeZone: 'UTC' };

  it('active means neither completed nor archived', () => {
    expect(isActive(makeTask(1))).toBe(true);
    expect(isActive(makeTask(2, { completed: true }))).toBe(false);
    expect(isActive(makeTask(3, { archived: true }))).toBe(false);
  });

  it('overdue only for active tasks whose due instant passed', () => {
    expect(isOverdue(makeTask(1, past), now)).toBe(true);
    expect(isOverdue(makeTask(2, future), now)).toBe(false);
    expect(isOverdue(makeTask(3), now)).toBe(false);
    expect(isOverdue(makeTask(4, { ...past, completed: true }), now)).toBe(false);
    expect(isOverdue(makeTask(5, { ...past, archived: true }), now)).toBe(false);
  });
});

describe('currentBackupFreshness', () => {
  const base = { tasks: [makeTask(1)], revision: 3, lastBackupAt: null, backupCoverage: null };

  it('no tasks: empty, never due', () => {
    expect(currentBackupFreshness({ ...base, tasks: [] })).toEqual({
      state: 'empty',
      due: false,
    });
  });

  it('tasks but no backup coverage: due-unknown', () => {
    expect(currentBackupFreshness(base).state).toBe('due-unknown');
    expect(currentBackupFreshness(base).due).toBe(true);
  });

  it('coverage at current revision, recent: fresh', () => {
    const date = new Date().toISOString();
    const result = currentBackupFreshness({
      ...base,
      lastBackupAt: Date.parse(date),
      backupCoverage: { date, taskRevision: 3 },
    });
    expect(result).toEqual({ state: 'fresh', due: false, backedUpAt: Date.parse(date) });
  });

  it('coverage behind current revision: due-revision', () => {
    const date = new Date().toISOString();
    const result = currentBackupFreshness({
      ...base,
      lastBackupAt: Date.parse(date),
      backupCoverage: { date, taskRevision: 2 },
    });
    expect(result.state).toBe('due-revision');
    expect(result.due).toBe(true);
  });
});
