import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { createTaskBackup } from '../data/backup';
import { normalizeImportedTasks } from '../data/normalize';
import type { Task } from '../domain/types';
import { openTaskRepository } from '../data/repository';

let downloads: Blob[] = [];

function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks(
    [{ id, name: `Task ${id}`, order: id * 10000, ...overrides }],
    { now: () => Date.parse('2026-12-11T00:00:00.000Z'), random: () => 0.5 },
  );
  return task as Task;
}

/** Fresh store module + fresh IndexedDB + download capture, loaded & ready. */
async function freshStore(presetStorage: Record<string, string> = {}) {
  vi.resetModules();
  downloads = [];
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal('window', { setTimeout, clearTimeout });
  const storage = new Map<string, string>(Object.entries(presetStorage));
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal('document', {
    createElement: () => ({ href: '', download: '', click: () => undefined }),
    documentElement: { dataset: {} },
  });
  URL.createObjectURL = (blob: Blob) => {
    downloads.push(blob);
    return 'blob:test';
  };
  URL.revokeObjectURL = () => undefined;
  const { useTaskStore } = await import('./tasks');
  await useTaskStore.getState().load();
  expect(useTaskStore.getState().status).toBe('ready');
  return useTaskStore;
}

async function seedMultiProject(useTaskStore: Awaited<ReturnType<typeof freshStore>>) {
  await useTaskStore.getState().commit([
    makeTask(1, { project: 'Work' }),
    makeTask(2, { project: 'Home' }),
    makeTask(3, { project: '' }),
  ]);
}

describe('project rename keeps the full in-memory task set (blocker 1)', () => {
  it('rename with tasks in multiple projects leaves every task in the store', async () => {
    const useTaskStore = await freshStore();
    await seedMultiProject(useTaskStore);
    expect(await useTaskStore.getState().renameProject('Work', 'Deep Work')).toBe('ok');
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 2, 3]);
    expect(tasks.find((t) => t.id === 1)?.project).toBe('Deep Work');
    expect(tasks.find((t) => t.id === 2)?.project).toBe('Home');
    expect(tasks.find((t) => t.id === 3)?.project).toBe('');
  });

  it('import + undo after rename loses no task', async () => {
    const useTaskStore = await freshStore();
    await seedMultiProject(useTaskStore);
    await useTaskStore.getState().renameProject('Work', 'Deep Work');
    const preview = useTaskStore
      .getState()
      .prepareImport('in.json', JSON.stringify(createTaskBackup([makeTask(9)], 'backup')));
    expect(await useTaskStore.getState().applyImport(preview, 'replace')).toBe('ok');
    expect(useTaskStore.getState().tasks.map((t) => t.id)).toEqual([9]);
    await useTaskStore.getState().undo();
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 2, 3]);
    expect(tasks.find((t) => t.id === 1)?.project).toBe('Deep Work');
    expect(tasks.find((t) => t.id === 2)?.project).toBe('Home');
  });

  it('emergency backup after rename contains all tasks', async () => {
    const useTaskStore = await freshStore();
    await seedMultiProject(useTaskStore);
    await useTaskStore.getState().renameProject('Work', 'Deep Work');
    useTaskStore.getState().exportEmergencyBackup();
    expect(downloads).toHaveLength(1);
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as { tasks: Task[] };
    expect(payload.tasks.map((t) => t.id).sort()).toEqual([1, 2, 3]);
  });
});

describe('id minting (blocker 2)', () => {
  const LEGACY_ID = 1_760_000_000_000_000;

  it('createTask beside a legacy-scale id mints a unique safe integer, not max+1', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(LEGACY_ID)]);
    const created = await useTaskStore.getState().createTask({ name: 'New' });
    expect(created).not.toBeNull();
    expect(Number.isSafeInteger(created?.id)).toBe(true);
    expect(created?.id).not.toBe(LEGACY_ID);
    expect(created?.id).not.toBe(LEGACY_ID + 1);
  });

  it('delete-then-create does not reuse the deleted id', async () => {
    const useTaskStore = await freshStore();
    const first = await useTaskStore.getState().createTask({ name: 'First' });
    expect(first).not.toBeNull();
    await useTaskStore.getState().deleteMany([first?.id as number]);
    expect(useTaskStore.getState().tasks).toHaveLength(0);
    const second = await useTaskStore.getState().createTask({ name: 'Second' });
    expect(second?.id).not.toBe(first?.id);
  });

  it('createTask re-mints colliding subtask ids instead of keeping duplicates', async () => {
    const useTaskStore = await freshStore();
    const created = await useTaskStore.getState().createTask({
      name: 'With subtasks',
      subtasks: [
        { id: LEGACY_ID, text: 'a', completed: false },
        { id: LEGACY_ID, text: 'b', completed: false },
      ],
    });
    const ids = created?.subtasks.map((s) => s.id) ?? [];
    expect(new Set(ids).size).toBe(2);
    expect(ids.every((id) => Number.isSafeInteger(id) && id !== created?.id)).toBe(true);
  });
});

describe('stale editor save refused (blocker 3)', () => {
  it('revision bump between open and save refuses, remote data intact, retry still refused', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { name: 'Original' })]);
    const baselineRevision = useTaskStore.getState().revision;
    // Another tab saves a newer version; this tab refreshes from storage.
    const otherTab = await openTaskRepository();
    const snapshot = await otherTab.readTaskSnapshot();
    await otherTab.updateTask(
      { ...(snapshot.tasks[0] as Task), name: 'Remote newer' },
      snapshot.taskRevision,
    );
    otherTab.close();
    await useTaskStore.getState().refreshFromStorage();
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Remote newer');

    const result = await useTaskStore
      .getState()
      .saveEditorTask(1, { name: 'Local stale edit' }, baselineRevision);
    expect(result).toBe('stale');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Remote newer');
    // Retry without reloading the latest is still refused.
    const retry = await useTaskStore
      .getState()
      .saveEditorTask(1, { name: 'Local stale edit' }, baselineRevision);
    expect(retry).toBe('stale');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Remote newer');
    // Persisted record is the remote version too.
    const verify = await openTaskRepository();
    expect((await verify.readTaskSnapshot()).tasks[0]?.name).toBe('Remote newer');
    verify.close();
  });

  it('after reloading latest (new baseline) the save succeeds', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { name: 'Original' })]);
    const baselineRevision = useTaskStore.getState().revision;
    const otherTab = await openTaskRepository();
    const snapshot = await otherTab.readTaskSnapshot();
    await otherTab.updateTask(
      { ...(snapshot.tasks[0] as Task), name: 'Remote newer' },
      snapshot.taskRevision,
    );
    otherTab.close();
    await useTaskStore.getState().refreshFromStorage();
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'Stale' }, baselineRevision),
    ).toBe('stale');
    // Reload-latest re-baselines the editor at the current revision.
    const reloadedBaseline = useTaskStore.getState().revision;
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'After reload' }, reloadedBaseline),
    ).toBe('ok');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('After reload');
  });

  it('remote delete between open and save is refused, not resurrected', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1)]);
    const baselineRevision = useTaskStore.getState().revision;
    const otherTab = await openTaskRepository();
    const snapshot = await otherTab.readTaskSnapshot();
    await otherTab.deleteTasks([1], snapshot.taskRevision);
    otherTab.close();
    await useTaskStore.getState().refreshFromStorage();
    expect(useTaskStore.getState().tasks).toHaveLength(0);
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'Zombie' }, baselineRevision),
    ).toBe('stale');
    expect(useTaskStore.getState().tasks).toHaveLength(0);
  });

  it('unchanged baseline saves normally', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { name: 'Original' })]);
    const baselineRevision = useTaskStore.getState().revision;
    expect(
      await useTaskStore.getState().saveEditorTask(1, { name: 'Edited' }, baselineRevision),
    ).toBe('ok');
    expect(useTaskStore.getState().tasks[0]?.name).toBe('Edited');
  });
});

describe('recurrence chain repair (blocker 4)', () => {
  function chain() {
    const due = { repeatType: 'daily', dueLocalTime: '10:00' };
    // Lineage applied after makeTask: single-task import normalization
    // would sanitize the (then dangling) references to null.
    return [
      {
        ...makeTask(1, {
          ...due, name: 'A', dueLocalDate: '2026-12-11', completed: true,
          completedAt: '2026-12-11T01:00:00.000Z',
        }),
        nextRepeatTaskId: 2,
      },
      {
        ...makeTask(2, { ...due, name: 'B', dueLocalDate: '2026-12-12' }),
        repeatSourceId: 1, repeatCreatedFrom: 1, nextRepeatTaskId: 3,
      },
      {
        ...makeTask(3, { ...due, name: 'C', dueLocalDate: '2026-12-13' }),
        repeatSourceId: 1, repeatCreatedFrom: 2,
      },
    ];
  }

  it('deleting the middle instance repairs lineage in memory and persisted', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit(chain());
    await useTaskStore.getState().deleteMany([2]);
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 3]);
    expect(tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
    expect(tasks.find((t) => t.id === 3)?.repeatCreatedFrom).toBe(1);
    const verify = await openTaskRepository();
    const stored = (await verify.readTaskSnapshot()).tasks;
    expect(stored.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
    expect(stored.find((t) => t.id === 3)?.repeatCreatedFrom).toBe(1);
    verify.close();
  });

  it('re-completing the predecessor after middle deletion creates no duplicate successor', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit(chain());
    await useTaskStore.getState().deleteMany([2]);
    await useTaskStore.getState().toggleComplete(1); // reopen A
    await useTaskStore.getState().toggleComplete(1); // re-complete A
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.map((t) => t.id).sort()).toEqual([1, 3]);
    expect(tasks.find((t) => t.id === 3)?.dueLocalDate).toBe('2026-12-13');
    expect(tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBe(3);
  });

  it('deleting the terminal future clears the predecessor next link in memory', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit(chain().slice(0, 2));
    await useTaskStore.getState().deleteMany([2]);
    expect(useTaskStore.getState().tasks.find((t) => t.id === 1)?.nextRepeatTaskId).toBeNull();
  });

  it('skip with a future instance scheduled is blocked with a warning, zero writes', async () => {
    const useTaskStore = await freshStore();
    const [a, b] = chain();
    await useTaskStore.getState().commit([{ ...(a as Task), completed: false, completedAt: null }, b as Task]);
    const revisionBefore = useTaskStore.getState().revision;
    await useTaskStore.getState().skip(1);
    const tasks = useTaskStore.getState().tasks;
    expect(tasks.find((t) => t.id === 1)?.dueLocalDate).toBe('2026-12-11');
    expect(useTaskStore.getState().revision).toBe(revisionBefore);
    const { useToastStore } = await import('./toast');
    expect(useToastStore.getState().toast?.message).toMatch(/next one is already scheduled|下一次已经安排/);
  });

  it('uncompleting a dead occurrence with a live successor is blocked (no fork)', async () => {
    const useTaskStore = await freshStore();
    const [a, b] = chain();
    await useTaskStore.getState().commit([a as Task, b as Task]);
    await useTaskStore.getState().toggleComplete(2); // complete B → spawns C
    let tasks = useTaskStore.getState().tasks;
    const spawned = tasks.find((t) => t.id !== 1 && t.id !== 2) as Task;
    expect(spawned).toBeTruthy();
    expect(tasks.filter((t) => !t.completed && !t.archived).map((t) => t.id))
      .toEqual([spawned.id]);
    const revisionBefore = useTaskStore.getState().revision;
    await useTaskStore.getState().toggleComplete(2); // uncomplete B: blocked
    tasks = useTaskStore.getState().tasks;
    expect(useTaskStore.getState().revision).toBe(revisionBefore);
    expect(tasks.find((t) => t.id === 2)?.completed).toBe(true);
    expect(tasks.filter((t) => !t.completed && !t.archived).map((t) => t.id))
      .toEqual([spawned.id]);
    const { useToastStore } = await import('./toast');
    expect(useToastStore.getState().toast?.message)
      .toMatch(/next one is already scheduled|下一次已经安排/);
    // Archiving the successor first makes the revival legal again.
    await useTaskStore.getState().archiveMany([spawned.id], true);
    await useTaskStore.getState().toggleComplete(2);
    tasks = useTaskStore.getState().tasks;
    expect(tasks.filter((t) => !t.completed && !t.archived).map((t) => t.id)).toEqual([2]);
  });

  it('unarchiving a dead occurrence with a live successor is blocked (no fork)', async () => {
    const useTaskStore = await freshStore();
    const [a, b] = chain();
    await useTaskStore.getState().commit([a as Task, b as Task]);
    await useTaskStore.getState().archiveMany([2], true); // archive B
    await useTaskStore.getState().toggleComplete(1); // reopen A (no live successor yet)
    await useTaskStore.getState().toggleComplete(1); // re-complete A → spawns past B
    let tasks = useTaskStore.getState().tasks;
    const spawned = tasks.find((t) => t.id !== 1 && t.id !== 2) as Task;
    expect(spawned).toBeTruthy();
    expect(tasks.filter((t) => !t.completed && !t.archived).map((t) => t.id))
      .toEqual([spawned.id]);
    const revisionBefore = useTaskStore.getState().revision;
    await useTaskStore.getState().archiveMany([2], false); // unarchive B: blocked
    tasks = useTaskStore.getState().tasks;
    expect(useTaskStore.getState().revision).toBe(revisionBefore);
    expect(tasks.find((t) => t.id === 2)?.archived).toBe(true);
    expect(tasks.filter((t) => !t.completed && !t.archived).map((t) => t.id))
      .toEqual([spawned.id]);
    const { useToastStore } = await import('./toast');
    expect(useToastStore.getState().toast?.message)
      .toMatch(/next one is already scheduled|下一次已经安排/);
  });
});

/** Device-local YYYY-MM-DD offset from today (the store's clock). */
function localKey(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

describe('capture routing (decision 1)', () => {
  it('future-dated Today capture is planned for that date in the library, toast + undo', async () => {
    const useTaskStore = await freshStore();
    const parsed = await useTaskStore.getState().addFromCapture('明天 未来会议', true);
    expect(parsed?.name).toBe('未来会议');
    const task = useTaskStore.getState().tasks[0];
    expect(task?.dueLocalDate).toBe(localKey(1));
    expect(task?.focusDate).toBe(localKey(1)); // not today: off the desk
    const { useToastStore } = await import('./toast');
    const toast = useToastStore.getState().toast;
    expect(toast?.message).toContain(localKey(1));
    expect(toast?.message).toMatch(/library|任务库/);
    expect(toast?.actionLabel).toBeTruthy(); // undo offered
    await useTaskStore.getState().undo();
    expect(useTaskStore.getState().tasks).toHaveLength(0);
  });

  it('no date / today / past date stays on today’s desk; library capture unplanned', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().addFromCapture('无日期任务', true);
    await useTaskStore.getState().addFromCapture('今天 今天任务', true);
    await useTaskStore.getState().addFromCapture('昨天 逾期任务', true);
    await useTaskStore.getState().addFromCapture('明天 仓库任务', false);
    const byName = new Map(useTaskStore.getState().tasks.map((t) => [t.name, t]));
    expect(byName.get('无日期任务')?.focusDate).toBe(localKey(0));
    expect(byName.get('今天任务')?.focusDate).toBe(localKey(0));
    // Past date: already overdue, needs attention now — desk, not library.
    expect(byName.get('逾期任务')?.focusDate).toBe(localKey(0));
    expect(byName.get('逾期任务')?.dueLocalDate).toBe(localKey(-1));
    expect(byName.get('仓库任务')?.focusDate).toBeNull();
    expect(byName.get('仓库任务')?.dueLocalDate).toBe(localKey(1));
  });
});

describe('day rollover returns stale plans (decision 4)', () => {
  it('load returns stale active plans, note shows once and dismissal persists', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([
      makeTask(1, { name: 'stale', focusDate: localKey(-1), project: 'Lab', tags: ['x'] }),
      makeTask(2, { name: 'today', focusDate: localKey(0) }),
      makeTask(3, {
        name: 'done-stale',
        focusDate: localKey(-2),
        completed: true,
        completedAt: new Date().toISOString(),
      }),
    ]);
    // Reload: rollover folds into load's write-back.
    await useTaskStore.getState().load();
    const tasks = useTaskStore.getState().tasks;
    const stale = tasks.find((t) => t.id === 1);
    expect(stale?.focusDate).toBeNull();
    // Carryover marker: choose sheet surfaces it as previously planned.
    expect(stale?.returnedFromFocusDate).toBe(localKey(-1));
    expect(stale?.project).toBe('Lab'); // other fields kept
    expect(stale?.tags).toEqual(['x']);
    expect(tasks.find((t) => t.id === 2)?.focusDate).toBe(localKey(0));
    expect(tasks.find((t) => t.id === 3)?.focusDate).toBe(localKey(-2)); // history kept
    expect(useTaskStore.getState().returnedNoteCount).toBe(1);

    // Dismissal persists across reload; no nagging, no re-return.
    useTaskStore.getState().dismissReturnedNote();
    expect(useTaskStore.getState().returnedNoteCount).toBe(0);
    await useTaskStore.getState().load();
    expect(useTaskStore.getState().returnedNoteCount).toBe(0);
    expect(useTaskStore.getState().tasks.find((t) => t.id === 1)?.focusDate).toBeNull();

    // A new stale batch (e.g. import) earns a fresh note via refresh.
    await useTaskStore.getState().commit([
      ...useTaskStore.getState().tasks,
      makeTask(4, { name: 'stale-2', focusDate: localKey(-3) }),
    ]);
    await useTaskStore.getState().refreshFromStorage();
    expect(useTaskStore.getState().tasks.find((t) => t.id === 4)?.focusDate).toBeNull();
    expect(useTaskStore.getState().returnedNoteCount).toBe(1);
  });

  it('re-planning or unplanning a returned task clears its carryover marker', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([
      makeTask(1, { focusDate: localKey(-1) }),
      makeTask(2, { focusDate: localKey(-2) }),
    ]);
    await useTaskStore.getState().load();
    const returned = useTaskStore.getState().tasks;
    expect(returned.find((t) => t.id === 1)?.returnedFromFocusDate).toBe(localKey(-1));
    expect(returned.find((t) => t.id === 2)?.returnedFromFocusDate).toBe(localKey(-2));

    // Pick it for today from the choose sheet: marker settles.
    await useTaskStore.getState().planToggle(1);
    const picked = useTaskStore.getState().tasks.find((t) => t.id === 1);
    expect(picked?.focusDate).toBe(localKey(0));
    expect(picked && 'returnedFromFocusDate' in picked).toBe(false);

    // Deliberately unplan the other: also settled, stays warehouse.
    await useTaskStore.getState().planMany([2], false);
    const unplanned = useTaskStore.getState().tasks.find((t) => t.id === 2);
    expect(unplanned?.focusDate).toBeNull();
    expect(unplanned && 'returnedFromFocusDate' in unplanned).toBe(false);
  });

  it('rolloverDay is idempotent and silent when nothing is stale', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { focusDate: localKey(0) })]);
    const revision = useTaskStore.getState().revision;
    await useTaskStore.getState().rolloverDay();
    await useTaskStore.getState().rolloverDay();
    expect(useTaskStore.getState().revision).toBe(revision);
    expect(useTaskStore.getState().returnedNoteCount).toBe(0);
  });
});

describe('batch add-to-today full hint (decision 10)', () => {
  it('hint appears only beyond 8 planned, planning still succeeds', async () => {
    const useTaskStore = await freshStore();
    const ids = Array.from({ length: 9 }, (_, i) => i + 1);
    await useTaskStore.getState().commit(ids.map((id) => makeTask(id)));
    const { useToastStore } = await import('./toast');

    await useTaskStore.getState().planMany(ids.slice(0, 8), true);
    expect(useToastStore.getState().toast?.message).not.toMatch(/full|有点满/);

    await useTaskStore.getState().planMany(ids.slice(8), true);
    expect(useToastStore.getState().toast?.message).toMatch(/full|有点满/);
    expect(useToastStore.getState().toast?.actionLabel).toBeTruthy(); // undo kept
    // Non-blocking: all 9 are on the desk.
    expect(
      useTaskStore.getState().tasks.filter((t) => t.focusDate === localKey(0)),
    ).toHaveLength(9);
  });
});

describe('example tasks (decision 7)', () => {
  it('one planned today, the rest wait in the library', async () => {
    const useTaskStore = await freshStore();
    expect(await useTaskStore.getState().addExampleTasks()).toBe(true);
    const tasks = [...useTaskStore.getState().tasks].sort((a, b) => a.order - b.order);
    expect(tasks).toHaveLength(3);
    expect(tasks[0]?.focusDate).toBe(localKey(0));
    expect(tasks[1]?.focusDate).toBeNull();
    expect(tasks[2]?.focusDate).toBeNull();
    // Copy teaches the pick flow in whichever language seeded them.
    expect(tasks[1]?.name).toMatch(/任务库|library/);
    expect(tasks[2]?.name).toMatch(/挑中|[Pp]ick it/);
    // Second call is a no-op (non-empty store).
    expect(await useTaskStore.getState().addExampleTasks()).toBe(false);
    expect(useTaskStore.getState().tasks).toHaveLength(3);
  });
});

describe('reminder sound/vibration defaults (decision 5)', () => {
  it('fresh store is quiet; dated task still defaults to 15-min reminder', async () => {
    const useTaskStore = await freshStore();
    expect(useTaskStore.getState().reminderSound).toBe(false);
    expect(useTaskStore.getState().reminderVibration).toBe(false);
    const created = await useTaskStore.getState().createTask({
      name: 'Dated',
      dueLocalDate: localKey(1),
      dueLocalTime: '10:00',
    });
    expect(created?.reminderOffset).toBe(15);
    expect(created && 'reminderSound' in created).toBe(false);
    expect(created && 'reminderVibration' in created).toBe(false);
  });

  it('date-only task gets no default reminder (no 23:44 wake-up)', async () => {
    const useTaskStore = await freshStore();
    const created = await useTaskStore.getState().createTask({
      name: 'Date only',
      dueLocalDate: localKey(1),
      dueLocalTime: null,
    });
    expect(created?.dueLocalTime).toBe('23:59'); // convention kept
    expect(created?.reminderOffset).toBe(-1);
    // Quick capture with a date but no time: same rule.
    await useTaskStore.getState().addFromCapture('明天 交报告', true);
    const captured = useTaskStore.getState().tasks.find((t) => t.name === '交报告');
    expect(captured?.dueLocalDate).toBe(localKey(1));
    expect(captured?.reminderOffset).toBe(-1);
    // Capture with an explicit time keeps the 15-minute default.
    await useTaskStore.getState().addFromCapture('明天 10:00 开会', true);
    const timed = useTaskStore.getState().tasks.find((t) => t.name === '开会');
    expect(timed?.reminderOffset).toBe(15);
  });

  it('explicit reminder on a date-only task is respected', async () => {
    const useTaskStore = await freshStore();
    const created = await useTaskStore.getState().createTask({
      name: 'Date only, remind me',
      dueLocalDate: localKey(1),
      dueLocalTime: null,
      reminderOffset: 1440,
    });
    expect(created?.reminderOffset).toBe(1440);
  });

  it('explicitly stored global on is respected; stored off stays off', async () => {
    const on = await freshStore({ reminderSound: 'true', reminderVibration: 'true' });
    expect(on.getState().reminderSound).toBe(true);
    expect(on.getState().reminderVibration).toBe(true);
    const off = await freshStore({ reminderSound: 'false', reminderVibration: 'false' });
    expect(off.getState().reminderSound).toBe(false);
    expect(off.getState().reminderVibration).toBe(false);
  });

  it('per-task opt-in is stored only when true', async () => {
    const useTaskStore = await freshStore();
    const created = await useTaskStore.getState().createTask({
      name: 'Loud',
      dueLocalDate: localKey(1),
      dueLocalTime: '10:00',
      reminderSound: true,
      reminderVibration: false,
    });
    expect(created?.reminderSound).toBe(true);
    expect(created && 'reminderVibration' in created).toBe(false);
  });
});

describe('snooze postpones reminder and plan (decision 8)', () => {
  const localDateOf = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  it('focusDate moves to the snooze target local date, toast stays short', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([
      makeTask(1, { focusDate: localKey(0) }),
      makeTask(2, { focusDate: null }),
    ]);
    // 25 hours always lands on a later local date than today.
    await useTaskStore.getState().snooze(1, 25 * 60);
    const snoozed = useTaskStore.getState().tasks.find((task) => task.id === 1);
    expect(snoozed?.snoozedUntil).toBeTruthy();
    expect(snoozed?.focusDate).toBe(localDateOf(snoozed?.snoozedUntil as string));
    expect(snoozed?.focusDate).not.toBe(localKey(0)); // off today's desk
    const { useToastStore } = await import('./toast');
    expect(useToastStore.getState().toast?.message).toMatch(/Snooze|推迟/);

    await useTaskStore.getState().snooze(2, 10);
    const unplanned = useTaskStore.getState().tasks.find((task) => task.id === 2);
    expect(unplanned?.focusDate).toBe(localDateOf(unplanned?.snoozedUntil as string));
  });

  it('undo restores the pre-snooze plan', async () => {
    const useTaskStore = await freshStore();
    await useTaskStore.getState().commit([makeTask(1, { focusDate: localKey(0) })]);
    await useTaskStore.getState().snooze(1, 25 * 60);
    expect(useTaskStore.getState().tasks[0]?.focusDate).not.toBe(localKey(0));
    await useTaskStore.getState().undo();
    expect(useTaskStore.getState().tasks[0]?.focusDate).toBe(localKey(0));
    expect(useTaskStore.getState().tasks[0]?.snoozedUntil).toBeNull();
  });
});
