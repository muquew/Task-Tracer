import type { CSSProperties } from 'react';
import { useStrings } from '../i18n/ui';
import { useThemeStore } from '../store/theme';
import { useUiStore } from '../store/ui';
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
  XIcon,
} from './icons';
import styles from './Sidebar.module.css';

export function Sidebar() {
  const s = useStrings();
  const tasks = useTaskStore((st) => st.tasks);
  const savedViews = useTaskStore((st) => st.savedViews);
  const deleteView = useTaskStore((st) => st.deleteView);
  const lastBackupAt = useTaskStore((st) => st.lastBackupAt);
  const resolvedTheme = useThemeStore((st) => st.resolved);
  const toggleTheme = useThemeStore((st) => st.toggle);
  const route = useUiStore((st) => st.route);
  const navigate = useUiStore((st) => st.navigate);
  const setLibrary = useUiStore((st) => st.setLibrary);
  const applySavedView = useUiStore((st) => st.applySavedView);
  const setPaletteOpen = useUiStore((st) => st.setPaletteOpen);

  const now = new Date();
  const todayKey = localDateKey(now);
  const todayCount = tasks.filter((t) => isActive(t) && t.focusDate === todayKey).length;
  const libraryCount = tasks.filter(isActive).length;
  const overdueCount = tasks.filter((t) => isOverdue(t, now)).length;
  const weekEnd = new Date(now);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const weekKey = localDateKey(weekEnd);
  const weekCount = tasks.filter(
    (t) => isActive(t) && t.dueLocalDate !== null && t.dueLocalDate >= todayKey && t.dueLocalDate <= weekKey,
  ).length;
  const noDeadlineCount = tasks.filter((t) => isActive(t) && t.dueAt === null).length;
  const projects = summarizeProjects(tasks);

  const preset = (patch: Parameters<typeof setLibrary>[0]) => {
    setLibrary({
      searchQuery: '',
      projectFilter: { kind: 'all' },
      dayFilter: null,
      mode: 'list',
      ...patch,
    });
    navigate({ kind: 'library' });
  };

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
          className={`${styles.navItem} ${route.kind === 'today' ? styles.active : ''}`}
          aria-current={route.kind === 'today' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'today' })}
        >
          <SunIcon />
          {s.today}
          <span className={styles.count}>{todayCount}</span>
        </button>
        <button
          type="button"
          className={`${styles.navItem} ${route.kind === 'library' ? styles.active : ''}`}
          aria-current={route.kind === 'library' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'library' })}
        >
          <InboxIcon />
          {s.library}
          <span className={styles.count}>{libraryCount}</span>
        </button>
      </nav>

      {projects.length > 0 && (
        <>
          <div className={styles.sideLabel}>{s.projects}</div>
          {projects.map((p) => (
            <button
              key={p.name}
              type="button"
              className={`${styles.proj} ${
                route.kind === 'project' && route.name === p.name ? styles.active : ''
              }`}
              aria-current={
                route.kind === 'project' && route.name === p.name ? 'page' : undefined
              }
              onClick={() => navigate({ kind: 'project', name: p.name })}
            >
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
      <button
        type="button"
        className={styles.saved}
        onClick={() => preset({ filter: 'overdue' })}
      >
        <ClockIcon />
        {s.overdue}
        <span className={`${styles.count} ${overdueCount > 0 ? styles.countHot : ''}`}>
          {overdueCount}
        </span>
      </button>
      <button
        type="button"
        className={styles.saved}
        onClick={() => preset({ filter: 'active', searchQuery: 'due:week' })}
      >
        <CalendarIcon />
        {s.dueThisWeek}
        <span className={styles.count}>{weekCount}</span>
      </button>
      <button
        type="button"
        className={styles.saved}
        onClick={() => preset({ filter: 'no-deadline' })}
      >
        <FlagIcon />
        {s.noDeadline}
        <span className={styles.count}>{noDeadlineCount}</span>
      </button>
      {savedViews.map((v) => (
        <div key={v.id} className={styles.savedRow}>
          <button type="button" className={styles.saved} onClick={() => applySavedView(v)}>
            <FlagIcon />
            {v.name}
          </button>
          <button
            type="button"
            className={styles.savedDelete}
            aria-label={`${s.deleteView}: ${v.name}`}
            onClick={() => void deleteView(v.id)}
          >
            <XIcon />
          </button>
        </div>
      ))}

      <div className={styles.sideFoot}>
        <button type="button" className={styles.footItem} onClick={() => setPaletteOpen(true)}>
          <SlidersIcon />
          {s.settingsData}
          <kbd className={styles.kbd}>⌘K</kbd>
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
