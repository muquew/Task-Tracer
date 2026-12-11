import { describe, expect, it } from 'vitest';
import type { Task } from './types';
import {
  dueReminders,
  nextReminderAt,
  notificationClickDestination,
  reminderAlertEnabled,
  storedReminderAlertEnabled,
  nextReminderWakeAt,
  reminderKey,
  reminderRepeatCountAfterDelivery,
  MAX_REMINDER_REPEATS,
} from './reminders';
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

  it('caps repeats at 10 deliveries after the first', () => {
    const base = task({
      reminderRepeat: 5,
      lastReminderAt: '2026-12-11T05:45:00.000Z',
      reminderRepeatCount: MAX_REMINDER_REPEATS - 1,
    });
    expect(nextReminderAt(base, NOW)).toBe(Date.parse('2026-12-11T05:50:00.000Z'));
    const capped = task({
      reminderRepeat: 5,
      lastReminderAt: '2026-12-11T05:50:00.000Z',
      reminderRepeatCount: MAX_REMINDER_REPEATS,
    });
    expect(nextReminderAt(capped, NOW)).toBeNull();
    expect(dueReminders([capped], NOW + 60 * 60_000)).toEqual([]);
    expect(nextReminderWakeAt([capped], NOW)).toBeNull();
  });

  it('stops repeats 24h past the due instant, whichever cap comes first', () => {
    // Due 2026-12-11T06:00Z; repeat every 60m, count still low.
    const within = task({
      reminderRepeat: 60,
      lastReminderAt: '2026-12-12T05:00:00.000Z',
      reminderRepeatCount: 3,
    });
    expect(nextReminderAt(within, Date.parse('2026-12-12T05:30:00.000Z'))).toBe(
      Date.parse('2026-12-12T06:00:00.000Z'),
    );
    const beyond = task({
      reminderRepeat: 60,
      lastReminderAt: '2026-12-12T05:30:00.000Z',
      reminderRepeatCount: 3,
    });
    expect(nextReminderAt(beyond, Date.parse('2026-12-12T05:45:00.000Z'))).toBeNull();
    // Late wake-up days later does not revive a stale repeat.
    expect(nextReminderAt(within, Date.parse('2026-12-15T00:00:00.000Z'))).toBeNull();
  });

  it('simulated engine stops firing after the cap; snooze resets the budget', () => {
    let t = task({ reminderRepeat: 5 });
    let now = Date.parse('2026-12-11T05:45:00.000Z');
    let deliveries = 0;
    for (let i = 0; i < 50; i++) {
      const at = nextReminderAt(t, now);
      if (at === null) break;
      now = Math.max(now, at);
      deliveries += 1;
      t = {
        ...t,
        lastReminderAt: new Date(now).toISOString(),
        reminderRepeatCount: reminderRepeatCountAfterDelivery(t, now),
      };
    }
    // First delivery + MAX_REMINDER_REPEATS repeats, then silence.
    expect(deliveries).toBe(1 + MAX_REMINDER_REPEATS);
    expect(t.reminderRepeatCount).toBe(MAX_REMINDER_REPEATS);
    // Explicit snooze after the cap delivers once and resets the count.
    const snoozed = { ...t, snoozedUntil: new Date(now + 600_000).toISOString() };
    expect(nextReminderAt(snoozed, now)).toBe(now + 600_000);
    expect(reminderRepeatCountAfterDelivery(snoozed, now + 600_000)).toBe(0);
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

describe('reminder sound/vibration defaults (decision 5)', () => {
  it('global toggle is off unless explicitly stored on', () => {
    expect(storedReminderAlertEnabled(null)).toBe(false);
    expect(storedReminderAlertEnabled('false')).toBe(false);
    expect(storedReminderAlertEnabled('true')).toBe(true);
    expect(storedReminderAlertEnabled('yes')).toBe(false);
    expect(storedReminderAlertEnabled('')).toBe(false);
  });

  it('delivery is quiet by default; global or per-task opt-in enables', () => {
    expect(reminderAlertEnabled(false, undefined)).toBe(false);
    expect(reminderAlertEnabled(false, false)).toBe(false);
    expect(reminderAlertEnabled(true, undefined)).toBe(true);
    expect(reminderAlertEnabled(false, true)).toBe(true);
  });

  it('dated tasks still remind 15 minutes before due by default offset', () => {
    expect(nextReminderAt(task({ reminderOffset: 15 }), NOW)).toBe(
      Date.parse('2026-12-11T05:45:00.000Z'),
    );
  });
});

describe('notification click destination (decision 8)', () => {
  it('single pending opens Focus for that task', () => {
    expect(notificationClickDestination(task(), 0)).toEqual({ kind: 'focus', taskId: 1 });
  });

  it('multiple pending opens Today instead of guessing', () => {
    expect(notificationClickDestination(task(), 1)).toEqual({ kind: 'today' });
    expect(notificationClickDestination(task(), 3)).toEqual({ kind: 'today' });
  });

  it('gone, completed or archived tasks open Today', () => {
    expect(notificationClickDestination(undefined, 0)).toEqual({ kind: 'today' });
    expect(notificationClickDestination(task({ completed: true }), 0)).toEqual({ kind: 'today' });
    expect(notificationClickDestination(task({ archived: true }), 0)).toEqual({ kind: 'today' });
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
