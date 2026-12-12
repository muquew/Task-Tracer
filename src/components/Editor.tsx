import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { Draft } from './editor-draft';
import { normalizeTaskProject, parseTagsInput, taskFieldsExceedLimits } from '../domain/task-input';
import { dates } from '../domain/dates';
import { removeLocal, writeLocal } from '../local-storage';
import { useTaskStore } from '../store/tasks';
import { summarizeProjects } from '../store/selectors';
import { useUiStore } from '../store/ui';
import { useStrings } from '../i18n/ui';
import { showToast } from '../store/toast';
import { ArchiveIcon, ChevronDownIcon, FocusIcon, XIcon } from './icons';
import { isPickerOpen } from './Pickers';
import {
  DRAFT_KEY,
  draftFromTask,
  emptyDraft,
  mintSubtaskId,
  readStoredDraft,
} from './editor/draft-init';
import { ProjectTagsField } from './editor/ProjectTagsField';
import { ScheduleFields } from './editor/ScheduleFields';
import { SubtasksField } from './editor/SubtasksField';
import sheet from './Sheet.module.css';
import styles from './Editor.module.css';

/**
 * Progressive disclosure: name / planned day / due by default,
 * everything else behind 更多. A draft that already carries
 * more-content (notes, project, tags, subtasks, non-default
 * reminder/repeat) opens expanded so nothing set is hidden.
 */
function draftHasMore(draft: Draft): boolean {
  return Boolean(
    draft.description.trim() ||
      draft.project.trim() ||
      draft.tagsInput.trim() ||
      draft.subtasks.length > 0 ||
      draft.pendingSubtask.trim() ||
      (draft.hasDue &&
        (draft.repeatType !== 'none' ||
          // New date-only drafts default to no reminder (-1): that
          // is the default, not hidden more-content. Existing tasks
          // keep -1 visible so a stored off is never hidden.
          (draft.target === 'new'
            ? draft.reminderOffset !== 15 && draft.reminderOffset !== -1
            : draft.reminderOffset !== 15) ||
          draft.reminderSound ||
          draft.reminderVibration)),
  );
}

/**
 * Task editor dialog: draft lifecycle (init/restore/persist/save) and
 * dialog chrome. Field groups live under editor/; draft construction
 * in editor/draft-init.
 */
export function Editor() {
  const s = useStrings();
  const editor = useUiStore((st) => st.editor);
  const prefill = useUiStore((st) => st.editorPrefill);
  const closeEditor = useUiStore((st) => st.closeEditor);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const status = useTaskStore((st) => st.status);
  const readOnly = status !== 'ready';
  const tasks = useTaskStore((st) => st.tasks);
  const revision = useTaskStore((st) => st.revision);
  const createTask = useTaskStore((st) => st.createTask);
  const saveEditorTask = useTaskStore((st) => st.saveEditorTask);
  const archiveMany = useTaskStore((st) => st.archiveMany);
  const deleteMany = useTaskStore((st) => st.deleteMany);

  const task = typeof editor === 'number' ? tasks.find((t) => t.id === editor) : undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState<string>('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [weekdayError, setWeekdayError] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [tagIndex, setTagIndex] = useState(-1);
  const [dragSubtask, setDragSubtask] = useState<number | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const nameRef = useRef<HTMLTextAreaElement>(null);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const returnFocus = useRef<Element | null>(null);

  // Initialize draft when the editor target changes; restore a stored
  // unsaved draft for the same target (draft recovery).
  useEffect(() => {
    if (editor === null) {
      setDraft(null);
      return;
    }
    returnFocus.current = document.activeElement;
    const state = useTaskStore.getState();
    const currentTask =
      typeof editor === 'number' ? state.tasks.find((t) => t.id === editor) : undefined;
    const base = currentTask ? draftFromTask(currentTask, state.revision) : emptyDraft(prefill);
    const stored = readStoredDraft();
    if (stored && stored.target === editor && JSON.stringify(stored) !== JSON.stringify(base)) {
      // A recovered draft keeps its original baseline (legacy drafts have
      // none, which save treats as stale rather than overwriting newer data).
      const restored = { ...stored, baselineRevision: stored.baselineRevision ?? null };
      setDraft(restored);
      setMoreOpen(draftHasMore(restored));
      showToast(s.draftRestored);
    } else {
      setDraft(base);
      setMoreOpen(draftHasMore(base));
    }
    setInitial(JSON.stringify(base));
    setConfirmDiscard(false);
    setConfirmDelete(false);
    setConflict(false);
    setWeekdayError(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const dirty = draft !== null && JSON.stringify(draft) !== initial;

  // Persist draft + unload guard while dirty.
  useEffect(() => {
    if (!draft) return;
    if (dirty) {
      writeLocal(DRAFT_KEY, JSON.stringify(draft));
      const guard = (e: BeforeUnloadEvent) => e.preventDefault();
      window.addEventListener('beforeunload', guard);
      return () => window.removeEventListener('beforeunload', guard);
    }
    removeLocal(DRAFT_KEY);
    return undefined;
  }, [draft, dirty]);

  const projects = useMemo(
    () => (editor === null ? [] : summarizeProjects(tasks)),
    [editor, tasks],
  );

  if (editor === null || !draft) return null;

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const close = (saved = false) => {
    removeLocal(DRAFT_KEY);
    const fromCapture = prefill?.fromCapture;
    closeEditor();
    if (fromCapture) {
      window.dispatchEvent(
        new CustomEvent(saved ? 'task-tracer:capture-clear' : 'task-tracer:capture-focus'),
      );
      return;
    }
    const el = returnFocus.current;
    if (el instanceof HTMLElement) requestAnimationFrame(() => el.focus());
  };

  const requestClose = () => {
    // A save in flight owns the dialog until it lands; closing now
    // would race its close(true) and could wipe in-flight edits.
    if (savingRef.current) return;
    if (dirty) setConfirmDiscard(true);
    else close();
  };

  const saveImpl = async () => {
    if (!draft.name.trim()) {
      showToast(s.nameRequired, { tone: 'error' });
      nameRef.current?.focus();
      return;
    }
    if (draft.hasDue && draft.repeatType === 'weekly-days' && draft.repeatWeekdays.length === 0) {
      setWeekdayError(true);
      setMoreOpen(true);
      return;
    }
    const subtasks = [...draft.subtasks];
    if (draft.pendingSubtask.trim()) {
      subtasks.push({
        id: mintSubtaskId(tasks, subtasks),
        text: draft.pendingSubtask.trim(),
        completed: false,
      });
    }
    const common = {
      name: draft.name.trim(),
      description: draft.description,
      project: normalizeTaskProject(draft.project),
      tags: parseTagsInput(draft.tagsInput),
      subtasks,
      focusDate: draft.focusDate || null,
    };
    // Same per-task limits import truncates to: refuse the save
    // (draft stays open) instead of creating a task whose own
    // backup would come back truncated.
    if (taskFieldsExceedLimits(common)) {
      showToast(s.fieldTooLong, { tone: 'error' });
      return;
    }
    if (draft.target === 'new') {
      const created = await createTask({
        ...common,
        dueLocalDate: draft.hasDue ? draft.dueDate : null,
        dueLocalTime: draft.hasDue ? draft.dueTime : null,
        reminderOffset: draft.hasDue ? draft.reminderOffset : -1,
        reminderRepeat: draft.hasDue && draft.reminderOffset !== -1 ? draft.reminderRepeat : -1,
        reminderSound: draft.hasDue && draft.reminderOffset !== -1 && draft.reminderSound,
        reminderVibration:
          draft.hasDue && draft.reminderOffset !== -1 && draft.reminderVibration,
        repeatType: draft.hasDue ? draft.repeatType : 'none',
        repeatInterval: draft.repeatInterval,
        repeatWeekdays: draft.repeatWeekdays,
        repeatPaused: draft.repeatPaused,
      });
      if (created) close(true);
      return;
    }
    if (!task) {
      // Deleted in another window since the editor opened.
      setConflict(true);
      return;
    }
    const original = task;
    const due = draft.hasDue
      ? dates.createDueFields(draft.dueDate, draft.dueTime, original.dueTimeZone ?? undefined)
      : dates.clearDueFields();
    const reminderChanged =
      draft.reminderOffset !== original.reminderOffset ||
      draft.reminderRepeat !== original.reminderRepeat ||
      !draft.hasDue;
    const result = await saveEditorTask(
      draft.target,
      {
        ...common,
        ...due,
        reminderOffset: draft.hasDue ? draft.reminderOffset : -1,
        reminderRepeat: draft.hasDue && draft.reminderOffset !== -1 ? draft.reminderRepeat : -1,
        // Only true is stored; undefined clears the opt-in.
        reminderSound:
          draft.hasDue && draft.reminderOffset !== -1 && draft.reminderSound
            ? true
            : undefined,
        reminderVibration:
          draft.hasDue && draft.reminderOffset !== -1 && draft.reminderVibration
            ? true
            : undefined,
        repeatType: draft.hasDue ? draft.repeatType : 'none',
        repeatInterval: draft.repeatInterval,
        repeatWeekdays: draft.repeatWeekdays,
        repeatPaused: draft.repeatPaused,
        // Manual due-date or repeat-type change re-anchors monthly repeat;
        // untouched monthly tasks keep their anchor across clamped months.
        repeatAnchorDay:
          draft.hasDue && draft.repeatType === 'monthly'
            ? draft.dueDate !== original.dueLocalDate || original.repeatType !== 'monthly'
              ? Number(draft.dueDate.slice(8, 10))
              : original.repeatAnchorDay
            : undefined,
        ...(reminderChanged
          ? { snoozedUntil: null, lastReminderAt: null, reminderRepeatCount: undefined }
          : {}),
      },
      draft.baselineRevision,
      s.savedToast,
    );
    if (result === 'ok') close(true);
    else if (result === 'stale') setConflict(true);
    else showToast(s.storageUnavailable, { tone: 'error' });
  };

  const save = async () => {
    // Double-submit guard: double Enter/click while saving must not
    // create the task twice or race the baseline revision.
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await saveImpl();
    } catch {
      showToast(s.storageUnavailable, { tone: 'error' });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const reloadLatest = () => {
    if (!task) return;
    const base = draftFromTask(task, useTaskStore.getState().revision);
    setDraft(base);
    setMoreOpen(draftHasMore(base));
    setInitial(JSON.stringify(base));
    setConflict(false);
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={sheet.overlay} />
        <Dialog.Content
          className={`${sheet.sheet} ${styles.editorSheet}`}
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (isPickerOpen()) e.preventDefault();
          }}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            nameRef.current?.focus();
            nameRef.current?.setSelectionRange(draft.name.length, draft.name.length);
          }}
        >
          <div className={sheet.grabber} aria-hidden />
          <div className={`${sheet.head} ${styles.editorHead}`}>
            <Dialog.Title asChild>
              <h2>{draft.target === 'new' ? s.newTask : s.editTask}</h2>
            </Dialog.Title>
            <button type="button" className={sheet.closeBtn} aria-label={s.close} disabled={saving} onClick={requestClose}>
              <XIcon />
            </button>
          </div>
          <div className={`${sheet.body} ${styles.editorBody}`} inert={saving}>
            {!conflict &&
              draft.target !== 'new' &&
              draft.baselineRevision !== null &&
              revision !== draft.baselineRevision && (
                <div className={styles.conflict} role="status">
                  <p>{s.editConflict}</p>
                  <div className={styles.conflictActions}>
                    {task && (
                      <button type="button" className={sheet.btn} onClick={reloadLatest}>
                        {s.reloadLatest}
                      </button>
                    )}
                  </div>
                </div>
              )}
            {conflict && (
              <div className={styles.conflict} role="alert">
                <p>{s.editConflict}</p>
                <div className={styles.conflictActions}>
                  {task && (
                    <button type="button" className={sheet.btn} onClick={reloadLatest}>
                      {s.reloadLatest}
                    </button>
                  )}
                  <button type="button" className={sheet.btn} onClick={() => close()}>
                    {s.discard}
                  </button>
                </div>
              </div>
            )}
            <textarea
              ref={nameRef}
              className={styles.nameInput}
              value={draft.name}
              placeholder={s.titlePlaceholder}
              rows={1}
              aria-label={s.titlePlaceholder}
              onChange={(e) => set({ name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void save();
                }
              }}
            />
            <ScheduleFields
              s={s}
              draft={draft}
              set={set}
              weekdayError={weekdayError}
              setWeekdayError={setWeekdayError}
              section="primary"
            />
            <button
              type="button"
              className={styles.moreToggle}
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((open) => !open)}
            >
              {s.moreOptions}
              <ChevronDownIcon className={moreOpen ? styles.moreChevronOpen : ''} />
            </button>
            {moreOpen && (
              <>
                <textarea
                  className={styles.descInput}
                  value={draft.description}
                  placeholder={s.descriptionPlaceholder}
                  rows={Math.min(8, Math.max(2, draft.description.split('\n').length))}
                  aria-label={s.descriptionPlaceholder}
                  onChange={(e) => set({ description: e.target.value })}
                />
                <ProjectTagsField
                  s={s}
                  draft={draft}
                  set={set}
                  tasks={tasks}
                  projects={projects}
                  tagOpen={tagOpen}
                  setTagOpen={setTagOpen}
                  tagIndex={tagIndex}
                  setTagIndex={setTagIndex}
                />
                <ScheduleFields
                  s={s}
                  draft={draft}
                  set={set}
                  weekdayError={weekdayError}
                  setWeekdayError={setWeekdayError}
                  section="more"
                />
                <SubtasksField
                  s={s}
                  draft={draft}
                  set={set}
                  tasks={tasks}
                  dragSubtask={dragSubtask}
                  setDragSubtask={setDragSubtask}
                />
              </>
            )}
          </div>
          <div className={`${sheet.foot} ${styles.editorFoot}`} inert={saving}>
            {draft.target !== 'new' && task && (
              <div className={styles.dangerZone}>
                <button
                  type="button"
                  className={`${sheet.btn} ${styles.footLeft}`}
                  disabled={readOnly}
                  onClick={() => {
                    void archiveMany([task.id], !task.archived);
                    close();
                  }}
                >
                  <ArchiveIcon /> {task.archived ? s.restore : s.archive}
                </button>
                <button
                  type="button"
                  className={`${sheet.btn} ${styles.deleteBtn}`}
                  disabled={readOnly}
                  onClick={() => setConfirmDelete(true)}
                >
                  {s.delete}
                </button>
              </div>
            )}
            <div className={styles.footMain}>
              {draft.target !== 'new' && task && !task.completed && !task.archived && (
                <button
                  type="button"
                  className={`${sheet.btn} ${styles.focusBtn}`}
                  disabled={readOnly}
                  onClick={() => {
                    close();
                    setFocusTask(task.id);
                  }}
                >
                  <FocusIcon size={16} /> {s.startFocus}
                </button>
              )}
              <button type="button" className={sheet.btn} onClick={requestClose}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnPrimary}`}
                disabled={readOnly || saving}
                onClick={() => void save()}
              >
                {s.save}
              </button>
            </div>
          </div>

          <Dialog.Root open={confirmDiscard} onOpenChange={setConfirmDiscard}>
            <Dialog.Portal>
              <Dialog.Overlay className={sheet.overlay} />
              <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
                <div className={sheet.grabber} aria-hidden />
                <div className={sheet.head}>
                  <Dialog.Title asChild>
                    <h2>{s.discardDraftTitle}</h2>
                  </Dialog.Title>
                </div>
                <div className={sheet.body}>
                  <p className={styles.discardBody}>{s.discardDraftBody}</p>
                </div>
                <div className={sheet.foot}>
                  <button
                    type="button"
                    className={sheet.btn}
                    // eslint-disable-next-line jsx-a11y/no-autofocus -- deliberate: focus follows the user action that opened this
                    autoFocus
                    onClick={() => setConfirmDiscard(false)}
                  >
                    {s.keepEditing}
                  </button>
                  <button
                    type="button"
                    className={`${sheet.btn} ${sheet.btnDanger}`}
                    onClick={() => {
                      setConfirmDiscard(false);
                      close();
                    }}
                  >
                    {s.discard}
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          <Dialog.Root open={confirmDelete} onOpenChange={setConfirmDelete}>
            <Dialog.Portal>
              <Dialog.Overlay className={sheet.overlay} />
              <Dialog.Content
                className={`${sheet.sheet} ${sheet.confirmSheet}`}
                aria-describedby={undefined}
              >
                <div className={sheet.grabber} aria-hidden />
                <div className={sheet.head}>
                  <Dialog.Title asChild>
                    <h2>{s.deleteConfirmTitle}</h2>
                  </Dialog.Title>
                </div>
                <div className={sheet.body}>
                  <p className={styles.discardBody}>
                    {task?.name} · {s.deleteConfirmBody}
                  </p>
                </div>
                <div className={sheet.foot}>
                  <button
                    type="button"
                    className={sheet.btn}
                    // eslint-disable-next-line jsx-a11y/no-autofocus -- cancel is the safe default in this confirm dialog
                    autoFocus
                    onClick={() => setConfirmDelete(false)}
                  >
                    {s.cancel}
                  </button>
                  <button
                    type="button"
                    className={`${sheet.btn} ${sheet.btnDanger}`}
                    onClick={() => {
                      setConfirmDelete(false);
                      if (task) void deleteMany([task.id]);
                      close();
                    }}
                  >
                    {s.delete}
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
