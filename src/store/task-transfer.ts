import type { SavedView, Task } from '../domain/types';
import { TaskConflictError, type RecoveryCheckpoint } from '../data/repository';
import { normalizeLoadedTasks, sanitizeDanglingReferences } from '../data/normalize';
import {
  createTaskBackup,
  normalizeTaskNameForCompare,
  parseTaskBackupJson,
  TASK_BACKUP_MAX_BYTES,
  taskBackupFilename,
} from '../data/backup';
export { TASK_BACKUP_MAX_BYTES };
import { buildDiagnostics } from '../domain/settings';
import { useLanguageStore } from '../i18n/ui';
import { showToast } from './toast';
import { backupNotes, downloadText, localizedNormalizeOptions } from './task-io';
import { currentStrings as s, ensureRepository, queuedWrite, session } from './task-session';
import type { ImportApplyResult, ImportPreview, LoadStatus } from './task-types';

/**
 * Host surface the transfer actions need from the core store. Kept
 * structural (no import of tasks.ts) so the dependency stays one-way:
 * tasks.ts spreads these actions into the store.
 */
interface TransferHost {
  get: () => {
    status: LoadStatus;
    tasks: Task[];
    savedViews: SavedView[];
    load: () => Promise<void>;
    undo: () => Promise<void>;
  };
  set: (partial: Record<string, unknown>) => void;
}

/**
 * Backup / import / recovery / diagnostics actions: everything that
 * moves task data across the app boundary (files, recovery points),
 * as opposed to in-place task editing in task-core.ts.
 */
export function createTransferActions({ get, set }: TransferHost) {
  return {
    exportBackup: queuedWrite(async () => {
      try {
        const repo = await ensureRepository();
        // Always snapshot the latest stored tasks/revision, not this tab's
        // possibly stale in-memory copy.
        const snapshot = await repo.readTaskSnapshot();
        const tasks = normalizeLoadedTasks(snapshot.tasks, localizedNormalizeOptions()).tasks;
        const payload = createTaskBackup(tasks, 'backup', {
          versionNotes: backupNotes('backup'),
        });
        downloadText(taskBackupFilename('backup', payload.date), JSON.stringify(payload, null, 2));
        session.observedRevision = snapshot.taskRevision;
        set({ tasks, revision: session.observedRevision });
        try {
          await repo.recordTaskBackup(payload.date, snapshot.taskRevision);
          set({
            lastBackupAt: Date.parse(payload.date),
            backupCoverage: { date: payload.date, taskRevision: snapshot.taskRevision },
          });
          showToast(s().backupExported);
        } catch {
          showToast(s().storageUnavailable, { tone: 'error' });
        }
      } catch {
        showToast(s().storageUnavailable, { tone: 'error' });
      }
    }),

    exportEmergencyBackup: () => {
      try {
        const payload = createTaskBackup(get().tasks, 'emergency-backup', {
          versionNotes: backupNotes('emergency-backup'),
        });
        downloadText(
          taskBackupFilename('emergency-backup', payload.date),
          JSON.stringify(payload, null, 2),
        );
        showToast(s().backupExported);
      } catch {
        showToast(s().storageUnavailable, { tone: 'error' });
      }
    },

    prepareImport: (fileName: string, text: string): ImportPreview => {
      const parsed = parseTaskBackupJson(text, {
        importedTaskName: localizedNormalizeOptions().importedTaskName,
        // Merge import may carry lineage into tasks already here;
        // keep those references (replace mode re-sanitizes below).
        externalReferenceIds: new Set(get().tasks.map((task) => task.id)),
      });
      const currentNames = new Set(get().tasks.map((task) => normalizeTaskNameForCompare(task.name)));
      const conflictIndexes = parsed.tasks
        .map((task, index) => ({ task, index }))
        .filter(({ task }) => {
          const key = normalizeTaskNameForCompare(task.name);
          return key !== '' && currentNames.has(key);
        })
        .map(({ index }) => index);
      const idCounts = new Map<number, number>();
      const nameCounts = new Map<string, number>();
      // Duplicate ids must be counted on the RAW import: normalize
      // already re-mints colliding ids, so counting parsed.tasks
      // could never report a duplicate.
      for (const raw of parsed.rawTasks) {
        const id = (raw as { id?: unknown } | null)?.id;
        if (typeof id === 'number') idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
      }
      for (const task of parsed.tasks) {
        const key = normalizeTaskNameForCompare(task.name);
        if (key) nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
      }
      return {
        parsed,
        fileName,
        reviewedRevision: session.observedRevision,
        currentCount: get().tasks.length,
        conflictIndexes,
        duplicateIds: [...idCounts].filter(([, n]) => n > 1).map(([id]) => id),
        // Display cap: the dialog joins these names; an uncapped list
        // of long duplicate names would blow up the preview layout.
        duplicateNames: [...nameCounts]
          .filter(([, n]) => n > 1)
          .slice(0, 20)
          .map(([name]) => (name.length > 80 ? `${name.slice(0, 80)}…` : name)),
      };
    },

    downloadPreImportSnapshot: queuedWrite(async (): Promise<boolean> => {
      try {
        const repo = await ensureRepository();
        const snapshot = await repo.readTaskSnapshot();
        const tasks = normalizeLoadedTasks(snapshot.tasks, localizedNormalizeOptions()).tasks;
        const payload = createTaskBackup(tasks, 'pre-import-backup', {
          versionNotes: backupNotes('pre-import-backup'),
        });
        downloadText(
          taskBackupFilename('pre-import-backup', payload.date),
          JSON.stringify(payload, null, 2),
        );
        session.observedRevision = snapshot.taskRevision;
        set({ tasks, revision: session.observedRevision });
        return true;
      } catch {
        // Replace import must not proceed without its snapshot.
        showToast(s().storageUnavailable, { tone: 'error' });
        return false;
      }
    }),

    applyImport: queuedWrite(async (
        preview: ImportPreview,
        mode: 'replace' | 'merge',
      ): Promise<ImportApplyResult> => {
      if (session.observedRevision !== preview.reviewedRevision) {
        await (session.loadImpl ? session.loadImpl() : get().load());
        showToast(s().staleImport, { tone: 'error' });
        return 'stale';
      }
      const beforeTasks = get().tasks;
      const beforeViews = get().savedViews;
      try {
        const repo = await ensureRepository();
        const receipt =
          mode === 'replace'
            ? await repo.replaceAll(sanitizeDanglingReferences(preview.parsed.tasks), preview.reviewedRevision)
            : await repo.mergeImport(preview.parsed.tasks, preview.reviewedRevision, {
                // Same-name conflicts keep both; no strategy picker.
                conflictDefault: 'keep',
              });
        session.observedRevision = receipt.taskRevision;
        session.undoEntry = { beforeTasks, beforeViews, afterRevision: session.observedRevision };
        const snapshot = await repo.readTaskSnapshot();
        set({
          tasks: normalizeLoadedTasks(snapshot.tasks, localizedNormalizeOptions()).tasks,
          revision: session.observedRevision,
          canUndo: true,
          status: 'ready',
        });
        showToast(s().importedToast, {
          actionLabel: s().undo,
          onAction: () => void get().undo(),
        });
        return 'ok';
      } catch (error) {
        if (error instanceof TaskConflictError) {
          await (session.loadImpl ? session.loadImpl() : get().load());
          showToast(s().staleImport, { tone: 'error' });
          return 'stale';
        }
        showToast(s().importFailed, { tone: 'error' });
        return 'failed';
      }
    }),

    getRecoveryPoints: async () => {
      const repo = await ensureRepository();
      return repo.getRecoveryHistory();
    },

    restoreRecoveryPoint: queuedWrite(async (
        id: string,
        reviewedRevision: number,
        reviewedHistoryIds: readonly (string | null)[],
      ): Promise<'ok' | 'stale' | 'failed'> => {
      if (session.observedRevision !== reviewedRevision) {
        await (session.loadImpl ? session.loadImpl() : get().load());
        showToast(s().staleImport, { tone: 'error' });
        return 'stale';
      }
      try {
        const repo = await ensureRepository();
        const receipt = await repo.restoreRecoveryPoint(
          id,
          reviewedRevision,
          reviewedHistoryIds,
        );
        session.observedRevision = receipt.taskRevision;
        session.undoEntry = null;
        set({
          tasks: normalizeLoadedTasks(receipt.tasks, localizedNormalizeOptions()).tasks,
          revision: session.observedRevision,
          canUndo: false,
          status: 'ready',
        });
        showToast(s().recoveryRestored);
        return 'ok';
      } catch (error) {
        const name = error instanceof Error ? error.name : '';
        if (name === 'TaskConflictError' || name === 'RecoveryHistoryConflictError') {
          await (session.loadImpl ? session.loadImpl() : get().load());
          showToast(s().staleImport, { tone: 'error' });
          return 'stale';
        }
        showToast(s().storageUnavailable, { tone: 'error' });
        return 'failed';
      }
    }),

    exportRecoveryPoint: (point: RecoveryCheckpoint) => {
      try {
        const payload = createTaskBackup(
          normalizeLoadedTasks(Array.isArray(point.tasks) ? point.tasks : [], localizedNormalizeOptions()).tasks,
          'backup',
          { versionNotes: backupNotes('backup') },
        );
        downloadText(
          taskBackupFilename('recovery-backup', payload.date),
          JSON.stringify(payload, null, 2),
        );
        showToast(s().backupExported);
      } catch {
        showToast(s().storageUnavailable, { tone: 'error' });
      }
    },

    clearRecoveryHistory: queuedWrite(async (
        reviewedHistoryIds: readonly (string | null)[],
      ): Promise<'ok' | 'stale' | 'failed'> => {
      try {
        const repo = await ensureRepository();
        await repo.clearReviewedRecoveryHistory(reviewedHistoryIds);
        showToast(s().historyCleared);
        return 'ok';
      } catch (error) {
        if (error instanceof Error && error.name === 'RecoveryHistoryConflictError') {
          showToast(s().staleImport, { tone: 'error' });
          return 'stale';
        }
        showToast(s().storageUnavailable, { tone: 'error' });
        return 'failed';
      }
    }),

    collectDiagnostics: async () => {
      let usageBytes: number | null = null;
      let quotaBytes: number | null = null;
      let persistent: boolean | null = null;
      try {
        if (navigator.storage?.estimate) {
          const estimate = await navigator.storage.estimate();
          usageBytes = estimate.usage ?? null;
          quotaBytes = estimate.quota ?? null;
        }
        if (navigator.storage?.persisted) {
          persistent = await navigator.storage.persisted();
        }
      } catch {
        /* diagnostics stay partial */
      }
      return buildDiagnostics({
        generatedAt: new Date().toISOString(),
        appVersion: '6.2.0',
        resourceVersion: '6.2.0',
        databaseVersion: 2,
        browser: {
          userAgent: navigator.userAgent,
          language: useLanguageStore.getState().language,
          online: navigator.onLine,
          standalone: window.matchMedia('(display-mode: standalone)').matches,
        },
        capabilities: {
          notifications: typeof Notification !== 'undefined',
          serviceWorker: 'serviceWorker' in navigator,
          storageEstimate: Boolean(navigator.storage?.estimate),
          vibration: 'vibrate' in navigator,
        },
        storage: {
          available: get().status === 'ready',
          error: get().status === 'ready' ? null : 'unavailable',
          persistent,
          usageBytes,
          quotaBytes,
        },
        serviceWorker: {
          controlled: Boolean(navigator.serviceWorker?.controller),
        },
      });
    },

  };
}
