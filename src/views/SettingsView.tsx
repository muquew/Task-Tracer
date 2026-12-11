import type { SettingsTab } from '../store/ui';
import { ChevronLeftIcon } from '../components/icons';
import styles from './SettingsView.module.css';
import { SettingsDialogs } from './settings/SettingsDialogs';
import { useSettingsState } from './settings/useSettingsState';
import { AppearancePanel } from './settings/AppearancePanel';
import { CleanupPanel } from './settings/CleanupPanel';
import { DataPanel } from './settings/DataPanel';
import { ExperiencePanel } from './settings/ExperiencePanel';
import { HelpPanel } from './settings/HelpPanel';

const TABS: SettingsTab[] = ['appearance', 'data', 'experience', 'cleanup', 'help'];

/**
 * Settings shell: header, tab list, and dialogs. State/handlers live
 * in useSettingsState; each tab's markup is a panel under settings/.
 */
export function SettingsView({ tab }: { tab: SettingsTab }) {
  const ctx = useSettingsState(tab);
  const {
    s, closeSettings, tabLabel, openSettings, importState, setImportState,
    mergeCounts, integrityLabel, submitImport, viewsImport, setViewsImport,
    confirm, setConfirm, clearWord, setClearWord, historyIds, refreshRecovery,
  } = ctx;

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
        {tab === 'appearance' && <AppearancePanel ctx={ctx} />}
        {tab === 'data' && <DataPanel ctx={ctx} />}
        {tab === 'experience' && <ExperiencePanel ctx={ctx} />}
        {tab === 'cleanup' && <CleanupPanel ctx={ctx} />}
        {tab === 'help' && <HelpPanel ctx={ctx} />}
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
