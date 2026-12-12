/**
 * User harm prevented: a capture line that crashes the parser or
 * silently invents a wrong date/time/tag loses the user's thought at
 * the exact moment they typed it. Fuzzed over unicode, quotes,
 * impossible dates and hostile times; every parse must stay sane.
 */
import { describe, expect, it } from 'vitest';
import { dates } from './dates';
import {
  formatTagsInput,
  normalizeTaskTags,
  parseQuickAddInput,
  parseSearchQuery,
  parseTagsInput,
  tokenizeTaskInput,
} from './task-input';

/** Deterministic RNG (mulberry32) so failures reproduce. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = Math.imul(t ^ (t >>> 7), 61 | t) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOW = new Date('2026-12-11T09:00:00+09:00');
const NAMES = { projects: ['实验室', 'Deep Work', 'all', '__none__'], tags: ['工作', 'two words', 'life'] };

describe('quick-capture parser (property)', () => {
  it('never crashes; date/time/tags always well-formed', () => {
    const rand = rng(42);
    const pieces = [
      '开会', '明天', '后天', '昨天', '周五', '下周一', '上周日', '12/31', '2/29', '2026-02-30',
      '10:00', '24:00', '3点半', '3点30分', '25点', '#工作', '#two', 'words', '/实验室', '/Deep',
      'Work', '"quoted title"', '#"a b"', '/"x y"', '#', '/', '""', '"unclosed', 'a"b', '\\\\',
      '🎉', '任务😀', '13月40日', '0:00', '23:59', '1/1', 'today', 'tomorrow', 'due:本周',
      'project:实验室', '　', '\t', '​', 'é', 'ＡＢＣ', '#工作#生活', '//x', '##x',
      'next', 'last', 'this', 'Friday', 'Mon', 'Sun', 'on', 'at', 'the', 'day', 'after',
      'before', 'Dec', 'May', '25th', '2026', '3pm', 'pm', 'am', '12:30', '13pm', 'week',
    ];
    for (let i = 0; i < 6000; i++) {
      const n = 1 + Math.floor(rand() * 6);
      const input = Array.from({ length: n }, () => pieces[Math.floor(rand() * pieces.length)]).join(
        rand() < 0.2 ? '　' : ' ',
      );
      const result = parseQuickAddInput(input, { names: NAMES, now: NOW, dates });
      expect(typeof result.name).toBe('string');
      if (result.date) {
        expect(result.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(dates.normalizeDueDateValue(result.date)).toBe(result.date);
      }
      if (result.time) expect(result.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
      const tagKeys = result.tags.map((t) => t.toLowerCase());
      expect(new Set(tagKeys).size).toBe(tagKeys.length);
      expect(result.project).toBe(result.project.trim());
      // search grammar + tokenizer on the same input must not crash either
      parseSearchQuery(input.toLowerCase(), NAMES);
      tokenizeTaskInput(input);
    }
  });

  it('tags input round-trips through format/parse', () => {
    const rand = rng(7);
    const alphabet = ['a', '工', ' ', ',', '"', '#', '🎉', 'x y', ''];
    for (let i = 0; i < 3000; i++) {
      const tags = Array.from({ length: Math.floor(rand() * 4) }, () =>
        Array.from({ length: Math.floor(rand() * 5) }, () => alphabet[Math.floor(rand() * alphabet.length)]).join(''),
      );
      const normalized = normalizeTaskTags(tags);
      expect(parseTagsInput(formatTagsInput(normalized))).toEqual(normalized);
    }
  });
});


describe('capture hostile times', () => {
  it('impossible times do not produce invalid dueLocalTime', () => {
    for (const raw of ['开会 24:00', '开会 25:99', '开会 9:99', '开会 99点', '开会 下午25点', '开会 12:60', 'meet 13pm', 'meet 0:30 am', 'meet 3:99pm', 'meet at 24 pm']) {
      const parsed = parseQuickAddInput(raw, { names: { projects: [], tags: [] }, now: NOW, dates });
      if (parsed.time) expect(parsed.time).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    }
  });
});
