/**
 * Quick-capture grammar, search grammar and name/tag normalization.
 * Typed port of legacy-src/app/domain/task-input.js.
 *
 * Pure functions: no DOM, no storage, no globals. Current time and the
 * known project/tag names are passed in explicitly by the caller.
 */

/** Known existing names, used for longest-match multiword resolution. */
export interface TaskInputNames {
  projects: readonly string[];
  tags: readonly string[];
}

/** Date helpers the quick-add grammar needs (satisfied by TaskDates). */
interface QuickAddDatePort {
  formatDateInputValue(date: Date): string;
  normalizeDueDateValue(value: string): string;
}

interface QuickAddContext {
  names: TaskInputNames;
  /** Submission instant; relative day words resolve against this. */
  now: Date | number | string;
  dates: QuickAddDatePort;
}

export interface QuickAddResult {
  /** True when only a time token was given and the date defaulted to today. */
  implicitDate: boolean;
  name: string;
  /** `YYYY-MM-DD` (device-local), or '' when no date token matched. */
  date: string;
  /** `HH:MM` 24h, or '' when no time token matched. */
  time: string;
  project: string;
  tags: string[];
}

export interface ParsedSearchQuery {
  terms: string[];
  /** Substring project matches (unquoted, not a known multiword name). */
  projects: string[];
  tags: string[];
  /** Exact project matches (quoted or a known multiword name). */
  exactProjects: string[];
  exactTags: string[];
  statuses: string[];
  due: string[];
  completed: string[];
}

interface TaskInputValue {
  value: string;
  /** How many tokens the value consumed, including the prefixed token. */
  consumed: number;
  /** True for quoted values and known-name matches; false for a bare word. */
  exact: boolean;
}

/**
 * Per-task field limits, shared by the editor (save validation) and
 * backup import (per-task truncation) so a task the app creates can
 * always round-trip through export → import. Aggregate import caps
 * (task/subtask totals, file bytes) stay in data/backup as a
 * hostile-file guard.
 */
export const TASK_FIELD_LIMITS = {
  name: 5_000,
  description: 50_000,
  project: 1_000,
  tag: 1_000,
  subtaskText: 5_000,
  tagsPerTask: 200,
  subtasksPerTask: 1_000,
} as const;

export function taskFieldsExceedLimits(fields: {
  name: string;
  description: string;
  project: string;
  tags: readonly string[];
  subtasks: readonly { text: string }[];
}): boolean {
  const limits = TASK_FIELD_LIMITS;
  return (
    fields.name.length > limits.name ||
    fields.description.length > limits.description ||
    fields.project.length > limits.project ||
    fields.tags.length > limits.tagsPerTask ||
    fields.tags.some((tag) => tag.length > limits.tag) ||
    fields.subtasks.length > limits.subtasksPerTask ||
    fields.subtasks.some((subtask) => subtask.text.length > limits.subtaskText)
  );
}

export function normalizeTaskProject(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

export function normalizeTaskTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  return tags
    .map((tag) => String(tag || '').trim().replace(/^#/, '').trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/**
 * Tag-editor syntax: comma-separated, with `"…"` quoting (and `""` as an
 * escaped quote) for tags containing commas or quotes.
 */
export function parseTagsInput(value: unknown): string[] {
  const source = String(value || '');
  const tags: string[] = [];
  let offset = 0;
  while (offset < source.length) {
    const quoted = source.slice(offset).match(/^\s*"((?:[^"]|"")*)"\s*(?:,|$)/);
    if (quoted) {
      tags.push((quoted[1] as string).replace(/""/g, '"'));
      offset += quoted[0].length;
    } else {
      const comma = source.indexOf(',', offset);
      const end = comma === -1 ? source.length : comma;
      tags.push(source.slice(offset, end));
      offset = end + 1;
    }
  }
  return normalizeTaskTags(tags);
}

export function formatTagsInput(tags: unknown): string {
  // Input is already-canonical task.tags: do NOT re-run
  // normalizeTaskTags here — it strips one leading '#', so a canonical
  // '#double' would degrade to 'double' on every editor open/save.
  const seen = new Set<string>();
  const canonical: string[] = [];
  for (const raw of Array.isArray(tags) ? tags : []) {
    const tag = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    canonical.push(tag);
  }
  return canonical
    .map((tag) => {
      // A canonical tag may itself start with '#' ('##double' → '#double');
      // emit one extra '#' so parse (which strips exactly one) round-trips.
      const base = tag.startsWith('#') ? `#${tag}` : tag;
      return /[",]/.test(base) ? `"${base.replace(/"/g, '""')}"` : base;
    })
    .join(', ');
}

/**
 * Split input on whitespace, keeping a quoted span together only when the
 * opening quote starts a token or follows a `#`/`/`/qualifier prefix —
 * so a quote inside a title word (e.g. `6" pipe`) stays literal, and an
 * unclosed quote swallows the rest of the input into one token.
 */
export function tokenizeTaskInput(input: unknown): string[] {
  const source = String(input || '').trim();
  const tokens: string[] = [];
  let start = 0;
  let quoted = false;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index] as string;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (quoted && character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '"') {
      const prefix = source.slice(start, index);
      if (
        quoted ||
        !prefix ||
        /^(?:[/#]|(?:project|p|tag|tags|status|state|due|date|completed):)$/i.test(prefix)
      ) {
        quoted = !quoted;
      }
    }
    if (!quoted && /\s/.test(character)) {
      if (index > start) tokens.push(source.slice(start, index));
      start = index + 1;
    }
  }
  if (start < source.length) tokens.push(source.slice(start));
  return tokens;
}

/**
 * Read the value after `prefix` in `tokens[index]`: a JSON-quoted string,
 * the longest known multiword name spanning following tokens (exact-case
 * wins ties), or the bare first word.
 */
export function readTaskInputValue(
  tokens: readonly string[],
  index: number,
  prefix: string,
  names: readonly string[],
): TaskInputValue | null {
  const token = tokens[index];
  if (token === undefined) return null;
  const raw = token.slice(prefix.length);
  if (!raw) return null;
  if (raw.startsWith('"')) {
    if (!raw.endsWith('"') || raw.length < 2) return null;
    try {
      const value: unknown = JSON.parse(raw);
      return typeof value === 'string' && value.trim()
        ? { value, consumed: 1, exact: true }
        : null;
    } catch {
      return null;
    }
  }
  let match: TaskInputValue | null = null;
  let caseExact = false;
  for (const name of names) {
    const words = name.split(' ');
    if (words.length < 2 || index + words.length > tokens.length) continue;
    const following = tokens.slice(index + 1, index + words.length);
    if (
      following.some((followingToken) =>
        /^[/#]|^(?:project|p|tag|tags|status|state|due|date|completed):/i.test(followingToken),
      )
    ) {
      continue;
    }
    const candidate = [raw, ...following].join(' ');
    if (candidate.toLowerCase() !== name.toLowerCase()) continue;
    const sameCase = candidate === name;
    if (
      !match ||
      words.length > match.consumed ||
      (words.length === match.consumed && sameCase && !caseExact)
    ) {
      match = { value: name, consumed: words.length, exact: true };
      caseExact = sameCase;
    }
  }
  return match || { value: raw, consumed: 1, exact: false };
}

interface QuickAddDateContext {
  now: Date;
  dates: QuickAddDatePort;
}

/**
 * Parse one quick-capture line: `#tag` / `/project` tokens (quoted or
 * known multiword names), at most one date and one time (first of each
 * wins; the rest stay in the title). Dates/times may be multi-token
 * English phrases (`next Friday`, `Dec 25`, `3:30 pm`) mirroring the
 * Chinese grammar's semantics. A time alone implies today. Impossible
 * dates stay literal title text.
 */
export function parseQuickAddInput(rawInput: unknown, context: QuickAddContext): QuickAddResult {
  const dateContext: QuickAddDateContext = { now: new Date(context.now), dates: context.dates };
  const { names } = context;
  const tokens = tokenizeTaskInput(rawInput);
  const contentTokens: string[] = [];
  const tags: string[] = [];
  let project = '';
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] as string;
    if (token.startsWith('#') && token.length > 1) {
      const parsed = readTaskInputValue(tokens, index, '#', names.tags);
      if (parsed) {
        tags.push(parsed.value);
        index += parsed.consumed - 1;
        continue;
      }
    }
    if (token.startsWith('/') && token.length > 1) {
      const parsed = readTaskInputValue(tokens, index, '/', names.projects);
      if (parsed) {
        project = parsed.value;
        index += parsed.consumed - 1;
        continue;
      }
    }
    contentTokens.push(token);
  }
  const consumed = new Set<number>();
  let date = '';
  let time = '';
  for (let index = 0; index < contentTokens.length; index += 1) {
    const parsed =
      (!date && matchQuickAddDate(contentTokens, index, dateContext)) ||
      (!time && matchQuickAddTime(contentTokens, index)) ||
      null;
    if (!parsed) continue;
    if (!date && parsed.kind === 'date') date = parsed.value;
    else time = parsed.value;
    for (let offset = 0; offset < parsed.consumed; offset += 1) consumed.add(index + offset);
    index += parsed.consumed - 1;
  }
  const implicitDate = Boolean(time && !date);
  if (implicitDate) date = dateContext.dates.formatDateInputValue(dateContext.now);
  return {
    implicitDate,
    name: contentTokens
      .filter((_, index) => !consumed.has(index))
      .join(' ')
      .trim(),
    date,
    time,
    project: normalizeTaskProject(project),
    tags: normalizeTaskTags(tags),
  };
}

function parseQuickAddDateToken(token: string, context: QuickAddDateContext): string {
  const text = String(token || '').trim();
  const lower = text.toLowerCase();
  const relativeDates = new Map<string, number>([
    ['今天', 0],
    ['今日', 0],
    ['today', 0],
    ['昨天', -1],
    ['昨日', -1],
    ['yesterday', -1],
    ['前天', -2],
    ['明天', 1],
    ['tomorrow', 1],
    ['后天', 2],
  ]);
  const relativeOffset = relativeDates.get(lower);
  if (relativeOffset !== undefined) return formatDateWithOffset(relativeOffset, context);
  const weekday = parseQuickAddWeekdayToken(lower, context);
  if (weekday) return weekday;
  const fullDate = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (fullDate) {
    return formatQuickDateParts(
      Number(fullDate[1]),
      Number(fullDate[2]),
      Number(fullDate[3]),
      false,
      context,
    );
  }
  const monthDay =
    text.match(/^(\d{1,2})[-/](\d{1,2})$/) || text.match(/^(\d{1,2})月(\d{1,2})日?$/);
  if (monthDay) {
    return formatQuickDateParts(
      context.now.getFullYear(),
      Number(monthDay[1]),
      Number(monthDay[2]),
      true,
      context,
    );
  }
  return '';
}

function parseQuickAddWeekdayToken(text: string, context: QuickAddDateContext): string {
  const match = String(text || '')
    .trim()
    .match(/^(?:(本|这|上上|下下|上|下))?(?:周|星期|礼拜)([一二三四五六日天1-7])$/);
  if (!match) return '';
  const day = (
    { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 0 } as Record<string, number>
  )[match[2] as string] as number;
  // Bare weekday: nearest such day, including today. 本/这/上/下…: that
  // day in the referenced Monday-based week (may be past).
  const weeks = match[1]
    ? (({ 本: 0, 这: 0, 上: -1, 下: 1, 上上: -2, 下下: 2 } as Record<string, number>)[
        match[1]
      ] as number)
    : null;
  return formatDateWithOffset(weekdayOffset(day, weeks, context), context);
}

/** Day offset for a weekday: bare = nearest incl. today; otherwise the
 *  day in the Monday-based week `weeks` away from the current week. */
function weekdayOffset(day: number, weeks: number | null, context: QuickAddDateContext): number {
  const today = context.now.getDay();
  if (weeks === null) return (day - today + 7) % 7;
  return ((day + 6) % 7) - ((today + 6) % 7) + weeks * 7;
}

interface QuickAddMatch {
  kind: 'date' | 'time';
  value: string;
  /** How many content tokens the phrase spans. */
  consumed: number;
}

const ENGLISH_WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0,
  mon: 1, monday: 1,
  tue: 2, tues: 2, tuesday: 2,
  wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4,
  fri: 5, friday: 5,
  sat: 6, saturday: 6,
};

const ENGLISH_MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/** Lowercased token minus one trailing sentence punctuation mark, so
 *  `Fri.` / `Friday,` still match; '' past the end of the token list. */
function englishWord(token: string | undefined): string {
  return token ? token.toLowerCase().replace(/[.,]$/, '') : '';
}

function matchQuickAddDate(
  tokens: readonly string[],
  index: number,
  context: QuickAddDateContext,
): QuickAddMatch | null {
  const single = parseQuickAddDateToken(tokens[index] as string, context);
  if (single) return { kind: 'date', value: single, consumed: 1 };
  return matchEnglishDatePhrase(tokens, index, context);
}

/**
 * English date phrases with the Chinese grammar's semantics: bare
 * weekday = nearest incl. today （周五）, `this/next/last` (doubled for
 * 下下/上上） weekday = that day in the referenced Monday-based week
 * （下周五）, `day after tomorrow` = 后天， `day before yesterday` = 前天，
 * and month-name dates (`Dec 25`, `25th December 2026`) behaving like
 * `12月25日` / `2026-12-25` (yearless rolls forward, explicit year may
 * be past, impossible dates stay literal). A leading `on` is consumed
 * with the phrase it introduces.
 */
function matchEnglishDatePhrase(
  tokens: readonly string[],
  index: number,
  context: QuickAddDateContext,
): QuickAddMatch | null {
  const first = englishWord(tokens[index]);
  if (first === 'on' && englishWord(tokens[index + 1]) !== 'on') {
    const rest = matchEnglishDatePhrase(tokens, index + 1, context);
    return rest ? { ...rest, consumed: rest.consumed + 1 } : null;
  }
  // [the] day after tomorrow / [the] day before yesterday
  const relativeStart = first === 'the' ? index + 1 : index;
  if (englishWord(tokens[relativeStart]) === 'day') {
    const direction = englishWord(tokens[relativeStart + 1]);
    const anchor = englishWord(tokens[relativeStart + 2]);
    const offset =
      direction === 'after' && anchor === 'tomorrow'
        ? 2
        : direction === 'before' && anchor === 'yesterday'
          ? -2
          : null;
    if (offset !== null) {
      return {
        kind: 'date',
        value: formatDateWithOffset(offset, context),
        consumed: relativeStart - index + 3,
      };
    }
  }
  if (first === 'the') {
    // the 25th of December
    const rest = matchEnglishMonthDay(tokens, index + 1, context);
    return rest ? { ...rest, consumed: rest.consumed + 1 } : null;
  }
  // [this|next|last [next|last]] weekday, or weekday [this|next|last] week
  let cursor = index;
  let weeks: number | null = null;
  const prefix = englishWord(tokens[cursor]);
  if (prefix === 'this' || prefix === 'next' || prefix === 'last') {
    weeks = prefix === 'this' ? 0 : prefix === 'next' ? 1 : -1;
    cursor += 1;
    if (englishWord(tokens[cursor]) === prefix && prefix !== 'this') {
      weeks *= 2;
      cursor += 1;
    }
  }
  const weekday = ENGLISH_WEEKDAYS[englishWord(tokens[cursor])];
  if (weekday !== undefined) {
    let consumed = cursor - index + 1;
    if (weeks === null) {
      const suffix = englishWord(tokens[cursor + 1]);
      if (
        (suffix === 'this' || suffix === 'next' || suffix === 'last') &&
        englishWord(tokens[cursor + 2]) === 'week'
      ) {
        weeks = suffix === 'this' ? 0 : suffix === 'next' ? 1 : -1;
        consumed += 2;
      }
    }
    return {
      kind: 'date',
      value: formatDateWithOffset(weekdayOffset(weekday, weeks, context), context),
      consumed,
    };
  }
  if (weeks !== null) return null;
  return matchEnglishMonthDay(tokens, index, context);
}

/** `Dec 25[th][, 2026]` and `25[th] Dec[ember][ 2026]`. */
function matchEnglishMonthDay(
  tokens: readonly string[],
  index: number,
  context: QuickAddDateContext,
): QuickAddMatch | null {
  const yearOf = (token: string | undefined): number | null => {
    const match = (token || '').match(/^(\d{4}),?$/);
    return match ? Number(match[1]) : null;
  };
  const build = (month: number, day: number, year: number | null, consumed: number) => {
    // An explicit year never falls back to the yearless roll-forward:
    // `Feb 29 2026` stays literal instead of inventing 2028-02-29.
    const value = formatQuickDateParts(
      year ?? context.now.getFullYear(),
      month,
      day,
      year === null,
      context,
    );
    return value ? { kind: 'date' as const, value, consumed } : null;
  };
  const monthFirst = ENGLISH_MONTHS[englishWord(tokens[index])];
  if (monthFirst !== undefined) {
    const day = (tokens[index + 1] || '')
      .toLowerCase()
      .match(/^(\d{1,2})(?:st|nd|rd|th)?(?:,(\d{4}))?,?$/);
    if (!day) return null;
    let year = day[2] ? Number(day[2]) : null;
    let consumed = 2;
    if (year === null) {
      year = yearOf(tokens[index + 2]);
      if (year !== null) consumed = 3;
    }
    return build(monthFirst, Number(day[1]), year, consumed);
  }
  const dayFirst = (tokens[index] || '').toLowerCase().match(/^(\d{1,2})(?:st|nd|rd|th)?,?$/);
  // 25 Dec / 25th of December
  const monthOffset = englishWord(tokens[index + 1]) === 'of' ? 2 : 1;
  const monthSecond = ENGLISH_MONTHS[englishWord(tokens[index + monthOffset])];
  if (dayFirst && monthSecond !== undefined) {
    const year = yearOf(tokens[index + monthOffset + 1]);
    return build(monthSecond, Number(dayFirst[1]), year, monthOffset + (year === null ? 1 : 2));
  }
  return null;
}

function parseQuickAddTimeToken(token: string): string {
  const text = String(token || '')
    .trim()
    .replace('：', ':');
  const colonTime = text.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (colonTime) return `${String(Number(colonTime[1])).padStart(2, '0')}:${colonTime[2]}`;
  const chineseTime = text.match(/^([01]?\d|2[0-3])(?:点|时)([0-5]?\d)?分?$/);
  if (chineseTime) {
    return `${String(Number(chineseTime[1])).padStart(2, '0')}:${String(Number(chineseTime[2] || 0)).padStart(2, '0')}`;
  }
  return '';
}

const MERIDIEM = '(?:am|pm|a\\.m\\.|p\\.m\\.)';

/** `3pm`, `3:30 pm`, `12:05 a.m.` — hour must be 1-12. */
function matchMeridiemTime(tokens: readonly string[], index: number): QuickAddMatch | null {
  const convert = (hour: string, minute: string | undefined, meridiem: string) =>
    `${String((Number(hour) % 12) + (meridiem.startsWith('p') ? 12 : 0)).padStart(2, '0')}:${minute || '00'}`;
  const attached = (tokens[index] || '')
    .toLowerCase()
    .match(new RegExp(`^(1[0-2]|0?[1-9])(?::([0-5]\\d))?(${MERIDIEM}),?$`));
  if (attached) {
    return {
      kind: 'time',
      value: convert(attached[1] as string, attached[2], attached[3] as string),
      consumed: 1,
    };
  }
  const hour = (tokens[index] || '').match(/^(1[0-2]|0?[1-9])(?::([0-5]\d))?$/);
  const meridiem = (tokens[index + 1] || '').toLowerCase().match(new RegExp(`^(${MERIDIEM}),?$`));
  if (hour && meridiem) {
    return {
      kind: 'time',
      value: convert(hour[1] as string, hour[2], meridiem[1] as string),
      consumed: 2,
    };
  }
  return null;
}

function matchQuickAddTime(tokens: readonly string[], index: number): QuickAddMatch | null {
  if (englishWord(tokens[index]) === 'at') {
    // `at 3pm` / `at 15:00`: consume the preposition with its time.
    const next = tokens[index + 1] || '';
    const colon = /[点时]/.test(next) ? '' : parseQuickAddTimeToken(next);
    // Meridiem first: `at 3:30 pm` is 15:30, not 03:30 plus a stray `pm`.
    const rest =
      matchMeridiemTime(tokens, index + 1) ||
      (colon ? { kind: 'time' as const, value: colon, consumed: 1 } : null);
    return rest ? { ...rest, consumed: rest.consumed + 1 } : null;
  }
  const meridiem = matchMeridiemTime(tokens, index);
  if (meridiem) return meridiem;
  const single = parseQuickAddTimeToken(tokens[index] as string);
  return single ? { kind: 'time', value: single, consumed: 1 } : null;
}

function formatDateWithOffset(days: number, context: QuickAddDateContext): string {
  const date = new Date(context.now);
  date.setDate(date.getDate() + days);
  return context.dates.formatDateInputValue(date);
}

function formatQuickDateParts(
  year: number,
  month: number,
  day: number,
  rollPastDates: boolean,
  context: QuickAddDateContext,
): string {
  const todayKey = rollPastDates ? context.dates.formatDateInputValue(context.now) : '';
  // Yearless dates roll forward to the nearest valid occurrence (Feb 29
  // may need up to 8 years across a non-leap century); explicit dates don't.
  const lastYear = rollPastDates ? Math.min(9999, year + 8) : year;
  for (let candidateYear = year; candidateYear <= lastYear; candidateYear++) {
    const candidate = context.dates.normalizeDueDateValue(
      `${String(candidateYear).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    );
    if (candidate && (!rollPastDates || candidate >= todayKey)) return candidate;
  }
  return '';
}

export function normalizeSearchQuery(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Parse a search query into plain terms plus `project:`/`p:`, `tag:`/
 * `tags:`/`#tag`, `status:`/`state:`, `due:`/`date:` and `completed:`
 * qualifiers. Field names are matched case-sensitively — the app
 * lowercases the query with {@link normalizeSearchQuery} first.
 * Unknown qualifiers stay plain terms.
 */
export function parseSearchQuery(query: unknown, names: TaskInputNames): ParsedSearchQuery {
  const parsed: ParsedSearchQuery = {
    terms: [],
    projects: [],
    tags: [],
    exactProjects: [],
    exactTags: [],
    statuses: [],
    due: [],
    completed: [],
  };
  const tokens = tokenizeTaskInput(query);
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index] as string;
    if (token.startsWith('#') && token.length > 1) {
      const value = readTaskInputValue(tokens, index, '#', names.tags);
      if (value) {
        parsed[value.exact ? 'exactTags' : 'tags'].push(value.value.toLowerCase());
        index += value.consumed - 1;
        continue;
      }
    }
    const separatorIndex = token.indexOf(':');
    if (separatorIndex <= 0 || separatorIndex === token.length - 1) {
      parsed.terms.push(token);
      continue;
    }
    const field = token.slice(0, separatorIndex);
    const isProject = field === 'project' || field === 'p';
    const isTag = field === 'tag' || field === 'tags';
    const value = readTaskInputValue(
      tokens,
      index,
      token.slice(0, separatorIndex + 1),
      isProject ? names.projects : isTag ? names.tags : [],
    );
    if (!value) {
      parsed.terms.push(token);
      continue;
    }
    if (isProject) parsed[value.exact ? 'exactProjects' : 'projects'].push(value.value.toLowerCase());
    else if (isTag) parsed[value.exact ? 'exactTags' : 'tags'].push(value.value.toLowerCase());
    else if (field === 'status' || field === 'state') parsed.statuses.push(value.value);
    else if (field === 'due' || field === 'date') parsed.due.push(value.value);
    else if (field === 'completed') parsed.completed.push(value.value);
    else parsed.terms.push(token);
    if (isProject || isTag) index += value.consumed - 1;
  }
  return parsed;
}

export function matchesSearchAlias(value: string, aliases: readonly string[]): boolean {
  return aliases.includes(value);
}

/**
 * Rewrite `project:`/`p:` references to `previous` in a stored query
 * when a project is renamed, preserving the rest of the query verbatim.
 * `names` is the known project-name list. Bare alias values
 * (none/unassigned/未分组) are not rewritten unless quoted/exact.
 */
export function renameProjectQuery(
  query: unknown,
  previous: string,
  next: string,
  names: readonly string[],
): string {
  const source = String(query || '');
  const tokens = tokenizeTaskInput(source);
  let offset = 0;
  const spans = tokens.map((token) => {
    const start = source.indexOf(token, offset);
    offset = start + token.length;
    return { start, end: offset };
  });
  const replacements: { start: number; end: number; value: string }[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const prefix = (tokens[index] as string).match(/^(?:project|p):/i)?.[0];
    if (!prefix) continue;
    const parsed = readTaskInputValue(tokens, index, prefix, names);
    if (!parsed) continue;
    const value = parsed.value.toLowerCase();
    if (
      value === previous.toLowerCase() &&
      (parsed.exact || !matchesSearchAlias(value, ['none', 'unassigned', '未分组', '无项目']))
    ) {
      const unquoted =
        !parsed.exact &&
        !/[\s"\\]/.test(next) &&
        !matchesSearchAlias(next.toLowerCase(), ['none', 'unassigned', '未分组', '无项目']);
      replacements.push({
        start: (spans[index] as { start: number }).start,
        end: (spans[index + parsed.consumed - 1] as { end: number }).end,
        value: `${prefix}${unquoted ? next : JSON.stringify(next)}`,
      });
    }
    index += parsed.consumed - 1;
  }
  return replacements
    .reverse()
    .reduce(
      (value, replacement) =>
        value.slice(0, replacement.start) + replacement.value + value.slice(replacement.end),
      source,
    );
}
