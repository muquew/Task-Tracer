import { useEffect } from 'react';
import { AnimatePresence, m as motion } from 'motion/react';
import { useTaskStore } from '../store/tasks';
import { projectColor } from '../store/selectors';
import { useUiStore } from '../store/ui';
import { useLanguageStore, useStrings } from '../i18n/ui';
import { CheckIcon, ClockIcon, XIcon } from './icons';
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
  const task = tasks.find((t) => t.id === focusTaskId) ?? null;

  useEffect(() => {
    if (!task) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusTask(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [task, setFocusTask]);

  return (
    <AnimatePresence>
      {task && (
        <motion.div
          className={styles.root}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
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
            initial={{ opacity: 0, y: 22, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.99 }}
            transition={{ type: 'spring', stiffness: 260, damping: 28 }}
          >
            <div className={styles.eyebrow}>
              {task.project && (
                <>
                  <span
                    className={styles.dot}
                    style={{ background: projectColor(task.project) }}
                  />
                  {task.project}
                  {task.dueLocalTime ? ` · ${task.dueLocalTime}` : ''}
                </>
              )}
            </div>
            <h2 className={styles.title}>{task.name}</h2>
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
                    {s.subtasks} {task.subtasks.filter((sub) => sub.completed).length}/
                    {task.subtasks.length}
                  </span>
                )}
              </div>
            )}
            {task.description && <p className={styles.desc}>{task.description}</p>}
            {task.subtasks.length > 0 && (
              <ul className={styles.subs}>
                {task.subtasks.map((sub) => (
                  <li key={sub.id} className={sub.completed ? styles.subDone : ''}>
                    {sub.text}
                  </li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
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
                onClick={() => {
                  void snooze(task.id, 60);
                  setFocusTask(null);
                }}
              >
                <ClockIcon /> {s.focusSnooze}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
