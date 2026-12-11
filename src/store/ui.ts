import { create } from 'zustand';
import type { ProjectFilter, SavedView, SavedViewFilter, SavedViewSort } from '../domain/types';

export type SettingsTab = 'appearance' | 'data' | 'experience' | 'cleanup' | 'help';

export type Route =
  | { kind: 'today' }
  | { kind: 'library' }
  | { kind: 'project'; name: string }
  | { kind: 'settings'; tab: SettingsTab };

export interface CaptureRequest {
  value: string;
  description?: string;
  /** Increment to refocus/replace even when value is unchanged. */
  nonce: number;
}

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
  editorPrefill: { project?: string; focusDate?: string | null; name?: string; description?: string; tags?: string[]; dueDate?: string | null; dueTime?: string | null; fromCapture?: boolean } | null;
  paletteOpen: boolean;
  focusTaskId: number | null;
  chooseOpen: boolean;
  returnRoute: Route;
  captureRequest: CaptureRequest | null;
  navigate: (route: Route) => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  requestCapture: (request: Omit<CaptureRequest, 'nonce'>) => void;
  clearCaptureRequest: () => void;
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
  returnRoute: { kind: 'today' },
  captureRequest: null,
  navigate: (route) =>
    set((st) => ({
      route,
      returnRoute:
        route.kind === 'settings' && st.route.kind !== 'settings' ? st.route : st.returnRoute,
    })),
  openSettings: (tab = 'data') =>
    set((st) => ({
      route: { kind: 'settings', tab },
      returnRoute: st.route.kind === 'settings' ? st.returnRoute : st.route,
    })),
  closeSettings: () => set((st) => ({ route: st.returnRoute })),
  requestCapture: (request) =>
    set((st) => ({
      route: { kind: 'today' },
      captureRequest: { ...request, nonce: (st.captureRequest?.nonce ?? 0) + 1 },
    })),
  clearCaptureRequest: () => set({ captureRequest: null }),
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
