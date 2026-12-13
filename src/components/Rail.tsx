import { formatNumber, formatTaskCount, useLanguageStore, useStrings } from '../i18n/ui';
import { useTaskStore } from '../store/tasks';
import { localDateKey } from '../store/selectors';
import { overduePlannedToday, plannedOn } from '../domain/planning';
import { buildWeekReviewMarkdown } from '../domain/week-review';
import type { Task } from '../domain/types';
import { useUiStore } from '../store/ui';
import { showToast } from '../store/toast';
import styles from './Rail.module.css';
import { AnimatedNumber } from './motion-bits';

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
          // Complete ring snaps full with the celebration banner;
          // a trailing arc would contradict its final count.
          className={`${styles.ringArc} ${total > 0 && done === total ? styles.ringArcFull : ''}`}
        />
      </svg>
      <div className={styles.ringVal}>
        <div>
          <b key={done} className="tt-count-pop">
            <AnimatedNumber value={done} snap={total > 0 && done === total} format={(n) => formatNumber(language, n)} />/{formatNumber(language, total)}
          </b>
        </div>
      </div>
    </div>
  );
}


/**
 * Review (decision 3): tomorrow's preview and the week's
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
  const days: {
    key: string;
    label: string;
    count: number;
    isToday: boolean;
    tasks: Task[];
  }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = localDateKey(d);
    const done = tasks.filter(
      (t) => t.completedAt !== null && localDateKey(new Date(t.completedAt)) === key,
    );
    days.push({
      key,
      label: i === 0 ? s.today : (s.weekShort[d.getDay()] ?? ''),
      count: done.length,
      isToday: i === 0,
      tasks: done,
    });
  }
  const weekDone = days.reduce((sum, d) => sum + d.count, 0);
  const activeDays = days.filter((d) => d.count > 0).length;

  // Export = this brief as Markdown, for a weekly report elsewhere.
  // Copy where the clipboard exists; download where it does not
  // (e.g. the portable zip opened from file://).
  const copyWeekReview = async () => {
    const markdown = buildWeekReviewMarkdown({
      heading: s.reviewBrief,
      days,
      tomorrowLabel: s.tomorrowPreview,
      tomorrowKey: localDateKey(tomorrow),
      tomorrowTasks,
    });
    try {
      await navigator.clipboard.writeText(markdown);
      showToast(s.weekReviewCopied);
    } catch {
      const url = URL.createObjectURL(
        new Blob([markdown], { type: 'text/markdown' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = `task-tracer-week-${localDateKey(now)}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(s.weekReviewDownloaded);
    }
  };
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
          <div className={styles.label}>
            {s.weekRhythm} · {s.weekActiveDays.replace('{days}', formatNumber(language, activeDays))}
          </div>
          {weekDone > 0 && (
            <button
              type="button"
              className={styles.copyWeek}
              onClick={() => void copyWeekReview()}
            >
              {s.copyWeekReview}
            </button>
          )}
        </section>
      </div>
    </details>
  );
}

export function Rail() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const now = new Date();
  const todayKey = localDateKey(now);

  const planned = tasks.filter((t) => !t.archived && t.focusDate === todayKey);
  const doneToday = planned.filter((t) => t.completed).length;
  // The rail is brief only: next-up lives in Today's main column,
  // and overdue desk tasks are already rows there — the brief
  // carries their count, not a second list.
  const overdue = overduePlannedToday(tasks, todayKey, now.getTime());

  return (
    <aside className={styles.rail} aria-label={s.todayBrief}>
      {planned.length > 0 && (
      <div className={styles.block}>
        <div className={styles.label}>{s.todayBrief}</div>
        <div className={styles.briefFlex}>
          <CompletionRing done={doneToday} total={planned.length} />
          {overdue.length > 0 && (
            <div className={styles.briefStats}>
              {s.todayOverdueLabel}{' '}
              <span className={styles.over}>
                {formatTaskCount(language, overdue.length)}
              </span>
            </div>
          )}
        </div>
      </div>
      )}

      <div className={styles.block}>
        <ReviewBrief />
      </div>
    </aside>
  );
}
