import type { SavedView, SavedViewInput, Task } from '../domain/types';
import type { ImportConflictAction } from '../data/backup';
import type { SavedViewsMergePlan } from '../data/saved-views';
import type { buildDiagnostics, BackupCoverage } from '../domain/settings';
import type { ReminderCandidate } from '../domain/reminders';
import type { QuickAddResult } from '../domain/task-input';
import type { Language } from '../i18n/ui';
import type {
  ImportApplyResult,
  ImportPreview,
  LoadStatus,
  NewTaskFields,
} from './task-types';

/**
 * The task store's full public shape: state fields plus every action.
 * Implementation is split across task-core (task mutations),
 * task-lifecycle (load/settings/undo/cleanup), task-views (saved
 * views), and task-transfer (backup/import/recovery); tasks.ts
 * assembles them. This interface is the contract they all satisfy.
 */
export interface TaskState {
  status: LoadStatus;
  tasks: Task[];
  savedViews: SavedView[];
  revision: number;
  lastBackupAt: number | null;
  backupCoverage: BackupCoverage | null;
  accent: string;
  notificationsEnabled: boolean;
  reminderSound: boolean;
  reminderVibration: boolean;
  canUndo: boolean;
  quotaWarning: boolean;
  /** Tasks returned to the library by today's rollover, until the
   * one-time note on Today is dismissed (0 = no note). */
  returnedNoteCount: number;
  dismissQuotaWarning: () => void;
  load: () => Promise<void>;
  /** Return stale planned tasks to the library (day rollover). */
  rolloverDay: () => Promise<void>;
  dismissReturnedNote: () => void;
  retryStorage: () => Promise<void>;
  refreshFromStorage: () => Promise<void>;
  setLanguage: (language: Language) => Promise<boolean>;
  setAccent: (accent: string) => void;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
  setReminderSound: (enabled: boolean) => void;
  setReminderVibration: (enabled: boolean) => void;
  /** Core mutation: diff-write nextTasks in one revision, record undo. */
  commit: (
    nextTasks: Task[],
    options?: { toast?: string | undefined; undoable?: boolean; silent?: boolean },
  ) => Promise<boolean>;
  undo: () => Promise<void>;
  addFromCapture: (raw: string, focusToday: boolean, description?: string) => Promise<QuickAddResult | null>;
  createTask: (fields: NewTaskFields) => Promise<Task | null>;
  updateTask: (id: number, patch: Partial<Task>, toast?: string) => Promise<boolean>;
  /**
   * Editor save gated on the revision observed when the editor opened.
   * Any revision movement since (another tab, refresh) refuses the save
   * as 'stale' and writes nothing; retrying with the same baseline keeps
   * refusing until the editor reloads the latest version.
   */
  saveEditorTask: (
    id: number,
    patch: Partial<Task>,
    baselineRevision: number | null,
    toast?: string,
  ) => Promise<'ok' | 'stale' | 'failed'>;
  toggleComplete: (id: number) => Promise<void>;
  completeMany: (ids: number[], completed: boolean) => Promise<void>;
  planToggle: (id: number) => Promise<void>;
  planMany: (ids: number[], planned: boolean) => Promise<void>;
  archiveMany: (ids: number[], archived: boolean) => Promise<void>;
  deleteMany: (ids: number[]) => Promise<void>;
  moveMany: (ids: number[], project: string) => Promise<void>;
  snooze: (id: number, minutes?: number) => Promise<void>;
  skip: (id: number) => Promise<void>;
  reorder: (orderedIds: number[]) => Promise<void>;
  renameProject: (previous: string, next: string) => Promise<'ok' | 'exists' | 'conflict'>;
  saveView: (view: SavedViewInput) => Promise<'ok' | 'limit'>;
  deleteView: (id: string) => Promise<void>;
  renameView: (id: string, name: string) => Promise<void>;
  reorderView: (id: string, direction: -1 | 1) => Promise<void>;
  exportBackup: () => Promise<void>;
  exportEmergencyBackup: () => void;
  exportCsv: () => Promise<void>;
  exportSavedViews: () => Promise<void>;
  prepareImport: (fileName: string, text: string) => ImportPreview;
  downloadPreImportSnapshot: () => Promise<void>;
  applyImport: (
    preview: ImportPreview,
    mode: 'replace' | 'merge',
    conflictDefault: ImportConflictAction,
    conflictActions?: ReadonlyMap<number, ImportConflictAction>,
  ) => Promise<ImportApplyResult>;
  prepareSavedViewsImport: (text: string) => {
    incoming: SavedView[];
    plan: SavedViewsMergePlan;
    reviewedViewsJson: string;
  };
  applySavedViewsImport: (
    incoming: SavedView[],
    reviewedViewsJson: string,
  ) => Promise<'ok' | 'stale' | 'failed'>;
  getRecoveryPoints: () => Promise<import('../data/repository').RecoveryCheckpoint[]>;
  restoreRecoveryPoint: (
    id: string,
    reviewedRevision: number,
    reviewedHistoryIds: readonly (string | null)[],
  ) => Promise<'ok' | 'stale' | 'failed'>;
  exportRecoveryPoint: (point: import('../data/repository').RecoveryCheckpoint) => void;
  clearRecoveryHistory: (
    reviewedHistoryIds: readonly (string | null)[],
  ) => Promise<'ok' | 'stale' | 'failed'>;
  archiveCompleted: () => Promise<void>;
  clearCompleted: () => Promise<void>;
  clearAllData: () => Promise<boolean>;
  addExampleTasks: () => Promise<boolean>;
  deliverReminder: (candidate: ReminderCandidate) => Promise<boolean>;
  collectDiagnostics: () => Promise<ReturnType<typeof buildDiagnostics>>;
  seedDevFixture: () => Promise<void>;
}

/**
 * Host surface the action slices need from the assembled store, kept
 * structural (no import of tasks.ts) so dependencies stay one-way:
 * tasks.ts spreads each slice's actions into the store.
 */
export interface TaskStoreHost {
  get: () => TaskState;
  set: (partial: Partial<TaskState>) => void;
}
