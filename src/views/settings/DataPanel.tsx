import { formatTasksCount } from '../../i18n/ui';
import { DownloadIcon } from '../../components/icons';
import styles from '../SettingsView.module.css';
import { formatBytes } from './controls';
import type { SettingsState } from './useSettingsState';

/** Settings "data" tab markup; state lives in useSettingsState. */
export function DataPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, readingFile, readToken, setReadingFile, freshness, lastBackupAt, language,
    unavailable, store, importInput, viewsInput, onImportFile, onViewsFile,
    storageInfo, refreshStorage, recoveryLoaded, recovery, selectedPoint,
    setSelectedPoint, setRestoreConfirmed, setPreviewRows, selectedRecovery,
    previewRows, restoreConfirmed, revision, historyIds, refreshRecovery,
    setConfirm,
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
              ? new Date(lastBackupAt).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })
              : s.never}
          </small>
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
        className={`${styles.actionRow} ${styles.downloadRow}`}
        disabled={unavailable}
        onClick={() => void store.getState().exportCsv()}
      >
        {s.exportCsv}
        <span className={styles.downloadIcon} aria-hidden>
          <DownloadIcon />
        </span>
      </button>
      <button
        type="button"
        className={`${styles.actionRow} ${styles.downloadRow}`}
        disabled={unavailable}
        onClick={() => void store.getState().exportSavedViews()}
      >
        {s.exportViews}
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
        className={styles.actionRow}
        disabled={unavailable}
        onClick={() => viewsInput.current?.click()}
      >
        {s.importViews}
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
              {new Date(point.createdAt).toLocaleString(language, { dateStyle: 'medium', timeStyle: 'short' })}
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
  );
}
