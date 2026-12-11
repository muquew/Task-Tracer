/**
 * User harm prevented: import/merge/undo and saved-view writes are the
 * highest-blast-radius actions in the app — a stale preview applying
 * over newer data, or a view save silently dropping views, destroys
 * user work. Integration: real store + fake IndexedDB.
 */
import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { createSavedViewsBackup, createTaskBackup } from '../data/backup';
import { normalizeImportedTasks } from '../data/normalize';
import { dueReminders } from '../domain/reminders';
import type { Task } from '../domain/types';

const NOW = new Date('2026-12-11T09:00:00+09:00');
function makeTask(id: number, overrides: Record<string, unknown> = {}): Task {
  const [task] = normalizeImportedTasks([{ id, name: `T${id}`, order: id * 10000, ...overrides }], {
    now: () => NOW.getTime(),
    random: () => 0.5,
  });
  return task as Task;
}

let downloads: Blob[] = [];

async function freshStore() {
  vi.resetModules();
  downloads = [];
  globalThis.indexedDB = new IDBFactory();
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false }),
  });
  URL.createObjectURL = (blob: Blob) => {
    downloads.push(blob);
    return 'blob:test';
  };
  URL.revokeObjectURL = () => undefined;
  vi.stubGlobal('document', {
    createElement: () => ({ href: '', download: '', click: () => undefined }),
    documentElement: { dataset: {} },
  });
  const { useTaskStore } = await import('./tasks');
  await useTaskStore.getState().load();
  return useTaskStore;
}

function backupText(tasks: Task[]): string {
  return JSON.stringify(createTaskBackup(tasks));
}

describe('import apply', () => {
  it('merge keeps existing tasks and appends imported ones; undo restores', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'existing' });
    const preview = store.getState().prepareImport('b.json', backupText([makeTask(500)]));
    const result = await store.getState().applyImport(preview, 'merge', 'keep');
    expect(result).toBe('ok');
    expect(store.getState().tasks.map((t) => t.name).sort()).toEqual(['T500', 'existing']);
    await store.getState().undo();
    expect(store.getState().tasks.map((t) => t.name)).toEqual(['existing']);
  });

  it('replace swaps the whole set', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'existing' });
    const preview = store.getState().prepareImport('b.json', backupText([makeTask(500)]));
    expect(await store.getState().applyImport(preview, 'replace', 'keep')).toBe('ok');
    expect(store.getState().tasks.map((t) => t.name)).toEqual(['T500']);
  });

  it('a preview reviewed before another write is stale and writes nothing', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'existing' });
    const preview = store.getState().prepareImport('b.json', backupText([makeTask(500)]));
    await store.getState().createTask({ name: 'meanwhile' });
    expect(await store.getState().applyImport(preview, 'merge', 'keep')).toBe('stale');
    expect(store.getState().tasks.map((t) => t.name).sort()).toEqual(['existing', 'meanwhile']);
  });
});

describe('saved views', () => {
  it('save/rename/reorder/delete round-trip through the repository', async () => {
    const store = await freshStore();
    const input = {
      name: 'Focus',
      searchQuery: 'focus',
      filter: 'active' as const,
      projectFilter: { kind: 'all' } as const,
      sort: 'smart' as const,
      viewMode: 'list' as const,
    };
    expect(await store.getState().saveView(input)).toBe('ok');
    expect(await store.getState().saveView({ ...input, name: 'Later', searchQuery: 'later' })).toBe('ok');
    // Newest view first.
    expect(store.getState().savedViews.map((v) => v.name)).toEqual(['Later', 'Focus']);
    const focus = store.getState().savedViews.find((v) => v.name === 'Focus');
    const later = store.getState().savedViews.find((v) => v.name === 'Later');
    await store.getState().renameView(focus?.id as string, 'Focus renamed');
    await store.getState().reorderView(focus?.id as string, -1);
    expect(store.getState().savedViews.map((v) => v.name)).toEqual(['Focus renamed', 'Later']);
    await store.getState().deleteView(later?.id as string);
    expect(store.getState().savedViews.map((v) => v.name)).toEqual(['Focus renamed']);
  });
});

describe('bulk housekeeping', () => {
  it('archiveCompleted archives only completed; clearCompleted deletes them', async () => {
    const store = await freshStore();
    await store.getState().commit([
      makeTask(1, { completed: true }),
      makeTask(2),
      makeTask(3, { completed: true, archived: true }),
    ]);
    await store.getState().archiveCompleted();
    expect(store.getState().tasks.find((t) => t.id === 1)?.archived).toBe(true);
    expect(store.getState().tasks.find((t) => t.id === 2)?.archived).toBe(false);
    // clearCompleted only removes completed tasks still in the active
    // list; archived history is kept.
    const store2 = await freshStore();
    await store2.getState().commit([
      makeTask(1, { completed: true }),
      makeTask(2),
      makeTask(3, { completed: true, archived: true }),
    ]);
    await store2.getState().clearCompleted();
    expect(store2.getState().tasks.map((t) => t.id)).toEqual([2, 3]);
  });

  it('renameProject moves tasks and refuses an existing target', async () => {
    const store = await freshStore();
    await store.getState().commit([
      makeTask(1, { project: 'Old' }),
      makeTask(2, { project: 'Taken' }),
    ]);
    expect(await store.getState().renameProject('Old', 'Taken')).toBe('exists');
    expect(await store.getState().renameProject('Old', 'New')).toBe('ok');
    expect(store.getState().tasks.find((t) => t.id === 1)?.project).toBe('New');
  });
});

describe('reminder delivery', () => {
  it('delivers once; the same candidate never delivers twice', async () => {
    const store = await freshStore();
    const due = makeTask(1, {
      dueLocalDate: '2026-12-11',
      dueLocalTime: '09:10',
      dueTimeZone: 'Asia/Tokyo',
      reminderOffset: 15,
    });
    await store.getState().commit([due]);
    const [candidate] = dueReminders(store.getState().tasks, NOW.getTime());
    expect(candidate).toBeDefined();
    expect(await store.getState().deliverReminder(candidate as never)).toBe(true);
    expect(await store.getState().deliverReminder(candidate as never)).toBe(false);
  });
});

describe('exports', () => {
  it('exportBackup downloads stored tasks and records coverage', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'alpha' });
    await store.getState().exportBackup();
    expect(downloads).toHaveLength(1);
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as {
      tasks: Task[];
      checksum: string;
    };
    expect(payload.tasks.map((t) => t.name)).toEqual(['alpha']);
    expect(payload.checksum).toBeTruthy();
    expect(store.getState().lastBackupAt).not.toBeNull();
    expect(store.getState().backupCoverage?.taskRevision).toBe(store.getState().revision);
  });

  it('exportCsv downloads a CSV containing the task', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'csv-task' });
    await store.getState().exportCsv();
    expect(downloads).toHaveLength(1);
    const csv = await (downloads[0] as Blob).text();
    expect(csv).toContain('csv-task');
    expect(csv.split('\n')[0]).toContain('name');
  });

  it('downloadPreImportSnapshot downloads the current set', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'before' });
    await store.getState().downloadPreImportSnapshot();
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as { tasks: Task[] };
    expect(payload.tasks.map((t) => t.name)).toEqual(['before']);
  });

  it('exportSavedViews downloads the stored views', async () => {
    const store = await freshStore();
    await store.getState().saveView({
      name: 'Focus', searchQuery: 'f', filter: 'active',
      projectFilter: { kind: 'all' }, sort: 'smart', viewMode: 'list',
    });
    await store.getState().exportSavedViews();
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as {
      savedViews: { name: string }[];
    };
    expect(payload.savedViews.map((v) => v.name)).toEqual(['Focus']);
  });
});

describe('prepareImport analysis', () => {
  it('flags name conflicts, duplicate ids and duplicate names', async () => {
    const store = await freshStore();
    await store.getState().createTask({ name: 'Existing' });
    const incoming = [
      makeTask(500, { name: 'existing' }),
      makeTask(501, { name: 'Twin' }),
      makeTask(501, { name: 'twin' }),
    ];
    const preview = store.getState().prepareImport('b.json', backupText(incoming));
    expect(preview.currentCount).toBe(1);
    expect(preview.conflictIndexes).toEqual([0]);
    expect(preview.duplicateIds).toEqual([501]);
    expect(preview.duplicateNames).toEqual(['twin']);
    expect(preview.reviewedRevision).toBe(store.getState().revision);
  });

  it('refuses an oversized import file', async () => {
    const store = await freshStore();
    const huge = `{"tasks":[],"pad":"${'x'.repeat(33 * 1024 * 1024)}"}`;
    expect(() => store.getState().prepareImport('big.json', huge)).toThrowError(/too large/);
  });
});

describe('saved-views import', () => {
  const viewInput = (name: string) => ({
    name, searchQuery: name, filter: 'active' as const,
    projectFilter: { kind: 'all' } as const, sort: 'smart' as const, viewMode: 'list' as const,
  });

  it('prepare + apply merges new views; stale review is refused', async () => {
    const store = await freshStore();
    await store.getState().saveView(viewInput('Mine'));
    const incomingText = JSON.stringify(
      createSavedViewsBackup([{ ...viewInput('Theirs'), id: 'view-x' }]),
    );
    const prepared = store.getState().prepareSavedViewsImport(incomingText);
    expect(prepared.plan.added).toBe(1);
    expect(
      await store.getState().applySavedViewsImport(prepared.incoming, prepared.reviewedViewsJson),
    ).toBe('ok');
    expect(store.getState().savedViews.map((v) => v.name).sort()).toEqual(['Mine', 'Theirs']);

    // Same reviewed snapshot again: views moved on, so stale.
    expect(
      await store.getState().applySavedViewsImport(prepared.incoming, prepared.reviewedViewsJson),
    ).toBe('stale');
  });

  it('views over the 12 cap are truncated, not silently merged', async () => {
    const store = await freshStore();
    for (let i = 0; i < 12; i += 1) {
      await store.getState().saveView(viewInput(`V${i}`));
    }
    const incomingText = JSON.stringify(
      createSavedViewsBackup([{ ...viewInput('Extra'), id: 'view-extra' }]),
    );
    const prepared = store.getState().prepareSavedViewsImport(incomingText);
    expect(prepared.plan.capacity).toBe(1);
    expect(
      await store.getState().applySavedViewsImport(prepared.incoming, prepared.reviewedViewsJson),
    ).toBe('ok');
    expect(store.getState().savedViews).toHaveLength(12);
    expect(store.getState().savedViews.some((v) => v.name === 'Extra')).toBe(false);
  });
});

describe('recovery points through the store', () => {
  it('list, export, restore, clear; stale reviews refused', async () => {
    const store = await freshStore();
    await store.getState().commit([makeTask(1), makeTask(2)]);
    await store.getState().deleteMany([2]); // forces a checkpoint of [1,2]
    const points = await store.getState().getRecoveryPoints();
    expect(points.length).toBeGreaterThanOrEqual(1);
    const point = points.find((p) => p.tasks.length === 2) ?? points[0];
    expect(point).toBeDefined();

    store.getState().exportRecoveryPoint(point as never);
    const payload = JSON.parse(await (downloads[0] as Blob).text()) as { tasks: Task[] };
    expect(payload.tasks.map((t) => t.id).sort()).toEqual([1, 2]);

    const historyIds = points.map((p) => p.id);
    expect(
      await store.getState().restoreRecoveryPoint(
        (point as { id: string }).id,
        store.getState().revision + 99,
        historyIds,
      ),
    ).toBe('stale');
    expect(
      await store.getState().restoreRecoveryPoint(
        (point as { id: string }).id,
        store.getState().revision,
        historyIds,
      ),
    ).toBe('ok');
    expect(store.getState().tasks.map((t) => t.id).sort()).toEqual([1, 2]);

    const after = await store.getState().getRecoveryPoints();
    expect(await store.getState().clearRecoveryHistory(['bogus'])).toBe('stale');
    expect(
      await store.getState().clearRecoveryHistory(after.map((p) => p.id)),
    ).toBe('ok');
    expect(await store.getState().getRecoveryPoints()).toEqual([]);
  });
});

describe('diagnostics + dev seed', () => {
  it('collectDiagnostics reports storage available when ready', async () => {
    const store = await freshStore();
    const report = await store.getState().collectDiagnostics();
    expect(report.type).toBe('task-tracer-diagnostics');
    expect(report.storage.available).toBe(true);
    expect(report.storage.error).toBeNull();
    expect(report.databaseVersion).toBe(2);
  });

  it('seedDevFixture loads the rich fixture in dev', async () => {
    const store = await freshStore();
    const rich = (await import('../data/fixtures/task-backup-rich-5.3.0.json')).default;
    const views = (await import('../data/fixtures/saved-views-5.3.0.json')).default;
    vi.stubGlobal('fetch', (url: string) => Promise.resolve({
      json: () => Promise.resolve(url.includes('saved-views') ? views : rich),
    }));
    await store.getState().seedDevFixture();
    expect(store.getState().status).toBe('ready');
    expect(store.getState().tasks.length).toBeGreaterThan(0);
    vi.unstubAllGlobals();
  });
});
