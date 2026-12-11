import { useState, type CSSProperties } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { formatNumber, useLanguageStore, useStrings } from '../i18n/ui';
import { useUiStore } from '../store/ui';
import { useTaskStore } from '../store/tasks';
import { currentBackupFreshness, isActive, isOverdue, localDateKey, projectColor, summarizeProjects } from '../store/selectors';
import {
  CalendarIcon,
  LogoIcon,
  ClockIcon,
  FlagIcon,
  InboxIcon,
  SearchIcon,
  SlidersIcon,
  SunIcon,
  XIcon,
} from './icons';
import styles from './Sidebar.module.css';
import sheet from './Sheet.module.css';

export function Sidebar() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const savedViews = useTaskStore((st) => st.savedViews);
  const deleteView = useTaskStore((st) => st.deleteView);
  const revision = useTaskStore((st) => st.revision);
  const lastBackupAt = useTaskStore((st) => st.lastBackupAt);
  const backupCoverage = useTaskStore((st) => st.backupCoverage);
  const [deletingView, setDeletingView] = useState<{ id: string; name: string } | null>(null);
  const route = useUiStore((st) => st.route);
  const navigate = useUiStore((st) => st.navigate);
  const setLibrary = useUiStore((st) => st.setLibrary);
  const applySavedView = useUiStore((st) => st.applySavedView);
  const openSettings = useUiStore((st) => st.openSettings);
  const setPaletteOpen = useUiStore((st) => st.setPaletteOpen);
  const status = useTaskStore((st) => st.status);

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
          <LogoIcon />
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
          <span className={styles.count}>{formatNumber(language, todayCount)}</span>
        </button>
        <button
          type="button"
          className={`${styles.navItem} ${route.kind === 'library' ? styles.active : ''}`}
          aria-current={route.kind === 'library' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'library' })}
        >
          <InboxIcon />
          {s.library}
          <span className={styles.count}>{formatNumber(language, libraryCount)}</span>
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
              <span className={styles.projName} title={p.name}>
                {p.name}
              </span>
              <span className={styles.count}>{formatNumber(language, p.activeCount)}</span>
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
          {formatNumber(language, overdueCount)}
        </span>
      </button>
      <button
        type="button"
        className={styles.saved}
        onClick={() => preset({ filter: 'active', searchQuery: 'due:week' })}
      >
        <CalendarIcon />
        {s.dueThisWeek}
        <span className={styles.count}>{formatNumber(language, weekCount)}</span>
      </button>
      <button
        type="button"
        className={styles.saved}
        onClick={() => preset({ filter: 'no-deadline' })}
      >
        <FlagIcon />
        {s.noDeadline}
        <span className={styles.count}>{formatNumber(language, noDeadlineCount)}</span>
      </button>
      {savedViews.map((v) => (
        <div key={v.id} className={styles.savedRow}>
          <button type="button" className={styles.saved} onClick={() => applySavedView(v)}>
            <FlagIcon />
            <span>
              {v.name}
              {v.searchQuery && <small className={styles.savedMeta}>{v.searchQuery}</small>}
            </span>
          </button>
          <button
            type="button"
            className={styles.savedDelete}
            aria-label={`${s.deleteView}: ${v.name}`}
            onClick={() => setDeletingView({ id: v.id, name: v.name })}
          >
            <XIcon />
          </button>
        </div>
      ))}

      <div className={styles.sideFoot}>
        <button
          type="button"
          className={styles.footItem}
          disabled={status !== 'ready'}
          onClick={() => setPaletteOpen(true)}
        >
          <SearchIcon />
          {s.commandPalette}
          <kbd className={styles.kbd}>⌘K</kbd>
        </button>
        <button
          type="button"
          className={`${styles.footItem} ${route.kind === 'settings' ? styles.footActive : ''}`}
          aria-current={route.kind === 'settings' ? 'page' : undefined}
          onClick={() => openSettings('data')}
        >
          <SlidersIcon />
          {s.settingsData}
          <kbd className={styles.kbd}>Ctrl M</kbd>
        </button>
        <button
          type="button"
          className={styles.backup}
          title={
            currentBackupFreshness({ tasks, revision, lastBackupAt, backupCoverage }).due
              ? s.backupDue
              : s.backedUp
          }
          onClick={() => openSettings('data')}
        >
          <span
            className={`${styles.backupDot} ${
              currentBackupFreshness({ tasks, revision, lastBackupAt, backupCoverage }).due
                ? styles.backupDotStale
                : ''
            }`}
          />
          {currentBackupFreshness({ tasks, revision, lastBackupAt, backupCoverage }).due
            ? s.backupDue
            : s.backedUp}
        </button>
      </div>
      <Dialog.Root
        open={deletingView !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingView(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content
            className={`${sheet.sheet} ${sheet.confirmSheet}`}
            aria-describedby={undefined}
          >
            <div className={sheet.grabber} aria-hidden />
            <div className={sheet.head}>
              <Dialog.Title>
                {s.deleteView}: {deletingView?.name}
              </Dialog.Title>
              <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
                <XIcon />
              </Dialog.Close>
            </div>
            <div className={sheet.body}>
              <p className={sheet.confirmBody}>{s.deleteConfirmBody}</p>
            </div>
            <div className={sheet.foot}>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- cancel is the safe default in this confirm dialog */}
              <button type="button" className={sheet.btn} autoFocus onClick={() => setDeletingView(null)}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnDanger}`}
                onClick={() => {
                  if (deletingView) void deleteView(deletingView.id);
                  setDeletingView(null);
                }}
              >
                {s.delete}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </aside>
  );
}
