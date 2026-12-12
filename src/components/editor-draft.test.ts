import { describe, expect, it } from 'vitest';
import { parseStoredDraft } from './editor-draft';
import { emptyDraft } from './editor/draft-init';

const valid = {
  target: 'new',
  baselineRevision: null,
  name: '写周报',
  description: '',
  project: '实验室',
  tagsInput: '#重要',
  hasDue: true,
  dueDate: '2026-12-12',
  dueTime: '10:00',
  dueTimeExplicit: true,
  reminderOffset: 15,
  reminderExplicit: false,
  reminderRepeat: -1,
  reminderSound: true,
  reminderVibration: false,
  repeatType: 'weekly-days',
  repeatInterval: 2,
  repeatWeekdays: [1, 3],
  repeatPaused: false,
  focusDate: '2026-12-11',
  subtasks: [{ id: 7, text: '子任务', completed: true }],
  pendingSubtask: '',
};

describe('parseStoredDraft', () => {
  it('round-trips a valid draft', () => {
    expect(parseStoredDraft(JSON.stringify(valid))).toEqual(valid);
  });

  it('drops corrupt JSON and non-objects', () => {
    expect(parseStoredDraft(null)).toBeNull();
    expect(parseStoredDraft('{nope')).toBeNull();
    expect(parseStoredDraft('"text"')).toBeNull();
    expect(parseStoredDraft('[1,2]')).toBeNull();
  });

  it('drops drafts whose identity fields are corrupt (name.trim crash)', () => {
    expect(parseStoredDraft(JSON.stringify({ ...valid, name: 42 }))).toBeNull();
    expect(parseStoredDraft(JSON.stringify({ ...valid, name: undefined }))).toBeNull();
    expect(parseStoredDraft(JSON.stringify({ ...valid, target: 'x' }))).toBeNull();
    expect(parseStoredDraft(JSON.stringify({ ...valid, target: null }))).toBeNull();
  });

  it('coerces corrupt secondary fields to defaults', () => {
    const draft = parseStoredDraft(
      JSON.stringify({
        target: 5,
        name: 'x',
        description: 1,
        hasDue: 'yes',
        dueTime: '',
        reminderOffset: 'soon',
        repeatType: 'yearly',
        repeatInterval: 0,
        repeatWeekdays: [1, 9, 'a', 1],
        subtasks: [{ id: 'a', text: 'bad' }, { id: 2, text: 'ok' }, 'junk'],
        baselineRevision: 'old',
      }),
    );
    expect(draft).toMatchObject({
      target: 5,
      name: 'x',
      description: '',
      project: '',
      hasDue: true,
      dueTime: '23:59',
      reminderOffset: 15,
      reminderRepeat: -1,
      reminderSound: false,
      reminderVibration: false,
      repeatType: 'none',
      repeatInterval: 1,
      repeatWeekdays: [1],
      baselineRevision: null,
      subtasks: [{ id: 2, text: 'ok', completed: false }],
    });
  });
});

describe('date-only reminder default (no 23:44 reminder)', () => {
  it('new draft: no explicit time → reminder off; explicit time → 15', () => {
    const dateOnly = emptyDraft({ dueDate: '2026-12-13' });
    expect(dateOnly.dueTime).toBe('23:59');
    expect(dateOnly.dueTimeExplicit).toBe(false);
    expect(dateOnly.reminderOffset).toBe(-1);

    const timed = emptyDraft({ dueDate: '2026-12-13', dueTime: '10:00' });
    expect(timed.dueTimeExplicit).toBe(true);
    expect(timed.reminderOffset).toBe(15);

    expect(emptyDraft(null).reminderOffset).toBe(-1);
  });

  it('legacy stored drafts infer explicit flags from values', () => {
    const legacy = { ...valid } as Record<string, unknown>;
    delete legacy.dueTimeExplicit;
    delete legacy.reminderExplicit;
    // 10:00 was chosen; reminder 15 is the untouched default.
    expect(parseStoredDraft(JSON.stringify(legacy))).toMatchObject({
      dueTimeExplicit: true,
      reminderExplicit: false,
    });
    // 23:59 + a non-default reminder: reminder was chosen, time was not.
    expect(
      parseStoredDraft(JSON.stringify({ ...legacy, dueTime: '23:59', reminderOffset: -1 })),
    ).toMatchObject({ dueTimeExplicit: false, reminderExplicit: true });
  });
});
