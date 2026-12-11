import { Suspense, lazy, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { TodayView } from './views/TodayView';
const LibraryView = lazy(() =>
  import('./views/LibraryView').then((m) => ({ default: m.LibraryView })),
);
const ProjectView = lazy(() =>
  import('./views/ProjectView').then((m) => ({ default: m.ProjectView })),
);
const Editor = lazy(() => import('./components/Editor').then((m) => ({ default: m.Editor })));
const Palette = lazy(() => import('./components/Palette').then((m) => ({ default: m.Palette })));
const ChooseTasks = lazy(() =>
  import('./components/ChooseTasks').then((m) => ({ default: m.ChooseTasks })),
);
const FocusView = lazy(() =>
  import('./components/FocusView').then((m) => ({ default: m.FocusView })),
);
import { ToastHost } from './components/Toast';
import { useStrings } from './i18n/ui';
import { localDateKey, useTaskStore } from './store/tasks';
import { useUiStore } from './store/ui';
import { FolderIcon, InboxIcon, PlusIcon, SlidersIcon, SunIcon } from './components/icons';
import styles from './App.module.css';

export default function App() {
  const s = useStrings();
  const load = useTaskStore((st) => st.load);
  const undo = useTaskStore((st) => st.undo);
  const route = useUiStore((st) => st.route);
  const navigate = useUiStore((st) => st.navigate);
  const openEditor = useUiStore((st) => st.openEditor);
  const setPaletteOpen = useUiStore((st) => st.setPaletteOpen);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')
      ) {
        e.preventDefault();
        setPaletteOpen(!useUiStore.getState().paletteOpen);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        const inField =
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable);
        if (!inField) {
          e.preventDefault();
          void undo();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPaletteOpen, undo]);

  return (
    <div className={styles.app}>
      <Sidebar />
      <div className={styles.main}>
        {route.kind === 'today' && <TodayView />}
        <Suspense fallback={null}>
          {route.kind === 'library' && <LibraryView />}
          {route.kind === 'project' && <ProjectView key={route.name} name={route.name} />}
        </Suspense>
      </div>
      <nav className={styles.bottombar} aria-label={s.today}>
        <button
          type="button"
          className={`${styles.bbItem} ${route.kind === 'today' ? styles.active : ''}`}
          aria-current={route.kind === 'today' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'today' })}
        >
          <SunIcon />
          {s.today}
        </button>
        <button
          type="button"
          className={`${styles.bbItem} ${route.kind === 'library' ? styles.active : ''}`}
          aria-current={route.kind === 'library' ? 'page' : undefined}
          onClick={() => navigate({ kind: 'library' })}
        >
          <InboxIcon />
          {s.library}
        </button>
        <button
          type="button"
          className={styles.bbPlus}
          aria-label={s.quickCapture}
          onClick={() => openEditor('new', { focusDate: localDateKey(new Date()) })}
        >
          <PlusIcon />
        </button>
        <button
          type="button"
          className={`${styles.bbItem} ${route.kind === 'project' ? styles.active : ''}`}
          onClick={() => navigate({ kind: 'library' })}
        >
          <FolderIcon />
          {s.projects}
        </button>
        <button type="button" className={styles.bbItem} onClick={() => setPaletteOpen(true)}>
          <SlidersIcon />
          {s.settingsShort}
        </button>
      </nav>
      <Suspense fallback={null}>
        <Editor />
        <Palette />
        <ChooseTasks />
        <FocusView />
      </Suspense>
      <ToastHost />
    </div>
  );
}
