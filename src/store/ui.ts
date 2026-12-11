import { create } from 'zustand';
import type { ProjectFilter, SavedView, SavedViewFilter, SavedViewSort } from '../data/types';

export type Route =
  | { kind: 'today' }
  | { kind: 'library' }
  | { kind: 'project'; name: string };

export interface LibraryState {
  searchQuery: string;
  filter: SavedViewFilter;
  projectFilter: ProjectFilter;
  sort: SavedViewSort;
  mode: 'list' | 'calendar';
  /** Calendar day filter (YYYY-MM-DD) when a day is clicked. */
  dayFilter: string | null;
}

interface UiState {
  route: Route;
  library: LibraryState;
  /** Task id being edited, 'new' for create, null closed. */
  editor: number | 'new' | null;
  editorPrefill: { project?: string; focusDate?: string | null; name?: string } | null;
  paletteOpen: boolean;
  focusTaskId: number | null;
  chooseOpen: boolean;
  navigate: (route: Route) => void;
  setLibrary: (patch: Partial<LibraryState>) => void;
  applySavedView: (view: SavedView) => void;
  openEditor: (
    target: number | 'new',
    prefill?: UiState['editorPrefill'],
  ) => void;
  closeEditor: () => void;
  setPaletteOpen: (open: boolean) => void;
  setFocusTask: (id: number | null) => void;
  setChooseOpen: (open: boolean) => void;
}

export const useUiStore = create<UiState>((set) => ({
  route: { kind: 'today' },
  library: {
    searchQuery: '',
    filter: 'active',
    projectFilter: { kind: 'all' },
    sort: 'smart',
    mode: 'list',
    dayFilter: null,
  },
  editor: null,
  editorPrefill: null,
  paletteOpen: false,
  focusTaskId: null,
  chooseOpen: false,
  navigate: (route) => set({ route }),
  setLibrary: (patch) => set((st) => ({ library: { ...st.library, ...patch } })),
  applySavedView: (view) =>
    set((st) => ({
      route: { kind: 'library' },
      library: {
        ...st.library,
        searchQuery: view.searchQuery,
        filter: view.filter,
        projectFilter:
          typeof view.projectFilter === 'string'
            ? view.projectFilter === 'all'
              ? { kind: 'all' }
              : view.projectFilter === '__none__'
                ? { kind: 'unassigned' }
                : { kind: 'project', name: view.projectFilter }
            : view.projectFilter,
        sort: view.sort,
        mode: view.viewMode === 'calendar' ? 'calendar' : 'list',
        dayFilter: null,
      },
    })),
  openEditor: (target, prefill) => set({ editor: target, editorPrefill: prefill ?? null }),
  closeEditor: () => set({ editor: null, editorPrefill: null }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setFocusTask: (focusTaskId) => set({ focusTaskId }),
  setChooseOpen: (chooseOpen) => set({ chooseOpen }),
}));
