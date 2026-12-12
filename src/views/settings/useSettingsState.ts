import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecoveryCheckpoint } from '../../data/repository';
import { useLanguageStore, useStrings } from '../../i18n/ui';
import { useTaskStore } from '../../store/tasks';
import { TASK_BACKUP_MAX_BYTES } from '../../store/task-transfer';
import { currentBackupFreshness } from '../../store/selectors';
import { useThemeStore } from '../../store/theme';
import { showToast } from '../../store/toast';
import { useUiStore, type SettingsTab } from '../../store/ui';
import { useInstallPrompt } from '../../pwa';
import type { ConfirmState, ImportDialogState } from './SettingsDialogs';

/**
 * All settings state and handlers, shared by the tab panels and the
 * dialogs. Extracted verbatim from SettingsView so each tab's markup
 * lives in its own panel module; hook order and effects are unchanged.
 */
export function useSettingsState(tab: SettingsTab) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const status = useTaskStore((st) => st.status);
  const tasks = useTaskStore((st) => st.tasks);
  const revision = useTaskStore((st) => st.revision);
  const lastBackupAt = useTaskStore((st) => st.lastBackupAt);
  const accent = useTaskStore((st) => st.accent);
  const notificationsEnabled = useTaskStore((st) => st.notificationsEnabled);
  const reminderSound = useTaskStore((st) => st.reminderSound);
  const reminderVibration = useTaskStore((st) => st.reminderVibration);
  const store = useTaskStore;
  const themePreference = useThemeStore((st) => st.preference);
  const setThemePreference = useThemeStore((st) => st.setPreference);
  const closeSettings = useUiStore((st) => st.closeSettings);
  const openSettings = useUiStore((st) => st.openSettings);
  const setPaletteOpen = useUiStore((st) => st.setPaletteOpen);
  const unavailable = status !== 'ready';

  const freshness = currentBackupFreshness({ tasks, lastBackupAt });
  const completedCount = tasks.filter((t) => t.completed && !t.archived).length;

  const [recovery, setRecovery] = useState<RecoveryCheckpoint[]>([]);
  const [recoveryLoaded, setRecoveryLoaded] = useState(false);
  const [selectedPoint, setSelectedPoint] = useState<string | null>(null);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [previewRows, setPreviewRows] = useState(100);
  const [storageInfo, setStorageInfo] = useState<{
    usage: number | null;
    quota: number | null;
    persistent: boolean | null;
  }>({ usage: null, quota: null, persistent: null });
  const [diagnostics, setDiagnostics] = useState<Awaited<
    ReturnType<ReturnType<typeof useTaskStore.getState>['collectDiagnostics']>
  > | null>(null);

  const [importState, setImportState] = useState<ImportDialogState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [clearWord, setClearWord] = useState('');
  const importInput = useRef<HTMLInputElement>(null);
  const readToken = useRef(0);
  const [readingFile, setReadingFile] = useState<string | null>(null);
  const submittingImportRef = useRef(false);
  const [submittingImport, setSubmittingImport] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const { canInstall, promptInstall } = useInstallPrompt();

  const tabLabel = (value: SettingsTab) =>
    value === 'appearance'
      ? s.general
      : value === 'reminders'
        ? s.reminders
        : value === 'data'
          ? s.data
          : s.helpAbout;

  // Lazy: recovery history is up to 10 full task-set checkpoints;
  // loading it on every settings open (any tab) clones megabytes for
  // a folded section. It loads when the fold first opens (force),
  // and refreshes after import/restore only once already loaded.
  const refreshRecovery = useCallback(async (force = false) => {
    if (unavailable) return;
    if (!force && !recoveryLoaded) return;
    try {
      const points = await store.getState().getRecoveryPoints();
      setRecovery(points);
      setRecoveryLoaded(true);
    } catch {
      setRecovery([]);
      setRecoveryLoaded(true);
    }
  }, [store, unavailable, recoveryLoaded]);

  const refreshStorage = useCallback(async () => {
    try {
      const estimate = navigator.storage?.estimate
        ? await navigator.storage.estimate()
        : null;
      const persistent = navigator.storage?.persisted
        ? await navigator.storage.persisted()
        : null;
      setStorageInfo({
        usage: estimate?.usage ?? null,
        quota: estimate?.quota ?? null,
        persistent,
      });
    } catch {
      setStorageInfo({ usage: null, quota: null, persistent: null });
    }
  }, []);

  useEffect(() => {
    void refreshStorage();
  }, [refreshStorage]);

  useEffect(() => {
    // Both panels render diagnostics fields: Data (full section) and
    // Help (version line). Fetching only on Data left Help showing '—'
    // unless Data had been visited first in the same mount.
    if (tab !== 'data' && tab !== 'help') return;
    let cancelled = false;
    void store
      .getState()
      .collectDiagnostics()
      .then((report) => {
        if (!cancelled) setDiagnostics(report);
      });
    return () => {
      cancelled = true;
    };
  }, [store, tab]);

  const selectedRecovery = recovery.find((point) => point.id === selectedPoint) ?? null;
  const historyIds = useMemo(
    () => recovery.map((point) => (typeof point.id === 'string' ? point.id : null)),
    [recovery],
  );

  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    const token = ++readToken.current;
    setReadingFile(file.name);
    try {
      if (file.size > TASK_BACKUP_MAX_BYTES) throw new Error('backup too large');
      const text = await file.text();
      if (token !== readToken.current) return;
      const preview = store.getState().prepareImport(file.name, text);
      setImportState({
        preview,
        text,
        mode: 'replace',
        riskConfirmed: false,
        snapshotDownloaded: false,
      });
    } catch {
      if (token === readToken.current) showToast(s.importFailed, { tone: 'error' });
    } finally {
      if (token === readToken.current) setReadingFile(null);
    }
  };

  // Merge keeps both sides of a same-name conflict; there is no
  // strategy picker, so the counts are just "all of them, appended".
  const mergeCounts = useMemo(() => {
    if (!importState) return null;
    const added = importState.preview.parsed.tasks.length;
    return { added, after: importState.preview.currentCount + added };
  }, [importState]);

  const submitImport = async () => {
    // Double-submit guard: the snapshot/apply steps are async; a
    // second click must not re-enter and double-apply the import.
    if (!importState || submittingImportRef.current) return;
    submittingImportRef.current = true;
    setSubmittingImport(true);
    try {
      await submitImportImpl();
    } finally {
      submittingImportRef.current = false;
      setSubmittingImport(false);
    }
  };

  const submitImportImpl = async () => {
    if (!importState) return;
    const { preview, mode } = importState;
    if (preview.parsed.checksumStatus === 'invalid' && !importState.riskConfirmed) {
      setImportState({ ...importState, riskConfirmed: true });
      return;
    }
    if (mode === 'replace' && preview.currentCount > 0 && !importState.snapshotDownloaded) {
      const downloaded = await store.getState().downloadPreImportSnapshot();
      if (!downloaded) return;
      if (store.getState().revision !== preview.reviewedRevision) {
        const rebuilt = store.getState().prepareImport(preview.fileName, importState.text);
        setImportState({
          ...importState,
          preview: rebuilt,
          mode: 'replace',
          snapshotDownloaded: true,
        });
        showToast(s.staleImport, { tone: 'error' });
        return;
      }
      setImportState({ ...importState, snapshotDownloaded: true });
      return;
    }
    const result = await store
      .getState()
      .applyImport(preview, mode);
    if (result === 'ok') {
      setImportState(null);
      void refreshRecovery();
    } else if (result === 'stale') {
      const rebuilt = store.getState().prepareImport(preview.fileName, importState.text);
      setImportState({
        ...importState,
        preview: rebuilt,
        mode: 'replace',
        riskConfirmed: false,
        snapshotDownloaded: false,
      });
    }
  };

  const toggleNotifications = async (enabled: boolean) => {
    if (!enabled) {
      await store.getState().setNotificationsEnabled(false);
      return;
    }
    if (typeof Notification === 'undefined') {
      showToast(s.notificationUnsupported, { tone: 'error' });
      return;
    }
    const permission =
      Notification.permission === 'default'
        ? await Notification.requestPermission()
        : Notification.permission;
    if (permission !== 'granted') {
      showToast(s.notificationDenied, { tone: 'error' });
      await store.getState().setNotificationsEnabled(false);
      return;
    }
    await store.getState().setNotificationsEnabled(true);
  };

  const integrityLabel =
    importState?.preview.parsed.checksumStatus === 'valid'
      ? s.integrityValid
      : importState?.preview.parsed.checksumStatus === 'invalid'
        ? s.integrityInvalid
        : importState?.preview.parsed.checksumStatus === 'missing'
          ? s.integrityMissing
          : s.integrityUnavailable;

  return {
    s, language, tasks, revision, lastBackupAt, accent,
    notificationsEnabled, reminderSound, reminderVibration, store,
    themePreference, setThemePreference, closeSettings, openSettings,
    setPaletteOpen, unavailable, freshness, completedCount, recovery,
    recoveryLoaded, selectedPoint, setSelectedPoint, restoreConfirmed,
    setRestoreConfirmed, previewRows, setPreviewRows, storageInfo,
    diagnostics, importState, setImportState,
    confirm, setConfirm, clearWord, setClearWord,
    importInput, readToken, readingFile,
    setReadingFile, updateStatus, setUpdateStatus, canInstall,
    promptInstall, tabLabel, refreshRecovery, selectedRecovery,
    historyIds, onImportFile, mergeCounts, submitImport, submittingImport,
    toggleNotifications, integrityLabel, refreshStorage,
  };
}

export type SettingsState = ReturnType<typeof useSettingsState>;
