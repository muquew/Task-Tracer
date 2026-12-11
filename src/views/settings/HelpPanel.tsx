import { useEffect } from 'react';
import { checkForUpdate } from '../../pwa';
import { useUiStore } from '../../store/ui';
import styles from '../SettingsView.module.css';
import type { SettingsState } from './useSettingsState';

/** Settings "help" tab markup; state lives in useSettingsState. */
export function HelpPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, unavailable, setPaletteOpen, updateStatus, setUpdateStatus,
    canInstall, promptInstall,
  } = ctx;
  const helpAnchor = useUiStore((st) => st.helpAnchor);
  // Deep link from a title-side info icon: land on that chapter.
  useEffect(() => {
    if (!helpAnchor) return;
    const el = document.getElementById(`help-${helpAnchor}`);
    el?.scrollIntoView({ block: 'start' });
    el?.focus({ preventScroll: true });
  }, [helpAnchor]);
  return (
  <>
    <h2 className={styles.sectionTitle} id="help-model" tabIndex={-1}>{s.helpModel}</h2>
    <div className={styles.group}>
      {[
        s.helpModelToday,
        s.helpModelLibrary,
        s.helpModelPlan,
        s.helpModelReturn,
        s.helpModelDeskOnly,
        s.helpModelPick,
        s.helpModelCalendar,
        s.helpSubtasks,
      ].map((line) => (
        <div key={line} className={styles.row}>
          <span>{line}</span>
        </div>
      ))}
    </div>
    <h2 className={styles.sectionTitle} id="help-shortcuts" tabIndex={-1}>{s.shortcuts}</h2>
    <div className={styles.group}>
      {[
        ['Ctrl+I', s.shortcutEditor],
        ['Ctrl/⌘+K', s.shortcutPalette],
        ['Ctrl+,', s.shortcutSettings],
        ['Ctrl/⌘+Z', s.shortcutUndo],
        ['Esc', s.close],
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
    <h2 className={styles.sectionTitle} id="help-capture" tabIndex={-1}>{s.helpCapture}</h2>
    <div className={styles.group}>
      {[s.helpCaptureExample, s.helpCaptureDate, s.helpCaptureTime, s.helpCaptureTagProject].map(
        (line) => (
          <div key={line} className={styles.row}>
            <span>{line}</span>
          </div>
        ),
      )}
    </div>
    <h2 className={styles.sectionTitle} id="help-search" tabIndex={-1}>{s.helpSearch}</h2>
    <div className={styles.group}>
      <div className={styles.row}>
        <span>{s.helpSearchExample}</span>
      </div>
    </div>
    <h2 className={styles.sectionTitle} id="help-rules" tabIndex={-1}>{s.helpRules}</h2>
    <div className={styles.group}>
      {[
        s.helpRecurrence,
        s.helpReminderDefault,
        s.helpReminderClick,
        s.helpReminder,
      ].map((line) => (
        <div key={line} className={styles.row}>
          <span>{line}</span>
        </div>
      ))}
    </div>
    <div className={styles.group}>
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
    </div>
  </>
  );
}
