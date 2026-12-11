import { useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import type { RepeatType, Subtask, Task } from '../data/types';
import { formatTagsInput, normalizeTaskProject, parseTagsInput } from '../domain/task-input';
import { dates } from '../domain/dates';
import { localDateKey, projectColor, summarizeProjects, useTaskStore } from '../store/tasks';
import { useUiStore } from '../store/ui';
import { useStrings } from '../i18n/ui';
import { showToast } from '../store/toast';
import { ArchiveIcon, CheckIcon, PlusIcon, TrashIcon, XIcon } from './icons';
import sheet from './Sheet.module.css';
import styles from './Editor.module.css';

const DRAFT_KEY = 'task-tracer-editor-draft';

interface Draft {
  target: number | 'new';
  name: string;
  description: string;
  project: string;
  tagsInput: string;
  hasDue: boolean;
  dueDate: string;
  dueTime: string;
  reminderOffset: number;
  repeatType: RepeatType;
  repeatInterval: number;
  repeatWeekdays: number[];
  repeatPaused: boolean;
  focusDate: string;
  subtasks: Subtask[];
  pendingSubtask: string;
}

function draftFromTask(task: Task): Draft {
  return {
    target: task.id,
    name: task.name,
    description: task.description,
    project: task.project,
    tagsInput: formatTagsInput(task.tags),
    hasDue: task.dueAt !== null,
    dueDate: task.dueLocalDate ?? '',
    dueTime: task.dueLocalTime ?? '23:59',
    reminderOffset: task.reminderOffset,
    repeatType: task.repeatType,
    repeatInterval: task.repeatInterval,
    repeatWeekdays: task.repeatWeekdays,
    repeatPaused: task.repeatPaused,
    focusDate: task.focusDate ?? '',
    subtasks: task.subtasks,
    pendingSubtask: '',
  };
}

function emptyDraft(prefill: { project?: string; focusDate?: string | null; name?: string } | null): Draft {
  return {
    target: 'new',
    name: prefill?.name ?? '',
    description: '',
    project: prefill?.project ?? '',
    tagsInput: '',
    hasDue: false,
    dueDate: localDateKey(new Date()),
    dueTime: '23:59',
    reminderOffset: 15,
    repeatType: 'none',
    repeatInterval: 1,
    repeatWeekdays: [1],
    repeatPaused: false,
    focusDate: prefill?.focusDate ?? '',
    subtasks: [],
    pendingSubtask: '',
  };
}

function readStoredDraft(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Draft) : null;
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
  const createTask = useTaskStore((st) => st.createTask);
  const updateTask = useTaskStore((st) => st.updateTask);
  const archiveMany = useTaskStore((st) => st.archiveMany);
  const deleteMany = useTaskStore((st) => st.deleteMany);

  const task = typeof editor === 'number' ? tasks.find((t) => t.id === editor) : undefined;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [initial, setInitial] = useState<string>('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [weekdayError, setWeekdayError] = useState(false);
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
    const base = task ? draftFromTask(task) : emptyDraft(prefill);
    const stored = readStoredDraft();
    if (stored && stored.target === editor && JSON.stringify(stored) !== JSON.stringify(base)) {
      setDraft(stored);
      showToast(s.draftRestored);
    } else {
      setDraft(base);
    }
    setInitial(JSON.stringify(base));
    setConfirmDiscard(false);
    setWeekdayError(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  const dirty = draft !== null && JSON.stringify(draft) !== initial;

  // Persist draft + unload guard while dirty.
  useEffect(() => {
    if (!draft) return;
    if (dirty) {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        /* storage unavailable */
      }
      const guard = (e: BeforeUnloadEvent) => e.preventDefault();
      window.addEventListener('beforeunload', guard);
      return () => window.removeEventListener('beforeunload', guard);
    }
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    return undefined;
  }, [draft, dirty]);

  const projects = useMemo(() => summarizeProjects(tasks), [tasks]);

  if (editor === null || !draft) return null;

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const close = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
    closeEditor();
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
        id: subtasks.reduce((m, x) => Math.max(m, x.id), 0) + 1,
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
        repeatType: draft.hasDue ? draft.repeatType : 'none',
        repeatInterval: draft.repeatInterval,
        repeatWeekdays: draft.repeatWeekdays,
        repeatPaused: draft.repeatPaused,
      });
      if (created) close();
      return;
    }
    const original = task as Task;
    const due = draft.hasDue
      ? dates.createDueFields(draft.dueDate, draft.dueTime, original.dueTimeZone ?? undefined)
      : dates.clearDueFields();
    const reminderChanged =
      draft.reminderOffset !== original.reminderOffset || !draft.hasDue;
    const ok = await updateTask(
      draft.target,
      {
        ...common,
        ...due,
        reminderOffset: draft.hasDue ? draft.reminderOffset : -1,
        reminderRepeat: draft.hasDue ? original.reminderRepeat : -1,
        repeatType: draft.hasDue ? draft.repeatType : 'none',
        repeatInterval: draft.repeatInterval,
        repeatWeekdays: draft.repeatWeekdays,
        repeatPaused: draft.repeatPaused,
        ...(reminderChanged ? { snoozedUntil: null, lastReminderAt: null } : {}),
      },
      s.savedToast,
    );
    if (ok) close();
  };

  const reminderOptions = [-1, 0, 15, 30, 60, 1440];
  if (!reminderOptions.includes(draft.reminderOffset)) reminderOptions.push(draft.reminderOffset);
  const reminderLabel = (v: number) => {
    if (v === -1) return s.reminderOff;
    if (v === 0) return s.reminderAtDue;
    if (v < 60) return `${s.reminderBefore} ${v} ${s.minutes}`;
    if (v < 1440) return `${s.reminderBefore} ${v / 60} ${s.hours}`;
    return `${s.reminderBefore} ${v / 1440} ${s.days}`;
  };

  const repeatOptions: { value: RepeatType; label: string }[] = [
    { value: 'none', label: s.repeatNone },
    { value: 'daily', label: s.repeatDaily },
    { value: 'weekly', label: s.repeatWeekly },
    { value: 'weekly-days', label: s.repeatWeeklyDays },
    { value: 'monthly', label: s.repeatMonthly },
    { value: 'monthly-last', label: s.repeatMonthlyLast },
    { value: 'custom', label: s.repeatCustom },
  ];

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
              <label className={styles.field}>
                <span>{s.tags}</span>
                <input
                  value={draft.tagsInput}
                  placeholder={s.tagsPlaceholder}
                  onChange={(e) => set({ tagsInput: e.target.value })}
                />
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
                  <label className={styles.field}>
                    <span>{s.dueDate}</span>
                    <input
                      type="date"
                      value={draft.dueDate}
                      onChange={(e) => set({ dueDate: e.target.value })}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>{s.dueTime}</span>
                    <input
                      type="time"
                      value={draft.dueTime}
                      onChange={(e) => set({ dueTime: e.target.value })}
                    />
                  </label>
                  <label className={styles.field}>
                    <span>{s.reminder}</span>
                    <select
                      value={draft.reminderOffset}
                      onChange={(e) => set({ reminderOffset: Number(e.target.value) })}
                    >
                      {reminderOptions.map((v) => (
                        <option key={v} value={v}>
                          {reminderLabel(v)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span>{s.repeat}</span>
                    <select
                      value={draft.repeatType}
                      onChange={(e) => set({ repeatType: e.target.value as RepeatType })}
                    >
                      {repeatOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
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
                  <label className={`${styles.field} ${styles.intervalField}`}>
                    <span>{s.repeatCustom}</span>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={draft.repeatInterval}
                      onChange={(e) =>
                        set({ repeatInterval: Math.min(365, Math.max(1, Number(e.target.value) || 1)) })
                      }
                    />
                  </label>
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

            <label className={`${styles.field} ${styles.focusField}`}>
              <span>{s.focusDate}</span>
              <input
                type="date"
                value={draft.focusDate}
                onChange={(e) => set({ focusDate: e.target.value })}
              />
            </label>

            <div className={styles.subHead}>{s.subtasks}</div>
            <ul className={styles.subList}>
              {draft.subtasks.map((sub) => (
                <li key={sub.id} className={styles.subItem}>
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
                          id: draft.subtasks.reduce((m, x) => Math.max(m, x.id), 0) + 1,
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
