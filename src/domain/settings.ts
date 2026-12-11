/**
 * Backup freshness + diagnostics payload. Pure logic; storage and download
 * side effects live in the store/settings view.
 */

export interface BackupCoverage {
  date: string;
  taskRevision: number;
}

export interface BackupFreshness {
  /** Whole days since the last backup; null = never (or unreadable). */
  daysAgo: number | null;
  /** Worth a nudge: tasks exist and the backup is missing or ≥7 days old. */
  due: boolean;
}

const BACKUP_REMINDER_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Freshness is age only: "last backup X days ago". Revision/coverage
 * bookkeeping still records on export for compatibility, but no
 * longer drives the reminder — any edit used to make a backup "due"
 * minutes later, which trained users to ignore it. An empty
 * workspace is never due.
 */
export function backupFreshness(input: {
  taskCount: number;
  lastBackupAt: string | null;
  now: number;
}): BackupFreshness {
  const { taskCount, lastBackupAt, now } = input;
  const lastTime = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
  const daysAgo = Number.isFinite(lastTime)
    ? Math.max(0, Math.floor((now - lastTime) / DAY_MS))
    : null;
  return {
    daysAgo,
    due: taskCount > 0 && (daysAgo === null || daysAgo >= BACKUP_REMINDER_DAYS),
  };
}

interface DiagnosticsInput {
  generatedAt: string;
  appVersion: string;
  resourceVersion: string;
  databaseVersion: number;
  browser: {
    userAgent: string;
    language: string;
    online: boolean;
    standalone: boolean;
  };
  capabilities: Record<string, boolean>;
  storage: {
    available: boolean;
    error: string | null;
    persistent: boolean | null;
    usageBytes: number | null;
    quotaBytes: number | null;
  };
  serviceWorker: { controlled: boolean };
}

/** Privacy-safe diagnostics: environment facts only, never task content. */
export function buildDiagnostics(input: DiagnosticsInput) {
  return {
    type: 'task-tracer-diagnostics',
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    appVersion: input.appVersion,
    resourceVersion: input.resourceVersion,
    databaseVersion: input.databaseVersion,
    browser: input.browser,
    capabilities: input.capabilities,
    storage: input.storage,
    serviceWorker: input.serviceWorker,
  };
}
