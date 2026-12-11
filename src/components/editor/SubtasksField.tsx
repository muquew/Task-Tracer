import type { Dispatch, SetStateAction } from 'react';
import type { Task } from '../../domain/types';
import type { Draft } from '../editor-draft';
import type { UiStrings } from '../../i18n/ui';
import { CheckIcon, GripIcon, PlusIcon, TrashIcon } from '../icons';
import { mintSubtaskId } from './draft-init';
import styles from '../Editor.module.css';

/**
 * Subtask list editor. Drag state stays in Editor, passed in, so its
 * lifetime is unchanged from the pre-split component.
 */
export function SubtasksField({
  s, draft, set, tasks, dragSubtask, setDragSubtask,
}: {
  s: UiStrings;
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  tasks: Task[];
  dragSubtask: number | null;
  setDragSubtask: Dispatch<SetStateAction<number | null>>;
}) {
  return (
    <>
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
    </>
  );
}
