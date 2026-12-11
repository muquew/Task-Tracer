import { describe, expect, it } from 'vitest';
import type { Task } from '../data/types';
import { dueReminders, nextReminderAt, nextReminderWakeAt, reminderKey } from './reminders';
import { backupFreshness, buildDiagnostics } from './settings';

const NOW = Date.parse('2026-12-11T05:00:00.000Z');

function task(patch: Partial<Task> = {}): Task {
  return {
    id: 1,
    name: 'Task',
    description: '',
    project: '',
    tags: [],
    dueDate: '2026-12-11T06:00:00.000Z',
    dueAt: '2026-12-11T06:00:00.000Z',
    dueLocalDate: '2026-12-11',
    dueLocalTime: '14:00',
    dueTimeZone: 'Asia/Tokyo',
    reminderOffset: 15,
    reminderRepeat: -1,
    repeatType: 'none',
    repeatInterval: 1,
    repeatWeekdays: [],
    repeatPaused: false,
    repeatSourceId: null,
    repeatCreatedFrom: null,
    nextRepeatTaskId: null,
    snoozedUntil: null,
    lastReminderAt: null,
    subtasks: [],
    completed: false,
    completedAt: null,
    archived: false,
    archivedAt: null,
    focusDate: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    order: 10000,
    ...patch,
  };
}

describe('reminder engine', () => {
  it('fires at due minus offset and dedupes one-time delivery', () => {
    const t = task();
    expect(nextReminderAt(t, NOW)).toBe(Date.parse('2026-12-11T05:45:00.000Z'));
    expect(dueReminders([t], NOW)).toEqual([]);
    const at = Date.parse('2026-12-11T05:45:00.000Z');
    expect(dueReminders([t], at)).toHaveLength(1);
    const delivered = task({ lastReminderAt: new Date(at).toISOString() });
    expect(dueReminders([delivered], at + 60_000)).toEqual([]);
    expect(nextReminderAt(delivered, at + 60_000)).toBeNull();
  });

  it('treats exactly -1 as off but other negative offsets as after due', () => {
    expect(nextReminderAt(task({ reminderOffset: -1 }), NOW)).toBeNull();
    expect(nextReminderAt(task({ reminderOffset: -2.5 }), NOW)).toBe(
      Date.parse('2026-12-11T06:02:30.000Z'),
    );
    expect(nextReminderAt(task({ reminderOffset: 7.5 }), NOW)).toBe(
      Date.parse('2026-12-11T05:52:30.000Z'),
    );
  });

  it('repeats from last delivery and honors snooze', () => {
    const repeated = task({
      reminderRepeat: 22.5,
      lastReminderAt: '2026-12-11T04:30:00.000Z',
    });
    expect(nextReminderAt(repeated, NOW)).toBe(Date.parse('2026-12-11T04:52:30.000Z'));
    expect(dueReminders([repeated], NOW)).toHaveLength(1);

    const snoozed = task({ snoozedUntil: '2026-12-11T05:30:00.000Z' });
    expect(nextReminderAt(snoozed, NOW)).toBe(Date.parse('2026-12-11T05:30:00.000Z'));
    expect(dueReminders([snoozed], Date.parse('2026-12-11T05:30:00.000Z'))).toHaveLength(1);
    const deliveredAfterSnooze = task({
      snoozedUntil: '2026-12-11T04:30:00.000Z',
      lastReminderAt: '2026-12-11T04:30:00.000Z',
    });
    expect(nextReminderAt(deliveredAfterSnooze, NOW)).toBeNull();
  });

  it('misses an ordinary first reminder over 30 minutes past due', () => {
    const late = Date.parse('2026-12-11T06:31:00.000Z');
    expect(nextReminderAt(task(), late)).toBeNull();
    expect(dueReminders([task()], late)).toEqual([]);
    const snoozed = task({ snoozedUntil: '2026-12-11T06:31:00.000Z' });
    expect(dueReminders([snoozed], late)).toHaveLength(1);
  });

  it('skips completed, archived and undated tasks; wake is earliest future', () => {
    const tasks = [
      task({ id: 1, completed: true }),
      task({ id: 2, archived: true }),
      task({ id: 3, dueAt: null, dueDate: null }),
      task({ id: 4, reminderOffset: 30 }),
      task({ id: 5, reminderOffset: 15 }),
    ];
    expect(nextReminderWakeAt(tasks, NOW)).toBe(Date.parse('2026-12-11T05:30:00.000Z'));
    expect(reminderKey(tasks[4] as Task)).toContain('5|2026-12-11T06:00:00.000Z|15|-1');
  });
});

describe('backup freshness', () => {
  const date = '2026-12-10T05:00:00.000Z';
  it('empty workspace is never due', () => {
    expect(
      backupFreshness({ taskCount: 0, taskRevision: 9, lastBackupAt: null, coverage: null, now: NOW }),
    ).toEqual({ state: 'empty', due: false });
  });
  it('revision mismatch is due regardless of age', () => {
    expect(
      backupFreshness({
        taskCount: 3,
        taskRevision: 10,
        lastBackupAt: date,
        coverage: { date, taskRevision: 9 },
        now: NOW,
      }).state,
    ).toBe('due-revision');
  });
  it('matching coverage goes due at seven days', () => {
    const input = {
      taskCount: 3,
      taskRevision: 9,
      lastBackupAt: date,
      coverage: { date, taskRevision: 9 },
    };
    expect(backupFreshness({ ...input, now: NOW }).state).toBe('fresh');
    expect(backupFreshness({ ...input, now: Date.parse(date) + 7 * 86400_000 }).state).toBe(
      'due-age',
    );
  });
  it('legacy date without coverage is unknown and due', () => {
    expect(
      backupFreshness({ taskCount: 1, taskRevision: 1, lastBackupAt: date, coverage: null, now: NOW })
        .state,
    ).toBe('due-unknown');
  });
});

describe('diagnostics', () => {
  it('contains only the privacy-safe schema', () => {
    const report = buildDiagnostics({
      generatedAt: '2026-12-11T05:00:00.000Z',
      appVersion: '6.0.0-dev',
      resourceVersion: '6.0.0-dev',
      databaseVersion: 2,
      browser: { userAgent: 'UA', language: 'zh-CN', online: true, standalone: false },
      capabilities: { notifications: true },
      storage: { available: true, error: null, persistent: null, usageBytes: 10, quotaBytes: 100 },
      serviceWorker: { controlled: false },
    });
    expect(Object.keys(report)).toEqual([
      'type',
      'schemaVersion',
      'generatedAt',
      'appVersion',
      'resourceVersion',
      'databaseVersion',
      'browser',
      'capabilities',
      'storage',
      'serviceWorker',
    ]);
    expect(JSON.stringify(report)).not.toContain('Task');
  });
});
