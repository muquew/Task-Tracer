import { useEffect, useState } from 'react';
import { Sidebar, type AppView } from './components/Sidebar';
import { TodayView } from './views/TodayView';
import { useStrings } from './i18n/ui';
import { useTaskStore } from './store/tasks';
import { FolderIcon, InboxIcon, PlusIcon, SlidersIcon, SunIcon } from './components/icons';
import styles from './App.module.css';

export default function App() {
  const [view, setView] = useState<AppView>('today');
  const s = useStrings();
  const load = useTaskStore((st) => st.load);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className={styles.app}>
      <Sidebar view={view} onNavigate={setView} />
      <div className={styles.main}>
        {/* Library view lands in M3; shell keeps Today mounted meanwhile. */}
        <TodayView />
      </div>
      <nav className={styles.bottombar} aria-label={s.today}>
        <button
          type="button"
          className={`${styles.bbItem} ${view === 'today' ? styles.active : ''}`}
          onClick={() => setView('today')}
        >
          <SunIcon />
          {s.today}
        </button>
        <button
          type="button"
          className={`${styles.bbItem} ${view === 'library' ? styles.active : ''}`}
          onClick={() => setView('library')}
        >
          <InboxIcon />
          {s.library}
        </button>
        <button type="button" className={styles.bbPlus} aria-label={s.quickCapture}>
          <PlusIcon />
        </button>
        <button type="button" className={styles.bbItem}>
          <FolderIcon />
          {s.projects}
        </button>
        <button type="button" className={styles.bbItem}>
          <SlidersIcon />
          {s.settingsShort}
        </button>
      </nav>
    </div>
  );
}
