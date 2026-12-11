import type { SavedView } from '../domain/types';
import { isSameSavedView, MAX_SAVED_VIEWS } from '../data/saved-views';
import { showToast } from './toast';
import {
  currentStrings as s,
  ensureRepository,
  queuedWrite,
} from './task-session';
import type { TaskState, TaskStoreHost } from './task-state';

/** Saved-view actions. Moved verbatim from tasks.ts. */
export function createViewActions({
  set,
}: TaskStoreHost): Pick<
  TaskState,
  'saveView' | 'deleteView' | 'renameView' | 'reorderView'
> {
  return {
  saveView: queuedWrite(async (view) => {
    const repo = await ensureRepository();
    const resultRef: { value: 'ok' | 'limit' } = { value: 'ok' };
    const views = await repo.updateSavedViews((current) => {
      const existing = current.find((v) => isSameSavedView(v, view));
      if (existing) {
        // Same snapshot: update in place, identity and order preserved.
        return current.map((v) => (v.id === existing.id ? { ...v, ...view, id: v.id } : v));
      }
      if (current.length >= MAX_SAVED_VIEWS) {
        resultRef.value = 'limit';
        return current;
      }
      // Legacy inserts new views at the front.
      return [{ ...view, id: `view-${Date.now().toString(36)}-${current.length}` }, ...current];
    });
    set({ savedViews: views });
    if (resultRef.value === 'limit') {
      showToast(s().viewLimitReached, { tone: 'error' });
    } else {
      showToast(s().savedToast);
    }
    return resultRef.value;
  }),

  deleteView: queuedWrite(async (id) => {
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.filter((v) => v.id !== id),
    );
    set({ savedViews: views });
    showToast(s().deletedToast);
  }),

  renameView: queuedWrite(async (id, name) => {
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, 48);
    if (!clean) return;
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) =>
      current.map((v) => (v.id === id ? { ...v, name: clean } : v)),
    );
    set({ savedViews: views });
    showToast(s().savedToast);
  }),

  reorderView: queuedWrite(async (id, direction) => {
    const repo = await ensureRepository();
    const views = await repo.updateSavedViews((current) => {
      const index = current.findIndex((v) => v.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved as SavedView);
      return next;
    });
    set({ savedViews: views });
  }),
  };
}
