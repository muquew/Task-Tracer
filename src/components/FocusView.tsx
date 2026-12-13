import { useEffect, useRef, type CSSProperties } from 'react';
import { AnimatePresence, m as motion } from 'motion/react';
import { useTaskStore } from '../store/tasks';
import { useProjectColor } from '../store/project-colors';
import { useUiStore } from '../store/ui';
import { formatNumber, useLanguageStore, useStrings } from '../i18n/ui';
import { CheckIcon, ClockIcon, FocusIcon, XIcon } from './icons';
import { springPlayful } from '../motion-tokens';
import styles from './FocusView.module.css';

/** Single-task calm screen: complete, postpone, or leave. No timer. */
export function FocusView() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const focusTaskId = useUiStore((st) => st.focusTaskId);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const tasks = useTaskStore((st) => st.tasks);
  const toggleComplete = useTaskStore((st) => st.toggleComplete);
  const snooze = useTaskStore((st) => st.snooze);
  const updateTask = useTaskStore((st) => st.updateTask);
  const status = useTaskStore((st) => st.status);
  const readOnly = status !== 'ready';
  const task = tasks.find((t) => t.id === focusTaskId) ?? null;
  const projectDot = useProjectColor(task?.project ?? '');
  const rootRef = useRef<HTMLDivElement>(null);
  const taskId = task?.id ?? null;

  // aria-modal contract: focus moves into the dialog on open, Tab is
  // trapped inside it, Escape leaves, and focus returns to the
  // opener (or main content if the opener is gone, e.g. completing
  // the task removed its "next up" button). Keyed by task id, not
  // the task object, so in-dialog store updates don't re-trap.
  useEffect(() => {
    if (taskId === null) return;
    const root = rootRef.current;
    const opener =
      document.activeElement instanceof HTMLElement &&
      !root?.contains(document.activeElement)
        ? document.activeElement
        : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    // Focus the dialog itself (not Complete) so Enter can't fire an
    // action before the user has oriented; Tab reaches the actions.
    root?.focus();
    const focusables = () =>
      root
        ? [...root.querySelectorAll<HTMLElement>('button:not([disabled])')].filter(
            (el) => el.offsetParent !== null || el === document.activeElement,
          )
        : [];
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFocusTask(null);
        return;
      }
      if (e.key !== 'Tab' || !root) return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0] as HTMLElement;
      const last = items[items.length - 1] as HTMLElement;
      const active = document.activeElement;
      if (!root.contains(active) || active === root) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    // Pull focus back if anything programmatically moves it out.
    const onFocusIn = (e: FocusEvent) => {
      if (root && e.target instanceof Node && !root.contains(e.target)) {
        root.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocusIn);
      document.body.style.overflow = prevOverflow;
      if (opener?.isConnected) opener.focus();
      else document.getElementById('mainContent')?.focus();
    };
  }, [taskId, setFocusTask]);

  return (
    <AnimatePresence>
      {task && (
        <motion.div
          ref={rootRef}
          tabIndex={-1}
          className={styles.root}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          role="dialog"
          aria-modal="true"
          aria-label={s.startFocus}
        >
          <button
            type="button"
            className={styles.exit}
            aria-label={s.exitFocus}
            onClick={() => setFocusTask(null)}
          >
            <XIcon />
          </button>
          <motion.div
            className={styles.card}
            initial={{ opacity: 0, y: 34, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98, transition: { duration: 0.18 } }}
            transition={springPlayful}
          >
            <div className={`${styles.eyebrow} tt-focus-pulse`}>
              <FocusIcon size={20} />
              {task.project && (
                <>
                  <span
                    className={styles.dot}
                    style={{ background: projectDot }}
                  />
                  {task.project}
                </>
              )}
            </div>
            <h2 className={`${styles.title} tt-rise`} style={{ '--rise-delay': '90ms' } as CSSProperties}>{task.name}</h2>
            {(task.dueLocalDate || task.tags.length > 0 || task.subtasks.length > 0) && (
              <div className={styles.meta}>
                {task.dueLocalDate && (
                  <span>
                    {new Date(`${task.dueLocalDate}T00:00:00`).toLocaleDateString(language, {
                      month: 'long',
                      day: 'numeric',
                      weekday: 'short',
                    })}
                    {task.dueLocalTime ? ` ${task.dueLocalTime}` : ''}
                  </span>
                )}
                {task.tags.map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
                {task.subtasks.length > 0 && (
                  <span>
                    {s.subtasks}{' '}
                    {formatNumber(
                      language,
                      task.subtasks.filter((sub) => sub.completed).length,
                    )}
                    /{formatNumber(language, task.subtasks.length)}
                  </span>
                )}
              </div>
            )}
            {task.description && <p className={styles.desc}>{task.description}</p>}
            {task.subtasks.length > 0 && (
              <ul className={styles.subs}>
                {task.subtasks.map((sub) => (
                  <li key={sub.id}>
                    <button
                      type="button"
                      className={`${styles.subBtn} ${sub.completed ? styles.subDone : ''}`}
                      role="checkbox"
                      aria-checked={sub.completed}
                      aria-label={sub.text}
                      disabled={readOnly}
                      onClick={() =>
                        void updateTask(task.id, {
                          subtasks: task.subtasks.map((x) =>
                            x.id === sub.id ? { ...x, completed: !x.completed } : x,
                          ),
                        })
                      }
                    >
                      <span className={`${styles.subCheck} ${sub.completed ? styles.subCheckOn : ''}`}>
                        <CheckIcon />
                      </span>
                      <span>{sub.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                disabled={readOnly}
                onClick={() => {
                  void toggleComplete(task.id);
                  setFocusTask(null);
                }}
              >
                <CheckIcon /> {s.focusDone}
              </button>
              <button
                type="button"
                className={styles.ghost}
                disabled={readOnly}
                onClick={() => {
                  void snooze(task.id, 60);
                  setFocusTask(null);
                }}
              >
                <ClockIcon /> {s.focusSnooze}
              </button>
              <button
                type="button"
                className={`${styles.ghost} ${styles.exitText}`}
                onClick={() => setFocusTask(null)}
              >
                {s.exitFocus}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
