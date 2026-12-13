import { memo, Suspense, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { importWithRetry, lazyWithRetry } from './lazy';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LazyMotion, MotionConfig, m as motion } from 'motion/react';
import { FlightLayer } from './components/FlightLayer';
import { springGentle } from './motion-tokens';

const loadMotionFeatures = () =>
  importWithRetry(() => import('./motion-features')).then((mod) => mod.default);
import { Sidebar as SidebarInner } from './components/Sidebar';
import { TodayView as TodayViewInner } from './views/TodayView';
// Memoized: both subscribe to the stores they need themselves, so
// App-level state (palette/editor open, route) must not re-render
// the whole task list just to open an overlay.
const Sidebar = memo(SidebarInner);
const TodayView = memo(TodayViewInner);
const loadLibrary = () => import('./views/LibraryView');
const loadSettings = () => import('./views/SettingsView');
const loadEditor = () => import('./components/Editor');
const loadPalette = () => import('./components/Palette');
const loadChooseTasks = () => import('./components/ChooseTasks');
const loadFocusView = () => import('./components/FocusView');
const LibraryView = lazyWithRetry(() =>
  loadLibrary().then((m) => ({ default: m.LibraryView })),
);
const SettingsView = lazyWithRetry(() =>
  loadSettings().then((m) => ({ default: m.SettingsView })),
);
const Editor = lazyWithRetry(() => loadEditor().then((m) => ({ default: m.Editor })));
const Palette = lazyWithRetry(() => loadPalette().then((m) => ({ default: m.Palette })));
const ChooseTasks = lazyWithRetry(() =>
  loadChooseTasks().then((m) => ({ default: m.ChooseTasks })),
);
const FocusView = lazyWithRetry(() =>
  loadFocusView().then((m) => ({ default: m.FocusView })),
);
/**
 * Warm the lazy chunks during idle time after first paint, one per
 * idle slice, so the first view switch / palette / editor open is
 * not paying chunk fetch+parse on the interaction path. Failures
 * are ignored: the real open retries via lazyWithRetry.
 */
function prefetchLazyChunks(): void {
  const loaders = [
    loadLibrary,
    loadPalette,
    loadEditor,
    loadChooseTasks,
    loadSettings,
    loadFocusView,
  ];
  const schedule = (fn: () => void) => {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(fn, { timeout: 4000 });
    } else {
      window.setTimeout(fn, 1200);
    }
  };
  const next = () => {
    const load = loaders.shift();
    if (!load) return;
    void load()
      .catch(() => undefined)
      .then(() => schedule(next));
  };
  schedule(next);
}
import { NotificationStack } from './components/NotificationStack';
import { CaptureSheet } from './components/CaptureSheet';
import { formatLastBackup, formatNumber, formatTaskCount, stringsFor, useLanguageStore, useStrings } from './i18n/ui';
import { readLocal, writeLocal } from './local-storage';
import { useTaskStore } from './store/tasks';
import {
  currentBackupFreshness,
  localDateKey,
  projectColor,
  summarizeProjects,
} from './store/selectors';
import { useUiStore } from './store/ui';
import { useProjectColorStore } from './store/project-colors';
import { matchesShortcut, shortcutById } from './shortcuts';
import { Onboarding, ONBOARDING_KEY } from './components/Onboarding';
import { showToast, useToastStore } from './store/toast';
import {
  dueReminders,
  nextReminderWakeAt,
  notificationClickDestination,
  reminderAlertEnabled,
} from './domain/reminders';
import {
  FolderIcon,
  InboxIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  TodayIcon,
  XIcon,
} from './components/icons';
import sheet from './components/Sheet.module.css';
import styles from './App.module.css';

/**
 * System notifications delivered this session and not yet clicked.
 * The service worker reports its own pending count on click (it can
 * see notifications from earlier sessions); this set covers the
 * in-page Notification path and older workers without a count.
 */
const pendingNotificationTaskIds = new Set<number>();

/**
 * Decision 8: a reminder click opens Focus for that task, or Today
 * when other notifications are still pending / the task is no
 * longer active. Always lands on Today underneath, so leaving
 * Focus returns to the desk.
 */
function openReminderDestination(taskId: number, otherPendingCount: number): void {
  const task = useTaskStore.getState().tasks.find((t) => t.id === taskId);
  const destination = notificationClickDestination(task, otherPendingCount);
  const ui = useUiStore.getState();
  ui.closeEditor();
  ui.setPaletteOpen(false);
  ui.navigate({ kind: 'today' });
  ui.setFocusTask(destination.kind === 'focus' ? destination.taskId : null);
  if (destination.kind === 'today') pendingNotificationTaskIds.clear();
  else pendingNotificationTaskIds.delete(taskId);
}

function isField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable),
  );
}

export default function App() {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const status = useTaskStore((st) => st.status);
  const quotaWarning = useTaskStore((st) => st.quotaWarning);
  const accent = useTaskStore((st) => st.accent);
  const load = useTaskStore((st) => st.load);
  const undo = useTaskStore((st) => st.undo);
  const route = useUiStore((st) => st.route);
  const navigate = useUiStore((st) => st.navigate);
  const openSettings = useUiStore((st) => st.openSettings);
  const closeSettings = useUiStore((st) => st.closeSettings);
  const openEditor = useUiStore((st) => st.openEditor);
  const setPaletteOpen = useUiStore((st) => st.setPaletteOpen);
  const editorTarget = useUiStore((st) => st.editor);
  const paletteOpen = useUiStore((st) => st.paletteOpen);
  const chooseOpen = useUiStore((st) => st.chooseOpen);
  const inProjectFilter = useUiStore(
    (st) => st.route.kind === 'library' && st.library.projectFilter.kind === 'project',
  );
  const projectName = useUiStore((st) =>
    st.library.projectFilter.kind === 'project' ? st.library.projectFilter.name : '',
  );
  // Shared-axis direction: Today -> Library -> Settings slides one
  // way, going back slides the other.
  const routeOrder = { today: 0, library: 1, settings: 2 } as const;
  const prevRouteKind = useRef(route.kind);
  const routeDir =
    Math.sign(routeOrder[route.kind] - routeOrder[prevRouteKind.current]) || 1;
  useEffect(() => {
    prevRouteKind.current = route.kind;
  }, [route.kind]);
  const focusTaskId = useUiStore((st) => st.focusTaskId);
  const projectSheetOpen = useUiStore((st) => st.projectSheetOpen);
  const setProjectSheetOpen = useUiStore((st) => st.setProjectSheetOpen);
  const setCaptureSheetOpen = useUiStore((st) => st.setCaptureSheetOpen);
  const [bootSkeleton, setBootSkeleton] = useState(false);
  const backupToastShown = useRef(false);
  const urlHandled = useRef(false);

  useEffect(() => {
    void load();
    prefetchLazyChunks();
  }, [load]);

  // First run only: the three-step intro, once, persisted on finish.
  useEffect(() => {
    if (status === 'ready' && !readLocal(ONBOARDING_KEY)) {
      useUiStore.getState().setOnboardingOpen(true);
    }
  }, [status]);

  // Boot skeleton only if loading actually drags (audit P2-28).
  useEffect(() => {
    if (status !== 'loading') return;
    const timer = window.setTimeout(() => setBootSkeleton(true), 300);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = 'ltr';
    document.title = stringsFor(language).appTitle;
  }, [language]);
  useEffect(() => {
    document.documentElement.dataset.accent = accent;
  }, [accent]);

  // ?capture=1 / share target / ?add= handling. Params are cleared so a
  // reload never duplicates a shared or auto-saved task.
  useEffect(() => {
    if (urlHandled.current || status === 'loading') return;
    urlHandled.current = true;
    const params = new URLSearchParams(window.location.search);
    const capture = params.get('capture');
    const add = params.get('add');
    if (capture === null && add === null) return;
    const title = (params.get('title') ?? '').slice(0, 300);
    const text = params.get('text') ?? '';
    const url = params.get('url') ?? '';
    const description = [text, url].filter(Boolean).join('\n');
    window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    if (add !== null) {
      // ?add= only prefills capture; the user confirms with Enter.
      // There is deliberately no save=1 auto-save: any site could
      // link (or redirect) to /?add=<grammar>&save=1 and silently
      // create tasks — quick-add grammar included — in a visitor's
      // database. Share target already works this way (?capture=1).
      useUiStore.getState().requestCapture({ value: add.slice(0, 300) });
      return;
    }
    useUiStore.getState().requestCapture({
      value: title,
      ...(description ? { description } : {}),
    });
  }, [status]);

  // Cross-tab / background refresh. A write in one tab broadcasts
  // instantly (BroadcastChannel, with a localStorage ping as the
  // fallback for engines without it); focus/visibility/interval
  // remain as safety nets.
  useEffect(() => {
    const refresh = () => void useTaskStore.getState().refreshFromStorage();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(refresh, 30_000);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('task-tracer-data');
      channel.onmessage = () => refresh();
    } catch {
      channel = null;
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'task-tracer-data-ping') refresh();
    };
    window.addEventListener('storage', onStorage);
    // Announce our own writes: revision or saved-views identity moves.
    let lastRevision = useTaskStore.getState().revision;
    let lastViews = useTaskStore.getState().savedViews;
    const unsubscribe = useTaskStore.subscribe((state) => {
      if (state.revision === lastRevision && state.savedViews === lastViews) return;
      lastRevision = state.revision;
      lastViews = state.savedViews;
      try {
        channel?.postMessage({ revision: state.revision });
      } catch {
        /* channel closed */
      }
      writeLocal('task-tracer-data-ping', `${state.revision}:${Date.now()}`);
    });
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
      window.removeEventListener('storage', onStorage);
      unsubscribe();
      channel?.close();
    };
  }, []);

  // Backup-due reminder: once, shortly after load, never over work.
  useEffect(() => {
    if (status !== 'ready' || backupToastShown.current) return;
    const timer = window.setTimeout(() => {
      const state = useTaskStore.getState();
      const ui = useUiStore.getState();
      if (backupToastShown.current || state.status !== 'ready') return;
      if (useToastStore.getState().toast || ui.editor !== null || ui.paletteOpen) return;
      if (!currentBackupFreshness(state).due) return;
      backupToastShown.current = true;
      const strings = stringsFor(useLanguageStore.getState().language);
      showToast(formatLastBackup(useLanguageStore.getState().language, currentBackupFreshness(state).daysAgo), {
        actionLabel: strings.exportBackup,
        onAction: () => void state.exportBackup(),
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [status]);

  // Reminder engine: conditional-write dedupe first, then deliver.
  // Subscribes to task changes imperatively so App does not
  // re-render the whole tree on every task commit.
  useEffect(() => {
    if (status !== 'ready') return;
    let cancelled = false;
    let timer = 0;
    let running = false;
    let queued = false;
    const deliver = async () => {
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        await deliverOnce();
      } finally {
        running = false;
        if (queued && !cancelled) {
          queued = false;
          void deliver();
        }
      }
    };
    const deliverOnce = async () => {
      const state = useTaskStore.getState();
      for (const candidate of dueReminders(state.tasks, Date.now())) {
        const recorded = await state.deliverReminder(candidate);
        if (!recorded || cancelled) continue;
        const strings = stringsFor(useLanguageStore.getState().language);
        showToast(`${strings.reminderDue}: ${candidate.task.name}`, {
          actionLabel: strings.startFocus,
          onAction: () => openReminderDestination(candidate.task.id, 0),
        });
        // Decision 5: quiet unless the global toggle (explicitly
        // stored on) or this task's own opt-in says otherwise.
        if (reminderAlertEnabled(state.reminderSound, candidate.task.reminderSound)) {
          try {
            const ctx = new AudioContext();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.frequency.value = 880;
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
            osc.connect(gain).connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.36);
            osc.onended = () => void ctx.close();
          } catch {
            /* sound is best-effort */
          }
        }
        if (
          reminderAlertEnabled(state.reminderVibration, candidate.task.reminderVibration) &&
          'vibrate' in navigator
        ) {
          navigator.vibrate([200, 100, 200]);
        }
        if (
          state.notificationsEnabled &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          const options: NotificationOptions = {
            body: candidate.task.name,
            tag: candidate.key,
            data: { taskId: candidate.task.id },
          };
          try {
            const registration = await navigator.serviceWorker?.getRegistration();
            if (registration) {
              await registration.showNotification(strings.reminderDue, options);
              pendingNotificationTaskIds.add(candidate.task.id);
            } else {
              const notification = new Notification(strings.reminderDue, options);
              pendingNotificationTaskIds.add(candidate.task.id);
              notification.onclick = () => {
                window.focus();
                const otherPending = [...pendingNotificationTaskIds].filter(
                  (id) => id !== candidate.task.id,
                ).length;
                openReminderDestination(candidate.task.id, otherPending);
                notification.close();
              };
              notification.onclose = () => {
                pendingNotificationTaskIds.delete(candidate.task.id);
              };
            }
          } catch {
            /* in-app toast already delivered */
          }
        }
      }
      if (cancelled) return;
      const wake = nextReminderWakeAt(useTaskStore.getState().tasks, Date.now());
      const delay = wake === null ? 60_000 : Math.min(Math.max(wake - Date.now(), 250), 60_000);
      timer = window.setTimeout(() => void deliver(), delay);
    };
    void deliver();
    const unsubscribe = useTaskStore.subscribe((state, prev) => {
      if (state.tasks === prev.tasks) return;
      window.clearTimeout(timer);
      void deliver();
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [status]);

  // Service-worker notificationclick: the worker posts
  // { type: 'task-tracer:notification-click', taskId, pendingCount },
  // where pendingCount is the other notifications still showing.
  // Older workers omit it; fall back to this session's tracked set.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string;
        taskId?: number;
        pendingCount?: number;
      } | null;
      if (data?.type === 'task-tracer:notification-click' && typeof data.taskId === 'number') {
        window.focus();
        const otherPending =
          typeof data.pendingCount === 'number' && Number.isFinite(data.pendingCount)
            ? Math.max(0, data.pendingCount)
            : [...pendingNotificationTaskIds].filter((id) => id !== data.taskId).length;
        openReminderDestination(data.taskId, otherPending);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    const focusSoon = (selector: string) => {
      let tries = 0;
      const attempt = () => {
        const el = document.querySelector<HTMLInputElement>(selector);
        if (el) {
          el.focus();
          el.select();
        } else if (tries++ < 20) {
          window.requestAnimationFrame(attempt);
        }
      };
      window.requestAnimationFrame(attempt);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const ui = useUiStore.getState();
      const ready = useTaskStore.getState().status === 'ready';
      const hit = (id: Parameters<typeof shortcutById>[0]) =>
        matchesShortcut(e, shortcutById(id));
      if (hit('palette')) {
        e.preventDefault();
        if (ready) setPaletteOpen(!ui.paletteOpen);
        return;
      }
      if (hit('settings')) {
        e.preventDefault();
        if (ui.route.kind === 'settings') closeSettings();
        else openSettings();
        return;
      }
      if (hit('newToday')) {
        e.preventDefault();
        if (!ready) return;
        const capture = document.querySelector<HTMLInputElement>('[data-capture-input]');
        if (capture && capture.value.trim() && document.activeElement === capture) {
          capture.dispatchEvent(new CustomEvent('task-tracer:capture-details'));
        } else {
          openEditor('new', { focusDate: localDateKey(new Date()) });
        }
        return;
      }
      if (hit('goToday') || hit('goLibrary')) {
        e.preventDefault();
        navigate({ kind: hit('goToday') ? 'today' : 'library' });
        return;
      }
      if (hit('undo') && !isField(e.target)) {
        e.preventDefault();
        void undo();
        return;
      }
      if (
        hit('close') &&
        ui.route.kind === 'settings' &&
        !isField(e.target)
      ) {
        closeSettings();
        return;
      }
      // Plain keys never fire while typing or under an overlay.
      if (isField(e.target) || ui.paletteOpen || ui.editor !== null || ui.focusTaskId !== null || ui.chooseOpen) return;
      if (hit('capture')) {
        e.preventDefault();
        if (ui.route.kind === 'settings') navigate({ kind: 'today' });
        focusSoon('[data-capture-input]');
      } else if (hit('search')) {
        e.preventDefault();
        if (ui.route.kind !== 'library') navigate({ kind: 'library' });
        focusSoon('[data-library-search]');
      } else if (hit('help')) {
        e.preventDefault();
        ui.openHelp('model');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [closeSettings, navigate, openEditor, openSettings, setPaletteOpen, undo]);

  return (
    <LazyMotion features={loadMotionFeatures} strict>
    <MotionConfig reducedMotion="user">
      <div className={styles.app}>
        <a
          className={styles.skipLink}
          href="#mainContent"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById('mainContent')?.focus();
          }}
        >
          {s.skipToContent}
        </a>
        <Sidebar />
        <div className={styles.main}>
          {(status === 'unavailable' || status === 'readonly') && (
            <div className={styles.banner} role="alert">
              <span className={styles.bannerText}>
                <b>
                  {quotaWarning
                    ? s.storageQuota
                    : status === 'readonly'
                      ? s.storageReadOnly
                      : s.storageUnavailable}
                </b>
                <span>
                  {quotaWarning
                    ? s.storageGuidanceQuota
                    : status === 'readonly'
                      ? s.storageGuidanceReadOnly
                      : s.storageGuidanceUnavailable}
                </span>
              </span>
              <span className={styles.bannerActions}>
                {quotaWarning && (
                  <button
                    type="button"
                    onClick={() => {
                      void (async () => {
                        const st = useTaskStore.getState();
                        const points = await st.getRecoveryPoints().catch(() => []);
                        await st.clearRecoveryHistory(
                          points.map((point) =>
                            typeof point.id === 'string' ? point.id : null,
                          ),
                        );
                        st.dismissQuotaWarning();
                        await st.retryStorage();
                      })();
                    }}
                  >
                    {s.clearRecoveryHistory}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => useTaskStore.getState().exportEmergencyBackup()}
                >
                  {s.emergencyBackup}
                </button>
                <button type="button" onClick={() => void useTaskStore.getState().retryStorage()}>
                  {s.retry}
                </button>
                <button type="button" onClick={() => openSettings('data')}>
                  {s.settingsData}
                </button>
              </span>
            </div>
          )}
          {status === 'loading' ? (
            <main className={styles.boot} id="mainContent" tabIndex={-1} aria-busy="true">
              <div className={styles.bootMark} aria-hidden />
              <p>{s.loading}</p>
              {bootSkeleton && (
                <div className={styles.skeleton} aria-hidden>
                  <i />
                  <i />
                  <i />
                </div>
              )}
            </main>
          ) : (
            <motion.div
              key={`${route.kind}:${route.kind === 'library' ? projectName : ''}`}
              className={styles.routeView}
              initial={{ opacity: 0, x: routeDir * 26, scale: 0.995 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              transition={springGentle}
            >
              {route.kind === 'today' && <TodayView />}
              <ErrorBoundary
                language={language}
                variant="inline"
                resetKey={route.kind}
              >
                <Suspense fallback={null}>
                  {route.kind === 'library' && <LibraryView />}
                  {route.kind === 'settings' && <SettingsView tab={route.tab} />}
                </Suspense>
              </ErrorBoundary>
            </motion.div>
          )}
        </div>
        <nav className={styles.bottombar} aria-label={s.today}>
          <button
            type="button"
            data-nav="today"
            className={`${styles.bbItem} ${route.kind === 'today' ? styles.active : ''}`}
            aria-current={route.kind === 'today' ? 'page' : undefined}
            onClick={() => navigate({ kind: 'today' })}
          >
            {route.kind === 'today' && (
              <motion.span layoutId="bb-active" className={styles.bbIndicator} transition={springGentle} />
            )}
            <TodayIcon />
            {s.today}
          </button>
          <button
            type="button"
            data-nav="library"
            className={`${styles.bbItem} ${route.kind === 'library' && !inProjectFilter ? styles.active : ''}`}
            aria-current={route.kind === 'library' && !inProjectFilter ? 'page' : undefined}
            onClick={() => navigate({ kind: 'library' })}
          >
            {route.kind === 'library' && !inProjectFilter && (
              <motion.span layoutId="bb-active" className={styles.bbIndicator} transition={springGentle} />
            )}
            <InboxIcon />
            {s.library}
          </button>
          <button
            type="button"
            className={styles.bbItem}
            aria-label={`${s.paletteShort} · ${s.commandPalette}`}
            disabled={status !== 'ready'}
            onClick={() => setPaletteOpen(true)}
          >
            <SearchIcon />
            {s.paletteShort}
          </button>
          <button
            type="button"
            className={styles.bbPlus}
            aria-label={s.quickCapture}
            disabled={status !== 'ready'}
            onClick={() => setCaptureSheetOpen(true)}
          >
            <PlusIcon />
          </button>
          <button
            type="button"
            className={`${styles.bbItem} ${inProjectFilter ? styles.active : ''}`}
            aria-current={inProjectFilter ? 'page' : undefined}
            aria-haspopup="dialog"
            onClick={() => setProjectSheetOpen(true)}
          >
            {inProjectFilter && (
              <motion.span layoutId="bb-active" className={styles.bbIndicator} transition={springGentle} />
            )}
            <FolderIcon />
            {s.projects}
          </button>
          <button
            type="button"
            className={`${styles.bbItem} ${route.kind === 'settings' ? styles.active : ''}`}
            aria-current={route.kind === 'settings' ? 'page' : undefined}
            onClick={() => openSettings()}
          >
            {route.kind === 'settings' && (
              <motion.span layoutId="bb-active" className={styles.bbIndicator} transition={springGentle} />
            )}
            <SlidersIcon />
            {s.settingsShort}
          </button>
        </nav>
        <CaptureSheet />
        <ErrorBoundary
          language={language}
          variant="inline"
          resetKey={`${editorTarget}|${paletteOpen}|${chooseOpen}|${focusTaskId}`}
        >
          <Suspense fallback={null}>
            <Editor />
            <Palette />
            <ChooseTasks />
            <Onboarding />
            <FocusView />
          </Suspense>
        </ErrorBoundary>
        <ProjectSheet
          open={projectSheetOpen}
          onOpenChange={setProjectSheetOpen}
        />
        <NotificationStack />
        <FlightLayer />
      </div>
    </MotionConfig>
    </LazyMotion>
  );
}


/**
 * Mobile project picker (audit P0-3): the sidebar is hidden on
 * touch widths, so the bottom 项目 tab opens this sheet instead
 * of silently landing in the Library.
 */
function ProjectSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const tasks = useTaskStore((st) => st.tasks);
  const navigate = useUiStore((st) => st.navigate);
  const projectColors = useProjectColorStore((st) => st.colors);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(50);
  // Closed sheet: no summary/filter work on every task change.
  const projects = open ? summarizeProjects(tasks) : [];
  const needle = query.trim().toLowerCase();
  const visibleProjects = needle
    ? projects.filter((p) => p.name.toLowerCase().includes(needle))
    : projects;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setQuery('');
          setShown(50);
        }
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={sheet.overlay} />
        <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
          <div className={sheet.grabber} aria-hidden />
          <div className={sheet.head}>
            <Dialog.Title asChild>
              <h2>{s.projects}</h2>
            </Dialog.Title>
            <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
              <XIcon />
            </Dialog.Close>
          </div>
          <div className={sheet.body}>
            {projects.length > 12 && (
              <input
                className={styles.projectSearch}
                value={query}
                placeholder={s.searchPlaceholder}
                aria-label={s.searchPlaceholder}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShown(50);
                }}
              />
            )}
            {projects.length === 0 ? (
              <div className={styles.projectEmpty}>
                <b>{s.noProjects}</b>
                <span>{s.noProjectsHint}</span>
              </div>
            ) : (
              visibleProjects.slice(0, shown).map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className={styles.projectRow}
                  onClick={() => {
                    onOpenChange(false);
                    navigate({ kind: 'project', name: p.name });
                  }}
                >
                  <span
                    className={styles.projectDot}
                    style={{ background: projectColor(p.name, projectColors[p.name]) }}
                  />
                  <span className={styles.projectName}>{p.name}</span>
                  <span className={styles.projectCount}>
                    {formatTaskCount(language, p.activeCount)}
                  </span>
                </button>
              ))
            )}
            {visibleProjects.length > shown && (
              <button
                type="button"
                className={styles.projectRow}
                onClick={() => setShown((n) => n + 50)}
              >
                <span className={styles.projectName}>
                  {s.showMore} · {formatNumber(language, visibleProjects.length - shown)}
                </span>
              </button>
            )}
            {projects.length > 0 && visibleProjects.length === 0 && (
              <div className={styles.projectEmpty}>
                <b>{s.noMatches}</b>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
