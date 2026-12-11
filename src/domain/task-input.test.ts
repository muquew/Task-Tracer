import { describe, expect, it } from 'vitest';
import { createTaskDates } from './task-dates';
import {
  formatTagsInput,
  normalizeSearchQuery,
  normalizeTaskProject,
  normalizeTaskTags,
  parseQuickAddInput,
  parseSearchQuery,
  parseTagsInput,
  readTaskInputValue,
  renameProjectQuery,
  taskFieldsExceedLimits,
  tokenizeTaskInput,
  type TaskInputNames,
} from './task-input';

const dates = createTaskDates({ getCurrentTimeZone: () => 'UTC' });

const names: TaskInputNames = {
  projects: ['个人 学习', '个人', '个人 学习 延伸', 'Phase 2: API', 'Alpha Beta', 'alpha beta', 'Home'],
  tags: ['深度 工作', '工作', 'quick'],
};

/** Local-noon instant so weekday/year resolution is host-zone independent. */
function localNoon(year: number, month: number, day: number): Date {
  return new Date(year, month - 1, day, 12, 0, 0);
}

function quick(input: string, now: Date = localNoon(2026, 3, 1), known: TaskInputNames = names) {
  return parseQuickAddInput(input, { names: known, now, dates });
}

describe('normalizeTaskProject / normalizeTaskTags', () => {
  it('trims and collapses whitespace; non-strings become empty', () => {
    expect(normalizeTaskProject('  个人   学习 ')).toBe('个人 学习');
    expect(normalizeTaskProject(null)).toBe('');
    expect(normalizeTaskProject(42)).toBe('');
  });

  it('strips one leading #, drops empties, dedupes case-insensitively keeping first spelling', () => {
    expect(normalizeTaskTags(['#Work', 'work', ' WORK ', '##double', '', ' 深度  工作 '])).toEqual([
      'Work',
      '#double',
      '深度 工作',
    ]);
    expect(normalizeTaskTags('not-an-array')).toEqual([]);
    expect(normalizeTaskTags([null, 0, 'x'])).toEqual(['x']);
  });
});

describe('parseTagsInput / formatTagsInput', () => {
  it('parses comma-separated tags with quoted commas and escaped quotes', () => {
    expect(parseTagsInput('a, "b,c", "d""e", #f')).toEqual(['a', 'b,c', 'd"e', 'f']);
    expect(parseTagsInput('Work, work, WORK')).toEqual(['Work']);
    expect(parseTagsInput('')).toEqual([]);
    expect(parseTagsInput(' , ,')).toEqual([]);
  });

  it('serializes with quoting only where needed and round-trips', () => {
    const tags = ['plain', 'with,comma', 'with"quote', 'two words'];
    expect(formatTagsInput(tags)).toBe('plain, "with,comma", "with""quote", two words');
    expect(parseTagsInput(formatTagsInput(tags))).toEqual(tags);
  });
});

describe('tokenizeTaskInput', () => {
  it('keeps quoted spans after # / and qualifier prefixes together', () => {
    expect(tokenizeTaskInput('a /"新 项目" #"新 标签" project:"x y"')).toEqual([
      'a',
      '/"新 项目"',
      '#"新 标签"',
      'project:"x y"',
    ]);
  });

  it('does not treat a quote inside a title word as opening a span', () => {
    expect(tokenizeTaskInput('Measure 6" pipe tomorrow')).toEqual([
      'Measure',
      '6"',
      'pipe',
      'tomorrow',
    ]);
  });

  it('an unclosed quote swallows the rest of the input into one token', () => {
    expect(tokenizeTaskInput('保留 /"未闭合 项目')).toEqual(['保留', '/"未闭合 项目']);
  });

  it('honours backslash escapes inside quoted spans', () => {
    expect(tokenizeTaskInput('#"a \\"b\\" c" rest')).toEqual(['#"a \\"b\\" c"', 'rest']);
  });
});

describe('readTaskInputValue', () => {
  it('reads quoted values via JSON string syntax', () => {
    expect(readTaskInputValue(['#"a \\"b\\""'], 0, '#', [])).toEqual({
      value: 'a "b"',
      consumed: 1,
      exact: true,
    });
    expect(readTaskInputValue(['#"  "'], 0, '#', [])).toBeNull();
    expect(readTaskInputValue(['#"unclosed'], 0, '#', [])).toBeNull();
    expect(readTaskInputValue(['#'], 0, '#', [])).toBeNull();
  });

  it('matches the longest known multiword name without swallowing following words', () => {
    expect(readTaskInputValue(['/个人', '学习', '延伸'], 0, '/', names.projects)).toEqual({
      value: '个人 学习 延伸',
      consumed: 3,
      exact: true,
    });
    expect(readTaskInputValue(['/个人', '学习', '笔记'], 0, '/', names.projects)).toEqual({
      value: '个人 学习',
      consumed: 2,
      exact: true,
    });
  });

  it('matches case-insensitively but exact case wins ties', () => {
    expect(readTaskInputValue(['/ALPHA', 'BETA'], 0, '/', names.projects)?.value).toBe('Alpha Beta');
    expect(readTaskInputValue(['/alpha', 'beta'], 0, '/', names.projects)?.value).toBe('alpha beta');
    expect(readTaskInputValue(['/Alpha', 'Beta'], 0, '/', names.projects)?.value).toBe('Alpha Beta');
  });

  it('does not span across another # / or qualifier token', () => {
    expect(readTaskInputValue(['/个人', '#工作'], 0, '/', names.projects)).toEqual({
      value: '个人',
      consumed: 1,
      exact: false,
    });
  });
});

describe('parseQuickAddInput: project and tags', () => {
  it('parses #tag and /project in either order', () => {
    expect(quick('tomorrow 20:00 NAME #quick /SmokeQuick')).toEqual({
      implicitDate: false,
      name: 'NAME',
      date: '2026-03-02',
      time: '20:00',
      project: 'SmokeQuick',
      tags: ['quick'],
    });
    expect(quick('/SmokeQuick #quick NAME tomorrow 20:00').project).toBe('SmokeQuick');
  });

  it('resolves existing multiword names, longest first', () => {
    const result = quick('明天 20:00 完成阅读 /个人 学习 #深度 工作');
    expect(result).toMatchObject({
      name: '完成阅读',
      date: '2026-03-02',
      time: '20:00',
      project: '个人 学习',
      tags: ['深度 工作'],
    });
  });

  it('creates new multiword names from quoted values', () => {
    const result = quick('新任务 /"新 项目" #"新 标签"');
    expect(result).toMatchObject({ name: '新任务', project: '新 项目', tags: ['新 标签'] });
  });

  it('unclosed quote leaves the whole input as the raw title', () => {
    const raw = '保留原始文字 /"未闭合 项目';
    expect(quick(raw)).toMatchObject({ name: raw, project: '', tags: [] });
  });

  it('preserves quotes inside the title and colon-bearing project names', () => {
    expect(quick('Measure 6" pipe tomorrow /Home')).toMatchObject({
      name: 'Measure 6" pipe',
      project: 'Home',
      date: '2026-03-02',
    });
    expect(quick('Inspect endpoint /Phase 2: API')).toMatchObject({
      name: 'Inspect endpoint',
      project: 'Phase 2: API',
    });
  });

  it('last /project wins; tags accumulate and dedupe case-insensitively', () => {
    const result = quick('A #Work #work #play /Home /Other');
    expect(result.project).toBe('Other');
    expect(result.tags).toEqual(['Work', 'play']);
  });

  it('bare # and / stay in the title; qualifier-looking text is literal', () => {
    expect(quick('a # b / c').name).toBe('a # b / c');
    expect(quick('completed:week literal')).toMatchObject({
      name: 'completed:week literal',
      date: '',
    });
  });
});

describe('parseQuickAddInput: date tokens', () => {
  it('resolves relative day words against the submission instant', () => {
    const now = localNoon(2026, 3, 1);
    expect(quick('today A', now).date).toBe('2026-03-01');
    expect(quick('今天 A', now).date).toBe('2026-03-01');
    expect(quick('明天 A', now).date).toBe('2026-03-02');
    expect(quick('后天 A', now).date).toBe('2026-03-03');
    expect(quick('昨天 A', now).date).toBe('2026-02-28');
    expect(quick('YESTERDAY A', now).date).toBe('2026-02-28');
    expect(quick('前天 A', localNoon(2024, 3, 1)).date).toBe('2024-02-28');
    expect(quick('昨天 A', localNoon(2026, 1, 1)).date).toBe('2025-12-31');
  });

  it('words merely containing a token are not parsed', () => {
    expect(quick('yesteryear 15:00 Ordinary')).toMatchObject({
      name: 'yesteryear Ordinary',
      date: '2026-03-01',
      time: '15:00',
      implicitDate: true,
    });
  });

  it('explicit full dates may be in the past', () => {
    expect(quick('2020/2/29 08:00 A')).toMatchObject({ date: '2020-02-29', time: '08:00' });
    expect(quick('2026-12-31 A').date).toBe('2026-12-31');
  });

  it('yearless dates roll forward to the nearest valid occurrence', () => {
    expect(quick('2/29 A', localNoon(2024, 3, 1)).date).toBe('2028-02-29');
    expect(quick('02-29 A', localNoon(2026, 3, 1)).date).toBe('2028-02-29');
    expect(quick('2月29日 A', localNoon(2097, 3, 1)).date).toBe('2104-02-29');
    expect(quick('2/29 A', localNoon(2099, 3, 1)).date).toBe('2104-02-29');
    expect(quick('2月29 A', localNoon(2028, 2, 29)).date).toBe('2028-02-29');
    expect(quick('1/1 A', localNoon(2026, 12, 31)).date).toBe('2027-01-01');
    expect(quick('3/1 A', localNoon(2026, 3, 1)).date).toBe('2026-03-01');
  });

  it('impossible dates stay literal; beyond year 9999 the token stays in the title', () => {
    expect(quick('2/30 Invalid')).toMatchObject({ name: '2/30 Invalid', date: '' });
    expect(quick('2100-02-29 Invalid')).toMatchObject({ name: '2100-02-29 Invalid', date: '' });
    expect(quick('1/1 Upper', localNoon(9999, 12, 31))).toMatchObject({
      name: '1/1 Upper',
      date: '',
    });
  });

  it('an invalid date with a separate time token applies the time today', () => {
    expect(quick('2100-02-29 09:00 A')).toMatchObject({
      name: '2100-02-29 A',
      date: '2026-03-01',
      time: '09:00',
      implicitDate: true,
    });
  });

  it('bare weekday words mean the nearest such day including today', () => {
    const sunday = localNoon(2026, 10, 25);
    expect(quick('周三 A', sunday).date).toBe('2026-10-28');
    expect(quick('星期三 A', sunday).date).toBe('2026-10-28');
    expect(quick('礼拜三 A', sunday).date).toBe('2026-10-28');
    expect(quick('周日 A', sunday).date).toBe('2026-10-25');
    expect(quick('周五 A', localNoon(2026, 11, 30)).date).toBe('2026-12-04');
  });

  it('本周/下周 weekday words use the Monday-based week and may be past', () => {
    const sunday = localNoon(2026, 10, 25);
    expect(quick('本周三 A', sunday).date).toBe('2026-10-21');
    expect(quick('这周三 A', sunday).date).toBe('2026-10-21');
    expect(quick('下周日 A', sunday).date).toBe('2026-11-01');
    expect(quick('下周一 A', localNoon(2026, 12, 31)).date).toBe('2027-01-04');
    expect(quick('上周一 A', sunday).date).toBe('2026-10-12');
  });

  it('only the first date token is consumed', () => {
    expect(quick('today tomorrow A')).toMatchObject({ name: 'tomorrow A', date: '2026-03-01' });
  });
});

describe('parseQuickAddInput: time tokens', () => {
  it('parses colon times, fullwidth colon and Chinese 点/时 forms', () => {
    expect(quick('A 9:05').time).toBe('09:05');
    expect(quick('A 9：05').time).toBe('09:05');
    expect(quick('A 23:59').time).toBe('23:59');
    expect(quick('A 9点').time).toBe('09:00');
    expect(quick('A 9点30分').time).toBe('09:30');
    expect(quick('A 23时59').time).toBe('23:59');
  });

  it('rejects out-of-range or malformed times, leaving them in the title', () => {
    expect(quick('A 24:00')).toMatchObject({ name: 'A 24:00', time: '', date: '' });
    expect(quick('A 9:5')).toMatchObject({ name: 'A 9:5', time: '' });
    expect(quick('A 9点60').time).toBe('');
  });

  it('a time token alone implies today; only the first time is consumed', () => {
    expect(quick('15:00 A')).toMatchObject({
      date: '2026-03-01',
      time: '15:00',
      implicitDate: true,
    });
    expect(quick('9:00 10:00 A')).toMatchObject({ name: '10:00 A', time: '09:00' });
    expect(quick('tomorrow A').implicitDate).toBe(false);
  });
});

describe('parseSearchQuery', () => {
  it('splits plain terms from qualifiers', () => {
    expect(parseSearchQuery('focus status:active due:today', names)).toMatchObject({
      terms: ['focus'],
      statuses: ['active'],
      due: ['today'],
    });
  });

  it('unquoted single-word project/tag values are substring matches', () => {
    const parsed = parseSearchQuery('project:work tag:深度 #quick', names);
    expect(parsed.projects).toEqual(['work']);
    expect(parsed.tags).toEqual(['深度', 'quick']);
    expect(parsed.exactProjects).toEqual([]);
    expect(parsed.exactTags).toEqual([]);
  });

  it('known multiword names and quoted values are exact matches', () => {
    for (const query of ['project:个人 学习', 'p:"个人 学习"']) {
      expect(parseSearchQuery(query, names).exactProjects).toEqual(['个人 学习']);
    }
    for (const query of ['#深度 工作', 'tag:"深度 工作"', 'tags:"深度 工作"']) {
      expect(parseSearchQuery(query, names).exactTags).toEqual(['深度 工作']);
    }
    expect(parseSearchQuery('project:"新 项目"', names).exactProjects).toEqual(['新 项目']);
    expect(parseSearchQuery('project:Phase 2: API', names).exactProjects).toEqual(['phase 2: api']);
  });

  it('exact-name matching does not swallow following plain terms', () => {
    const parsed = parseSearchQuery('project:个人 学习 笔记', names);
    expect(parsed.exactProjects).toEqual(['个人 学习']);
    expect(parsed.terms).toEqual(['笔记']);
  });

  it('status/state, due/date and completed qualifiers collect raw values', () => {
    const parsed = parseSearchQuery(
      'status:no-deadline state:已完成 due:2026-03-01 date:tomorrow completed:week',
      names,
    );
    expect(parsed.statuses).toEqual(['no-deadline', '已完成']);
    expect(parsed.due).toEqual(['2026-03-01', 'tomorrow']);
    expect(parsed.completed).toEqual(['week']);
    expect(parseSearchQuery('completed:"week"', names).completed).toEqual(['week']);
    expect(parseSearchQuery('due:none status:archived', names)).toMatchObject({
      due: ['none'],
      statuses: ['archived'],
    });
  });

  it('unknown qualifiers, empty values and URLs stay plain terms', () => {
    expect(parseSearchQuery('foo:bar project: http://example.com', names).terms).toEqual([
      'foo:bar',
      'project:',
      'http://example.com',
    ]);
  });

  it('uppercase qualifier + term still parse (query is lowercased first, so search never misses on case)', () => {
    expect(parseSearchQuery('Project:Home', names).terms).toEqual(['Project:Home']);
    expect(parseSearchQuery(normalizeSearchQuery('  Project:Home  FOCUS '), names)).toMatchObject({
      projects: ['home'],
      terms: ['focus'],
    });
  });

});

describe('renameProjectQuery', () => {
  const projects = names.projects;

  it('rewrites exact multiword references, quoting the new name when needed', () => {
    expect(renameProjectQuery('project:个人 学习 status:active', '个人 学习', '工作 学习', projects)).toBe(
      'project:"工作 学习" status:active',
    );
  });

  it('keeps bare references bare when the new name needs no quoting', () => {
    expect(renameProjectQuery('p:Home focus', 'Home', 'Away', projects)).toBe('p:Away focus');
    expect(renameProjectQuery('p:Home focus', 'Home', 'New Home', projects)).toBe(
      'p:"New Home" focus',
    );
  });

  it('matches the old name case-insensitively and rewrites every occurrence', () => {
    expect(renameProjectQuery('project:home project:Home', 'Home', 'Away', projects)).toBe(
      'project:Away project:Away',
    );
  });

  it('does not rewrite bare alias values, but does rewrite quoted ones', () => {
    expect(renameProjectQuery('project:none', 'none', 'Somewhere', projects)).toBe('project:none');
    expect(renameProjectQuery('project:"none"', 'none', 'Somewhere', projects)).toBe(
      'project:"Somewhere"',
    );
  });

  it('quotes a new name that would read as an alias', () => {
    expect(renameProjectQuery('project:Home', 'Home', 'none', projects)).toBe('project:"none"');
  });

  it('leaves unrelated queries untouched', () => {
    expect(renameProjectQuery('focus status:active', 'Home', 'Away', projects)).toBe(
      'focus status:active',
    );
  });
});

describe('taskFieldsExceedLimits (editor/import shared caps)', () => {
  const base = { name: 'x', description: '', project: '', tags: [], subtasks: [] };
  it('accepts at-cap fields, rejects over-cap in any field', () => {
    expect(taskFieldsExceedLimits({ ...base, name: 'x'.repeat(5000) })).toBe(false);
    expect(taskFieldsExceedLimits({ ...base, name: 'x'.repeat(5001) })).toBe(true);
    expect(taskFieldsExceedLimits({ ...base, description: 'y'.repeat(50_001) })).toBe(true);
    expect(taskFieldsExceedLimits({ ...base, project: 'p'.repeat(1001) })).toBe(true);
    expect(taskFieldsExceedLimits({ ...base, tags: Array.from({ length: 201 }, () => 't') })).toBe(true);
    expect(taskFieldsExceedLimits({
      ...base,
      subtasks: Array.from({ length: 1001 }, () => ({ text: 's' })),
    })).toBe(true);
  });
});
