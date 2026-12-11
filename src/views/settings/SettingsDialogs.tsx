import * as Dialog from '@radix-ui/react-dialog';
import type { ImportConflictAction } from '../../data/backup';
import type { SavedView } from '../../domain/types';
import { formatNumber, formatTasksCount, useLanguageStore, useStrings } from '../../i18n/ui';
import { useTaskStore, type ImportPreview } from '../../store/tasks';
import { XIcon } from '../../components/icons';
import { isPickerOpen, SelectField } from '../../components/Pickers';
import sheet from '../../components/Sheet.module.css';
import styles from '../SettingsView.module.css';

/** Dialog state shapes owned here; SettingsView holds the state. */
export interface ImportDialogState {
  preview: ImportPreview;
  text: string;
  mode: 'replace' | 'merge';
  conflictDefault: ImportConflictAction;
  actions: Map<number, ImportConflictAction>;
  riskConfirmed: boolean;
  snapshotDownloaded: boolean;
  conflictRows: number;
}

export interface ViewsImportState {
  incoming: SavedView[];
  plan: ReturnType<ReturnType<typeof useTaskStore.getState>['prepareSavedViewsImport']>['plan'];
  reviewedViewsJson: string;
  text: string;
}

export type ConfirmState =
  | { kind: 'delete-view'; view: SavedView }
  | { kind: 'clear-completed' }
  | { kind: 'clear-history' }
  | { kind: 'clear-all' }
  | null;

interface MergeCounts {
  added: number;
  skipped: number;
  replaced: number;
  kept: number;
  after: number;
}

interface Props {
  importState: ImportDialogState | null;
  setImportState: (next: ImportDialogState | null) => void;
  mergeCounts: MergeCounts | null;
  integrityLabel: string;
  submitImport: () => Promise<void>;
  viewsImport: ViewsImportState | null;
  setViewsImport: (next: ViewsImportState | null) => void;
  confirm: ConfirmState;
  setConfirm: (next: ConfirmState) => void;
  clearWord: string;
  setClearWord: (next: string) => void;
  historyIds: (string | null)[];
  refreshRecovery: () => Promise<void>;
}

/**
 * The three settings dialogs (task import, saved-views import,
 * destructive confirm). Pure presentation over state owned by
 * SettingsView; store actions are called directly for apply steps.
 */
export function SettingsDialogs({
  importState,
  setImportState,
  mergeCounts,
  integrityLabel,
  submitImport,
  viewsImport,
  setViewsImport,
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
                  <div className={styles.selectRow}>
                    <span>{s.conflictDefault}</span>
                    <SelectField
                      label={s.conflictDefault}
                      variant="value"
                      value={importState.conflictDefault}
                      disabled={importState.mode !== 'merge'}
                      options={[
                        { value: 'keep', label: s.conflictKeep },
                        { value: 'skip', label: s.conflictSkip },
                        { value: 'replace', label: s.conflictReplace },
                      ]}
                      onChange={(next) =>
                        setImportState({
                          ...importState,
                          conflictDefault: next as ImportConflictAction,
                          actions: new Map(),
                        })
                      }
                    />
                  </div>
                  {importState.mode === 'merge' && mergeCounts && (
                    <p className={styles.muted} role="status">
                      +{formatNumber(language, mergeCounts.added)} · {s.conflictSkip}{' '}
                      {formatNumber(language, mergeCounts.skipped)} · {s.conflictReplace}{' '}
                      {formatNumber(language, mergeCounts.replaced)} ·{' '}
                      {formatTasksCount(language, mergeCounts.after)}
                    </p>
                  )}
                  {importState.mode === 'merge' &&
                    importState.preview.conflictIndexes
                      .slice(0, importState.conflictRows)
                      .map((index) => {
                        const task = importState.preview.parsed.tasks[index];
                        if (!task) return null;
                        return (
                          <div key={index} className={styles.selectRow}>
                            <span>{task.name}</span>
                            <SelectField
                              label={task.name}
                              variant="value"
                              value={importState.actions.get(index) ?? importState.conflictDefault}
                              options={[
                                { value: 'keep', label: s.conflictKeep },
                                { value: 'skip', label: s.conflictSkip },
                                { value: 'replace', label: s.conflictReplace },
                              ]}
                              onChange={(next) => {
                                const actions = new Map(importState.actions);
                                actions.set(index, next as ImportConflictAction);
                                setImportState({ ...importState, actions });
                              }}
                            />
                          </div>
                        );
                      })}
                  {importState.mode === 'merge' &&
                    importState.preview.conflictIndexes.length > importState.conflictRows && (
                      <button
                        type="button"
                        className={styles.textBtn}
                        onClick={() =>
                          setImportState({
                            ...importState,
                            conflictRows: importState.conflictRows + 100,
                          })
                        }
                      >
                        {s.showMore}
                      </button>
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
                      importState.mode === 'merge' && mergeCounts?.added === 0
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
        open={viewsImport !== null}
        onOpenChange={(open) => {
          if (!open) setViewsImport(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={sheet.overlay} />
          <Dialog.Content className={sheet.sheet} aria-describedby={undefined}>
            <div className={sheet.grabber} aria-hidden />
            <div className={sheet.head}>
              <Dialog.Title>{s.viewsImportTitle}</Dialog.Title>
              <Dialog.Close className={sheet.closeBtn} aria-label={s.close}>
                <XIcon />
              </Dialog.Close>
            </div>
            {viewsImport && (
              <>
                <div className={sheet.body}>
                  <dl className={styles.stats}>
                    <div>
                      <dt>{s.viewsIncoming}</dt>
                      <dd>{formatNumber(language, viewsImport.incoming.length)}</dd>
                    </div>
                    <div>
                      <dt>{s.viewsAdded}</dt>
                      <dd>{formatNumber(language, viewsImport.plan.added)}</dd>
                    </div>
                    <div>
                      <dt>{s.viewsDuplicate}</dt>
                      <dd>{formatNumber(language, viewsImport.plan.duplicate)}</dd>
                    </div>
                    <div>
                      <dt>{s.viewsCapacity}</dt>
                      <dd>{formatNumber(language, viewsImport.plan.capacity)}</dd>
                    </div>
                  </dl>
                  <ul className={styles.previewList}>
                    {viewsImport.incoming.map((view) => (
                      <li key={view.id}>
                        <span>{view.name}</span>
                        <small>
                          {view.filter} · {view.sort}
                        </small>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className={sheet.foot}>
                  <button type="button" className={sheet.btn} onClick={() => setViewsImport(null)}>
                    {s.cancel}
                  </button>
                  <button
                    type="button"
                    className={`${sheet.btn} ${sheet.btnPrimary}`}
                    disabled={viewsImport.plan.added === 0}
                    onClick={() =>
                      void useTaskStore
                        .getState()
                        .applySavedViewsImport(viewsImport.incoming, viewsImport.reviewedViewsJson)
                        .then((result) => {
                          if (result === 'ok') setViewsImport(null);
                          else if (result === 'stale') {
                            try {
                              const prepared = useTaskStore
                                .getState()
                                .prepareSavedViewsImport(viewsImport.text);
                              setViewsImport({ ...prepared, text: viewsImport.text });
                            } catch {
                              setViewsImport(null);
                            }
                          }
                        })
                    }
                  >
                    {s.importViews} {formatNumber(language, viewsImport.plan.added)}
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
                {confirm?.kind === 'delete-view'
                  ? `${s.deleteView}: ${confirm.view.name}`
                  : confirm?.kind === 'clear-completed'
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
                  if (current.kind === 'delete-view') {
                    void useTaskStore.getState().deleteView(current.view.id);
                  } else if (current.kind === 'clear-completed') {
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
                {confirm?.kind === 'delete-view'
                  ? s.delete
                  : confirm?.kind === 'clear-completed'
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
