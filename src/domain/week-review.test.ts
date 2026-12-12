import { describe, expect, it } from 'vitest';
import type { Task } from './types';
import { buildWeekReviewMarkdown } from './week-review';

function task(partial: Partial<Task>): Task {
  return {
    id: 1,
    name: '任务',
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
    completed: true,
    completedAt: '2026-12-12T09:00:00.000Z',
    archived: false,
    archivedAt: null,
    focusDate: '2026-12-12',
    createdAt: '2026-12-01T00:00:00.000Z',
    order: 10000,
    ...partial,
  };
}

const base = {
  heading: '回顾',
  tomorrowLabel: '明天',
  tomorrowKey: '2026-12-13',
  tomorrowTasks: [] as Task[],
};

describe('buildWeekReviewMarkdown', () => {
  it('groups completions by day, oldest first, skipping empty days', () => {
    const md = buildWeekReviewMarkdown({
      ...base,
      days: [
        { key: '2026-12-06', tasks: [] },
        {
          key: '2026-12-11',
          tasks: [task({ id: 2, name: '写周报', project: '实验室', tags: ['重要'] })],
        },
        {
          key: '2026-12-12',
          tasks: [
            task({ id: 3, name: '后做', completedAt: '2026-12-12T10:00:00.000Z' }),
            task({ id: 4, name: '先做', completedAt: '2026-12-12T08:00:00.000Z' }),
          ],
        },
      ],
      tomorrowTasks: [task({ id: 5, name: '组会', completed: false, completedAt: null })],
    });
    expect(md).toBe(
      [
        '# 回顾 · 2026-12-06 – 2026-12-12',
        '',
        '## 2026-12-11',
        '- [x] 写周报 · /实验室 #重要',
        '',
        '## 2026-12-12',
        '- [x] 先做',
        '- [x] 后做',
        '',
        '## 明天 · 2026-12-13',
        '- [ ] 组会',
        '',
      ].join('\n'),
    );
  });

  it('omits the tomorrow section when nothing is planned', () => {
    const md = buildWeekReviewMarkdown({
      ...base,
      days: [{ key: '2026-12-12', tasks: [task({ name: '一件事' })] }],
    });
    expect(md).not.toContain('明天');
    expect(md.endsWith('- [x] 一件事\n')).toBe(true);
  });

  it('flattens newlines in names so the list structure survives', () => {
    const md = buildWeekReviewMarkdown({
      ...base,
      days: [
        {
          key: '2026-12-12',
          tasks: [task({ name: '第一行\n## 不是标题', project: 'a\nb' })],
        },
      ],
    });
    expect(md).toContain('- [x] 第一行 ## 不是标题 · /a b');
    expect(md.match(/^## /gm)).toHaveLength(1);
  });
});
