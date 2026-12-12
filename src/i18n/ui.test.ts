import { describe, expect, it } from 'vitest';
import {
  formatDayLabel,
  formatNumber,
  formatShortDate,
  formatTaskCount,
  formatTasksCount,
  formatThingsToday,
  stringsFor,
} from './ui';

const CJK = /[㐀-鿿]/;

describe('ui strings', () => {
  it('english table contains no untranslated CJK strings', () => {
    const en = stringsFor('en');
    const offenders = Object.entries(en).filter(([, value]) =>
      CJK.test(typeof value === 'string' ? value : value.join(' ')),
    );
    expect(offenders).toEqual([]);
  });

  it('overdue row label is localized in both languages', () => {
    expect(stringsFor('en').overdueBy).toBe('Overdue');
    expect(stringsFor('zh-CN').overdueBy).toBe('已逾期');
  });

  it('english pluralization: 1 task / 1 thing today, not 1 tasks', () => {
    expect(formatTaskCount('en', 1)).toBe('1 task');
    expect(formatTaskCount('en', 2)).toBe('2 tasks');
    expect(formatTaskCount('en', 0)).toBe('0 tasks');
    expect(formatTasksCount('en', 1)).toBe('1 task');
    expect(formatTasksCount('en', 3)).toBe('3 tasks');
    expect(formatThingsToday('en', 1)).toBe('1 thing today');
    expect(formatThingsToday('en', 2)).toBe('2 things today');
    expect(formatTaskCount('zh-CN', 1)).toBe('1 件');
    expect(formatThingsToday('zh-CN', 1)).toBe('1 件事');
  });

  it('numbers and short dates go through Intl per locale', () => {
    expect(formatNumber('en', 12345)).toBe('12,345');
    expect(formatTaskCount('en', 12345)).toBe('12,345 tasks');
    expect(formatShortDate('en', '2026-12-05')).toBe('12/5');
    expect(formatShortDate('zh-CN', '2026-12-05')).toBe('12/5');
    expect(formatShortDate('en', 'not-a-date')).toBe('not-a-date');
    expect(formatDayLabel('en', '2026-12-11')).toContain('December 11');
    expect(formatDayLabel('zh-CN', '2026-12-11')).toContain('12月11日');
  });

  it('capture placeholders stay bare; syntax lives in Help (clean-page rule)', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    expect(zh.capturePlaceholderToday).toContain('今天');
    expect(en.capturePlaceholderToday.toLowerCase()).toContain('today');
    // No syntax lesson in the placeholder itself.
    for (const ph of [zh.capturePlaceholder, zh.capturePlaceholderToday]) {
      expect(ph).not.toMatch(/#|\/|10:00/);
    }
    for (const ph of [en.capturePlaceholder, en.capturePlaceholderToday]) {
      expect(ph).not.toMatch(/#|\/|10:00/);
    }
    for (const example of zh.captureExamples) {
      expect(example).not.toMatch(/明天|周五/);
    }
    for (const example of en.captureExamples) {
      expect(example.toLowerCase()).not.toMatch(/tomorrow|friday/);
    }
    // The syntax is taught once, in Help.
    expect(zh.helpCaptureExample).toContain('#');
    expect(en.helpCaptureExample).toContain('#');
    expect(zh.helpSearchExample).toContain('project:');
    expect(en.helpSearchExample).toContain('project:');
    expect(zh.searchPlaceholder).not.toContain('project:');
    expect(en.searchPlaceholder).not.toContain('project:');
  });

  it('help states the desk/warehouse model in both languages', () => {
    expect(stringsFor('zh-CN').helpModelToday).toContain('今天');
    expect(stringsFor('zh-CN').helpModelLibrary).toContain('任务库');
    expect(stringsFor('en').helpModelToday).toContain('Today');
    expect(stringsFor('en').helpModelLibrary.toLowerCase()).toContain('library');
  });

  it('zh and en expose identical keys', () => {
    expect(Object.keys(stringsFor('en')).sort()).toEqual(
      Object.keys(stringsFor('zh-CN')).sort(),
    );
  });
});

describe('desk/warehouse labels (decisions 2/3/7/11)', () => {
  it('rail labels say today, library overdue label stays all-overdue', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    expect(zh.nextUp).toContain('今天');
    expect(en.nextUp.toLowerCase()).toContain('today');
    expect(zh.todayOverdueLabel).toContain('今天');
    expect(en.todayOverdueLabel.toLowerCase()).toContain('today');
    expect(zh.needsAttention).toContain('全部');
    expect(en.needsAttention).toContain('All');
  });

  it('review brief + calendar legend exist in both languages', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    expect(zh.reviewBrief).toBe('回顾');
    expect(en.reviewBrief).toBe('Review');
    expect(zh.calendarDue).not.toBe(zh.calendarPlanned);
    expect(en.calendarDue).not.toBe(en.calendarPlanned);
    expect(zh.calendarPlanned).toContain('计划');
    expect(en.calendarPlanned.toLowerCase()).toContain('planned');
  });

  it('example copy teaches desk vs library pick flow in both languages', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    expect(zh.exampleTask1).toContain('今天');
    expect(zh.exampleTask2).toContain('任务库');
    expect(zh.exampleTask3).toContain('挑中');
    expect(en.exampleTask1.toLowerCase()).toContain('today');
    expect(en.exampleTask2.toLowerCase()).toContain('library');
    expect(en.exampleTask3.toLowerCase()).toContain('pick');
  });
});

describe('reminder/snooze labels (decisions 5/8)', () => {
  it('snooze labels stay short; reminder+plan logic lives in Help', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    for (const label of [zh.snooze, zh.focusSnooze, zh.postpone1h, zh.snoozedToast]) {
      expect(label).toContain('推迟');
      expect(label).not.toContain('提醒与计划');
    }
    for (const label of [en.snooze, en.focusSnooze, en.postpone1h, en.snoozedToast]) {
      expect(label).toMatch(/Snooz/);
      expect(label).not.toContain('reminder & plan');
    }
    expect(zh.helpReminderClick).toContain('计划也会一起推迟');
    expect(en.helpReminderClick.toLowerCase()).toContain('moves the plan');
  });

  it('one ring label distinguishes all-tasks vs this-task, default off', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    expect(zh.ring).toBe('声音与振动');
    expect(zh.taskRing).toContain('这个任务');
    expect(en.ring).toBe('Sound & vibration');
    expect(en.taskRing.toLowerCase()).toContain('this task');
    // Scope (all vs single task, sound & vibration) is Help copy.
    expect(zh.helpReminderDefault).toContain('单个任务');
    expect(en.helpReminderDefault.toLowerCase()).toContain('just one task');
    // Editor disclosure + project color + subtask help exist in both.
    expect(zh.moreOptions).toBe('更多');
    expect(en.moreOptions).toBe('More');
    expect(zh.projectColor).toContain('颜色');
    expect(en.projectColor.toLowerCase()).toContain('color');
    expect(zh.helpSubtasks).toContain('清单');
    expect(en.helpSubtasks.toLowerCase()).toContain('checklist');
  });

  it('help covers the quiet-desk decisions in both languages', () => {
    const zh = stringsFor('zh-CN');
    const en = stringsFor('en');
    expect(zh.helpReminderDefault).toContain('15 分钟');
    expect(zh.helpReminderDefault).toContain('声音与振动');
    expect(zh.helpReminderClick).toContain('专注');
    expect(zh.helpModelDeskOnly).toContain('回顾');
    expect(zh.helpModelCalendar).toContain('计划日');
    expect(en.helpReminderDefault).toContain('15 minutes');
    expect(en.helpReminderDefault.toLowerCase()).toContain('sound and vibration');
    expect(en.helpReminderClick).toContain('Focus');
    expect(en.helpModelDeskOnly.toLowerCase()).toContain('review');
    expect(en.helpModelCalendar.toLowerCase()).toContain('planned');
  });
});
