/**
 * Backup freshness + diagnostics payload. Pure logic; storage and download
 * side effects live in the store/settings view.
 */

export interface BackupCoverage {
  date: string;
  taskRevision: number;
}

export type BackupFreshness =
  | { state: 'empty'; due: false }
  | { state: 'fresh'; due: false; backedUpAt: number }
  | { state: 'due-revision'; due: true; backedUpAt: number | null }
  | { state: 'due-age'; due: true; backedUpAt: number }
  | { state: 'due-unknown'; due: true; backedUpAt: number | null };

export const BACKUP_REMINDER_DAYS = 7;

/**
 * Freshness is revision coverage first, age second (v5.3.0 semantics):
 * any task revision after the backed-up snapshot makes a backup due,
 * even minutes later; a matching snapshot still goes due at 7 days.
 * An empty workspace is never due. A lone legacy lastBackupAt without a
 * matching coverage pair is "unknown", hence due when tasks exist.
 */
export function backupFreshness(input: {
  taskCount: number;
  taskRevision: number;
  lastBackupAt: string | null;
  coverage: BackupCoverage | null;
  now: number;
}): BackupFreshness {
  const { taskCount, taskRevision, lastBackupAt, coverage, now } = input;
  if (taskCount === 0) return { state: 'empty', due: false };
  const lastTime = lastBackupAt ? Date.parse(lastBackupAt) : NaN;
  const backedUpAt = Number.isFinite(lastTime) ? lastTime : null;
  if (!coverage || !Number.isFinite(Date.parse(coverage.date))) {
    return { state: 'due-unknown', due: true, backedUpAt };
  }
  const coverageTime = Date.parse(coverage.date);
  if (backedUpAt === null || backedUpAt !== coverageTime) {
    return { state: 'due-unknown', due: true, backedUpAt };
  }
  if (coverage.taskRevision !== taskRevision) {
    return { state: 'due-revision', due: true, backedUpAt };
  }
  if (now - coverageTime >= BACKUP_REMINDER_DAYS * 24 * 60 * 60 * 1000) {
    return { state: 'due-age', due: true, backedUpAt: coverageTime };
  }
  return { state: 'fresh', due: false, backedUpAt: coverageTime };
}

export interface DiagnosticsInput {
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
