import { readLocal, removeLocal } from '../../local-storage';
import type { Subtask, Task } from '../../domain/types';
import { parseStoredDraft, type Draft } from '../editor-draft';
import { formatTagsInput } from '../../domain/task-input';
import { createUniqueNumericId } from '../../domain/ids';
import { localDateKey } from '../../store/selectors';

/** Draft construction/restore helpers for the editor, moved verbatim. */
export const DRAFT_KEY = 'task-tracer-editor-draft';

export function draftFromTask(task: Task, baselineRevision: number): Draft {
  return {
    target: task.id,
    baselineRevision,
    name: task.name,
    description: task.description,
    project: task.project,
    tagsInput: formatTagsInput(task.tags),
    hasDue: task.dueAt !== null,
    dueDate: task.dueLocalDate ?? '',
    dueTime: task.dueLocalTime ?? '23:59',
    // Stored values are authoritative: editing must not re-derive
    // (and silently change) an existing task's reminder.
    dueTimeExplicit: true,
    reminderOffset: task.reminderOffset,
    reminderExplicit: true,
    reminderRepeat: task.reminderRepeat,
    reminderSound: task.reminderSound === true,
    reminderVibration: task.reminderVibration === true,
    repeatType: task.repeatType,
    repeatInterval: task.repeatInterval,
    repeatWeekdays: task.repeatWeekdays,
    repeatPaused: task.repeatPaused,
    focusDate: task.focusDate ?? '',
    subtasks: task.subtasks,
    pendingSubtask: '',
  };
}

export function emptyDraft(
  prefill: {
    project?: string;
    focusDate?: string | null;
    name?: string;
    description?: string;
    tags?: string[];
    dueDate?: string | null;
    dueTime?: string | null;
  } | null,
): Draft {
  return {
    target: 'new',
    baselineRevision: null,
    name: prefill?.name ?? '',
    description: prefill?.description ?? '',
    project: prefill?.project ?? '',
    tagsInput: formatTagsInput(prefill?.tags ?? []),
    hasDue: Boolean(prefill?.dueDate),
    dueDate: prefill?.dueDate ?? localDateKey(new Date()),
    dueTime: prefill?.dueTime ?? '23:59',
    dueTimeExplicit: Boolean(prefill?.dueTime),
    // Default reminder only for an explicit time; a date-only task
    // (due 23:59 by convention) must not remind at 23:44. Picking a
    // time in the editor turns the 15-minute default on (unless the
    // reminder itself was already chosen).
    reminderOffset: prefill?.dueTime ? 15 : -1,
    reminderExplicit: false,
    reminderRepeat: -1,
    reminderSound: false,
    reminderVibration: false,
    repeatType: 'none',
    repeatInterval: 1,
    repeatWeekdays: [1],
    repeatPaused: false,
    focusDate: prefill?.focusDate ?? '',
    subtasks: [],
    pendingSubtask: '',
  };
}

/** Fresh subtask id avoiding every task/subtask id in the store + draft. */
export function mintSubtaskId(tasks: readonly Task[], draftSubtasks: readonly Subtask[]): number {
  const used = new Set<number>();
  for (const task of tasks) {
    used.add(task.id);
    for (const subtask of task.subtasks) used.add(subtask.id);
  }
  for (const subtask of draftSubtasks) used.add(subtask.id);
  return createUniqueNumericId(used);
}

export function readStoredDraft(): Draft | null {
  const raw = readLocal(DRAFT_KEY);
  const draft = parseStoredDraft(raw);
  if (raw && !draft) removeLocal(DRAFT_KEY);
  return draft;
}
