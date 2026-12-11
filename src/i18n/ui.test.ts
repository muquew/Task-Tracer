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

  it('canonical tagline is unified in both languages (audit P6)', () => {
    expect(stringsFor('en').appTagline).toBe(
      'Plan today. Nothing leaves your device.',
    );
    expect(stringsFor('zh-CN').appTagline).toBe('计划今天，数据不出设备');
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

  it('zh and en expose identical keys', () => {
    expect(Object.keys(stringsFor('en')).sort()).toEqual(
      Object.keys(stringsFor('zh-CN')).sort(),
    );
  });
});
