import { create } from 'zustand';
import { useTaskStore } from '../store/tasks';
import { useUiStore } from '../store/ui';
import { readLocal, writeLocal } from '../local-storage';

declare const __APP_VERSION__: string;

/**
 * PWA registration, update flow and install prompt.
 *
 * Update contract (legacy must-keep): a new bundle installs in the
 * background and waits; the page prompts; accepting refuses to reload
 * over unsaved work (dirty editor draft, quick-capture text); only
 * then does the page post SKIP_WAITING and reload on controllerchange.
 * Dismissing hides the prompt; checkForUpdate() rediscovers it.
 */

type UpdateCheckStatus = 'idle' | 'checking' | 'latest' | 'ready' | 'offline' | 'error';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  /** A newer bundle is installed (waiting) or activated, not yet loaded. */
  updateReady: boolean;
  updateDismissed: boolean;
  /** Last applyUpdate() was refused because of unsaved work. */
  updateBlockedByDraft: boolean;
  checkStatus: UpdateCheckStatus;
  canInstall: boolean;
  installDismissed: boolean;
  /** Bundle version this page is running (SW handshake), if known. */
  clientVersion: string | null;
}

export const usePwaStore = create<PwaState>(() => ({
  updateReady: false,
  updateDismissed: false,
  updateBlockedByDraft: false,
  checkStatus: 'idle',
  canInstall: false,
  installDismissed: false,
  clientVersion: null,
}));

let registration: ServiceWorkerRegistration | null = null;
let periodicChecksScheduled = false;
let lastPeriodicCheckAt = 0;

/** How often a long-lived tab re-checks for a new bundle. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
/** Visibility-return checks are throttled to at most this often. */
export const UPDATE_CHECK_MIN_GAP_MS = 60 * 1000;

/**
 * Whether a periodic (non-manual) update check may run now: never
 * while an update is already waiting (the prompt owns that state,
 * including a dismissal — periodic checks must not undismiss it),
 * never offline, and not more often than the throttle gap.
 */
export function shouldRunPeriodicCheck(input: {
  updateReady: boolean;
  online: boolean;
  lastCheckAt: number;
  now: number;
}): boolean {
  if (input.updateReady || !input.online) return false;
  return input.now - input.lastCheckAt >= UPDATE_CHECK_MIN_GAP_MS;
}

/**
 * Long-lived PWA tabs previously only discovered updates on reload
 * or a manual Settings check. Re-check hourly and when the tab
 * becomes visible again; a found update flows through the existing
 * updatefound/waiting prompt, and failures stay silent (offline
 * flaps must not surface as errors).
 */
function schedulePeriodicUpdateChecks(): void {
  if (periodicChecksScheduled) return;
  periodicChecksScheduled = true;
  const check = () => {
    const now = Date.now();
    if (
      !registration ||
      !shouldRunPeriodicCheck({
        updateReady: usePwaStore.getState().updateReady,
        online: navigator.onLine,
        lastCheckAt: lastPeriodicCheckAt,
        now,
      })
    ) {
      return;
    }
    lastPeriodicCheckAt = now;
    void registration
      .update()
      .then(() => {
        if (registration?.waiting && navigator.serviceWorker.controller) {
          markUpdateReady();
        }
      })
      .catch(() => undefined);
  };
  window.setInterval(check, UPDATE_CHECK_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
  window.addEventListener('online', check);
}
/**
 * Install-banner dismissal persistence.
 *
 * Root cause of "pops on every refresh and stays": dismissal lived
 * only in the in-memory store and the beforeinstallprompt handler
 * reset `installDismissed: false` on every load, so the browser
 * re-firing the event after each refresh resurrected the banner
 * forever. The decision is now persisted in localStorage:
 *  - explicit dismiss (or dismissing the native install dialog):
 *    suppressed for 180 days;
 *  - passive ignore: merely showing the banner provisionally
 *    records a 30-day cooldown, so a refresh / navigation / the
 *    30s auto-dismiss all count as "not now" and it never re-shows
 *    in the same session or on the next refresh;
 *  - already installed / standalone display: never shown.
 * `canInstall` stays true while suppressed so the deliberate
 * Settings install button keeps working — only the banner is gated.
 */
export const INSTALL_PROMPT_KEY = 'task-tracer-install-prompt';
export const INSTALL_EXPLICIT_COOLDOWN_MS = 180 * 24 * 60 * 60 * 1000;
export const INSTALL_PASSIVE_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
export const INSTALL_AUTO_DISMISS_MS = 30 * 1000;

export type InstallPromptKind = 'explicit' | 'passive' | 'installed';
export interface InstallPromptRecord {
  until: number;
  kind: InstallPromptKind;
}

export function parseInstallPromptRecord(
  raw: string | null,
  now: number,
): InstallPromptRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<InstallPromptRecord> | null;
    if (!parsed || typeof parsed.until !== 'number' || !Number.isFinite(parsed.until)) {
      return null;
    }
    if (parsed.kind !== 'explicit' && parsed.kind !== 'passive' && parsed.kind !== 'installed') {
      return null;
    }
    // A record implausibly far in the future is corrupt (or a clock
    // jump); ignore it rather than suppressing the banner forever.
    if (parsed.until > now + INSTALL_EXPLICIT_COOLDOWN_MS + INSTALL_PASSIVE_COOLDOWN_MS) {
      return null;
    }
    return { until: parsed.until, kind: parsed.kind };
  } catch {
    return null;
  }
}

export function shouldShowInstallPrompt(input: {
  now: number;
  record: InstallPromptRecord | null;
  standalone: boolean;
}): boolean {
  if (input.standalone) return false;
  return !input.record || input.record.until <= input.now;
}

function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  // iOS Safari home-screen apps report this instead of display-mode.
  return (navigator as { standalone?: boolean }).standalone === true;
}

function persistInstallPrompt(kind: InstallPromptKind, cooldownMs: number): void {
  const record: InstallPromptRecord = { until: Date.now() + cooldownMs, kind };
  writeLocal(INSTALL_PROMPT_KEY, JSON.stringify(record));
}

let installBannerDecided = false;
let installAutoDismissTimer = 0;

function clearInstallAutoDismiss(): void {
  if (installAutoDismissTimer) window.clearTimeout(installAutoDismissTimer);
  installAutoDismissTimer = 0;
}

let deferredInstall: BeforeInstallPromptEvent | null = null;
let reloadOnControllerChange = false;
let registered = false;
/**
 * Whether a worker already controlled this page when registration
 * started. False on genuine first install (and on hard reloads that
 * bypass the worker): the page just fetched the current bundle from
 * the network, so the first worker to claim it is that same bundle,
 * never an update. Only a controller swap after a pre-existing
 * controller may prompt. Set true once the first claim lands, so a
 * later genuine swap in the same session still prompts.
 */
let hadControllerAtRegistration = false;

/** Editor persists its dirty draft under this key (components/Editor). */
const EDITOR_DRAFT_KEY = 'task-tracer-editor-draft';

/**
 * Unsaved work an update reload would destroy: a dirty editor draft
 * (persisted by the editor while dirty, incl. a recovered draft) or
 * unsubmitted quick-capture text.
 */
function hasUnsavedWork(): boolean {
  if (readLocal(EDITOR_DRAFT_KEY)) return true;
  const capture = document.querySelector<HTMLInputElement>('[data-capture-input]');
  return Boolean(capture && capture.value.trim());
}

function askVersion(worker: ServiceWorker): Promise<string | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => resolve(null), 3000);
    channel.port1.onmessage = (event: MessageEvent) => {
      window.clearTimeout(timer);
      const data = event.data as { type?: string; version?: string } | null;
      resolve(data?.type === 'SW_VERSION' && data.version ? data.version : null);
    };
    try {
      worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      resolve(null);
    }
  });
}

function reportClientVersion(): void {
  const version = usePwaStore.getState().clientVersion;
  const controller = navigator.serviceWorker?.controller;
  if (version && controller) {
    controller.postMessage({ type: 'CLIENT_VERSION', version });
  }
}

function markUpdateReady(): void {
  usePwaStore.setState({ updateReady: true, checkStatus: 'ready' });
}

function watchInstalling(worker: ServiceWorker): void {
  worker.addEventListener('statechange', () => {
    // 'installed' with a pre-existing controller = waiting update.
    // On first install there is no controller yet (the worker claims
    // the page only on activate), so this cannot prompt there.
    if (
      worker.state === 'installed' &&
      hadControllerAtRegistration &&
      navigator.serviceWorker.controller
    ) {
      markUpdateReady();
    }
  });
}

/**
 * ?task=<id> (notificationclick openWindow fallback, single pending
 * notification): open Focus for that task on Today (decision 8).
 * The worker sends multi-pending clicks to plain ./index.html.
 */
function handleTaskParam(): void {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('task');
  if (raw === null) return;
  params.delete('task');
  const query = params.toString();
  window.history.replaceState(
    null,
    '',
    window.location.pathname + (query ? `?${query}` : '') + window.location.hash,
  );
  const taskId = Number(raw);
  if (!Number.isInteger(taskId)) return;
  const open = () => {
    const task = useTaskStore.getState().tasks.find((t) => t.id === taskId);
    if (task && !task.completed && !task.archived) {
      const ui = useUiStore.getState();
      ui.navigate({ kind: 'today' });
      ui.setFocusTask(taskId);
    }
  };
  const initialStatus = useTaskStore.getState().status;
  if (initialStatus === 'ready' || initialStatus === 'readonly') {
    open();
  } else {
    const unsubscribe = useTaskStore.subscribe((state) => {
      if (state.status === 'ready' || state.status === 'readonly') {
        unsubscribe();
        open();
      } else if (state.status === 'unavailable') {
        unsubscribe();
      }
    });
  }
}

export function registerPwa(): void {
  if (registered) return;
  registered = true;
  handleTaskParam();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstall = event as BeforeInstallPromptEvent;
    if (isStandaloneDisplay()) {
      usePwaStore.setState({ canInstall: false, installDismissed: true });
      return;
    }
    // The banner decision is made once per session: a re-fired event
    // (refresh, SPA navigation, browser retry) must never resurrect
    // a banner that was dismissed, auto-dismissed, or suppressed.
    if (installBannerDecided) {
      usePwaStore.setState({ canInstall: true });
      return;
    }
    installBannerDecided = true;
    const now = Date.now();
    const record = parseInstallPromptRecord(readLocal(INSTALL_PROMPT_KEY), now);
    if (!shouldShowInstallPrompt({ now, record, standalone: false })) {
      usePwaStore.setState({ canInstall: true, installDismissed: true });
      return;
    }
    // Provisional passive cooldown, written at show time: ignoring
    // the banner (refresh, navigation, timeout) suppresses it for
    // 30 days. An explicit dismiss or install overwrites this.
    persistInstallPrompt('passive', INSTALL_PASSIVE_COOLDOWN_MS);
    usePwaStore.setState({ canInstall: true, installDismissed: false });
    clearInstallAutoDismiss();
    installAutoDismissTimer = window.setTimeout(() => {
      installAutoDismissTimer = 0;
      usePwaStore.setState({ installDismissed: true });
    }, INSTALL_AUTO_DISMISS_MS);
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    clearInstallAutoDismiss();
    persistInstallPrompt('installed', INSTALL_EXPLICIT_COOLDOWN_MS);
    usePwaStore.setState({ canInstall: false, installDismissed: true });
  });

  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as { type?: string } | null;
    if (data?.type === 'REPORT_CLIENT_VERSION') reportClientVersion();
  });
  hadControllerAtRegistration = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadOnControllerChange) {
      window.location.reload();
    } else if (!hadControllerAtRegistration) {
      // First claim: this page loaded uncontrolled (first install or
      // hard reload) and already runs the bundle the claiming worker
      // serves — not an update, never prompt. Adopt the worker's
      // real version as this tab's baseline (registration could only
      // fall back to the bare app version before it existed), and
      // arm the prompt for any later genuine swap.
      hadControllerAtRegistration = true;
      const controller = navigator.serviceWorker.controller;
      if (controller) {
        void askVersion(controller).then((version) => {
          if (version) {
            usePwaStore.setState({ clientVersion: version });
            reportClientVersion();
          }
        });
      }
    } else if (usePwaStore.getState().clientVersion) {
      // A new worker activated behind this page (e.g. accepted in
      // another tab): offer the reload here too, never force it.
      markUpdateReady();
    }
  });

  const start = async () => {
    try {
      registration = await navigator.serviceWorker.register(
        `${import.meta.env.BASE_URL}sw.js`,
        { scope: import.meta.env.BASE_URL, updateViaCache: 'none' },
      );
    } catch {
      return; // offline-first is progressive enhancement; app still runs
    }
    if (registration.waiting && navigator.serviceWorker.controller) {
      markUpdateReady();
    }
    registration.addEventListener('updatefound', () => {
      if (registration?.installing) watchInstalling(registration.installing);
    });
    schedulePeriodicUpdateChecks();

    // Capture the bundle version that served this page BEFORE any
    // update can swap the controller: cleanup uses it to protect
    // this tab's assets. Fallback: app version (no hash).
    const controller = navigator.serviceWorker.controller;
    const version =
      (controller ? await askVersion(controller) : null) ??
      (registration.active ? await askVersion(registration.active) : null) ??
      __APP_VERSION__;
    usePwaStore.setState({ clientVersion: version });
    reportClientVersion();
  };
  if (document.readyState === 'complete') {
    void start();
  } else {
    window.addEventListener('load', () => void start(), { once: true });
  }
}

/**
 * Manual update check (Settings → Help wires this up). Requests a
 * fresh sw.js; resolves with the resulting status. Installs that take
 * longer than 40s report 'error' (legacy bound) and restore control.
 */
export async function checkForUpdate(): Promise<UpdateCheckStatus> {
  const setStatus = (checkStatus: UpdateCheckStatus) => {
    usePwaStore.setState({ checkStatus });
    return checkStatus;
  };
  if (usePwaStore.getState().updateReady) {
    usePwaStore.setState({ updateDismissed: false });
    return setStatus('ready');
  }
  if (!registration) {
    return setStatus(navigator.onLine ? 'error' : 'offline');
  }
  setStatus('checking');
  try {
    await registration.update();
  } catch {
    return setStatus(navigator.onLine ? 'error' : 'offline');
  }
  if (registration.waiting) {
    markUpdateReady();
    usePwaStore.setState({ updateDismissed: false });
    return 'ready';
  }
  const installing = registration.installing;
  if (!installing) return setStatus('latest');
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(setStatus('error')), 40_000);
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed') {
        window.clearTimeout(timer);
        if (!hadControllerAtRegistration && !registration?.active) {
          // The first-ever worker finishing its install while the
          // user happens to check: this page already runs that
          // bundle, so it is the latest, not an update.
          resolve(setStatus('latest'));
          return;
        }
        markUpdateReady();
        usePwaStore.setState({ updateDismissed: false });
        resolve('ready');
      } else if (installing.state === 'redundant') {
        window.clearTimeout(timer);
        resolve(setStatus(navigator.onLine ? 'error' : 'offline'));
      }
    });
  });
}

/**
 * Accept the update. Refuses (without any native unload dialog) while
 * unsaved work exists; the prompt surfaces the refusal and the user
 * can retry after saving/clearing.
 */
export function applyUpdate(): { ok: boolean; reason?: 'unsaved' | 'no-update' } {
  if (!usePwaStore.getState().updateReady) return { ok: false, reason: 'no-update' };
  if (hasUnsavedWork()) {
    usePwaStore.setState({ updateBlockedByDraft: true, updateDismissed: false });
    return { ok: false, reason: 'unsaved' };
  }
  usePwaStore.setState({ updateBlockedByDraft: false });
  const waiting = registration?.waiting;
  if (waiting) {
    reloadOnControllerChange = true;
    waiting.postMessage({ type: 'SKIP_WAITING' });
    // Safety net: if controllerchange never fires (worker already
    // active in another scope state), reload anyway.
    window.setTimeout(() => {
      if (reloadOnControllerChange) window.location.reload();
    }, 5000);
  } else {
    // Already activated behind this page: a plain reload loads it.
    window.location.reload();
  }
  return { ok: true };
}

export function dismissUpdate(): void {
  usePwaStore.setState({ updateDismissed: true, updateBlockedByDraft: false });
}

export function dismissInstall(): void {
  clearInstallAutoDismiss();
  persistInstallPrompt('explicit', INSTALL_EXPLICIT_COOLDOWN_MS);
  usePwaStore.setState({ installDismissed: true });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredInstall) return 'unavailable';
  const event = deferredInstall;
  deferredInstall = null;
  clearInstallAutoDismiss();
  usePwaStore.setState({ canInstall: false, installDismissed: true });
  await event.prompt();
  const choice = await event.userChoice;
  // Dismissing the native dialog is an explicit "no" too; accepting
  // means the banner must never come back (standalone also guards).
  persistInstallPrompt(
    choice.outcome === 'accepted' ? 'installed' : 'explicit',
    INSTALL_EXPLICIT_COOLDOWN_MS,
  );
  return choice.outcome;
}

/** Hook for a Settings/sidebar install button. */
export function useInstallPrompt(): {
  canInstall: boolean;
  promptInstall: typeof promptInstall;
} {
  const canInstall = usePwaStore((state) => state.canInstall);
  return { canInstall, promptInstall };
}
