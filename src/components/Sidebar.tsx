import { useState, type CSSProperties } from 'react';
import { m as motion } from 'motion/react';
import { springGentle } from '../motion-tokens';
import { formatLastBackup, formatNumber, useLanguageStore, useStrings } from '../i18n/ui';
import { useUiStore } from '../store/ui';
import { useTaskStore } from '../store/tasks';
import { currentBackupFreshness, isActive, localDateKey, projectColor, summarizeProjects } from '../store/selectors';
import { useProjectColorStore } from '../store/project-colors';
import {
  LogoIcon,
  InboxIcon,
  SearchIcon,
  SlidersIcon,
  TodayIcon,
} from './icons';
import styles from './Sidebar.module.css';
import { shortcutLabel } from '../shortcuts';
import { useCountPopKey } from './motion-bits';

/**
 * Sidebar: today / library / projects / search / settings. Nothing
 * else — warehouse anxiety (overdue presets, saved views) does not
 * hang here; the desk is the only count shown.
 */
export function Sidebar() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const lastBackupAt = useTaskStore((st) => st.lastBackupAt);
  const route = useUiStore((st) => st.route);
  const navigate = useUiStore((st) => st.navigate);
  const openSettings = useUiStore((st) => st.openSettings);
  const setPaletteOpen = useUiStore((st) => st.setPaletteOpen);
  const status = useTaskStore((st) => st.status);
  const projectColors = useProjectColorStore((st) => st.colors);
  const projectFilter = useUiStore((st) => st.library.projectFilter);

  const todayKey = localDateKey(new Date());
  // Decision 6: the desk shows its count; the warehouse stays quiet
  // (no library total, no overdue tally, no other sidebar badges).
  const todayCount = tasks.filter((t) => isActive(t) && t.focusDate === todayKey).length;
  // Value updates at capture commit; the pop waits for the flight
  // to land (see motion-bits useCountPopKey).
  const todayCountPopKey = useCountPopKey(todayCount);
  const projects = summarizeProjects(tasks);
  // Cap the rendered project list; the palette searches the rest.
  const [shownProjects, setShownProjects] = useState(12);
  const freshness = currentBackupFreshness({ tasks, lastBackupAt });
  const backupLabel =
    tasks.length === 0 ? s.backupEmpty : formatLastBackup(language, freshness.daysAgo);

  return (
    <aside className={styles.sidebar}>
      <div className={styles.logo}>
        <div className={styles.mark}>
          <LogoIcon />
        </div>
        <span className={styles.logoName}>Task Tracer</span>
      </div>

      <nav aria-label={s.today}>
        <button
          type="button"
          data-nav="today"
          className={`${styles.navItem} ${route.kind === 'today' ? styles.active : ''}`}
          aria-current={route.kind === 'today' ? 'page' : undefined}
          title={`${s.today} (${shortcutLabel('goToday')})`}
          onClick={() => navigate({ kind: 'today' })}
        >
          {route.kind === 'today' && (
            <motion.span layoutId="sidebar-active" className={styles.navIndicator} transition={springGentle} />
          )}
          <TodayIcon />
          <span className={styles.navLabel}>{s.today}</span>
          {todayCount > 0 && (
            <span key={todayCountPopKey} className={`${styles.count} tt-count-pop`}>{formatNumber(language, todayCount)}</span>
          )}
        </button>
        <button
          type="button"
          data-nav="library"
          className={`${styles.navItem} ${route.kind === 'library' && projectFilter.kind === 'all' ? styles.active : ''}`}
          aria-current={route.kind === 'library' && projectFilter.kind === 'all' ? 'page' : undefined}
          title={`${s.library} (${shortcutLabel('goLibrary')})`}
          onClick={() => navigate({ kind: 'library' })}
        >
          {route.kind === 'library' && projectFilter.kind === 'all' && (
            <motion.span layoutId="sidebar-active" className={styles.navIndicator} transition={springGentle} />
          )}
          <InboxIcon />
          <span className={styles.navLabel}>{s.library}</span>
        </button>
      </nav>

      {projects.length > 0 && (
        <>
          <div className={styles.sideLabel}>{s.projects}</div>
          {projects.slice(0, shownProjects).map((p) => (
            <button
              key={p.name}
              type="button"
              className={`${styles.proj} ${
                route.kind === 'library' &&
                projectFilter.kind === 'project' &&
                projectFilter.name === p.name
                  ? styles.active
                  : ''
              }`}
              aria-current={
                route.kind === 'library' &&
                projectFilter.kind === 'project' &&
                projectFilter.name === p.name
                  ? 'page'
                  : undefined
              }
              onClick={() => navigate({ kind: 'project', name: p.name })}
            >
              {route.kind === 'library' &&
                projectFilter.kind === 'project' &&
                projectFilter.name === p.name && (
                  <motion.span layoutId="sidebar-active" className={styles.navIndicator} transition={springGentle} />
                )}
              <span
                className={styles.dot}
                style={{ '--c': projectColor(p.name, projectColors[p.name]) } as CSSProperties}
              />
              <span className={styles.projName} title={p.name}>
                {p.name}
              </span>
            </button>
          ))}
          {projects.length > shownProjects && (
            <button
              type="button"
              className={styles.proj}
              onClick={() => setShownProjects((n) => n + 24)}
            >
              <span className={styles.projName}>
                {s.showMore} · {formatNumber(language, projects.length - shownProjects)}
              </span>
            </button>
          )}
        </>
      )}

      <div className={styles.sideFoot}>
        <button
          type="button"
          className={styles.footItem}
          disabled={status !== 'ready'}
          title={`${s.commandPalette} (${shortcutLabel('palette')})`}
          onClick={() => setPaletteOpen(true)}
        >
          <SearchIcon />
          <span className={styles.navLabel}>{s.commandPalette}</span>
        </button>
        <button
          type="button"
          className={`${styles.footItem} ${route.kind === 'settings' ? styles.footActive : ''}`}
          aria-current={route.kind === 'settings' ? 'page' : undefined}
          title={`${s.settingsShort} (${shortcutLabel('settings')})`}
          onClick={() => openSettings()}
        >
          {route.kind === 'settings' && (
            <motion.span layoutId="sidebar-active" className={styles.navIndicator} transition={springGentle} />
          )}
          <SlidersIcon />
          <span className={styles.navLabel}>{s.settingsShort}</span>
        </button>
        {freshness.due && tasks.length > 0 && (
        <button
          type="button"
          className={styles.backup}
          title={backupLabel}
          onClick={() => openSettings('data')}
        >
          <span
            className={`${styles.backupDot} ${freshness.due ? styles.backupDotStale : ''}`}
          />
          {backupLabel}
        </button>
        )}
      </div>
    </aside>
  );
}
