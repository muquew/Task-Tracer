import { formatLastBackup, formatTasksCount } from '../../i18n/ui';
import { DownloadIcon } from '../../components/icons';
import styles from '../SettingsView.module.css';
import { formatBytes } from './controls';
import type { SettingsState } from './useSettingsState';
import { showToast } from '../../store/toast';

/**
 * Settings "data" tab: backup/import, storage, cleanup, and the
 * folded recovery-points and diagnostics sections at the bottom.
 * State lives in useSettingsState.
 */
export function DataPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, readingFile, readToken, setReadingFile, freshness, language, tasks,
    unavailable, store, importInput, onImportFile,
    storageInfo, refreshStorage, recoveryLoaded, recovery, selectedPoint,
    setSelectedPoint, setRestoreConfirmed, setPreviewRows, selectedRecovery,
    previewRows, restoreConfirmed, revision, historyIds, refreshRecovery,
    setConfirm, setClearWord, completedCount, diagnostics,
  } = ctx;
  return (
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
            className={styles.textBtn}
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
    <h2 className={styles.sectionTitle}>{s.backup}</h2>
    <div className={styles.group}>
      <div className={styles.row}>
        <span>
          {tasks.length === 0
            ? s.backupEmpty
            : formatLastBackup(language, freshness.daysAgo)}
        </span>
        <span className={freshness.due ? styles.dueDot : styles.freshDot} aria-hidden />
      </div>
      <button
        type="button"
        className={`${styles.actionRow} ${styles.downloadRow}`}
        disabled={unavailable}
        onClick={() => void store.getState().exportBackup()}
      >
        {s.exportBackup}
        <span className={styles.downloadIcon} aria-hidden>
          <DownloadIcon />
        </span>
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
        className={`${styles.actionRow} ${styles.downloadRow}`}
        onClick={() => store.getState().exportEmergencyBackup()}
      >
        {s.emergencyBackup}
        <span className={styles.downloadIcon} aria-hidden>
          <DownloadIcon />
        </span>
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
    </div>

    <details className={styles.fold}>
      <summary>{s.storage}</summary>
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
    </details>

    <h2 className={styles.sectionTitle}>
      {s.cleanup}
      <span id="cleanup-status">
        {completedCount > 0
          ? formatTasksCount(language, completedCount)
          : s.nothingToClean}
      </span>
    </h2>
    <div className={styles.group}>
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

    <details
      className={styles.fold}
      onToggle={(e) => {
        if (e.currentTarget.open) void refreshRecovery(true);
      }}
    >
      <summary>{s.recoveryPoints}</summary>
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
                {new Date(point.createdAt).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}
                <small>
                  {formatTasksCount(language, Array.isArray(point.tasks) ? point.tasks.length : 0)}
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
                {formatTasksCount(language, Array.isArray(selectedRecovery.tasks) ? selectedRecovery.tasks.length : 0)}
              </summary>
              <ul className={styles.previewList}>
                {(Array.isArray(selectedRecovery.tasks) ? selectedRecovery.tasks : []).slice(0, previewRows).map((task) => (
                  <li key={task.id}>
                    <span>{task.name}</span>
                    <small>{task.completed ? s.completed : s.inProgress}</small>
                  </li>
                ))}
              </ul>
              {Array.isArray(selectedRecovery.tasks) && selectedRecovery.tasks.length > previewRows && (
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
    </details>

    <details className={styles.fold}>
      <summary>{s.diagnostics}</summary>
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
          disabled={!diagnostics}
          onClick={() => {
            if (!diagnostics) return;
            try {
              const blob = new Blob([JSON.stringify(diagnostics, null, 2)], {
                type: 'application/json',
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `task-tracer-diagnostics-${diagnostics.appVersion}.json`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch {
              showToast(s.storageUnavailable, { tone: 'error' });
            }
          }}
        >
          {s.exportDiagnostics}
        </button>
      </div>
    </details>
  </>
  );
}
