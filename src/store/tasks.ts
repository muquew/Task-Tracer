import { create } from 'zustand';
import { createCoreActions } from './task-core';
import { createLifecycleActions } from './task-lifecycle';
import { createTransferActions } from './task-transfer';
import { createViewActions } from './task-views';
import { session } from './task-session';
import { readLocal } from './task-io';
import type { TaskState } from './task-state';

export type { ImportApplyResult, ImportPreview, LoadStatus, NewTaskFields } from './task-types';

/**
 * The task store, assembled from action slices (see task-state.ts for
 * the public shape): task-core (mutations), task-lifecycle (load,
 * settings, undo, cleanup), task-views (saved views), task-transfer
 * (backup/import/recovery/diagnostics).
 */
export const useTaskStore = create<TaskState>((set, get) => {
  const core = createCoreActions({ get, set });
  return {
  status: 'loading',
  tasks: [],
  savedViews: [],
  revision: 0,
  lastBackupAt: null,
  backupCoverage: null,
  accent: readLocal('accent') ?? 'iris',
  notificationsEnabled: false,
  reminderSound: readLocal('reminderSound') !== 'false',
  reminderVibration: readLocal('reminderVibration') !== 'false',
  canUndo: false,
  quotaWarning: false,
  returnedNoteCount: 0,
  dismissQuotaWarning: () => set({ quotaWarning: false }),

    ...createLifecycleActions({ get, set, commitImpl: core.commitImpl }),
    ...core.actions,
    ...createViewActions({ get, set }),
    ...createTransferActions({ get, set }),
  };
});

session.onVersionChange = () => {
  useTaskStore.setState({ status: 'unavailable' });
};
