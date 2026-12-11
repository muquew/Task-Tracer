import { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useTaskStore } from '../store/tasks';
import { isActive, localDateKey } from '../store/selectors';
import { isTodayFull } from '../domain/planning';
import { useUiStore } from '../store/ui';
import { formatNumber, formatShortDate, formatTaskCount, useLanguageStore, useStrings } from '../i18n/ui';
import type { Task } from '../domain/types';
import { TaskRow } from './TaskRow';
import { AddToTodayIcon } from './icons';
import sheet from './Sheet.module.css';
import styles from './ChooseTasks.module.css';

const PAGE = 8;

function byDue(a: Task, b: Task): number {
  const da = a.dueAt ?? '9999';
  const db = b.dueAt ?? '9999';
  return da.localeCompare(db) || a.order - b.order;
}

/**
 * Planning sheet: previously-planned carryover first, then candidates.
 * Toggling a row plans/unplans it in place (undo via toast).
 */
export function ChooseTasks() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const open = useUiStore((st) => st.chooseOpen);
  const setOpen = useUiStore((st) => st.setChooseOpen);
  const tasks = useTaskStore((st) => st.tasks);
  const [shown, setShown] = useState(PAGE);
  const [shownCarryover, setShownCarryover] = useState(PAGE);

  useEffect(() => {
    if (open) {
      setShown(PAGE);
      setShownCarryover(PAGE);
    }
  }, [open]);

  // Closed overlay: skip the filter/sort work on every task change.
  const todayKey = localDateKey(new Date());
  const carryover = open
    ? tasks
        .filter((t) => isActive(t) && t.focusDate !== null && t.focusDate < todayKey)
        .sort(byDue)
    : [];
  const candidates = open
    ? tasks
        .filter((t) => isActive(t) && t.focusDate !== todayKey && !(t.focusDate && t.focusDate < todayKey))
        .sort(byDue)
    : [];
  const plannedCount = open
    ? tasks.filter((t) => isActive(t) && t.focusDate === todayKey).length
    : 0;

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className={sheet.overlay} />
        <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
          <div className={sheet.grabber} aria-hidden />
          <div className={`${sheet.head} ${styles.head}`}>
            <span className={styles.headIcon} aria-hidden>
              <AddToTodayIcon size={20} />
            </span>
            <Dialog.Title asChild>
              <h2>{s.chooseTasks}</h2>
            </Dialog.Title>
            <span className={styles.count}>
              {s.choosePlanned.replace('{count}', formatTaskCount(language, plannedCount))}
              {isTodayFull(tasks, todayKey) && (
                <span className={styles.fullHint}> · {s.todayFullHint}</span>
              )}
            </span>
          </div>
          <div className={sheet.body}>
            {carryover.length > 0 && (
              <section aria-label={s.previouslyPlanned} data-task-list>
                <div className={styles.secHead}>
                  {s.previouslyPlanned}
                  <span>
                    {formatTaskCount(language, carryover.length)}
                  </span>
                </div>
                {carryover.slice(0, shownCarryover).map((t, index) => (
                  <TaskRow
                    key={t.id}
                    tabStop={index === 0}
                    task={t}
                    when={t.dueLocalDate ? formatShortDate(language, t.dueLocalDate) : undefined}
                    whenTone={t.dueAt && Date.parse(t.dueAt) < Date.now() ? 'over' : 'normal'}
                    picker
                  />
                ))}
                {carryover.length > shownCarryover && (
                  <button
                    type="button"
                    className={styles.more}
                    onClick={() => setShownCarryover((n) => n + PAGE)}
                  >
                    {s.showMore} · {formatNumber(language, carryover.length - shownCarryover)}
                  </button>
                )}
              </section>
            )}
            {candidates.length > 0 && (
            <section aria-label={s.candidates} data-task-list>
              <div className={styles.secHead}>
                {s.candidates}
                <span>
                  {formatTaskCount(language, candidates.length)}
                </span>
              </div>
              {candidates.slice(0, shown).map((t, index) => (
                <TaskRow
                  key={t.id}
                  tabStop={index === 0}
                  task={t}
                  when={
                    t.dueLocalDate === todayKey
                      ? (t.dueLocalTime ?? undefined)
                      : t.dueLocalDate
                        ? formatShortDate(language, t.dueLocalDate)
                        : undefined
                  }
                  whenTone={t.dueAt && Date.parse(t.dueAt) < Date.now() ? 'over' : 'normal'}
                  picker
                />
              ))}
              {candidates.length > shown && (
                <button
                  type="button"
                  className={styles.more}
                  onClick={() => setShown((n) => n + PAGE)}
                >
                  {s.showMore} · {formatNumber(language, candidates.length - shown)}
                </button>
              )}
            </section>
            )}
            {candidates.length === 0 && carryover.length === 0 && (
              <p className={styles.empty}>{s.chooseEmpty}</p>
            )}
          </div>
          <div className={sheet.foot}>
            <button
              type="button"
              className={`${sheet.btn} ${sheet.btnPrimary}`}
              onClick={() => setOpen(false)}
            >
              {s.focusDone}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
