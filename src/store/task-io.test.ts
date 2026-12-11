import { describe, expect, it } from 'vitest';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from '../domain/types';
import { diffTasks } from './task-io';

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `T${id}`, ...overrides }], {
    now: () => Date.parse('2026-12-11T00:00:00.000Z'),
    random: () => 0.5,
  });
  return task as Task;
}

describe('diffTasks', () => {
  it('reference-identical tasks are not put; edited/new/deleted are diffed', () => {
    const a = makeTask(1);
    const b = makeTask(2);
    const editedB = { ...b, name: 'edited' };
    const c = makeTask(3);
    expect(diffTasks([a, b], [a, editedB, c])).toEqual({
      put: [editedB, c],
      deleteIds: [],
    });
    expect(diffTasks([a, b], [a])).toEqual({ put: [], deleteIds: [2] });
    // Equal-but-new object still compares by value.
    expect(diffTasks([a], [{ ...a }])).toEqual({ put: [], deleteIds: [] });
  });
});
