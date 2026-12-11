import * as Dialog from '@radix-ui/react-dialog';
import { formatNumber, formatTasksCount, useLanguageStore, useStrings } from '../../i18n/ui';
import { useTaskStore, type ImportPreview } from '../../store/tasks';
import { XIcon } from '../../components/icons';
import { isPickerOpen } from '../../components/Pickers';
import sheet from '../../components/Sheet.module.css';
import styles from '../SettingsView.module.css';

/** Dialog state shapes owned here; SettingsView holds the state. */
export interface ImportDialogState {
  preview: ImportPreview;
  text: string;
  mode: 'replace' | 'merge';
  riskConfirmed: boolean;
  snapshotDownloaded: boolean;
}

export type ConfirmState =
  | { kind: 'clear-completed' }
  | { kind: 'clear-history' }
  | { kind: 'clear-all' }
  | null;

interface MergeCounts {
  added: number;
  after: number;
}

interface Props {
  importState: ImportDialogState | null;
  setImportState: (next: ImportDialogState | null) => void;
  mergeCounts: MergeCounts | null;
  integrityLabel: string;
  submitImport: () => Promise<void>;
  submittingImport: boolean;
  confirm: ConfirmState;
  setConfirm: (next: ConfirmState) => void;
  clearWord: string;
  setClearWord: (next: string) => void;
  historyIds: (string | null)[];
  refreshRecovery: () => Promise<void>;
}

/**
 * The two settings dialogs (task import, destructive confirm).
 * Pure presentation over state owned by
 * SettingsView; store actions are called directly for apply steps.
 */
export function SettingsDialogs({
  importState,
  setImportState,
  mergeCounts,
  integrityLabel,
  submitImport,
  submittingImport,
  confirm,
  setConfirm,
  clearWord,
  setClearWord,
  historyIds,
  refreshRecovery,
}: Props) {
  const s = useStrings();
  const language = useLanguageStore((st) => st.language);
  return (
    <>
      <Dialog.Root
        open={importState !== null}
        onOpenChange={(open) => {
          if (!open) setImportState(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content
          className={sheet.sheet}
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            if (isPickerOpen()) e.preventDefault();
          }}
        >
            <div className={sheet.head}>
              <Dialog.Title>{s.importTitle}</Dialog.Title>
              <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
                <XIcon />
              </Dialog.Close>
            </div>
            {importState && (
              <>
                <div className={sheet.body}>
                  <p className={styles.fileName}>{importState.preview.fileName}</p>
                  <dl className={styles.stats}>
                    <div>
                      <dt>{s.importCount}</dt>
                      <dd>{formatNumber(language, importState.preview.parsed.tasks.length)}</dd>
                    </div>
                    <div>
                      <dt>{s.conflictCount}</dt>
                      <dd>{formatNumber(language, importState.preview.conflictIndexes.length)}</dd>
                    </div>
                    <div>
                      <dt>{s.sourceVersion}</dt>
                      <dd>{importState.preview.parsed.sourceVersion || '—'}</dd>
                    </div>
                    <div>
                      <dt>{s.duplicateIds}</dt>
                      <dd>{formatNumber(language, importState.preview.duplicateIds.length)}</dd>
                    </div>
                  </dl>
                  <p
                    className={
                      importState.preview.parsed.checksumStatus === 'invalid'
                        ? styles.warning
                        : styles.muted
                    }
                    role="status"
                  >
                    {integrityLabel}
                  </p>
                  {importState.preview.parsed.truncatedTaskCount > 0 && (
                    <p className={styles.warning} role="status">
                      {s.importTruncated.replace(
                        '{count}',
                        formatNumber(language, importState.preview.parsed.truncatedTaskCount),
                      )}
                    </p>
                  )}
                  {importState.preview.duplicateNames.length > 0 && (
                    <p className={styles.muted}>
                      {s.duplicateNames}: {importState.preview.duplicateNames.join(', ')}
                    </p>
                  )}
                  <fieldset className={styles.fieldset}>
                    <legend>{s.importTitle}</legend>
                    <label>
                      <input
                        type="radio"
                        name="import-mode"
                        checked={importState.mode === 'replace'}
                        onChange={() =>
                          setImportState({ ...importState, mode: 'replace', snapshotDownloaded: false })
                        }
                      />
                      {s.importReplace}
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="import-mode"
                        checked={importState.mode === 'merge'}
                        onChange={() => setImportState({ ...importState, mode: 'merge' })}
                      />
                      {s.importMerge}
                    </label>
                  </fieldset>
                  {importState.mode === 'merge' && mergeCounts && (
                    <p className={styles.muted} role="status">
                      +{formatNumber(language, mergeCounts.added)} ·{' '}
                      {formatTasksCount(language, mergeCounts.after)}
                    </p>
                  )}
                </div>
                <div className={sheet.foot}>
                  <button
                    type="button"
                    className={sheet.btn}
                    onClick={() => setImportState(null)}
                  >
                    {s.cancel}
                  </button>
                  <button
                    type="button"
                    className={`${sheet.btn} ${
                      importState.mode === 'replace' && importState.snapshotDownloaded
                        ? sheet.btnDanger
                        : sheet.btnPrimary
                    }`}
                    disabled={
                      submittingImport ||
                      (importState.mode === 'merge' && mergeCounts?.added === 0)
                    }
                    data-no-import-changes={
                      importState.mode === 'merge' && mergeCounts?.added === 0 ? true : undefined
                    }
                    onClick={() => void submitImport()}
                  >
                    {importState.preview.parsed.checksumStatus === 'invalid' &&
                    !importState.riskConfirmed
                      ? s.confirmIntegrityRisk
                      : importState.mode === 'replace' &&
                          importState.preview.currentCount > 0 &&
                          !importState.snapshotDownloaded
                        ? s.downloadSnapshot
                        : importState.mode === 'replace'
                          ? `${s.continueReplace} ${formatNumber(language, importState.preview.parsed.tasks.length)}`
                          : `${s.importTasks} ${formatNumber(language, mergeCounts?.added ?? 0)}`}
                  </button>
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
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
                {confirm?.kind === 'clear-completed'
                    ? s.clearCompleted
                    : confirm?.kind === 'clear-history'
                      ? s.clearRecoveryHistory
                      : s.clearAllData}
              </Dialog.Title>
              <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
                <XIcon />
              </Dialog.Close>
            </div>
            <div className={sheet.body}>
              <p className={sheet.confirmBody}>
                {confirm?.kind === 'clear-history'
                  ? s.clearHistoryBody
                  : confirm?.kind === 'clear-all'
                    ? s.clearAllBody
                    : s.deleteConfirmBody}
              </p>
              {confirm?.kind === 'clear-all' && (
                <label className={styles.clearField}>
                  <span>{s.clearAllConfirm}</span>
                  <input
                    value={clearWord}
                    /* eslint-disable-next-line jsx-a11y/no-autofocus -- dialog opened by the user; field is the point */
                    autoFocus
                    onChange={(e) => setClearWord(e.target.value)}
                  />
                </label>
              )}
            </div>
            <div className={sheet.foot}>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- cancel is the safe default in this confirm dialog */}
              <button type="button" className={sheet.btn} autoFocus onClick={() => setConfirm(null)}>
                {s.cancel}
              </button>
              <button
                type="button"
                className={`${sheet.btn} ${sheet.btnDanger}`}
                disabled={confirm?.kind === 'clear-all' && clearWord !== s.clearAllWord}
                onClick={() => {
                  const current = confirm;
                  setConfirm(null);
                  if (!current) return;
                  if (current.kind === 'clear-completed') {
                    void useTaskStore.getState().clearCompleted();
                  } else if (current.kind === 'clear-history') {
                    void useTaskStore
                      .getState()
                      .clearRecoveryHistory(historyIds)
                      .then(() => refreshRecovery());
                  } else {
                    void useTaskStore.getState().clearAllData().then(() => refreshRecovery());
                  }
                }}
              >
                {confirm?.kind === 'clear-completed'
                    ? s.clearCompleted
                    : confirm?.kind === 'clear-history'
                      ? s.clearAction
                      : s.clearAllData}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
