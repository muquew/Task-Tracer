import type { Task } from '../domain/types';
import type { ParsedTaskBackup } from '../data/backup';

/** Public shapes crossing the store boundary (UI ↔ store actions). */

/**
 * 'readonly': stored tasks were read and are shown/exportable, but
 * writes fail (quota, private-mode, normalize write-back). Mutations
 * are refused until retryStorage() proves writes work again.
 * 'unavailable': even reading failed; in-memory tasks (if any) are
 * the only copy and emergency backup is the escape hatch.
 */
export type LoadStatus = 'loading' | 'ready' | 'readonly' | 'unavailable';

export interface NewTaskFields {
  name: string;
  description?: string;
  project?: string;
  tags?: string[];
  dueLocalDate?: string | null;
  dueLocalTime?: string | null;
  reminderOffset?: number;
  reminderRepeat?: number;
  /** Per-task sound/vibration opt-in; only true is stored. */
  reminderSound?: boolean;
  reminderVibration?: boolean;
  repeatType?: Task['repeatType'];
  repeatInterval?: number;
  repeatWeekdays?: number[];
  repeatPaused?: boolean;
  subtasks?: Task['subtasks'];
  focusDate?: string | null;
}

export interface ImportPreview {
  parsed: ParsedTaskBackup;
  fileName: string;
  reviewedRevision: number;
  currentCount: number;
  conflictIndexes: number[];
  duplicateIds: number[];
  duplicateNames: string[];
}

export type ImportApplyResult = 'ok' | 'stale' | 'failed';
