import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import type { MotionStyle } from 'motion/react';
import { m as motion, useDragControls, useReducedMotion } from 'motion/react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import type { Task } from '../domain/types';
import { useTaskStore } from '../store/tasks';
import { isOverdue, localDateKey } from '../store/selectors';
import { useProjectColor } from '../store/project-colors';
import { useUiStore } from '../store/ui';
import { formatNumber, useLanguageStore, useStrings } from '../i18n/ui';
import {
  ArchiveIcon,
  BellIcon,
  CheckIcon,
  ClockIcon,
  DotsIcon,
  AddToTodayIcon,
  AlertIcon,
  FocusIcon,
  ReturnToLibraryIcon,
  TodayIcon,
  PencilIcon,
  RepeatIcon,
  TrashIcon,
} from './icons';
import { STAGGER_CAP, STAGGER_STEP_S, springPlayful, springSnappy } from '../motion-tokens';
import { Sparkles } from './motion-bits';
import { shortcutLabel } from '../shortcuts';
import styles from './TaskRow.module.css';
import menuStyles from './Menu.module.css';
import sheet from './Sheet.module.css';
import { XIcon } from './icons';

interface Props {
  task: Task;
  when?: ReactNode;
  whenTone?: 'normal' | 'over' | 'soon';
  metaExtra?: ReactNode;
  /** Batch-select mode: leading control selects instead of completing. */
  selectMode?: boolean;
  selected?: boolean;
  /**
   * Compared by presence only (see memo below): must not close over
   * changing values — use a functional state update.
   */
  onSelectToggle?: (id: number) => void;
  /** Hide the plan toggle (e.g. inside Today where everything is planned). */
  hidePlanToggle?: boolean;
  /**
   * Planning-sheet picker: one add toggle per row, no complete
   * circle or overflow menu (audit P1-13).
   */
  picker?: boolean;
  dragHandle?: ReactNode;
  /** Roving tabindex: exactly one row per list is the Tab stop. */
  tabStop?: boolean;
  /** Manual-order lists: Alt+Arrow reorders from the row itself. */
  onKeyboardMove?: ((task: Task, delta: -1 | 1) => void) | undefined;
  /** Entrance stagger position on view entry (capped); omit = no entrance. */
  enterIndex?: number | undefined;
}

function TaskRowInner({
  task,
  when,
  whenTone = 'normal',
  metaExtra,
  selectMode = false,
  selected = false,
  onSelectToggle,
  hidePlanToggle = false,
  picker = false,
  dragHandle,
  tabStop = false,
  onKeyboardMove,
  enterIndex,
}: Props) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const toggleComplete = useTaskStore((st) => st.toggleComplete);
  const planToggle = useTaskStore((st) => st.planToggle);
  const archiveMany = useTaskStore((st) => st.archiveMany);
  const deleteMany = useTaskStore((st) => st.deleteMany);
  const snooze = useTaskStore((st) => st.snooze);
  const skip = useTaskStore((st) => st.skip);
  const updateTask = useTaskStore((st) => st.updateTask);
  const openEditor = useUiStore((st) => st.openEditor);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const status = useTaskStore((st) => st.status);
  const readOnly = status !== 'ready';
  const dragControls = useDragControls();
  const reducedMotion = useReducedMotion();
  const [revealed, setRevealed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Completion payoff: burst once when the task flips to completed
  // (click, swipe, keyboard, focus view — any path), never on mount
  // for already-completed rows and never on un-complete.
  const [burstKey, setBurstKey] = useState(0);
  // Entrance delay must not leak into later drag/reveal springs.
  const [entered, setEntered] = useState(false);
  const wasCompleted = useRef(task.completed);
  useEffect(() => {
    if (task.completed && !wasCompleted.current && !reducedMotion) {
      setBurstKey((k) => k + 1);
    }
    wasCompleted.current = task.completed;
  }, [task.completed, reducedMotion]);

  const color = useProjectColor(task.project);
  const doneSubs = task.subtasks.filter((x) => x.completed).length;
  const planned = task.focusDate === localDateKey(new Date());
  const overdue = isOverdue(task, new Date());
  const whenClass =
    whenTone === 'over' ? styles.whenOver : whenTone === 'soon' ? styles.whenSoon : '';
  const repeating = task.repeatType !== 'none';
  const repeatLabel =
    task.repeatType === 'daily'
      ? s.repeatDaily
      : task.repeatType === 'weekly'
        ? s.repeatWeekly
        : task.repeatType === 'weekly-days'
          ? s.repeatWeekly
          : task.repeatType === 'monthly'
            ? s.repeatMonthly
            : task.repeatType === 'monthly-last'
              ? s.repeatMonthlyLast
              : task.repeatType === 'custom'
                ? `${s.repeatCustom.replace('N', String(task.repeatInterval))}`
                : '';

  const listRows = (current: HTMLElement) => {
    const list = current.closest('[data-task-list]');
    return [
      ...(list ?? document).querySelectorAll<HTMLElement>('[data-task-row]'),
    ];
  };
  const focusSibling = (delta: number, current: HTMLElement) => {
    const rows = listRows(current);
    const index = rows.indexOf(current);
    rows[index + delta]?.focus();
  };
  const innerControls = (row: HTMLElement) =>
    [...row.querySelectorAll<HTMLElement>('button:not([disabled])')].filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );

  return (
    <div className={styles.swipeWrap} data-swipe-open={revealed || dragging || undefined}>
      <div className={styles.swipeActions} aria-hidden={!revealed}>
        <button
          type="button"
          tabIndex={revealed ? 0 : -1}
          className={styles.swipeSnooze}
          aria-label={`${s.snooze}: ${task.name}`}
          onClick={() => {
            setRevealed(false);
            void snooze(task.id);
          }}
        >
          <ClockIcon />
          {s.snooze}
        </button>
        <button
          type="button"
          tabIndex={revealed ? 0 : -1}
          className={styles.swipeDelete}
          aria-label={`${s.delete}: ${task.name}`}
          onClick={() => {
            setRevealed(false);
            setConfirmDelete(true);
          }}
        >
          <TrashIcon />
          {s.delete}
        </button>
      </div>
      <div className={styles.swipeComplete} aria-hidden>
        <CheckIcon />
      </div>
    <motion.div
      layout="position"
      // Only an order change (drag/keyboard reorder) animates the
      // row's position. Without this, every commit re-measures and
      // FLIP-animates every row in the list — completing one task,
      // opening the capture shelf, or opening the palette made all
      // rows layout-animate, which is the main jank source at scale.
      // Siblings now snap instantly when a row leaves/joins.
      layoutDependency={task.order}
      data-task-row
      data-task-id={task.id}
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home End Enter"
      tabIndex={tabStop ? 0 : -1}
      role="article"
      aria-label={task.name}
      drag={selectMode || picker || readOnly || task.archived ? false : 'x'}
      dragListener={false}
      dragControls={dragControls}
      dragConstraints={{ left: -144, right: 110 }}
      dragElastic={0.12}
      initial={
        enterIndex !== undefined && enterIndex < STAGGER_CAP && !reducedMotion
          ? { opacity: 0, y: 16, scale: 0.99 }
          : false
      }
      animate={{ x: revealed ? -144 : 0, opacity: 1, y: 0, scale: 1 }}
      onFocus={(e) => {
        // Roving: the focused row becomes its list's one Tab stop.
        if (e.target !== e.currentTarget) return;
        for (const row of listRows(e.currentTarget)) {
          row.tabIndex = row === e.currentTarget ? 0 : -1;
        }
      }}
      onPointerDown={(e) => {
        if (e.pointerType === 'touch' || e.pointerType === 'pen') {
          dragControls.start(e);
        }
      }}
      onDragStart={() => setDragging(true)}
      onDragEnd={(_, info) => {
        setDragging(false);
        if (info.offset.x > 84) {
          setRevealed(false);
          void toggleComplete(task.id);
        } else if (info.offset.x < -64) {
          setRevealed(true);
        } else {
          setRevealed(false);
        }
      }}
      onKeyDown={(e) => {
        const target = e.target as HTMLElement;
        const row = e.currentTarget;
        if (target !== row) {
          // Inside the row's controls: Left/Right walk them,
          // Escape returns to the row, Up/Down move rows.
          if (e.key === 'Escape') {
            e.preventDefault();
            row.focus();
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            const controls = innerControls(row);
            const index = controls.indexOf(target);
            const next =
              controls[index + (e.key === 'ArrowRight' ? 1 : -1)];
            if (next) {
              e.preventDefault();
              next.focus();
            }
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            focusSibling(e.key === 'ArrowDown' ? 1 : -1, row);
          }
          return;
        }
        if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && onKeyboardMove) {
          e.preventDefault();
          onKeyboardMove(task, e.key === 'ArrowDown' ? 1 : -1);
        } else if (e.key === 'j' || e.key === 'ArrowDown') {
          e.preventDefault();
          focusSibling(1, row);
        } else if (e.key === 'k' || e.key === 'ArrowUp') {
          e.preventDefault();
          focusSibling(-1, row);
        } else if (e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          const rows = listRows(row);
          (e.key === 'Home' ? rows[0] : rows[rows.length - 1])?.focus();
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          const controls = innerControls(row);
          const next = e.key === 'ArrowRight' ? controls[0] : controls[controls.length - 1];
          if (next) {
            e.preventDefault();
            next.focus();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (picker) {
            if (!readOnly) void planToggle(task.id);
          } else if (selectMode) {
            onSelectToggle?.(task.id);
          } else if (!task.archived) {
            openEditor(task.id);
          }
        } else if (e.key === ' ') {
          e.preventDefault();
          if (picker) {
            if (!readOnly) void planToggle(task.id);
          } else if (selectMode) {
            onSelectToggle?.(task.id);
          } else if (!task.archived && !readOnly) {
            void toggleComplete(task.id);
          }
        } else if (e.key === 'f' && !task.completed && !task.archived && !readOnly) {
          e.preventDefault();
          setFocusTask(task.id);
        } else if (e.key === 't' && !task.completed && !task.archived && !readOnly) {
          e.preventDefault();
          void planToggle(task.id);
        }
      }}
      className={`${styles.row} ${task.completed ? styles.done : ''} ${selected ? styles.selected : ''} ${planned && !picker && !hidePlanToggle ? styles.rowPlanned : ''} ${dragging ? styles.rowDragging : ''}`}
      style={{ '--c': color } as MotionStyle}
      transition={
        reducedMotion
          ? { duration: 0 }
          : enterIndex !== undefined && enterIndex < STAGGER_CAP && !entered
            ? { ...springPlayful, delay: enterIndex * STAGGER_STEP_S }
            : springSnappy
      }
      onAnimationComplete={() => setEntered(true)}
    >
      {dragHandle}
      {picker ? (
        <span
          className={`${styles.pickerMark} ${planned ? styles.pickerMarkOn : ''}`}
          aria-hidden
        >
          {planned ? <TodayIcon size={16} /> : <AddToTodayIcon size={16} />}
        </span>
      ) : selectMode ? (
        <button
          type="button"
          tabIndex={-1}
          className={`${styles.selectBox} ${selected ? styles.selectOn : ''}`}
          role="checkbox"
          aria-checked={selected}
          aria-label={task.name}
          onClick={() => onSelectToggle?.(task.id)}
        >
          <CheckIcon />
        </button>
      ) : task.archived ? (
        <span className={styles.archivedMark} aria-hidden>
          <ArchiveIcon />
        </span>
      ) : (
        <span className={styles.checkWrap}>
          {burstKey > 0 && <Sparkles key={burstKey} count={10} spread={36} />}
        <motion.button
          type="button"
          tabIndex={-1}
          className={styles.check}
          role="checkbox"
          aria-checked={task.completed}
          aria-label={`${task.completed ? s.markIncomplete : s.markComplete}: ${task.name}`}
          disabled={readOnly}
          onClick={() => void toggleComplete(task.id)}
          whileTap={{ scale: reducedMotion ? 1 : 0.82 }}
          animate={{ scale: reducedMotion ? 1 : task.completed ? [1, 1.22, 1] : 1 }}
          transition={springSnappy}
        >
          <CheckIcon />
        </motion.button>
        </span>
      )}
      <div className={styles.body}>
        {picker ? (
          <span className={styles.title}>{task.name}</span>
        ) : (
          <button
            type="button"
            tabIndex={-1}
            className={styles.title}
            disabled={task.archived}
            onClick={() => openEditor(task.id)}
          >
            {task.name}
          </button>
        )}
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
          {overdue && !task.completed && (
            <>
              <span className={styles.sep}>·</span>
              <span className={styles.over}>{s.overdueBy}</span>
            </>
          )}
          {repeating && (
            <>
              <span className={styles.sep}>·</span>
              <span className={styles.metaIcon} title={s.repeat}>
                <RepeatIcon />
                <span className={styles.repeatLabel}>
                  {task.repeatPaused ? s.repeatPaused : repeatLabel}
                </span>
              </span>
            </>
          )}
          {task.reminderOffset >= 0 && task.dueAt && !task.completed && (
            <span className={styles.metaIcon} title={s.reminder}>
              <BellIcon />
            </span>
          )}
          {task.subtasks.length > 0 && (
            <>
              <span className={styles.sep}>·</span>
              <span className={styles.subbar} aria-hidden>
                <i style={{ width: `${(doneSubs / task.subtasks.length) * 100}%` }} />
              </span>
              <span>
                {formatNumber(language, doneSubs)}/{formatNumber(language, task.subtasks.length)}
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
              <AlertIcon size={16} />
            </span>
          )}
          {when}
        </div>
      )}
      {picker ? (
        <button
          type="button"
          tabIndex={-1}
          className={`${styles.pickerToggle} ${planned ? styles.pickerToggleOn : ''}`}
          aria-pressed={planned}
          aria-label={planned ? s.removeFromPlan : s.addToPlan}
          disabled={readOnly}
          onClick={() => void planToggle(task.id)}
        >
          {planned ? <ReturnToLibraryIcon size={16} /> : <AddToTodayIcon size={16} />}
          {planned ? s.addedToToday : s.addShort}
        </button>
      ) : (
        !selectMode && (
        <div className={styles.actions}>
          {!hidePlanToggle && !task.completed && !task.archived && (
            <button
              type="button"
              tabIndex={-1}
              className={`${styles.actBtn} ${styles.planBtn} ${planned ? styles.actOn : ''}`}
              aria-pressed={planned}
              aria-label={planned ? s.removeFromPlan : s.addToPlan}
              title={`${planned ? s.removeFromPlan : s.addToPlan} (${shortcutLabel('rowPlan')})`}
              disabled={readOnly}
              onClick={() => void planToggle(task.id)}
            >
              {planned ? <ReturnToLibraryIcon size={16} /> : <AddToTodayIcon size={16} />}
            </button>
          )}
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                tabIndex={-1}
                className={styles.actBtn}
                aria-label={s.moreActions}
                aria-haspopup="menu"
              >
                <DotsIcon />
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className={menuStyles.menu}
                align="end"
                sideOffset={6}
                collisionPadding={12}
              >
                {!task.archived && (
                  <DropdownMenu.Item
                    className={menuStyles.item}
                    onSelect={() => openEditor(task.id)}
                  >
                    <PencilIcon /> {s.edit}<span className={menuStyles.hint}>{shortcutLabel('rowEdit')}</span>
                  </DropdownMenu.Item>
                )}
                {!task.completed && !task.archived && (
                  <DropdownMenu.Item
                    className={menuStyles.item}
                    disabled={readOnly}
                    onSelect={() => setFocusTask(task.id)}
                  >
                    <FocusIcon size={16} /> {s.startFocus}<span className={menuStyles.hint}>{shortcutLabel('rowFocus')}</span>
                  </DropdownMenu.Item>
                )}
                {!task.completed && !task.archived && (
                  <DropdownMenu.Item
                    className={menuStyles.item}
                    disabled={readOnly}
                    onSelect={() => void planToggle(task.id)}
                  >
                    {planned ? <ReturnToLibraryIcon size={16} /> : <AddToTodayIcon size={16} />}
                    {planned ? s.removeFromPlan : s.addToPlan}<span className={menuStyles.hint}>{shortcutLabel('rowPlan')}</span>
                  </DropdownMenu.Item>
                )}
                {repeating && !task.repeatPaused && !task.completed && (
                  <DropdownMenu.Item
                    className={menuStyles.item}
                    disabled={readOnly}
                    onSelect={() => void skip(task.id)}
                  >
                    <RepeatIcon /> {s.skipRepeat}
                  </DropdownMenu.Item>
                )}
                {repeating && !task.completed && !task.archived && (
                  <DropdownMenu.Item
                    className={menuStyles.item}
                    disabled={readOnly}
                    onSelect={() =>
                      void updateTask(
                        task.id,
                        { repeatPaused: !task.repeatPaused },
                        task.repeatPaused ? s.resumeRepeat : s.repeatPaused,
                      )
                    }
                  >
                    <RepeatIcon /> {task.repeatPaused ? s.resumeRepeat : s.pauseRepeat}
                  </DropdownMenu.Item>
                )}
                {!task.completed && !task.archived && (
                  <DropdownMenu.Item
                    className={menuStyles.item}
                    disabled={readOnly}
                    onSelect={() => void snooze(task.id)}
                  >
                    <ClockIcon /> {s.snooze}
                  </DropdownMenu.Item>
                )}
                <DropdownMenu.Separator className={menuStyles.sep} />
                <DropdownMenu.Item
                  className={menuStyles.item}
                  disabled={readOnly}
                  onSelect={() => void archiveMany([task.id], !task.archived)}
                >
                  <ArchiveIcon /> {task.archived ? s.restore : s.archive}
                </DropdownMenu.Item>
                <DropdownMenu.Item
                  className={`${menuStyles.item} ${menuStyles.danger}`}
                  disabled={readOnly}
                  onSelect={() => setConfirmDelete(true)}
                >
                  <TrashIcon /> {s.delete}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
        )
      )}
    </motion.div>
      {confirmDelete && (
      <Dialog.Root open={confirmDelete} onOpenChange={setConfirmDelete}>
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content
            className={`${sheet.sheet} ${sheet.confirmSheet}`}
            aria-describedby={undefined}
          >
            <div className={sheet.grabber} aria-hidden />
            <div className={sheet.head}>
              <Dialog.Title>
                {s.delete}: {task.name}
              </Dialog.Title>
              <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
                <XIcon />
              </Dialog.Close>
            </div>
            <div className={sheet.body}>
              <p className={sheet.confirmBody}>{s.deleteConfirmBody}</p>
              {(task.project || task.dueLocalDate) && (
                <p className={sheet.confirmMeta}>
                  {[task.project, task.dueLocalDate].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
            <div className={sheet.foot}>
              <button
                type="button"
                className={sheet.btn}
                /* eslint-disable-next-line jsx-a11y/no-autofocus -- inline rename invoked by the user */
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
                  void deleteMany([task.id]);
                }}
              >
                {s.delete}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      )}
    </div>
  );
}

/**
 * Rows are memoized: a store commit creates a new object only for
 * the tasks it touched, so unchanged rows skip re-rendering (each
 * row carries a Radix menu + motion drag/layout machinery).
 * `onSelectToggle` identity is ignored — callers pass an inline
 * closure over a functional setState, which is semantics-stable.
 */
export const TaskRow = memo(TaskRowInner, (prev, next) =>
  prev.task === next.task &&
  prev.when === next.when &&
  prev.whenTone === next.whenTone &&
  prev.metaExtra === next.metaExtra &&
  prev.selectMode === next.selectMode &&
  prev.selected === next.selected &&
  Boolean(prev.onSelectToggle) === Boolean(next.onSelectToggle) &&
  prev.hidePlanToggle === next.hidePlanToggle &&
  prev.picker === next.picker &&
  prev.dragHandle === next.dragHandle &&
  prev.tabStop === next.tabStop &&
  Boolean(prev.onKeyboardMove) === Boolean(next.onKeyboardMove) &&
  prev.enterIndex === next.enterIndex,
);
