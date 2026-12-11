import { describe, expect, it } from 'vitest';
import {
  BackupFormatError,
  createChecksum,
  createTaskBackup,
  parseTaskBackup,
  prepareImportedTasksForMerge,
  stableStringify,
} from './backup';
import { normalizeImportedTasks, normalizeLoadedTasks } from './normalize';
import { normalizeSavedViews } from './saved-views';
import type { Task } from '../domain/types';

import richFixture from './fixtures/task-backup-rich-5.3.0.json';
import plainFixture from './fixtures/task-backup-5.3.0.json';
import viewsFixture from './fixtures/saved-views-5.3.0.json';

const FIXTURES: Record<string, unknown> = {
  'task-backup-rich-5.3.0.json': richFixture,
  'task-backup-5.3.0.json': plainFixture,
  'saved-views-5.3.0.json': viewsFixture,
};

function fixture(name: string): Record<string, unknown> {
  // Deep copy so tests can tamper without mutating the import.
  return JSON.parse(JSON.stringify(FIXTURES[name])) as Record<string, unknown>;
}

const NOW = Date.parse('2026-12-11T00:00:00.000Z');
let randomSeq = 0;
const opts = { now: () => NOW, random: () => (randomSeq = (randomSeq + 0.001) % 1) };

describe('checksum (§5.2)', () => {
  it('matches the fixture files\u2019 checksums', () => {
    for (const name of ['task-backup-5.3.0.json', 'task-backup-rich-5.3.0.json', 'saved-views-5.3.0.json']) {
      const payload = fixture(name);
      expect(createChecksum(payload), name).toBe(payload.checksum);
    }
  });

  it('stable stringify sorts keys, drops undefined props, nulls undefined items', () => {
    expect(stableStringify({ b: 1, a: undefined, c: [undefined, { d: 2 }] })).toBe(
      '{"b":1,"c":[null,{"d":2}]}',
    );
  });

  it('hashes UTF-16 code units (non-ASCII names)', () => {
    // Independently computed FNV-1a over charCodeAt units of the stable text.
    const payload = { name: '实验室 🎉' };
    const text = stableStringify(payload) as string;
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    expect(createChecksum(payload)).toBe(`fnv1a32:${(hash >>> 0).toString(16).padStart(8, '0')}`);
  });
});

describe('task backup create/parse (§5.1, §6.1)', () => {
  it('creates a 2.4 envelope with verifiable checksum', () => {
    const tasks = normalizeImportedTasks([{ id: 1, name: 'A' }], opts);
    const payload = createTaskBackup(tasks, 'backup', { date: '2026-12-11T04:32:23.000Z', random: () => 0.5 });
    expect(payload.version).toBe('2.4');
    expect(payload.type).toBe('backup');
    expect(payload.app).toBe('Task Tracer');
    expect(payload.exportId).toMatch(/^backup-20261211043223-/);
    expect(payload.schema).toMatchObject({ version: '2.4', storage: 'indexeddb' });
    expect(payload.schema.includes).toHaveLength(11);
    expect(payload.versionNotes).toHaveLength(2);
    expect(payload.checksum).toBe(createChecksum(payload as unknown as Record<string, unknown>));
    expect(Object.keys(payload)).toEqual([
      'version', 'type', 'exportId', 'date', 'app', 'schema', 'versionNotes', 'tasks', 'checksum',
    ]);
  });

  it('emergency mode: memory-fallback storage and a third note', () => {
    const payload = createTaskBackup([], 'emergency-backup', { date: '2026-12-11T04:32:23.000Z' });
    expect(payload.schema.storage).toBe('memory-fallback');
    expect(payload.versionNotes).toHaveLength(3);
  });

  it('parses the rich fixture: 15 tasks, valid checksum, no compatibility step', () => {
    const parsed = parseTaskBackup(fixture('task-backup-rich-5.3.0.json'), opts);
    expect(parsed.tasks).toHaveLength(15);
    expect(parsed.checksumStatus).toBe('valid');
    expect(parsed.sourceVersion).toBe('2.4');
    expect(parsed.compatibilitySteps).toEqual([]);
    expect(parsed.envelope).toBe('object');
  });

  it('accepts bare arrays, unversioned and other-version envelopes', () => {
    const bare = parseTaskBackup([{ id: 1, name: 'A' }], opts);
    expect(bare.checksumStatus).toBe('unavailable');
    expect(bare.compatibilitySteps).toEqual([{ from: 'legacy-array', to: '2.4' }]);

    const unversioned = parseTaskBackup({ tasks: [{ id: 1, name: 'A' }] }, opts);
    expect(unversioned.checksumStatus).toBe('missing');
    expect(unversioned.compatibilitySteps).toEqual([{ from: 'unversioned', to: '2.4' }]);

    const old = parseTaskBackup({ version: '2.1', tasks: [] }, opts);
    expect(old.compatibilitySteps).toEqual([{ from: '2.1', to: '2.4' }]);

    const future = parseTaskBackup({ schema: { version: '9.9' }, version: '2.4', tasks: [] }, opts);
    expect(future.sourceVersion).toBe('9.9');
  });

  it('tampered payload → invalid checksum but still parses', () => {
    const payload = fixture('task-backup-5.3.0.json');
    (payload.tasks as Record<string, unknown>[])[0] = {
      ...(payload.tasks as Record<string, unknown>[])[0],
      name: 'tampered',
    };
    const parsed = parseTaskBackup(payload, opts);
    expect(parsed.checksumStatus).toBe('invalid');
    expect(parsed.tasks).toHaveLength(8);
  });

  it('rejects non-backup shapes', () => {
    expect(() => parseTaskBackup({ nope: true })).toThrow(BackupFormatError);
    expect(() => parseTaskBackup('tasks')).toThrow(BackupFormatError);
    expect(() => parseTaskBackup(null)).toThrow(BackupFormatError);
  });

  it('fixture tasks survive import → load-normalize → export with zero field diffs', () => {
    const original = fixture('task-backup-rich-5.3.0.json');
    const parsed = parseTaskBackup(original, opts);
    const exported = createTaskBackup(normalizeLoadedTasks(parsed.tasks, opts).tasks, 'backup', {
      date: '2026-12-11T05:37:00.103Z',
    });
    const byId = (tasks: Task[]) => new Map(tasks.map((t) => [t.id, t]));
    const before = byId(original.tasks as Task[]);
    const after = byId(exported.tasks);
    expect(after.size).toBe(before.size);
    for (const [id, task] of before) {
      expect(after.get(id), `task ${id}`).toEqual(task);
    }
  });
});

describe('prepareImportedTasksForMerge (§6.2)', () => {
  const existing = normalizeImportedTasks(
    [
      { id: 1, name: 'Report', order: 10000 },
      { id: 2, name: 'Other', order: 20000 },
    ],
    opts,
  );

  it('conflict key is the normalized name; keep imports as additional task', () => {
    const imported = normalizeImportedTasks([{ id: 1, name: '  report ', order: 5 }], opts);
    const prepared = prepareImportedTasksForMerge(existing, imported, opts);
    expect(prepared.idsToDelete).toEqual([]);
    expect(prepared.tasks).toHaveLength(1);
    expect(prepared.tasks[0]?.id).not.toBe(1); // id collision → fresh id
    expect(prepared.tasks[0]?.order).toBe(30000); // appended after max, step 10000
  });

  it('skip drops the conflicting import; replace deletes existing by name', () => {
    const imported = normalizeImportedTasks([{ id: 9, name: 'Report' }], opts);
    expect(prepareImportedTasksForMerge(existing, imported, { ...opts, conflictDefault: 'skip' }).tasks).toEqual([]);
    const replaced = prepareImportedTasksForMerge(existing, imported, { ...opts, conflictDefault: 'replace' });
    expect(replaced.idsToDelete).toEqual([1]);
    expect(replaced.tasks[0]?.id).toBe(9); // no id collision → kept
  });

  it('per-task override beats the default; lineage remaps through fresh ids', () => {
    const imported = normalizeImportedTasks(
      [
        { id: 1, name: 'New parent', nextRepeatTaskId: 2 },
        { id: 2, name: 'Report', repeatCreatedFrom: 1 },
      ],
      opts,
    );
    const prepared = prepareImportedTasksForMerge(existing, imported, {
      ...opts,
      conflictDefault: 'skip',
      conflictActions: new Map([[1, 'keep']]),
    });
    expect(prepared.tasks).toHaveLength(2);
    const [parent, child] = prepared.tasks as [Task, Task];
    expect(parent.nextRepeatTaskId).toBe(child.id);
    expect(child.repeatCreatedFrom).toBe(parent.id);
    expect(prepared.tasks.map((t) => t.order)).toEqual([30000, 40000]);
  });

  it('lineage to existing (non-imported) tasks survives merge when declared external', () => {
    // Without declaring existing ids, normalization nulls the reference.
    const undeclared = normalizeImportedTasks([{ id: 50, name: 'Solo', repeatSourceId: 1 }], opts);
    expect(undeclared[0]?.repeatSourceId).toBeNull();
    // Merge import declares current task ids, so a partial repeat
    // chain keeps pointing at its predecessor already in the database.
    const imported = normalizeImportedTasks([{ id: 50, name: 'Solo', repeatSourceId: 1 }], {
      ...opts,
      externalReferenceIds: new Set([1]),
    });
    const prepared = prepareImportedTasksForMerge(existing, imported, opts);
    expect(prepared.tasks[0]?.repeatSourceId).toBe(1);
  });
});

describe('stored saved views (data compatibility, no transfer file)', () => {
  it('fixture views normalize and round-trip identically', () => {
    const original = fixture('saved-views-5.3.0.json');
    const stored = normalizeSavedViews(original.savedViews);
    expect(stored).toEqual(original.savedViews);
  });

  it('legacy string projectFilter and timeline/stats modes normalize on read', () => {
    const stored = normalizeSavedViews([
      { id: 'v1', name: 'Legacy', searchQuery: '', filter: 'active', projectFilter: 'Work', sort: 'smart', viewMode: 'timeline' },
      { id: 'v2', name: 'None', searchQuery: '', filter: 'all', projectFilter: '__none__', sort: 'smart', viewMode: 'stats' },
      { id: 'v3', name: 'Cal', searchQuery: '', filter: 'all', projectFilter: { kind: 'all' }, sort: 'smart', viewMode: 'calendar' },
    ]);
    // Stored string form is preserved for round-trip; dead modes read as list.
    expect(stored[0]?.projectFilter).toBe('Work');
    expect(stored.map((v) => v.viewMode)).toEqual(['list', 'list', 'calendar']);
  });

  it('caps at 12 and dedupes ids', () => {
    const stored = normalizeSavedViews(
      Array.from({ length: 20 }, () => ({
        id: 'same', name: 'V', searchQuery: '', filter: 'all',
        projectFilter: { kind: 'all' }, sort: 'smart', viewMode: 'list',
      })),
    );
    expect(stored).toHaveLength(12);
    expect(new Set(stored.map((v) => v.id)).size).toBe(12);
  });
});

describe('import size cap', () => {
  it('refuses an oversized task backup before parsing', async () => {
    const { parseTaskBackupJson, TASK_BACKUP_MAX_BYTES, BackupFormatError } =
      await import('./backup');
    const huge = `{"tasks":[],"pad":"${'x'.repeat(TASK_BACKUP_MAX_BYTES)}"}`;
    expect(() => parseTaskBackupJson(huge)).toThrowError(BackupFormatError);
    expect(() => parseTaskBackupJson(huge)).toThrowError(/too large/);
  });

  it('still parses a normal backup', async () => {
    const { parseTaskBackupJson, createTaskBackup } = await import('./backup');
    const parsed = parseTaskBackupJson(JSON.stringify(createTaskBackup([])));
    expect(parsed.tasks).toEqual([]);
    expect(parsed.checksumStatus).toBe('valid');
  });
});

describe('import structural caps', () => {
  it('rejects too many tasks with a clear error', () => {
    const raw = Array.from({ length: 30_001 }, (_, i) => ({ id: i + 1, name: `T${i}` }));
    expect(() => parseTaskBackup(raw, opts)).toThrowError(BackupFormatError);
    expect(() => parseTaskBackup(raw, opts)).toThrowError(/import limit for tasks \(max 30000\)/);
  });

  it('truncates overlong fields/counts per task instead of rejecting the file', () => {
    const parsed = parseTaskBackup(
      [
        {
          id: 1,
          name: 'x'.repeat(5001),
          description: 'y'.repeat(50_001),
          project: 'p'.repeat(1001),
          tags: Array.from({ length: 201 }, (_, i) => `t${i}`),
          subtasks: Array.from({ length: 1001 }, (_, i) => ({
            id: i + 2,
            text: i === 0 ? 'z'.repeat(5001) : 's',
          })),
        },
        { id: 9999, name: 'fine' },
      ],
      opts,
    );
    expect(parsed.truncatedTaskCount).toBe(1);
    const [task] = parsed.tasks;
    expect(task?.name).toHaveLength(5000);
    expect(task?.description).toHaveLength(50_000);
    expect(task?.project).toHaveLength(1000);
    expect(task?.tags).toHaveLength(200);
    expect(task?.subtasks).toHaveLength(1000);
    expect(task?.subtasks[0]?.text).toHaveLength(5000);
  });

  it('still rejects aggregate subtask floods', () => {
    const flood = Array.from({ length: 101 }, (_, i) => ({
      id: i + 1,
      name: `T${i}`,
      subtasks: Array.from({ length: 1000 }, (_, j) => ({ id: j + 2, text: 's' })),
    }));
    expect(() => parseTaskBackup(flood, opts)).toThrowError(/import limit for subtasks/);
  });

  it('self round-trip: an over-cap backup re-imports, then is stable', () => {
    const [overCap] = normalizeImportedTasks([{ id: 1, name: 'seed' }], opts);
    const original = {
      ...(overCap as Task),
      name: 'x'.repeat(6000),
      description: 'y'.repeat(60_000),
    };
    const first = parseTaskBackup(createTaskBackup([original]), opts);
    expect(first.truncatedTaskCount).toBe(1);
    const second = parseTaskBackup(createTaskBackup(first.tasks), opts);
    expect(second.truncatedTaskCount).toBe(0);
    expect(second.tasks).toEqual(first.tasks);
  });

  it('accepts data at the caps', () => {
    const parsed = parseTaskBackup(
      [{ id: 1, name: 'x'.repeat(5000), subtasks: [{ id: 2, text: 's' }] }],
      opts,
    );
    expect(parsed.tasks).toHaveLength(1);
  });
});

describe('merge order robustness', () => {
  it('handles a huge existing set without spread overflow and clamps orders', () => {
    const base = normalizeImportedTasks([{ id: 1, name: 'base', order: 1e308 }], opts)[0] as Task;
    const existing: Task[] = Array.from({ length: 150_000 }, (_, i) => ({
      ...base, id: i + 1, name: `E${i}`, order: i === 0 ? 1e308 : i * 10000,
    }));
    const imported = normalizeImportedTasks(
      [{ id: 900_001, name: 'new-a' }, { id: 900_002, name: 'new-b' }],
      opts,
    );
    const prepared = prepareImportedTasksForMerge(existing, imported, opts);
    expect(prepared.tasks).toHaveLength(2);
    const orders = prepared.tasks.map((task) => task.order);
    expect(orders.every((order) => Number.isFinite(order))).toBe(true);
    expect(orders[1] as number).toBeGreaterThan(orders[0] as number);
    expect(orders[1] as number).toBeLessThanOrEqual(4_000_000_000_000_000);
  });
});
