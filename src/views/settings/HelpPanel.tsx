import { useEffect, useState } from 'react';
import { checkForUpdate } from '../../pwa';
import { SHORTCUTS, formatShortcut } from '../../shortcuts';
import { useUiStore, type HelpAnchor } from '../../store/ui';
import styles from '../SettingsView.module.css';
import type { SettingsState } from './useSettingsState';

/**
 * Settings "help" tab. Order follows the product: the model first,
 * then capture, the desk/library, Focus, reminders, data, and the
 * shortcut table generated from the registry. A title-side info
 * icon deep-links here: scroll to the chapter and pulse it so the
 * eye lands on the exact section asked about.
 */
export function HelpPanel({ ctx }: { ctx: SettingsState }) {
  const {
    s, unavailable, setPaletteOpen, updateStatus, setUpdateStatus,
    canInstall, promptInstall, diagnostics, tasks, store,
  } = ctx;
  const helpAnchor = useUiStore((st) => st.helpAnchor);
  const setOnboardingOpen = useUiStore((st) => st.setOnboardingOpen);
  const [highlight, setHighlight] = useState<HelpAnchor | null>(null);

  useEffect(() => {
    if (!helpAnchor) return;
    // Wait a frame: the panel may have just mounted (lazy chunk),
    // and layout must settle before scrolling the chapter in.
    const raf = window.requestAnimationFrame(() => {
      const el = document.getElementById(`help-${helpAnchor}`);
      if (!el) return;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      el.focus({ preventScroll: true });
      setHighlight(helpAnchor);
    });
    const timer = window.setTimeout(() => setHighlight(null), 2200);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [helpAnchor]);

  const section = (anchor: HelpAnchor, title: string, lines: string[]) => (
    <section
      key={anchor}
      id={`help-${anchor}`}
      tabIndex={-1}
      aria-label={title}
      className={`${styles.helpSection} ${highlight === anchor ? styles.helpHighlight : ''}`}
    >
      <h2 className={styles.sectionTitle}>{title}</h2>
      <div className={styles.group}>
        {lines.map((line) => (
          <div key={line} className={styles.row}>
            <span>{line}</span>
          </div>
        ))}
      </div>
    </section>
  );

  return (
    <>
      {section('model', s.helpModel, [
        s.helpModelToday,
        s.helpModelLibrary,
        s.helpModelPlan,
        s.helpModelReturn,
      ])}
      {section('capture', s.helpCapture, [
        s.helpCaptureExample,
        s.helpCaptureDate,
        s.helpCaptureTime,
        s.helpCaptureTagProject,
      ])}
      {section('desk', s.helpDesk, [
        s.helpModelPick,
        s.helpModelCalendar,
        s.helpSubtasks,
        `${s.helpSearch} — ${s.helpSearchExample}`,
      ])}
      {section('focus', s.helpFocus, [s.helpFocusEnter, s.helpFocusActions])}
      {section('rules', s.helpRules, [
        s.helpRecurrence,
        s.helpReminderDefault,
        s.helpReminderClick,
        s.helpReminder,
      ])}
      {section('data', s.helpData, [s.helpDataLocal, s.helpDataBackup])}
      <section
        id="help-shortcuts"
        tabIndex={-1}
        aria-label={s.shortcuts}
        className={`${styles.helpSection} ${highlight === 'shortcuts' ? styles.helpHighlight : ''}`}
      >
        <h2 className={styles.sectionTitle}>{s.shortcuts}</h2>
        <div className={styles.group}>
          {SHORTCUTS.map((def) => (
            <div key={def.id} className={styles.row}>
              <span>{s[def.labelKey]}</span>
              <kbd>{formatShortcut(def)}</kbd>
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
      </section>
      <h2 className={styles.sectionTitle}>{s.about}</h2>
      <div className={styles.group}>
        <div className={styles.row}>
          <span>{s.diagnosticsVersion}</span>
          <span className={styles.value}>{diagnostics?.appVersion ?? '—'}</span>
        </div>
        <a
          className={styles.actionRow}
          href="https://github.com/muquew/Task-Tracer"
          target="_blank"
          rel="noreferrer"
        >
          <span>{s.sourceCode}</span>
          <span className={styles.value}>AGPL-3.0-or-later</span>
        </a>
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
        <button
          type="button"
          className={styles.actionRow}
          onClick={() => setOnboardingOpen(true)}
        >
          {s.onboardingReplay}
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
        {tasks.length === 0 && !unavailable && (
          <button
            type="button"
            className={styles.actionRow}
            onClick={() => void store.getState().addExampleTasks()}
          >
            {s.addExampleTasks}
          </button>
        )}
      </div>
    </>
  );
}
