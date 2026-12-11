import { formatNumber, formatShortDate, formatTaskCount, useLanguageStore, useStrings } from '../i18n/ui';
import { useTaskStore } from '../store/tasks';
import { isActive, localDateKey } from '../store/selectors';
import { nextDeadlineToday, overduePlannedToday, plannedOn } from '../domain/planning';
import { useUiStore } from '../store/ui';
import styles from './Rail.module.css';

export function CompletionRing({ done, total, size = 76 }: { done: number; total: number; size?: number }) {
  const language = useLanguageStore((st) => st.language);
  const r = (size - 12) / 2;
  const c = 2 * Math.PI * r;
  const frac = total === 0 ? 0 : done / total;
  const s = useStrings();
  return (
    <div
      className={styles.ring}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${s.ringCaption} ${formatNumber(language, done)}/${formatNumber(language, total)}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#57b98f" />
            <stop offset="1" stopColor="#1f5c4d" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--fill2)" strokeWidth="6" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#ringGrad)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <div className={styles.ringVal}>
        <div>
          <b>
            {formatNumber(language, done)}/{formatNumber(language, total)}
          </b>
        </div>
      </div>
    </div>
  );
}


/**
 * Review brief (decision 3): tomorrow's preview and the week's
 * completion stats live here, collapsed by default — off Today's
 * main flow, still one tap away. Rendered in the rail on wide
 * screens and as a collapsed disclosure under the desk on narrow
 * ones (where the rail is hidden), so it stays reachable.
 */
export function ReviewBrief() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const openEditor = useUiStore((st) => st.openEditor);
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowTasks = plannedOn(tasks, localDateKey(tomorrow));

  // completions per day, last 7 days ending today
  const days: { key: string; label: string; count: number; isToday: boolean }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    days.push({
      key,
      label: i === 0 ? s.today : (s.weekShort[d.getDay()] ?? ''),
      count: tasks.filter(
        (t) => t.completedAt !== null && localDateKey(new Date(t.completedAt)) === key,
      ).length,
      isToday: i === 0,
    });
  }
  const weekDone = days.reduce((sum, d) => sum + d.count, 0);
  // Cap the scale so one busy day does not flatten the rest.
  const maxBar = Math.max(3, ...days.map((d) => d.count));

  return (
    <details className={styles.review}>
      <summary className={styles.reviewSummary}>{s.reviewBrief}</summary>
      <div className={styles.reviewBody}>
        <section aria-label={s.tomorrowPreview}>
          <div className={styles.label}>
            {s.tomorrowPreview} · {formatTaskCount(language, tomorrowTasks.length)}
          </div>
          {tomorrowTasks.length === 0 ? (
            <p className={styles.quiet}>{s.tomorrowEmpty}</p>
          ) : (
            <div className={styles.attn}>
              {tomorrowTasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={styles.reviewItem}
                  onClick={() => openEditor(t.id)}
                >
                  <span className={styles.attnTitle}>{t.name}</span>
                  {(t.dueLocalTime || t.project) && (
                    <span className={styles.attnSub}>
                      {[t.dueLocalTime, t.project].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </section>
        <section aria-label={s.weekCompleted}>
          <div className={styles.label}>
            {s.weekCompleted} · {formatTaskCount(language, weekDone)}
          </div>
          <div
            className={styles.week}
            role="img"
            aria-label={`${s.weekCompleted} ${formatTaskCount(language, weekDone)}`}
          >
            {days.map((d) => (
              <div
                key={d.key}
                className={`${styles.day} ${d.isToday ? styles.dayToday : ''}`}
                title={`${d.label} ${formatTaskCount(language, d.count)}`}
              >
                <div className={styles.bar} style={{ height: 6 + (d.count / maxBar) * 36 }} />
                <div className={styles.dayLabel}>{d.label}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </details>
  );
}

export function Rail() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const snooze = useTaskStore((st) => st.snooze);
  const setFocusTask = useUiStore((st) => st.setFocusTask);
  const status = useTaskStore((st) => st.status);
  const readOnly = status !== 'ready';
  const now = new Date();
  const todayKey = localDateKey(now);

  const planned = tasks.filter((t) => !t.archived && t.focusDate === todayKey);
  const doneToday = planned.filter((t) => t.completed).length;
  const activePlanned = planned.filter(isActive);
  // Decision 2: the rail speaks only about today's desk. Warehouse
  // deadlines/overdues never surface here.
  const overdue = overduePlannedToday(tasks, todayKey, now.getTime());
  const next = nextDeadlineToday(tasks, todayKey, now.getTime());

  return (
    <aside className={styles.rail} aria-label={s.todayBrief}>
      <div className={`${styles.block} ${styles.nextBlock}`}>
        <div className={styles.label}>{s.nextUp}</div>
        {next ? (
          <>
            <div className={styles.nextTime}>
              {next.dueLocalDate === todayKey
                ? (next.dueLocalTime ?? '')
                : `${next.dueLocalDate ? formatShortDate(language, next.dueLocalDate) : ''}${next.dueLocalTime ? ` · ${next.dueLocalTime}` : ''}`}
            </div>
            <div className={styles.nextTitle}>{next.name}</div>
            {next.project && <p className={styles.nextMeta}>{next.project}</p>}
            <div className={styles.nextActions}>
              <button
                type="button"
                className={styles.focusBtn}
                disabled={readOnly}
                onClick={() => setFocusTask(next.id)}
              >
                {s.startFocus}
              </button>
              <button
                type="button"
                className={styles.postponeBtn}
                disabled={readOnly}
                onClick={() => void snooze(next.id, 60)}
              >
                {s.postpone1h}
              </button>
            </div>
          </>
        ) : (
          <p className={styles.quiet}>{s.noNextDueToday}</p>
        )}
      </div>

      <div className={styles.block}>
        <div className={styles.label}>{s.todayBrief}</div>
        <div className={styles.briefFlex}>
          <CompletionRing done={doneToday} total={planned.length} />
          <div className={styles.briefStats}>
            {s.completed} <b>{formatTaskCount(language, doneToday)}</b>
            <br />
            {s.inProgress} <b>{formatTaskCount(language, activePlanned.length)}</b>
            <br />
            {s.todayOverdueLabel}{' '}
            <span className={overdue.length > 0 ? styles.over : undefined}>
              {formatTaskCount(language, overdue.length)}
            </span>
          </div>
        </div>
      </div>

      {overdue.length > 0 && (
        <div className={styles.block}>
          <div className={styles.label}>{s.todayOverdueLabel}</div>
          <div className={styles.attn}>
            {overdue.slice(0, 4).map((t) => (
              <div key={t.id}>
                <div className={styles.attnTitle}>{t.name}</div>
                <div className={styles.attnSub}>
                  <span className={styles.over}>
                    {t.dueLocalDate === todayKey
                      ? `${s.todayWord} ${t.dueLocalTime ?? ''}`.trim()
                      : `${t.dueLocalDate ? formatShortDate(language, t.dueLocalDate) : ''} ${t.dueLocalTime ?? ''}`.trim()}
                  </span>
                  {t.project ? ` · ${t.project}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={styles.block}>
        <ReviewBrief />
      </div>
    </aside>
  );
}
