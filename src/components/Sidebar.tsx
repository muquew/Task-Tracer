import type { CSSProperties } from 'react';
import { useStrings } from '../i18n/ui';
import { useThemeStore } from '../store/theme';
import {
  isActive,
  isOverdue,
  localDateKey,
  projectColor,
  summarizeProjects,
  useTaskStore,
} from '../store/tasks';
import {
  CalendarIcon,
  CheckIcon,
  ClockIcon,
  FlagIcon,
  InboxIcon,
  MoonIcon,
  SlidersIcon,
  SunIcon,
} from './icons';
import styles from './Sidebar.module.css';

export type AppView = 'today' | 'library';

interface Props {
  view: AppView;
  onNavigate: (view: AppView) => void;
}

export function Sidebar({ view, onNavigate }: Props) {
  const s = useStrings();
  const tasks = useTaskStore((st) => st.tasks);
  const savedViews = useTaskStore((st) => st.savedViews);
  const lastBackupAt = useTaskStore((st) => st.lastBackupAt);
  const resolvedTheme = useThemeStore((st) => st.resolved);
  const toggleTheme = useThemeStore((st) => st.toggle);

  const now = new Date();
  const todayKey = localDateKey(now);
  const todayCount = tasks.filter((t) => isActive(t) && t.focusDate === todayKey).length;
  const libraryCount = tasks.filter(isActive).length;
  const overdueCount = tasks.filter((t) => isOverdue(t, now)).length;
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + (7 - ((now.getDay() + 6) % 7)) - 1);
  const weekKey = localDateKey(weekEnd);
  const weekCount = tasks.filter(
    (t) => isActive(t) && t.dueLocalDate !== null && t.dueLocalDate >= todayKey && t.dueLocalDate <= weekKey,
  ).length;
  const noDeadlineCount = tasks.filter((t) => isActive(t) && t.dueAt === null).length;
  const projects = summarizeProjects(tasks);

  return (
    <aside className={styles.sidebar}>
      <div className={styles.logo}>
        <div className={styles.mark}>
          <CheckIcon />
        </div>
        <div>
          <span className={styles.logoName}>Task Tracer</span>
          <span className={styles.logoTag}>{s.appTagline}</span>
        </div>
      </div>

      <nav aria-label={s.today}>
        <button
          type="button"
          className={`${styles.navItem} ${view === 'today' ? styles.active : ''}`}
          aria-current={view === 'today' ? 'page' : undefined}
          onClick={() => onNavigate('today')}
        >
          <SunIcon />
          {s.today}
          <span className={styles.count}>{todayCount}</span>
        </button>
        <button
          type="button"
          className={`${styles.navItem} ${view === 'library' ? styles.active : ''}`}
          aria-current={view === 'library' ? 'page' : undefined}
          onClick={() => onNavigate('library')}
        >
          <InboxIcon />
          {s.library}
          <span className={styles.count}>{libraryCount}</span>
        </button>
      </nav>

      {projects.length > 0 && (
        <>
          <div className={styles.sideLabel}>
            {s.projects}
            <span className={styles.plus} aria-hidden>
              +
            </span>
          </div>
          {projects.map((p) => (
            <button key={p.name} type="button" className={styles.proj}>
              <span
                className={styles.dot}
                style={{ '--c': projectColor(p.name) } as CSSProperties}
              />
              {p.name}
              <span className={styles.count}>{p.activeCount}</span>
            </button>
          ))}
        </>
      )}

      <div className={styles.sideLabel}>{s.savedViews}</div>
      <button type="button" className={styles.saved}>
        <ClockIcon />
        {s.overdue}
        <span className={`${styles.count} ${overdueCount > 0 ? styles.countHot : ''}`}>
          {overdueCount}
        </span>
      </button>
      <button type="button" className={styles.saved}>
        <CalendarIcon />
        {s.dueThisWeek}
        <span className={styles.count}>{weekCount}</span>
      </button>
      <button type="button" className={styles.saved}>
        <FlagIcon />
        {s.noDeadline}
        <span className={styles.count}>{noDeadlineCount}</span>
      </button>
      {savedViews.map((v) => (
        <button key={v.id} type="button" className={styles.saved}>
          <FlagIcon />
          {v.name}
        </button>
      ))}

      <div className={styles.sideFoot}>
        <button type="button" className={styles.footItem}>
          <SlidersIcon />
          {s.settingsData}
        </button>
        <button type="button" className={styles.footItem} onClick={toggleTheme}>
          <MoonIcon />
          {resolvedTheme === 'dark' ? s.lightMode : s.darkMode}
        </button>
        <div className={styles.backup}>
          <span
            className={`${styles.backupDot} ${lastBackupAt === null ? styles.backupDotStale : ''}`}
          />
          {lastBackupAt === null ? s.notBackedUp : s.backedUp}
        </div>
      </div>
    </aside>
  );
}
