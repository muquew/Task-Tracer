import type { CSSProperties, ReactNode } from 'react';
import type { Task } from '../data/types';
import { projectColor } from '../store/tasks';
import { CheckIcon, FlagFilledIcon } from './icons';
import styles from './TaskRow.module.css';

interface Props {
  task: Task;
  /** Right-aligned time/date label. */
  when?: ReactNode;
  whenTone?: 'normal' | 'over' | 'soon';
  /** Extra meta fragments appended after project/tags. */
  metaExtra?: ReactNode;
  onToggle: (id: number) => void;
}

export function TaskRow({ task, when, whenTone = 'normal', metaExtra, onToggle }: Props) {
  const color = task.project ? projectColor(task.project) : 'var(--ink3)';
  const doneSubs = task.subtasks.filter((s) => s.completed).length;
  const whenClass =
    whenTone === 'over' ? styles.whenOver : whenTone === 'soon' ? styles.whenSoon : '';

  return (
    <div
      className={`${styles.row} ${task.completed ? styles.done : ''}`}
      style={{ '--c': color } as CSSProperties}
    >
      <button
        type="button"
        className={styles.check}
        role="checkbox"
        aria-checked={task.completed}
        aria-label={task.name}
        onClick={() => onToggle(task.id)}
      >
        <CheckIcon />
      </button>
      <div className={styles.body}>
        <div className={styles.title}>{task.name}</div>
        <div className={styles.meta}>
          {task.project && (
            <>
              <span className={styles.pdot} />
              <span>{task.project}</span>
            </>
          )}
          {task.tags.map((tag) => (
            <span key={tag}>
              {task.project && <span className={styles.sep}>· </span>}#{tag}
            </span>
          ))}
          {task.subtasks.length > 0 && (
            <>
              <span className={styles.sep}>·</span>
              <span className={styles.subbar} aria-hidden>
                <i style={{ width: `${(doneSubs / task.subtasks.length) * 100}%` }} />
              </span>
              <span>
                {doneSubs}/{task.subtasks.length}
              </span>
            </>
          )}
          {metaExtra}
        </div>
      </div>
      {when !== undefined && (
        <div className={`${styles.when} ${whenClass}`}>
          {whenTone === 'over' && (
            <span className={styles.flag}>
              <FlagFilledIcon />
            </span>
          )}
          {when}
        </div>
      )}
    </div>
  );
}
