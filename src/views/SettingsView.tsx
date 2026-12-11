import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RecoveryCheckpoint } from '../data/repository';
import {
  formatNumber,
  formatTasksCount,
  useLanguageStore,
  useStrings,
  type Language,
} from '../i18n/ui';
import { useTaskStore } from '../store/tasks';
import { currentBackupFreshness } from '../store/selectors';
import { useThemeStore, type ThemePreference } from '../store/theme';
import { showToast } from '../store/toast';
import { useUiStore, type SettingsTab } from '../store/ui';
import { ChevronLeftIcon } from '../components/icons';
import { SelectField } from '../components/Pickers';
import { checkForUpdate, useInstallPrompt } from '../pwa';
import styles from './SettingsView.module.css';
import { formatBytes, Switch } from './settings/controls';
import {
  SettingsDialogs,
  type ConfirmState,
  type ImportDialogState,
  type ViewsImportState,
} from './settings/SettingsDialogs';

const TABS: SettingsTab[] = ['appearance', 'data', 'experience', 'cleanup', 'help'];

export function SettingsView({ tab }: { tab: SettingsTab }) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  const status = useTaskStore((st) => st.status);
  const tasks = useTaskStore((st) => st.tasks);
  const savedViews = useTaskStore((st) => st.savedViews);
  const revision = useTaskStore((st) => st.revision);
  const lastBackupAt = useTaskStore((st) => st.lastBackupAt);
  const backupCoverage = useTaskStore((st) => st.backupCoverage);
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

  const freshness = currentBackupFreshness({
    tasks,
    revision,
    lastBackupAt,
    backupCoverage,
  });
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
  const [viewsImport, setViewsImport] = useState<ViewsImportState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [clearWord, setClearWord] = useState('');
  const [renamingView, setRenamingView] = useState<{ id: string; name: string } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const viewsInput = useRef<HTMLInputElement>(null);
  const readToken = useRef(0);
  const [readingFile, setReadingFile] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const { canInstall, promptInstall } = useInstallPrompt();

  const tabLabel = (value: SettingsTab) =>
    value === 'appearance'
      ? s.appearance
      : value === 'data'
        ? s.data
        : value === 'experience'
          ? s.experience
          : value === 'cleanup'
            ? s.cleanup
            : s.help;

  const refreshRecovery = useCallback(async () => {
    if (unavailable) return;
    try {
      const points = await store.getState().getRecoveryPoints();
      setRecovery(points);
      setRecoveryLoaded(true);
    } catch {
      setRecovery([]);
      setRecoveryLoaded(true);
    }
  }, [store, unavailable]);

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
    void refreshRecovery();
    void refreshStorage();
  }, [refreshRecovery, refreshStorage]);

  useEffect(() => {
    if (tab !== 'help') return;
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
      const text = await file.text();
      if (token !== readToken.current) return;
      const preview = store.getState().prepareImport(file.name, text);
      setImportState({
        preview,
        text,
        mode: 'replace',
        conflictDefault: 'keep',
        actions: new Map(),
        riskConfirmed: false,
        snapshotDownloaded: false,
        conflictRows: 100,
      });
    } catch {
      if (token === readToken.current) showToast(s.importFailed, { tone: 'error' });
    } finally {
      if (token === readToken.current) setReadingFile(null);
    }
  };

  const onViewsFile = async (file: File | undefined) => {
    if (!file) return;
    const token = ++readToken.current;
    setReadingFile(file.name);
    try {
      const text = await file.text();
      if (token !== readToken.current) return;
      const prepared = store.getState().prepareSavedViewsImport(text);
      setViewsImport({ ...prepared, text });
    } catch {
      if (token === readToken.current) showToast(s.importFailed, { tone: 'error' });
    } finally {
      if (token === readToken.current) setReadingFile(null);
    }
  };

  const mergeCounts = useMemo(() => {
    if (!importState) return null;
    const { preview, conflictDefault, actions } = importState;
    let added = 0;
    let skipped = 0;
    let replaced = 0;
    let kept = 0;
    preview.parsed.tasks.forEach((_, index) => {
      if (!preview.conflictIndexes.includes(index)) {
        added += 1;
        return;
      }
      const action = actions.get(index) ?? conflictDefault;
      if (action === 'skip') skipped += 1;
      else if (action === 'replace') {
        replaced += 1;
        added += 1;
      } else {
        kept += 1;
        added += 1;
      }
    });
    return {
      added,
      skipped,
      replaced,
      kept,
      after: preview.currentCount - replaced + added,
    };
  }, [importState]);

  const submitImport = async () => {
    if (!importState) return;
    const { preview, mode } = importState;
    if (preview.parsed.checksumStatus === 'invalid' && !importState.riskConfirmed) {
      setImportState({ ...importState, riskConfirmed: true });
      return;
    }
    if (mode === 'replace' && preview.currentCount > 0 && !importState.snapshotDownloaded) {
      await store.getState().downloadPreImportSnapshot();
      if (store.getState().revision !== preview.reviewedRevision) {
        const rebuilt = store.getState().prepareImport(preview.fileName, importState.text);
        setImportState({
          ...importState,
          preview: rebuilt,
          mode: 'replace',
          actions: new Map(),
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
      .applyImport(preview, mode, importState.conflictDefault, importState.actions);
    if (result === 'ok') {
      setImportState(null);
      void refreshRecovery();
    } else if (result === 'stale') {
      const rebuilt = store.getState().prepareImport(preview.fileName, importState.text);
      setImportState({
        ...importState,
        preview: rebuilt,
        mode: 'replace',
        actions: new Map(),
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

  return (
    <main className={styles.scroll} id="mainContent" tabIndex={-1}>
      <div className={styles.head}>
        <button type="button" className={styles.back} onClick={closeSettings}>
          <ChevronLeftIcon /> {s.back}
        </button>
        <div className={styles.eyebrow}>{s.settingsData}</div>
        <h1>{tabLabel(tab)}</h1>
      </div>

      <div className={styles.tabs} role="tablist" aria-label={s.settingsData}>
        {TABS.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            id={`settings-tab-${value}`}
            aria-selected={tab === value}
            aria-controls={`settings-panel-${value}`}
            tabIndex={tab === value ? 0 : -1}
            className={tab === value ? styles.tabActive : ''}
            onClick={() => openSettings(value)}
            onKeyDown={(e) => {
              const index = TABS.indexOf(value);
              let next: SettingsTab | null = null;
              if (e.key === 'ArrowRight') next = TABS[(index + 1) % TABS.length] as SettingsTab;
              if (e.key === 'ArrowLeft')
                next = TABS[(index - 1 + TABS.length) % TABS.length] as SettingsTab;
              if (e.key === 'Home') next = TABS[0] as SettingsTab;
              if (e.key === 'End') next = TABS[TABS.length - 1] as SettingsTab;
              if (next) {
                e.preventDefault();
                openSettings(next);
                window.requestAnimationFrame(() =>
                  document.getElementById(`settings-tab-${next}`)?.focus(),
                );
              }
            }}
          >
            {tabLabel(value)}
          </button>
        ))}
      </div>

      <section
        role="tabpanel"
        id={`settings-panel-${tab}`}
        aria-labelledby={`settings-tab-${tab}`}
        className={styles.panel}
      >
        {tab === 'appearance' && (
          <div className={styles.group}>
            <div className={styles.row}>
              <span>{s.language}</span>
              <SelectField
                label={s.language}
                variant="value"
                value={language}
                disabled={unavailable}
                options={[
                  { value: 'zh-CN', label: '简体中文' },
                  { value: 'en', label: 'English' },
                ]}
                onChange={(next) => void store.getState().setLanguage(next as Language)}
              />
            </div>
            <div className={styles.row}>
              <span>{s.theme}</span>
              <SelectField
                label={s.theme}
                variant="value"
                value={themePreference}
                options={[
                  { value: 'system', label: s.themeSystem },
                  { value: 'light', label: s.themeLight },
                  { value: 'dark', label: s.themeDark },
                ]}
                onChange={(next) => setThemePreference(next as ThemePreference)}
              />
            </div>
            <div className={styles.row}>
              <span>{s.accent}</span>
              <label className={styles.accentChoice}>
                <input
                  type="radio"
                  name="accent"
                  value="pine"
                  checked={accent === 'pine'}
                  onChange={() => store.getState().setAccent('pine')}
                />
                <i aria-hidden />
                {s.accentPine}
              </label>
            </div>
          </div>
        )}

        {tab === 'data' && (
          <>
            {readingFile && (
              <div className={styles.group} role="status">
                <div className={styles.row}>
                  <span>
                    {s.readingFile}
                    <small>{readingFile}</small>
                  </span>
                  <button
                    type="button"
                    className={styles.button}
                    onClick={() => {
                      readToken.current += 1;
                      setReadingFile(null);
                    }}
                  >
                    {s.cancel}
                  </button>
                </div>
              </div>
            )}
            <div className={styles.group}>
              <div className={styles.row}>
                <span>
                  {freshness.state === 'empty'
                    ? s.backupEmpty
                    : freshness.state === 'fresh'
                      ? s.backupFresh
                    : freshness.state === 'due-unknown'
                      ? s.backupUnknown
                      : s.backupDue}
                  <small>
                    {s.lastBackup} ·{' '}
                    {lastBackupAt
                      ? new Date(lastBackupAt).toLocaleString(language)
                      : s.never}
                  </small>
                </span>
                <span className={freshness.due ? styles.dueDot : styles.freshDot} aria-hidden />
              </div>
              <button
                type="button"
                className={styles.actionRow}
                disabled={unavailable}
                onClick={() => void store.getState().exportBackup()}
              >
                {s.exportBackup}
              </button>
              <button
                type="button"
                className={styles.actionRow}
                disabled={unavailable}
                onClick={() => void store.getState().exportCsv()}
              >
                {s.exportCsv}
              </button>
              <button
                type="button"
                className={styles.actionRow}
                disabled={unavailable}
                onClick={() => void store.getState().exportSavedViews()}
              >
                {s.exportViews}
              </button>
              <button
                type="button"
                className={styles.actionRow}
                disabled={unavailable}
                onClick={() => importInput.current?.click()}
              >
                {s.importBackup}
              </button>
              <button
                type="button"
                className={styles.actionRow}
                disabled={unavailable}
                onClick={() => viewsInput.current?.click()}
              >
                {s.importViews}
              </button>
              <button
                type="button"
                className={styles.actionRow}
                onClick={() => store.getState().exportEmergencyBackup()}
              >
                {s.emergencyBackup}
              </button>
              <input
                ref={importInput}
                type="file"
                accept="application/json,.json"
                hidden
                aria-label={s.importBackup}
                onChange={(e) => {
                  void onImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <input
                ref={viewsInput}
                type="file"
                accept="application/json,.json"
                hidden
                aria-label={s.importViews}
                onChange={(e) => {
                  void onViewsFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            <h2 className={styles.sectionTitle}>{s.storage}</h2>
            <div className={styles.group}>
              <div className={styles.row}>
                <span>{s.storageUsage}</span>
                <span className={styles.value}>
                  {formatBytes(storageInfo.usage, language)}
                  {storageInfo.quota !== null && ` / ${formatBytes(storageInfo.quota, language)}`}
                </span>
              </div>
              <div className={styles.row}>
                <span>
                  {storageInfo.persistent ? s.storagePersistent : s.storageBestEffort}
                </span>
                {!storageInfo.persistent && (
                  <button
                    type="button"
                    className={styles.textBtn}
                    disabled={!navigator.storage?.persist}
                    onClick={() =>
                      void navigator.storage
                        ?.persist()
                        .then(() => refreshStorage())
                        .catch(() => undefined)
                    }
                  >
                    {s.requestPersistence}
                  </button>
                )}
              </div>
            </div>

            <h2 className={styles.sectionTitle}>{s.recoveryPoints}</h2>
            <div className={styles.group}>
              {recoveryLoaded && recovery.length === 0 && (
                <div className={styles.row}>
                  <span className={styles.muted}>{s.noRecoveryPoints}</span>
                </div>
              )}
              {recovery.map((point) => (
                <div key={point.id} className={styles.recoveryRow}>
                  <label>
                    <input
                      type="radio"
                      name="recovery-point"
                      checked={selectedPoint === point.id}
                      disabled={unavailable}
                      onChange={() => {
                        setSelectedPoint(point.id);
                        setRestoreConfirmed(false);
                        setPreviewRows(100);
                      }}
                    />
                    <span>
                      {new Date(point.createdAt).toLocaleString(language)}
                      <small>
                        {formatTasksCount(language, point.tasks.length)}
                      </small>
                    </span>
                  </label>
                  <button
                    type="button"
                    className={styles.textBtn}
                    onClick={() => store.getState().exportRecoveryPoint(point)}
                  >
                    {s.exportRecoveryPoint}
                  </button>
                </div>
              ))}
              {selectedRecovery && (
                <div className={styles.recoveryDetail}>
                  <details>
                    <summary>
                      {formatTasksCount(language, selectedRecovery.tasks.length)}
                    </summary>
                    <ul className={styles.previewList}>
                      {selectedRecovery.tasks.slice(0, previewRows).map((task) => (
                        <li key={task.id}>
                          <span>{task.name}</span>
                          <small>{task.completed ? s.completed : s.inProgress}</small>
                        </li>
                      ))}
                    </ul>
                    {selectedRecovery.tasks.length > previewRows && (
                      <button
                        type="button"
                        className={styles.textBtn}
                        onClick={() => setPreviewRows((n) => n + 100)}
                      >
                        {s.showMore}
                      </button>
                    )}
                  </details>
                  <label className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={restoreConfirmed}
                      onChange={(e) => setRestoreConfirmed(e.target.checked)}
                    />
                    {s.confirmRestore}
                  </label>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    disabled={!restoreConfirmed || unavailable}
                    aria-disabled={!restoreConfirmed || unavailable}
                    onClick={() =>
                      void store
                        .getState()
                        .restoreRecoveryPoint(selectedRecovery.id, revision, historyIds)
                        .then((result) => {
                          if (result === 'ok') {
                            setSelectedPoint(null);
                            setRestoreConfirmed(false);
                            void refreshRecovery();
                          } else {
                            void refreshRecovery();
                          }
                        })
                    }
                  >
                    {s.restore}
                  </button>
                </div>
              )}
              {recovery.length > 0 && (
                <button
                  type="button"
                  className={`${styles.actionRow} ${styles.dangerText}`}
                  disabled={unavailable}
                  onClick={() => setConfirm({ kind: 'clear-history' })}
                >
                  {s.clearRecoveryHistory}
                </button>
              )}
            </div>
          </>
        )}

        {tab === 'experience' && (
          <>
            <div className={styles.group}>
              <div className={styles.row}>
                <span>{s.notifications}</span>
                <Switch
                  checked={notificationsEnabled}
                  disabled={unavailable}
                  label={notificationsEnabled ? s.disableNotifications : s.enableNotifications}
                  onChange={(next) => void toggleNotifications(next)}
                />
              </div>
              <div className={styles.row}>
                <span>{s.sound}</span>
                <Switch
                  checked={reminderSound}
                  label={s.sound}
                  onChange={(next) => store.getState().setReminderSound(next)}
                />
              </div>
              <div className={styles.row}>
                <span>{s.vibration}</span>
                <Switch
                  checked={reminderVibration}
                  label={s.vibration}
                  onChange={(next) => store.getState().setReminderVibration(next)}
                />
              </div>
            </div>

            <h2 className={styles.sectionTitle}>
              {s.manageSavedViews}
              <span>
                {formatNumber(language, savedViews.length)}/{formatNumber(language, 12)} {s.viewCount}
              </span>
            </h2>
            <div className={styles.group}>
              {savedViews.length === 0 && (
                <div className={styles.row}>
                  <span className={styles.muted}>{s.savedViews} · 0</span>
                </div>
              )}
              {savedViews.map((view, index) => (
                <div key={view.id} className={styles.viewRow}>
                  {renamingView?.id === view.id ? (
                    <form
                      className={styles.renameForm}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void store.getState().renameView(view.id, renamingView.name);
                        setRenamingView(null);
                      }}
                    >
                      <input
                        value={renamingView.name}
                        maxLength={48}
                        aria-label={s.renameView}
                        /* eslint-disable-next-line jsx-a11y/no-autofocus -- inline edit invoked by the user */
                        autoFocus
                        onChange={(e) =>
                          setRenamingView({ id: view.id, name: e.target.value })
                        }
                      />
                      <button type="submit" className={styles.textBtn}>
                        {s.save}
                      </button>
                      <button
                        type="button"
                        className={styles.textBtn}
                        onClick={() => setRenamingView(null)}
                      >
                        {s.cancel}
                      </button>
                    </form>
                  ) : (
                    <>
                      <span className={styles.viewName}>
                        {view.name}
                        {view.searchQuery && <small>{view.searchQuery}</small>}
                      </span>
                      <span className={styles.rowTools}>
                        <button
                          type="button"
                          aria-label={`${s.moveUp}: ${view.name}`}
                          disabled={index === 0 || unavailable}
                          onClick={() => void store.getState().reorderView(view.id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`${s.moveDown}: ${view.name}`}
                          disabled={index === savedViews.length - 1 || unavailable}
                          onClick={() => void store.getState().reorderView(view.id, 1)}
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className={styles.textBtn}
                          disabled={unavailable}
                          onClick={() => setRenamingView({ id: view.id, name: view.name })}
                        >
                          {s.renameView}
                        </button>
                        <button
                          type="button"
                          className={`${styles.textBtn} ${styles.dangerText}`}
                          disabled={unavailable}
                          onClick={() => setConfirm({ kind: 'delete-view', view })}
                        >
                          {s.delete}
                        </button>
                      </span>
                    </>
                  )}
                </div>
              ))}
            </div>
            {tasks.length === 0 && !unavailable && (
              <div className={styles.group}>
                <button
                  type="button"
                  className={styles.actionRow}
                  onClick={() => void store.getState().addExampleTasks()}
                >
                  {s.addExampleTasks}
                </button>
              </div>
            )}
          </>
        )}

        {tab === 'cleanup' && (
          <div className={styles.group}>
            <div className={styles.row}>
              <span id="cleanup-status">
                {completedCount > 0
                  ? formatTasksCount(language, completedCount)
                  : s.nothingToClean}
              </span>
            </div>
            <button
              type="button"
              className={styles.actionRow}
              disabled={unavailable || completedCount === 0}
              aria-disabled={unavailable || completedCount === 0}
              aria-describedby="cleanup-status"
              onClick={() => void store.getState().archiveCompleted()}
            >
              {s.archiveCompleted}
            </button>
            <button
              type="button"
              className={`${styles.actionRow} ${styles.dangerText}`}
              disabled={unavailable || completedCount === 0}
              aria-disabled={unavailable || completedCount === 0}
              aria-describedby="cleanup-status"
              onClick={() => setConfirm({ kind: 'clear-completed' })}
            >
              {s.clearCompleted}
            </button>
            <button
              type="button"
              className={`${styles.actionRow} ${styles.dangerText}`}
              disabled={unavailable}
              onClick={() => {
                setClearWord('');
                setConfirm({ kind: 'clear-all' });
              }}
            >
              {s.clearAllData}
            </button>
          </div>
        )}

        {tab === 'help' && (
          <>
            <div className={styles.group}>
              {[
                ['Ctrl/⌘ K', s.shortcutCapture],
                ['Ctrl I', s.shortcutEditor],
                ['Ctrl P', s.shortcutPalette],
                ['Ctrl M', s.shortcutSettings],
                ['Ctrl/⌘ Z', s.shortcutUndo],
              ].map(([keys, label]) => (
                <div key={keys} className={styles.row}>
                  <span>{label}</span>
                  <kbd>{keys}</kbd>
                </div>
              ))}
              <button
                type="button"
                className={styles.actionRow}
                disabled={unavailable}
                onClick={() => setPaletteOpen(true)}
              >
                {s.paletteCommands}
              </button>
            </div>
            <h2 className={styles.sectionTitle}>{s.helpCapture}</h2>
            <div className={styles.group}>
              {[s.helpCaptureExample, s.helpCaptureDate, s.helpCaptureTime, s.helpCaptureTagProject].map(
                (line) => (
                  <div key={line} className={styles.row}>
                    <span>{line}</span>
                  </div>
                ),
              )}
            </div>
            <h2 className={styles.sectionTitle}>{s.helpSearch}</h2>
            <div className={styles.group}>
              <div className={styles.row}>
                <span>{s.helpSearchExample}</span>
              </div>
            </div>
            <h2 className={styles.sectionTitle}>{s.helpRules}</h2>
            <div className={styles.group}>
              {[s.helpRecurrence, s.helpReminder].map((line) => (
                <div key={line} className={styles.row}>
                  <span>{line}</span>
                </div>
              ))}
            </div>
            <h2 className={styles.sectionTitle}>{s.diagnostics}</h2>
            <div className={styles.group}>
              <div className={styles.row}>
                <span>{s.diagnosticsVersion}</span>
                <span className={styles.value}>{diagnostics?.appVersion ?? '—'}</span>
              </div>
              <div className={`${styles.row} ${styles.uaRow}`}>
                <span>{s.diagnosticsBrowser}</span>
                <span className={styles.uaValue} data-testid="diagnostics-user-agent">
                  {diagnostics?.browser.userAgent ?? '—'}
                </span>
              </div>
              <div className={styles.row}>
                <span>{s.diagnosticsOnline}</span>
                <span className={styles.value}>
                  {diagnostics ? (diagnostics.browser.online ? s.online : s.offline) : '—'}
                </span>
              </div>
              <div className={styles.row}>
                <span>{s.diagnosticsStorage}</span>
                <span className={styles.value}>
                  {diagnostics
                    ? diagnostics.storage.available
                      ? s.available
                      : s.unavailable
                    : '—'}
                </span>
              </div>
              <button
                type="button"
                className={styles.actionRow}
                onClick={() => {
                  setUpdateStatus(s.checkingUpdate);
                  void checkForUpdate().then((result) =>
                    setUpdateStatus(
                      result === 'ready'
                        ? s.updateReady
                        : result === 'latest'
                          ? s.updateLatest
                          : result,
                    ),
                  );
                }}
              >
                {s.checkForUpdate}
                {updateStatus ? <span className={styles.value}>{updateStatus}</span> : null}
              </button>
              {canInstall && (
                <button
                  type="button"
                  className={styles.actionRow}
                  onClick={() => void promptInstall()}
                >
                  {s.installApp}
                </button>
              )}
              <button
                type="button"
                className={styles.actionRow}
                disabled={!diagnostics}
                onClick={() => {
                  if (!diagnostics) return;
                  const blob = new Blob([JSON.stringify(diagnostics, null, 2)], {
                    type: 'application/json',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `task-tracer-diagnostics-${diagnostics.appVersion}.json`;
                  a.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                {s.exportDiagnostics}
              </button>
            </div>
          </>
        )}
      </section>

      <SettingsDialogs
        importState={importState}
        setImportState={setImportState}
        mergeCounts={mergeCounts}
        integrityLabel={integrityLabel}
        submitImport={submitImport}
        viewsImport={viewsImport}
        setViewsImport={setViewsImport}
        confirm={confirm}
        setConfirm={setConfirm}
        clearWord={clearWord}
        setClearWord={setClearWord}
        historyIds={historyIds}
        refreshRecovery={refreshRecovery}
      />
    </main>
  );
}
