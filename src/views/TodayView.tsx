import { useEffect, useRef, useState, type CSSProperties } from 'react';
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
import { Rail, ReviewBrief } from '../components/Rail';
import { isCarryover, nextDeadlineToday } from '../domain/planning';
import { CheckIcon, FocusIcon, TodayIcon } from '../components/icons';
import { AnimatedNumber, Sparkles, useCountPopKey } from '../components/motion-bits';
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

/**
 * Section count: value updates at capture commit, pop animation
 * waits for the flight card to land in this section.
 */
function SectionCount({ count }: { count: number }) {
  const language = useLanguageStore((st) => st.language);
  const popKey = useCountPopKey(count);
  return (
    <span key={popKey} className="tt-count-pop">
      {formatTaskCount(language, count)}
    </span>
  );
}

export function TodayView() {
  const [shown, setShown] = useState(PAGE);
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const status = useTaskStore((st) => st.status);
  const returnedNoteCount = useTaskStore((st) => st.returnedNoteCount);
  const dismissReturnedNote = useTaskStore((st) => st.dismissReturnedNote);
  const addExampleTasks = useTaskStore((st) => st.addExampleTasks);
  const setChooseOpen = useUiStore((st) => st.setChooseOpen);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const snooze = useTaskStore((st) => st.snooze);
  const requestCapture = useUiStore((st) => st.requestCapture);
  const openEditor = useUiStore((st) => st.openEditor);
  const toggleComplete = useTaskStore((st) => st.toggleComplete);

  const now = new Date();
  const todayKey = localDateKey(now);
  const planned = tasks
    .filter((t) => !t.archived && t.focusDate === todayKey)
    .sort(byTimeThenOrder);
  const activePlanned = planned.filter(isActive);
  const overduePlanned = activePlanned.filter((t) => isOverdue(t, now));
  const carryoverCount = tasks.filter((t) => isCarryover(t, todayKey)).length;
  const allDone = planned.length > 0 && activePlanned.length === 0;
  const doneCount = planned.length - activePlanned.length;
  // All-done payoff: celebrate the transition into all-done during
  // this session only — arriving at an already-finished day is calm.
  const [celebrating, setCelebrating] = useState(false);
  const wasAllDone = useRef<boolean | null>(null);
  useEffect(() => {
    if (wasAllDone.current === false && allDone) {
      setCelebrating(true);
      const timer = window.setTimeout(() => setCelebrating(false), 3200);
      wasAllDone.current = allDone;
      return () => window.clearTimeout(timer);
    }
    wasAllDone.current = allDone;
  }, [allDone]);
  // Decision 2: next-deadline speaks only about today's desk.
  const nextUp = nextDeadlineToday(tasks, todayKey, now.getTime());

  // Next-up is shown once, in its card — not again as a list row.
  const listed = nextUp ? planned.filter((t) => t.id !== nextUp.id) : planned;
  // Section counts include the next-up task in its bucket (it is
  // shown as the card, not a row), so section counts sum to the
  // planned total the ring/summary use. Its bucket section stays
  // even when the card is its only member.
  const nextUpBucket = nextUp ? bucket(nextUp, todayKey) : null;
  const sections = (
    [
      { key: 'morning', label: s.morning },
      { key: 'afternoon', label: s.afternoon },
      { key: 'evening', label: s.evening },
      { key: 'anytime', label: s.anytime },
    ] as const
  )
    .map((sec) => {
      const items = listed.filter((t) => bucket(t, todayKey) === sec.key);
      return {
        ...sec,
        items,
        count: items.length + (nextUpBucket === sec.key ? 1 : 0),
      };
    })
    .filter((sec) => sec.count > 0);

  // Slice across sections so the first paint mounts at most PAGE
  // rows however full the day is.
  let budget = shown;
  const visibleSections = sections.map((sec) => {
    const items = sec.items.slice(0, Math.max(0, budget));
    budget -= items.length;
    return { ...sec, visible: items };
  }).filter((sec) => sec.visible.length > 0 || nextUpBucket === sec.key);
  // Load-more counts the next-up card as shown, like section counts.
  const totalRows = planned.length;
  const visibleRows = Math.min(shown, listed.length) + (nextUp ? 1 : 0);
  const firstVisibleId = visibleSections.find((sec) => sec.visible.length > 0)
    ?.visible[0]?.id;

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

  const loadMore = listed.length > shown && (
    <button
      type="button"
      className={styles.loadMore}
      onClick={() => setShown((n) => n + PAGE)}
    >
      {s.loadMore} · {formatNumber(language, visibleRows)}/{formatNumber(language, totalRows)}
    </button>
  );
  // One tab stop for the whole desk list, not one per section:
  // arrows/J/K walk across section boundaries.
  let staggerIndex = 0;
  const sectionsNode = (
    <LayoutGroup>
      <div data-task-list>
        {visibleSections.map((sec) => (
          <section key={sec.key} className={styles.section} aria-label={sec.label}>
            <div className={styles.secHead}>
              <h2>{sec.label}</h2>
              <SectionCount count={sec.count} />
            </div>
            {sec.visible.map((t) => (
              <TaskRow
                key={t.id}
                enterIndex={staggerIndex++}
                tabStop={t.id === firstVisibleId}
                task={t}
                when={rowWhen(t)}
                whenTone={isOverdue(t, now) ? 'over' : 'normal'}
                hidePlanToggle
              />
            ))}
          </section>
        ))}
      </div>
    </LayoutGroup>
  );

  return (
    <div className={styles.grid}>
      <main className={styles.scroll} id="mainContent" tabIndex={-1}>
        <h1 className={`${styles.title} tt-rise`}>{dateTitle}</h1>
        {planned.length > 0 && (
          <p className={`${styles.brief} tt-rise`} style={{ '--rise-delay': '60ms' } as CSSProperties}>
            {allDone ? (
              <b>{s.allDoneToday}</b>
            ) : (
              <>
            {s.todayPrefix && <>{s.todayPrefix} </>}
            <b><AnimatedNumber value={activePlanned.length} format={(n) => formatThingsToday(language, n)} /></b>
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
              </>
            )}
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

        {planned.length > 0 && (
          <div
            className={styles.dayProgress}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={planned.length}
            aria-valuenow={doneCount}
            aria-label={s.ringCaption}
          >
            <span className={styles.dayTrack}>
              {/* All-done: bar, label, ring and celebration banner
                  must agree in every frame — snap all of them to
                  final instead of tweening behind the banner. */}
              <i
                className={allDone ? styles.dayTrackFull : undefined}
                style={{ width: `${(doneCount / planned.length) * 100}%` }}
              />
            </span>
            <span>
              <AnimatedNumber value={doneCount} snap={allDone} format={(n) => formatNumber(language, n)} />
              /{formatNumber(language, planned.length)}
            </span>
          </div>
        )}

        {celebrating && (
          <div className={styles.celebration} role="status">
            <span className={styles.celebrationMark}>
              <Sparkles count={16} spread={64} />
              <CheckIcon />
            </span>
            <b>
              {s.completed} · {formatNumber(language, doneCount)}/{formatNumber(language, planned.length)}
            </b>
          </div>
        )}

        <div className={`${styles.captureWrap} tt-rise`} style={{ '--rise-delay': '120ms' } as CSSProperties} data-tour="capture">
          <CaptureBar focusToday />
        </div>

        <div className={`${styles.planBar} tt-rise`} style={{ '--rise-delay': '180ms' } as CSSProperties}>
          <button
            type="button"
            className={styles.chooseBtn}
            data-tour="choose"
            disabled={status !== 'ready'}
            aria-label={
              carryoverCount > 0
                ? `${s.chooseTasks} · ${s.previouslyPlanned} ${formatTaskCount(language, carryoverCount)}`
                : undefined
            }
            onClick={() => setChooseOpen(true)}
          >
            {s.chooseTasks}
            {carryoverCount > 0 && <span className={styles.carryBadge}>{formatNumber(language, carryoverCount)}</span>}
          </button>
        </div>

        {nextUp && (
          <section className={`${styles.nextUp} tt-rise`} style={{ '--rise-delay': '220ms' } as CSSProperties} aria-label={s.nextUp}>
            <button
              type="button"
              className={styles.nextCheck}
              role="checkbox"
              aria-checked={false}
              aria-label={`${s.markComplete}: ${nextUp.name}`}
              disabled={status !== 'ready'}
              onClick={() => void toggleComplete(nextUp.id)}
            >
              <CheckIcon />
            </button>
            <div className={styles.nextUpText}>
              <span className={styles.nextUpLabel}>
                {s.nextUp}
                {' · '}
                {nextUp.dueLocalDate === todayKey
                  ? (nextUp.dueLocalTime ?? '')
                  : `${nextUp.dueLocalDate ? formatShortDate(language, nextUp.dueLocalDate) : ''}${nextUp.dueLocalTime ? ` · ${nextUp.dueLocalTime}` : ''}`}
              </span>
              <button
                type="button"
                className={styles.nextUpTitle}
                onClick={() => openEditor(nextUp.id)}
              >
                {nextUp.name}
              </button>
              {nextUp.project && <span className={styles.nextUpMeta}>{nextUp.project}</span>}
            </div>
            <button
              type="button"
              className={styles.nextFocusBtn}
              data-tour="focus"
              aria-label={`${s.startFocus}: ${nextUp.name}`}
              disabled={status !== 'ready'}
              onClick={() => setFocusTask(nextUp.id)}
            >
              <FocusIcon size={16} /> {s.startFocus}
            </button>
            <button
              type="button"
              className={styles.nextPostponeBtn}
              disabled={status !== 'ready'}
              onClick={() => void snooze(nextUp.id, 60)}
            >
              {s.postpone1h}
            </button>
          </section>
        )}

        {status === 'loading' && <p className={styles.brief}>{s.loading}</p>}

        {status === 'ready' && planned.length === 0 && (
          <div className={`${styles.empty} tt-rise`} style={{ '--rise-delay': '200ms' } as CSSProperties}>
            <div className={styles.emptyMark}>
              <TodayIcon size={24} />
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
          </div>
        )}

        {allDone ? (
          <details className={styles.completedFold}>
            <summary>
              {s.completed} · {formatTaskCount(language, planned.length)}
            </summary>
            {sectionsNode}
            {/* Load-more belongs inside the fold it expands. */}
            {loadMore}
          </details>
        ) : (
          sectionsNode
        )}

        {/* Decision 3: tomorrow + week stats live in the collapsed
            review brief (rail on wide screens; here, collapsed,
            only where the rail is hidden). */}
        <div className={styles.reviewBriefMobile}>
          <ReviewBrief />
        </div>
        {!allDone && loadMore}
      </main>
      <Rail />
    </div>
  );
}
