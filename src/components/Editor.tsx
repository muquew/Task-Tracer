import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { RepeatType, Subtask, Task } from '../domain/types';
import { parseStoredDraft, type Draft } from './editor-draft';
import { readLocal, removeLocal, writeLocal } from '../local-storage';
import { formatTagsInput, normalizeTaskProject, parseTagsInput } from '../domain/task-input';
import { dates } from '../domain/dates';
import { createUniqueNumericId } from '../domain/ids';
import { useTaskStore } from '../store/tasks';
import { localDateKey, projectColor, summarizeProjects } from '../store/selectors';
import { useUiStore } from '../store/ui';
import { useStrings } from '../i18n/ui';
import { showToast } from '../store/toast';
import { ArchiveIcon, CheckIcon, GripIcon, PlusIcon, TrashIcon, XIcon } from './icons';
import { DateField, isPickerOpen, SelectField, TimeField } from './Pickers';
import sheet from './Sheet.module.css';
import styles from './Editor.module.css';

const DRAFT_KEY = 'task-tracer-editor-draft';

function draftFromTask(task: Task, baselineRevision: number): Draft {
  return {
    target: task.id,
    baselineRevision,
    name: task.name,
    description: task.description,
    project: task.project,
    tagsInput: formatTagsInput(task.tags),
    hasDue: task.dueAt !== null,
    dueDate: task.dueLocalDate ?? '',
    dueTime: task.dueLocalTime ?? '23:59',
    reminderOffset: task.reminderOffset,
    reminderRepeat: task.reminderRepeat,
    repeatType: task.repeatType,
    repeatInterval: task.repeatInterval,
    repeatWeekdays: task.repeatWeekdays,
    repeatPaused: task.repeatPaused,
    focusDate: task.focusDate ?? '',
    subtasks: task.subtasks,
    pendingSubtask: '',
  };
}

function emptyDraft(
  prefill: {
    project?: string;
    focusDate?: string | null;
    name?: string;
    description?: string;
    tags?: string[];
    dueDate?: string | null;
    dueTime?: string | null;
  } | null,
): Draft {
  return {
    target: 'new',
    baselineRevision: null,
    name: prefill?.name ?? '',
    description: prefill?.description ?? '',
    project: prefill?.project ?? '',
    tagsInput: formatTagsInput(prefill?.tags ?? []),
    hasDue: Boolean(prefill?.dueDate),
    dueDate: prefill?.dueDate ?? localDateKey(new Date()),
    dueTime: prefill?.dueTime ?? '23:59',
    reminderOffset: 15,
    reminderRepeat: -1,
    repeatType: 'none',
    repeatInterval: 1,
    repeatWeekdays: [1],
    repeatPaused: false,
    focusDate: prefill?.focusDate ?? '',
    subtasks: [],
    pendingSubtask: '',
  };
}

/** Fresh subtask id avoiding every task/subtask id in the store + draft. */
function mintSubtaskId(tasks: readonly Task[], draftSubtasks: readonly Subtask[]): number {
  const used = new Set<number>();
  for (const task of tasks) {
    used.add(task.id);
    for (const subtask of task.subtasks) used.add(subtask.id);
  }
  for (const subtask of draftSubtasks) used.add(subtask.id);
  return createUniqueNumericId(used);
}

function readStoredDraft(): Draft | null {
  try {
    const raw = readLocal(DRAFT_KEY);
    const draft = parseStoredDraft(raw);
    if (raw && !draft) removeLocal(DRAFT_KEY);
    return draft;
  } catch {
    return null;
  }
}

export function Editor() {
  const s = useStrings();
  const editor = useUiStore((st) => st.editor);
  const prefill = useUiStore((st) => st.editorPrefill);
  const closeEditor = useUiStore((st) => st.closeEditor);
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
  const [conflict, setConflict] = useState(false);
  const [weekdayError, setWeekdayError] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [tagIndex, setTagIndex] = useState(-1);
  const [dragSubtask, setDragSubtask] = useState<number | null>(null);
  const nameRef = useRef<HTMLTextAreaElement>(null);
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
      setDraft({ ...stored, baselineRevision: stored.baselineRevision ?? null });
      showToast(s.draftRestored);
    } else {
      setDraft(base);
    }
    setInitial(JSON.stringify(base));
    setConfirmDiscard(false);
    setConflict(false);
    setWeekdayError(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const dirty = draft !== null && JSON.stringify(draft) !== initial;

  // Persist draft + unload guard while dirty.
  useEffect(() => {
    if (!draft) return;
    if (dirty) {
      try {
        writeLocal(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        /* storage unavailable */
      }
      const guard = (e: BeforeUnloadEvent) => e.preventDefault();
      window.addEventListener('beforeunload', guard);
      return () => window.removeEventListener('beforeunload', guard);
    }
    try {
      removeLocal(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    return undefined;
  }, [draft, dirty]);

  const projects = useMemo(() => summarizeProjects(tasks), [tasks]);

  if (editor === null || !draft) return null;

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const close = (saved = false) => {
    try {
      removeLocal(DRAFT_KEY);
    } catch {
      /* ignore */
    }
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
    if (dirty) setConfirmDiscard(true);
    else close();
  };

  const save = async () => {
    if (!draft.name.trim()) {
      showToast(s.nameRequired, { tone: 'error' });
      nameRef.current?.focus();
      return;
    }
    if (draft.hasDue && draft.repeatType === 'weekly-days' && draft.repeatWeekdays.length === 0) {
      setWeekdayError(true);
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
    if (draft.target === 'new') {
      const created = await createTask({
        ...common,
        dueLocalDate: draft.hasDue ? draft.dueDate : null,
        dueLocalTime: draft.hasDue ? draft.dueTime : null,
        reminderOffset: draft.hasDue ? draft.reminderOffset : -1,
        reminderRepeat: draft.hasDue && draft.reminderOffset !== -1 ? draft.reminderRepeat : -1,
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

  const reloadLatest = () => {
    if (!task) return;
    const base = draftFromTask(task, useTaskStore.getState().revision);
    setDraft(base);
    setInitial(JSON.stringify(base));
    setConflict(false);
  };

  const reminderOptions = [-1, 0, 15, 30, 60, 1440];
  if (!reminderOptions.includes(draft.reminderOffset)) reminderOptions.push(draft.reminderOffset);
  const reminderLabel = (v: number) => {
    if (v === -1) return s.reminderOff;
    if (v === 0) return s.reminderAtDue;
    if (v < 0) return `${s.reminderAfter} ${Math.abs(v)} ${s.minutes}`;
    if (v < 60) return `${s.reminderBefore} ${v} ${s.minutes}`;
    if (v < 1440) return `${s.reminderBefore} ${v / 60} ${s.hours}`;
    return `${s.reminderBefore} ${v / 1440} ${s.days}`;
  };
  const reminderRepeatOptions = [-1, 5, 10, 15, 30, 60];
  if (!reminderRepeatOptions.includes(draft.reminderRepeat)) {
    reminderRepeatOptions.push(draft.reminderRepeat);
  }
  const reminderRepeatLabel = (v: number) =>
    v <= 0 ? s.repeatNone : `${s.reminderEvery} ${v} ${s.minutes}`;

  const repeatOptions: { value: RepeatType; label: string }[] = [
    { value: 'none', label: s.repeatNone },
    { value: 'daily', label: s.repeatDaily },
    { value: 'weekly', label: s.repeatWeekly },
    { value: 'weekly-days', label: s.repeatWeeklyDays },
    { value: 'monthly', label: s.repeatMonthly },
    { value: 'monthly-last', label: s.repeatMonthlyLast },
    { value: 'custom', label: s.repeatCustom },
  ];

  const existingTags = [...new Set(tasks.flatMap((task) => task.tags))].sort((a, b) =>
    a.localeCompare(b),
  );
  const tagSegment = (() => {
    const value = draft.tagsInput;
    let start = 0;
    let quoted = false;
    for (let i = 0; i < value.length; i++) {
      if (value[i] === '"') {
        if (quoted && value[i + 1] === '"') i++;
        else quoted = !quoted;
      } else if (value[i] === ',' && !quoted) start = i + 1;
    }
    return { start, text: value.slice(start).trim().replace(/^#/, '').replace(/^"|"$/g, '') };
  })();
  const chosenTags = new Set(parseTagsInput(draft.tagsInput).map((tag) => tag.toLowerCase()));
  const tagSuggestions = existingTags.filter(
    (tag) =>
      !chosenTags.has(tag.toLowerCase()) &&
      (tagSegment.text === '' ||
        tag.toLowerCase().includes(tagSegment.text.toLowerCase())),
  );
  const insertTag = (tag: string) => {
    const before = draft.tagsInput.slice(0, tagSegment.start);
    const quoted = /[",\s]/.test(tag) ? `"${tag.replace(/"/g, '""')}"` : tag;
    set({ tagsInput: `${before}${before && !before.endsWith(' ') ? ' ' : ''}${quoted}, ` });
    setTagIndex(-1);
    setTagOpen(true);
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
          <div className={sheet.head}>
            <Dialog.Title asChild>
              <h2>{draft.target === 'new' ? s.newTask : s.editTask}</h2>
            </Dialog.Title>
            <button type="button" className={sheet.closeBtn} aria-label={s.close} onClick={requestClose}>
              <XIcon />
            </button>
          </div>
          <div className={sheet.body}>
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
            <textarea
              className={styles.descInput}
              value={draft.description}
              placeholder={s.descriptionPlaceholder}
              rows={2}
              aria-label={s.descriptionPlaceholder}
              onChange={(e) => set({ description: e.target.value })}
            />

            <div className={styles.grid}>
              <label className={styles.field}>
                <span>{s.project}</span>
                <span className={styles.projectField}>
                  {draft.project && (
                    <i className={styles.pdot} style={{ background: projectColor(draft.project) }} />
                  )}
                  <input
                    value={draft.project}
                    list="editor-projects"
                    placeholder={s.unassigned}
                    onChange={(e) => set({ project: e.target.value })}
                  />
                  <datalist id="editor-projects">
                    {projects.map((p) => (
                      <option key={p.name} value={p.name} />
                    ))}
                  </datalist>
                </span>
              </label>
              <label className={`${styles.field} ${styles.tagField}`}>
                <span>{s.tags}</span>
                <input
                  value={draft.tagsInput}
                  placeholder={s.tagsPlaceholder}
                  role="combobox"
                  aria-expanded={tagOpen && tagSuggestions.length > 0}
                  aria-controls="editor-tag-suggestions"
                  aria-activedescendant={
                    tagIndex >= 0 ? `editor-tag-option-${tagIndex}` : undefined
                  }
                  autoComplete="off"
                  onFocus={() => setTagOpen(true)}
                  onBlur={() => window.setTimeout(() => setTagOpen(false), 120)}
                  onChange={(e) => {
                    set({ tagsInput: e.target.value });
                    setTagOpen(true);
                    setTagIndex(-1);
                  }}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'ArrowDown' && tagSuggestions.length > 0) {
                      e.preventDefault();
                      setTagOpen(true);
                      setTagIndex((i) => (i + 1) % tagSuggestions.length);
                    } else if (e.key === 'ArrowUp' && tagSuggestions.length > 0) {
                      e.preventDefault();
                      setTagOpen(true);
                      setTagIndex(
                        (i) => (i - 1 + tagSuggestions.length) % tagSuggestions.length,
                      );
                    } else if (e.key === 'Enter' && tagOpen && tagIndex >= 0) {
                      e.preventDefault();
                      const tag = tagSuggestions[tagIndex];
                      if (tag) insertTag(tag);
                    } else if (e.key === 'Escape' && tagOpen) {
                      e.preventDefault();
                      e.stopPropagation();
                      setTagOpen(false);
                      setTagIndex(-1);
                    } else if (e.key === 'Tab') {
                      setTagOpen(false);
                      setTagIndex(-1);
                    }
                  }}
                />
                {tagOpen && tagSuggestions.length > 0 && (
                  <span
                    className={styles.tagSuggestions}
                    id="editor-tag-suggestions"
                    role="listbox"
                    aria-label={s.tagSuggestions}
                  >
                    {tagSuggestions.map((tag, index) => (
                      <button
                        key={tag}
                        type="button"
                        id={`editor-tag-option-${index}`}
                        role="option"
                        aria-selected={index === tagIndex}
                        className={index === tagIndex ? styles.tagOptionActive : ''}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          insertTag(tag);
                        }}
                      >
                        #{tag}
                      </button>
                    ))}
                  </span>
                )}
              </label>
            </div>

            <div className={styles.toggleRow}>
              <span>{s.dueDate}</span>
              <button
                type="button"
                role="switch"
                aria-checked={draft.hasDue}
                aria-label={s.dueDate}
                className={`${styles.switch} ${draft.hasDue ? styles.switchOn : ''}`}
                onClick={() => set({ hasDue: !draft.hasDue })}
              >
                <i />
              </button>
            </div>
            {draft.hasDue && (
              <>
                <div className={styles.grid}>
                  <div className={styles.field}>
                    <span>{s.dueDate}</span>
                    <DateField
                      label={s.dueDate}
                      value={draft.dueDate}
                      onChange={(dueDate) => set({ dueDate })}
                    />
                  </div>
                  <div className={styles.field}>
                    <span>{s.dueTime}</span>
                    <TimeField
                      label={s.dueTime}
                      value={draft.dueTime}
                      onChange={(dueTime) => set({ dueTime })}
                    />
                  </div>
                  <div className={styles.field}>
                    <span>{s.reminder}</span>
                    <SelectField
                      label={s.reminder}
                      value={draft.reminderOffset}
                      options={reminderOptions.map((v) => ({ value: v, label: reminderLabel(v) }))}
                      onChange={(reminderOffset) => set({ reminderOffset })}
                    />
                  </div>
                  <div className={styles.field}>
                    <span>{s.reminderRepeatLabel}</span>
                    <SelectField
                      label={s.reminderRepeatLabel}
                      value={draft.reminderRepeat}
                      disabled={draft.reminderOffset === -1}
                      options={reminderRepeatOptions.map((v) => ({
                        value: v,
                        label: reminderRepeatLabel(v),
                      }))}
                      onChange={(reminderRepeat) => set({ reminderRepeat })}
                    />
                  </div>
                  <div className={styles.field}>
                    <span>{s.repeat}</span>
                    <SelectField
                      label={s.repeat}
                      value={draft.repeatType}
                      options={repeatOptions}
                      onChange={(repeatType) => set({ repeatType })}
                    />
                  </div>
                </div>
                {draft.repeatType === 'weekly-days' && (
                  <div className={styles.weekdays} role="group" aria-label={s.repeatWeeklyDays}>
                    {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                      const on = draft.repeatWeekdays.includes(day);
                      return (
                        <button
                          key={day}
                          type="button"
                          aria-pressed={on}
                          className={`${styles.weekday} ${on ? styles.weekdayOn : ''}`}
                          onClick={() => {
                            setWeekdayError(false);
                            set({
                              repeatWeekdays: on
                                ? draft.repeatWeekdays.filter((d) => d !== day)
                                : [...draft.repeatWeekdays, day],
                            });
                          }}
                        >
                          {s.weekShort[day]}
                        </button>
                      );
                    })}
                    {weekdayError && <span className={styles.error}>{s.weekdaysRequired}</span>}
                  </div>
                )}
                {draft.repeatType === 'custom' && (
                  <div className={`${styles.field} ${styles.intervalField}`}>
                    <span>{s.repeatCustom}</span>
                    <span className={styles.stepper}>
                      <button
                        type="button"
                        aria-label={`${s.decrease} ${s.repeatCustom}`}
                        disabled={draft.repeatInterval <= 1}
                        onClick={() =>
                          set({ repeatInterval: Math.max(1, draft.repeatInterval - 1) })
                        }
                      >
                        −
                      </button>
                      <input
                        inputMode="numeric"
                        aria-label={s.repeatCustom}
                        value={draft.repeatInterval}
                        onChange={(e) =>
                          set({
                            repeatInterval: Math.min(
                              365,
                              Math.max(1, Number(e.target.value.replace(/[^0-9]/g, '')) || 1),
                            ),
                          })
                        }
                      />
                      <button
                        type="button"
                        aria-label={`${s.increase} ${s.repeatCustom}`}
                        disabled={draft.repeatInterval >= 365}
                        onClick={() =>
                          set({ repeatInterval: Math.min(365, draft.repeatInterval + 1) })
                        }
                      >
                        +
                      </button>
                    </span>
                  </div>
                )}
                {draft.repeatType !== 'none' && (
                  <div className={styles.toggleRow}>
                    <span>{draft.repeatPaused ? s.repeatPaused : s.pauseRepeat}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={draft.repeatPaused}
                      aria-label={s.pauseRepeat}
                      className={`${styles.switch} ${draft.repeatPaused ? styles.switchOn : ''}`}
                      onClick={() => set({ repeatPaused: !draft.repeatPaused })}
                    >
                      <i />
                    </button>
                  </div>
                )}
              </>
            )}

            <div className={`${styles.field} ${styles.focusField}`}>
              <span>{s.focusDate}</span>
              <DateField
                label={s.focusDate}
                value={draft.focusDate}
                clearable
                onChange={(focusDate) => set({ focusDate })}
              />
            </div>

            <div className={styles.subHead}>{s.subtasks}</div>
            <ul className={styles.subList}>
              {draft.subtasks.map((sub, index) => (
                <li
                  key={sub.id}
                  className={styles.subItem}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragSubtask === null || dragSubtask === index) return;
                    const next = [...draft.subtasks];
                    const [moved] = next.splice(dragSubtask, 1);
                    if (!moved) return;
                    next.splice(index, 0, moved);
                    setDragSubtask(index);
                    set({ subtasks: next });
                  }}
                  onDrop={() => setDragSubtask(null)}
                >
                  <button
                    type="button"
                    draggable
                    className={styles.dragHandle}
                    aria-label={`${s.dragSubtask}: ${sub.text} (${index + 1}/${draft.subtasks.length})`}
                    onDragStart={() => setDragSubtask(index)}
                    onDragEnd={() => setDragSubtask(null)}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                      e.preventDefault();
                      const target = index + (e.key === 'ArrowUp' ? -1 : 1);
                      if (target < 0 || target >= draft.subtasks.length) return;
                      const next = [...draft.subtasks];
                      const [moved] = next.splice(index, 1);
                      if (!moved) return;
                      next.splice(target, 0, moved);
                      set({ subtasks: next });
                    }}
                  >
                    <GripIcon />
                  </button>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={sub.completed}
                    aria-label={sub.text}
                    className={`${styles.subCheck} ${sub.completed ? styles.subCheckOn : ''}`}
                    onClick={() =>
                      set({
                        subtasks: draft.subtasks.map((x) =>
                          x.id === sub.id ? { ...x, completed: !x.completed } : x,
                        ),
                      })
                    }
                  >
                    <CheckIcon />
                  </button>
                  <input
                    value={sub.text}
                    aria-label={`${s.edit}: ${sub.text}`}
                    className={sub.completed ? styles.subDone : ''}
                    onChange={(e) =>
                      set({
                        subtasks: draft.subtasks.map((x) =>
                          x.id === sub.id ? { ...x, text: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className={styles.subDelete}
                    aria-label={`${s.delete}: ${sub.text}`}
                    onClick={() =>
                      set({ subtasks: draft.subtasks.filter((x) => x.id !== sub.id) })
                    }
                  >
                    <TrashIcon />
                  </button>
                </li>
              ))}
            </ul>
            <div className={styles.subAdd}>
              <PlusIcon />
              <input
                value={draft.pendingSubtask}
                placeholder={s.addSubtask}
                aria-label={s.addSubtask}
                onChange={(e) => set({ pendingSubtask: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    if (!draft.pendingSubtask.trim()) return;
                    set({
                      subtasks: [
                        ...draft.subtasks,
                        {
                          id: mintSubtaskId(tasks, draft.subtasks),
                          text: draft.pendingSubtask.trim(),
                          completed: false,
                        },
                      ],
                      pendingSubtask: '',
                    });
                  }
                }}
              />
            </div>
          </div>
          <div className={sheet.foot}>
            {draft.target !== 'new' && task && (
              <>
                <button
                  type="button"
                  className={`${sheet.btn} ${styles.footLeft}`}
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
                  onClick={() => {
                    void deleteMany([task.id]);
                    close();
                  }}
                >
                  {s.delete}
                </button>
              </>
            )}
            <button type="button" className={sheet.btn} onClick={requestClose}>
              {s.cancel}
            </button>
            <button type="button" className={`${sheet.btn} ${sheet.btnPrimary}`} onClick={() => void save()}>
              {s.save}
            </button>
          </div>

          <Dialog.Root open={confirmDiscard} onOpenChange={setConfirmDiscard}>
            <Dialog.Portal>
              <Dialog.Overlay className={sheet.overlay} />
              <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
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
                    /* eslint-disable-next-line jsx-a11y/no-autofocus -- editor opened by the user; title field is the point */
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
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
