import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { dates } from './domain/dates';
import { queryLibrary } from './domain/library';
import { normalizeImportedTasks } from './data/normalize';
import type { Task } from './data/types';

const NOW = new Date('2026-12-11T09:00:00+09:00');
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `T${id}`, order: id * 10000, ...overrides }], {
    now: () => NOW.getTime(),
    random: () => 0.5,
  });
  return task as Task;
}
const base = { searchQuery: '', filter: 'all' as const, projectFilter: { kind: 'all' } as const, sort: 'smart' as const };

describe('probe2: search case + sentinels', () => {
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
    console.log('project:all ->', q('project:all'));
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

describe('probe2: DST / month-end / leap successors', () => {
  it('daily across spring-forward keeps wall time', () => {
    const task = makeTask(1, {
      repeatType: 'daily', dueLocalDate: '2026-03-07', dueLocalTime: '02:30', dueTimeZone: 'America/New_York',
    });
    console.log('due fields', task.dueLocalDate, task.dueLocalTime, task.dueAt);
    const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
    console.log('next', next);
    expect(next.dueLocalDate).toBe('2026-03-08');
  });
  it('monthly Jan 31 -> Feb 28 -> Mar 28 (clamp drift?)', () => {
    let task = makeTask(1, { repeatType: 'monthly', dueLocalDate: '2026-01-31', dueLocalTime: '10:00' });
    const seq: (string | null)[] = [task.dueLocalDate];
    for (let i = 0; i < 4; i++) {
      const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
      seq.push(next.dueLocalDate);
      task = { ...task, ...next };
    }
    console.log('monthly seq', seq);
  });
  it('monthly-last Jan 31 -> Feb 28 -> Mar 31', () => {
    let task = makeTask(1, { repeatType: 'monthly-last', dueLocalDate: '2026-01-31', dueLocalTime: '10:00' });
    const seq: (string | null)[] = [task.dueLocalDate];
    for (let i = 0; i < 3; i++) {
      const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
      seq.push(next.dueLocalDate);
      task = { ...task, ...next };
    }
    expect(seq).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  });
  it('leap day yearly-ish custom 365', () => {
    const task = makeTask(1, { repeatType: 'custom', repeatInterval: 365, dueLocalDate: '2024-02-29', dueLocalTime: '10:00' });
    const next = dates.calculateNextRepeatDueFields(task, dates.getTaskRepeatRule(task));
    expect(next.dueLocalDate).toBe('2025-02-28');
  });
  it('timezone travel: due instant stable, wall parts in stored zone', () => {
    const fields = dates.createDueFields('2026-12-12', '10:00', 'Asia/Tokyo');
    expect(fields.dueAt).toBe('2026-12-12T01:00:00.000Z');
    const parts = dates.getInstantWallPartsInTimeZone(fields.dueAt as string, 'America/New_York');
    expect(parts).toEqual({ date: '2026-12-11', time: '20:00' });
  });
});

describe('probe2: 5000 tasks query perf', () => {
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
    console.log(`5000-task search: ${elapsed.toFixed(1)}ms, ${result.length} hits`);
    expect(elapsed).toBeLessThan(500);
  });
});

describe('probe2: undo state machine vs model', () => {
  it('random commit/undo sequences match a one-slot undo model', async () => {
    vi.resetModules();
    globalThis.indexedDB = new IDBFactory();
    vi.stubGlobal('window', { setTimeout, clearTimeout });
    vi.stubGlobal('document', {
      createElement: () => ({ href: '', download: '', click: () => undefined }),
      documentElement: { dataset: {} },
    });
    const { useTaskStore } = await import('./store/tasks');
    await useTaskStore.getState().load();
    let seed = 5;
    const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    // Model: current names; undo slot = names before last undoable action.
    let model: string[] = [];
    let undoSlot: string[] | null = null;
    let counter = 0;
    for (let step = 0; step < 120; step++) {
      const op = rand();
      const state = useTaskStore.getState();
      if (op < 0.5) {
        const name = `task-${counter++}`;
        const created = await state.createTask({ name });
        expect(created).not.toBeNull();
        undoSlot = model;
        model = [...model, name];
      } else if (op < 0.7 && model.length > 0) {
        const victim = state.tasks[Math.floor(rand() * state.tasks.length)] as Task;
        await state.deleteMany([victim.id]);
        undoSlot = model;
        model = model.filter((n) => n !== victim.name);
      } else {
        await state.undo();
        if (undoSlot !== null) {
          model = undoSlot;
          undoSlot = null;
        }
      }
      const names = useTaskStore.getState().tasks.map((t) => t.name).sort();
      expect(names).toEqual([...model].sort());
      expect(useTaskStore.getState().canUndo).toBe(undoSlot !== null);
    }
  });
});
