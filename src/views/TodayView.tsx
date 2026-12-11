import { useStrings, useLanguageStore } from '../i18n/ui';
import { isOverdue, localDateKey, useTaskStore } from '../store/tasks';
import type { Task } from '../data/types';
import { TaskRow } from '../components/TaskRow';
import { Rail, CompletionRing } from '../components/Rail';
import { PlusIcon } from '../components/icons';
import styles from './TodayView.module.css';

function bucket(t: Task): 'morning' | 'afternoon' | 'evening' {
  const time = t.dueLocalTime;
  if (!time) return 'morning';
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

export function TodayView() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const status = useTaskStore((st) => st.status);
  const toggleComplete = useTaskStore((st) => st.toggleComplete);
  const seedDevFixture = useTaskStore((st) => st.seedDevFixture);

  const now = new Date();
  const todayKey = localDateKey(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = localDateKey(tomorrow);

  const planned = tasks
    .filter((t) => !t.archived && t.focusDate === todayKey)
    .sort(byTimeThenOrder);
  const activePlanned = planned.filter((t) => !t.completed);
  const overduePlanned = activePlanned.filter((t) => isOverdue(t, now));
  const tomorrowTasks = tasks
    .filter((t) => !t.archived && !t.completed && t.focusDate === tomorrowKey)
    .sort(byTimeThenOrder);

  const sections = [
    { key: 'morning', label: s.morning, items: planned.filter((t) => bucket(t) === 'morning') },
    { key: 'afternoon', label: s.afternoon, items: planned.filter((t) => bucket(t) === 'afternoon') },
    { key: 'evening', label: s.evening, items: planned.filter((t) => bucket(t) === 'evening') },
  ].filter((sec) => sec.items.length > 0);

  const dateTitle =
    language === 'zh-CN' ? (
      <>
        {now.getMonth() + 1} 月 <span className={styles.dnum}>{now.getDate()}</span> 日，
        {s.weekday[now.getDay()]}
      </>
    ) : (
      <>
        {now.toLocaleDateString('en-US', { month: 'long' })}{' '}
        <span className={styles.dnum}>{now.getDate()}</span>, {s.weekday[now.getDay()]}
      </>
    );

  const rowWhen = (t: Task) => {
    if (t.dueLocalDate === todayKey) return t.dueLocalTime ?? undefined;
    if (t.dueLocalDate) return t.dueLocalDate.slice(5).replace('-', '/');
    return undefined;
  };

  return (
    <div className={styles.grid}>
      <main className={styles.scroll}>
        <div className={styles.eyebrow}>
          {s.today} · Today
        </div>
        <h1 className={styles.title}>{dateTitle}</h1>
        <p className={styles.brief}>
          {language === 'zh-CN' ? (
            <>
              今天 <b>{activePlanned.length} 件事</b>
              {overduePlanned.length > 0 && (
                <>
                  ，<span className={styles.briefOver}>{overduePlanned.length} 件已逾期</span>
                </>
              )}
              。
            </>
          ) : (
            <>
              <b>{activePlanned.length} things</b> today
              {overduePlanned.length > 0 && (
                <>
                  , <span className={styles.briefOver}>{overduePlanned.length} overdue</span>
                </>
              )}
              .
            </>
          )}
        </p>

        <form
          className={styles.capture}
          onSubmit={(e) => e.preventDefault()}
          role="search"
          aria-label={s.quickCapture}
        >
          <span className={styles.capturePlus}>
            <PlusIcon />
          </span>
          <input placeholder={s.capturePlaceholder} aria-label={s.quickCapture} />
          <span className={styles.captureHint}>
            {s.quickCapture} <kbd>⌘K</kbd>
          </span>
        </form>

        <div className={styles.mBrief}>
          <CompletionRing
            done={planned.filter((t) => t.completed).length}
            total={planned.length}
            size={54}
          />
          <div>
            <b>
              {s.completed} {planned.filter((t) => t.completed).length}
              {s.tasksUnit} · {s.inProgress} {activePlanned.length}
              {s.tasksUnit}
            </b>
          </div>
        </div>

        {status === 'loading' && <p className={styles.brief}>{s.loading}</p>}
        {status === 'unavailable' && <p className={styles.brief}>{s.storageUnavailable}</p>}

        {status === 'ready' && planned.length === 0 && (
          <div className={styles.empty}>
            <b>{s.emptyToday}</b>
            {s.emptyTodayHint}
            {import.meta.env.DEV && (
              <div>
                <button type="button" className={styles.seedButton} onClick={() => void seedDevFixture()}>
                  {s.seedDevData}
                </button>
              </div>
            )}
          </div>
        )}

        {sections.map((sec) => (
          <section key={sec.key} className={styles.section} aria-label={sec.label}>
            <div className={styles.secHead}>
              <h2>{sec.label}</h2>
              <span>
                {sec.items.length} {s.tasksUnit}
              </span>
            </div>
            {sec.items.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                when={rowWhen(t)}
                whenTone={isOverdue(t, now) ? 'over' : 'normal'}
                onToggle={(id) => void toggleComplete(id)}
              />
            ))}
          </section>
        ))}

        {tomorrowTasks.length > 0 && (
          <section className={styles.section} aria-label={s.tomorrowPreview}>
            <div className={styles.secHead}>
              <h2>{s.tomorrowPreview}</h2>
              <span>
                {tomorrowTasks.length} {s.tasksUnit}
              </span>
            </div>
            {tomorrowTasks.map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                when={t.dueLocalTime ?? undefined}
                onToggle={(id) => void toggleComplete(id)}
              />
            ))}
          </section>
        )}
      </main>
      <Rail />
    </div>
  );
}
