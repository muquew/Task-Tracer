import { describe, expect, it } from 'vitest';
import type { Task } from './types';
import { createTaskDates } from './task-dates';
import { filterCounts, queryLibrary } from './library';
import { setCompleted, skipRepeat } from './recurrence';

const dates = createTaskDates({ getCurrentTimeZone: () => 'Asia/Tokyo' });
const now = new Date('2026-12-11T05:00:00.000Z'); // 14:00 JST

let seq = 0;
function task(partial: Partial<Task>): Task {
  seq += 1;
  return {
    id: seq,
    name: `task ${seq}`,
    description: '',
    project: '',
    tags: [],
    dueDate: null,
    dueAt: null,
    dueLocalDate: null,
    dueLocalTime: null,
    dueTimeZone: null,
    reminderOffset: -1,
    reminderRepeat: -1,
    repeatType: 'none',
    repeatInterval: 1,
    repeatWeekdays: [],
    repeatPaused: false,
    repeatSourceId: null,
    repeatCreatedFrom: null,
    nextRepeatTaskId: null,
    snoozedUntil: null,
    lastReminderAt: null,
    subtasks: [],
    completed: false,
    completedAt: null,
    archived: false,
    archivedAt: null,
    focusDate: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    order: seq * 10000,
    ...partial,
  };
}

function due(date: string, time = '10:00'): Partial<Task> {
  return { ...dates.createDueFields(date, time, 'Asia/Tokyo') };
}

describe('library query', () => {
  const tasks = [
    task({ name: '组会汇报', project: '实验室', tags: ['research'], ...due('2026-12-11', '09:00') }),
    task({ name: '改论文', project: '论文', tags: ['writing'], ...due('2026-12-12') }),
    task({ name: '健身', project: '生活', completed: true, completedAt: '2026-12-10T10:00:00.000Z' }),
    task({ name: '旧任务', project: '实验室', archived: true }),
    task({ name: '无截止', project: '' }),
  ];
  const base = { searchQuery: '', filter: 'active' as const, projectFilter: { kind: 'all' } as const, sort: 'smart' as const };

  it('active filter excludes completed and archived', () => {
    expect(queryLibrary(tasks, base, dates, now, 'zh-CN').map((t) => t.name)).toEqual([
      '组会汇报',
      '改论文',
      '无截止',
    ]);
  });

  it('search qualifiers: project/tag/due/status/completed', () => {
    const q = (searchQuery: string) =>
      queryLibrary(tasks, { ...base, filter: 'all', searchQuery }, dates, now, 'zh-CN').map(
        (t) => t.name,
      );
    expect(q('project:实验室')).toEqual(['组会汇报']);
    expect(q('#writing')).toEqual(['改论文']);
    expect(q('due:today')).toEqual(['组会汇报']);
    expect(q('due:overdue')).toEqual(['组会汇报']);
    expect(q('status:archived')).toEqual(['旧任务']);
    expect(q('status:no-deadline')).toEqual(['无截止', '健身']);
    expect(q('completed:week')).toEqual(['健身']);
    expect(q('组会')).toEqual(['组会汇报']);
  });

  it('filter counts', () => {
    const counts = filterCounts(tasks, { kind: 'all' }, dates, now);
    expect(counts).toMatchObject({ all: 4, active: 3, completed: 1, archived: 1, overdue: 1 });
  });

  it('manual sort by order', () => {
    const list = queryLibrary(tasks, { ...base, sort: 'manual' }, dates, now, 'zh-CN');
    expect(list.map((t) => t.order)).toEqual([...list.map((t) => t.order)].sort((a, b) => a - b));
  });
});

describe('recurrence', () => {
  it('completing spawns exactly one successor with lineage', () => {
    const t = task({
      name: '健身',
      repeatType: 'weekly-days',
      repeatWeekdays: [1, 3, 5],
      focusDate: '2026-12-11',
      subtasks: [{ id: 1, text: '热身', completed: true }],
      ...due('2026-12-11', '20:00'),
    });
    const { tasks, successors } = setCompleted([t], [t.id], true, dates, now);
    expect(successors).toHaveLength(1);
    const s = successors[0] as Task;
    expect(s.dueLocalDate).toBe('2026-12-14'); // Fri -> Mon
    expect(s.dueLocalTime).toBe('20:00');
    // Auto-planned for its due date (decision 9), not today/unplanned.
    expect(s.focusDate).toBe('2026-12-14');
    expect(s.repeatSourceId).toBe(t.id);
    expect(s.repeatCreatedFrom).toBe(t.id);
    expect(s.subtasks[0]?.completed).toBe(false);
    expect(s.subtasks[0]?.id).not.toBe(1);
    expect(tasks.find((x) => x.id === t.id)?.nextRepeatTaskId).toBe(s.id);
  });

  it('recompleting with existing future creates no duplicate', () => {
    const future = task({ name: '健身', repeatType: 'daily', ...due('2026-12-12') });
    const t = task({
      name: '健身',
      repeatType: 'daily',
      nextRepeatTaskId: future.id,
      ...due('2026-12-11'),
    });
    const { successors } = setCompleted([t, future], [t.id], true, dates, now);
    expect(successors).toHaveLength(0);
  });

  it('paused repeat spawns nothing; skip advances own due', () => {
    const paused = task({ repeatType: 'daily', repeatPaused: true, ...due('2026-12-11') });
    expect(setCompleted([paused], [paused.id], true, dates, now).successors).toHaveLength(0);
    const t = task({ repeatType: 'custom', repeatInterval: 3, ...due('2026-12-11', '09:30') });
    const skipped = skipRepeat([t], t.id, dates);
    expect(skipped[0]?.dueLocalDate).toBe('2026-12-14');
    expect(skipped[0]?.dueLocalTime).toBe('09:30');
  });
});
