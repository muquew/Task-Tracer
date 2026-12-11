import { useState } from 'react';
import { LayoutGroup } from 'motion/react';
import {
  formatNumber,
  formatShortDate,
  formatTaskCount,
  formatThingsToday,
  useLanguageStore,
  useStrings,
} from '../i18n/ui';
import { useTaskStore } from '../store/tasks';
import { isActive, isOverdue, localDateKey } from '../store/selectors';
import { useUiStore } from '../store/ui';
import type { Task } from '../domain/types';
import { TaskRow } from '../components/TaskRow';
import { CaptureBar } from '../components/CaptureBar';
import { Rail, CompletionRing } from '../components/Rail';
import { CheckIcon, SunIcon } from '../components/icons';
import styles from './TodayView.module.css';

function bucket(t: Task, todayKey: string): 'morning' | 'afternoon' | 'evening' | 'anytime' {
  // Planned for today is not the same as scheduled this morning:
  // only tasks actually due today at a time get a day-part section.
  const time = t.dueLocalDate === todayKey ? t.dueLocalTime : null;
  if (!time) return 'anytime';
  const hour = Number(time.slice(0, 2));
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

function byTimeThenOrder(a: Task, b: Task): number {
  const ta = a.dueLocalTime ?? '99:99';
  const tb = b.dueLocalTime ?? '99:99';
  return ta.localeCompare(tb) || a.order - b.order;
}

/** Render budget, same as Library: a 300-task day paints 100 rows. */
const PAGE = 100;

export function TodayView() {
  const [shown, setShown] = useState(PAGE);
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const status = useTaskStore((st) => st.status);
  const returnedNoteCount = useTaskStore((st) => st.returnedNoteCount);
  const dismissReturnedNote = useTaskStore((st) => st.dismissReturnedNote);
  const seedDevFixture = useTaskStore((st) => st.seedDevFixture);
  const addExampleTasks = useTaskStore((st) => st.addExampleTasks);
  const setChooseOpen = useUiStore((st) => st.setChooseOpen);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const requestCapture = useUiStore((st) => st.requestCapture);

  const now = new Date();
  const todayKey = localDateKey(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = localDateKey(tomorrow);

  const planned = tasks
    .filter((t) => !t.archived && t.focusDate === todayKey)
    .sort(byTimeThenOrder);
  const activePlanned = planned.filter(isActive);
  const overduePlanned = activePlanned.filter((t) => isOverdue(t, now));
  const carryoverCount = tasks.filter(
    (t) => isActive(t) && t.focusDate !== null && t.focusDate < todayKey,
  ).length;
  const tomorrowTasks = tasks
    .filter((t) => isActive(t) && t.focusDate === tomorrowKey)
    .sort(byTimeThenOrder);
  const allDone = planned.length > 0 && activePlanned.length === 0;
  const nextUp = tasks
    .filter((t) => isActive(t) && t.dueAt !== null && new Date(t.dueAt).getTime() >= now.getTime())
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))[0];

  const sections = [
    { key: 'morning', label: s.morning, items: planned.filter((t) => bucket(t, todayKey) === 'morning') },
    { key: 'afternoon', label: s.afternoon, items: planned.filter((t) => bucket(t, todayKey) === 'afternoon') },
    { key: 'evening', label: s.evening, items: planned.filter((t) => bucket(t, todayKey) === 'evening') },
    { key: 'anytime', label: s.anytime, items: planned.filter((t) => bucket(t, todayKey) === 'anytime') },
  ].filter((sec) => sec.items.length > 0);

  // Slice across sections (and the tomorrow preview) so the first
  // paint mounts at most PAGE rows however full the day is.
  let budget = shown;
  const visibleSections = sections.map((sec) => {
    const items = sec.items.slice(0, Math.max(0, budget));
    budget -= items.length;
    return { ...sec, visible: items };
  }).filter((sec) => sec.visible.length > 0);
  const visibleTomorrow = tomorrowTasks.slice(0, Math.max(0, budget));
  const totalRows = planned.length + tomorrowTasks.length;
  const visibleRows = Math.min(shown, totalRows);

  // Locale field order/punctuation from Intl (en "Friday, December
  // 11", zh "12月11日星期五"); the day number keeps its big style.
  const dateTitle = (
    <>
      {new Intl.DateTimeFormat(language, {
        month: 'long',
        day: 'numeric',
        weekday: 'long',
      })
        .formatToParts(now)
        .map((part, i) =>
          part.type === 'day' ? (
            <span key={i} className={styles.dnum}>
              {part.value}
            </span>
          ) : (
            <span key={i}>{part.value}</span>
          ),
        )}
    </>
  );

  const rowWhen = (t: Task) => {
    if (t.dueLocalDate === todayKey) return t.dueLocalTime ?? undefined;
    if (t.dueLocalDate) return formatShortDate(language, t.dueLocalDate);
    return undefined;
  };

  return (
    <div className={styles.grid}>
      <main className={styles.scroll} id="mainContent" tabIndex={-1}>
        <div className={styles.eyebrow}>{s.today}</div>
        <h1 className={styles.title}>{dateTitle}</h1>
        {planned.length > 0 && (
          <p className={styles.brief}>
            {s.todayPrefix && <>{s.todayPrefix} </>}
            <b>{formatThingsToday(language, activePlanned.length)}</b>
            {overduePlanned.length > 0 && (
              <>
                {language === 'zh-CN' ? '，' : ', '}
                <span className={styles.briefOver}>
                  {s.todayOverdue.replace(
                    '{count}',
                    formatTaskCount(language, overduePlanned.length),
                  )}
                </span>
              </>
            )}
            {language === 'zh-CN' ? '。' : '.'}
          </p>
        )}

        {returnedNoteCount > 0 && (
          <p className={styles.returnedNote} role="note">
            <span>
              {s.returnedToLibraryNote.replace(
                '{count}',
                formatTaskCount(language, returnedNoteCount),
              )}
            </span>
            <button type="button" onClick={dismissReturnedNote}>
              {s.returnedNoteDismiss}
            </button>
          </p>
        )}

        <div className={styles.captureWrap}>
          <CaptureBar focusToday />
        </div>

        <div className={styles.planBar}>
          <button
            type="button"
            className={styles.chooseBtn}
            disabled={status !== 'ready'}
            onClick={() => setChooseOpen(true)}
          >
            {s.chooseTasks}
            {carryoverCount > 0 && <span className={styles.carryBadge}>{formatNumber(language, carryoverCount)}</span>}
          </button>
          {carryoverCount > 0 && (
            <span className={styles.carryHint}>
              {s.previouslyPlanned} {formatTaskCount(language, carryoverCount)}
            </span>
          )}
        </div>

        {planned.length > 0 && (
          <div className={styles.mBrief}>
            <CompletionRing
              done={planned.filter((t) => t.completed).length}
              total={planned.length}
              size={54}
            />
            <div className={styles.mBriefText}>
              <b>
                {s.completed}{' '}
                {formatTaskCount(language, planned.filter((t) => t.completed).length)} ·{' '}
                {s.inProgress} {formatTaskCount(language, activePlanned.length)}
              </b>
              {nextUp && (
                <span className={styles.mNext}>
                  {s.nextUp}
                  {nextUp.dueLocalTime ? ` ${nextUp.dueLocalTime}` : ''} · {nextUp.name}
                </span>
              )}
            </div>
            {nextUp && (
              <button
                type="button"
                className={styles.mFocusBtn}
                aria-label={`${s.startFocus}: ${nextUp.name}`}
                disabled={status !== 'ready'}
                onClick={() => setFocusTask(nextUp.id)}
              >
                {s.startFocus}
              </button>
            )}
          </div>
        )}

        {status === 'loading' && <p className={styles.brief}>{s.loading}</p>}
        {status === 'unavailable' && <p className={styles.brief}>{s.storageUnavailable}</p>}

        {status === 'ready' && planned.length === 0 && (
          <div className={styles.empty}>
            <div className={styles.emptyMark}>
              <SunIcon />
            </div>
            <b>{s.emptyToday}</b>
            {s.emptyTodayHint}
            <div className={styles.exampleChips}>
              {s.captureExamples.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => requestCapture({ value: example })}
                >
                  {example}
                </button>
              ))}
            </div>
            {tasks.length === 0 && (
              <div>
                <button
                  type="button"
                  className={styles.seedButton}
                  onClick={() => void addExampleTasks()}
                >
                  {s.addExampleTasks}
                </button>
              </div>
            )}
            {import.meta.env.DEV && tasks.length === 0 && (
              <div>
                <button type="button" className={styles.seedButton} onClick={() => void seedDevFixture()}>
                  {s.seedDevData}
                </button>
              </div>
            )}
          </div>
        )}

        {allDone && (
          <div className={styles.allDone}>
            <span className={styles.allDoneMark}>
              <CheckIcon />
            </span>
            {s.allDoneToday}
          </div>
        )}

        <LayoutGroup>
          {visibleSections.map((sec) => (
            <section key={sec.key} className={styles.section} aria-label={sec.label}>
              <div className={styles.secHead}>
                <h2>{sec.label}</h2>
                <span>
                  {formatTaskCount(language, sec.items.length)}
                </span>
              </div>
              {sec.visible.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  when={rowWhen(t)}
                  whenTone={isOverdue(t, now) ? 'over' : 'normal'}
                  hidePlanToggle
                />
              ))}
            </section>
          ))}
        </LayoutGroup>

        {visibleTomorrow.length > 0 && (
          <section className={styles.section} aria-label={s.tomorrowPreview}>
            <div className={styles.secHead}>
              <h2>{s.tomorrowPreview}</h2>
              <span>
                {formatTaskCount(language, tomorrowTasks.length)}
              </span>
            </div>
            {visibleTomorrow.map((t) => (
              <TaskRow key={t.id} task={t} when={t.dueLocalTime ?? undefined} />
            ))}
          </section>
        )}
        {totalRows > shown && (
          <button
            type="button"
            className={styles.loadMore}
            onClick={() => setShown((n) => n + PAGE)}
          >
            {s.loadMore} · {formatNumber(language, visibleRows)}/{formatNumber(language, totalRows)}
          </button>
        )}
      </main>
      <Rail />
    </div>
  );
}
