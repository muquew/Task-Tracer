import { create } from 'zustand';
import type { ProjectFilter, SavedViewFilter, SavedViewSort } from '../domain/types';
import { readLocal, writeLocal } from '../local-storage';

export type SettingsTab = 'appearance' | 'reminders' | 'data' | 'help';

/** Help sections a title-side info icon can deep-link to. */
export type HelpAnchor = 'model' | 'capture' | 'desk' | 'focus' | 'rules' | 'data' | 'shortcuts';

type Route =
  | { kind: 'today' }
  | { kind: 'library' }
  | { kind: 'settings'; tab: SettingsTab };

/**
 * A project is not a page: opening one is the library filtered to
 * it (rename + color live in that filter header). Callers keep
 * navigating to { kind: 'project', name }; the store translates.
 */
export type NavigateTarget = Route | { kind: 'project'; name: string };

interface CaptureRequest {
  value: string;
  description?: string;
  /** Increment to refocus/replace even when value is unchanged. */
  nonce: number;
}

interface LibraryState {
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
  onboardingOpen: boolean;
  captureSheetOpen: boolean;
  projectSheetOpen: boolean;
  returnRoute: Route;
  lastSettingsTab: SettingsTab;
  captureRequest: CaptureRequest | null;
  navigate: (route: NavigateTarget) => void;
  openSettings: (tab?: SettingsTab) => void;
  /** Section to scroll to in Settings > Help; null = top. */
  helpAnchor: HelpAnchor | null;
  openHelp: (anchor: HelpAnchor) => void;
  closeSettings: () => void;
  requestCapture: (request: Omit<CaptureRequest, 'nonce'>) => void;
  clearCaptureRequest: () => void;
  setLibrary: (patch: Partial<LibraryState>) => void;
  openEditor: (
    target: number | 'new',
    prefill?: UiState['editorPrefill'],
  ) => void;
  closeEditor: () => void;
  setPaletteOpen: (open: boolean) => void;
  setFocusTask: (id: number | null) => void;
  setChooseOpen: (open: boolean) => void;
  setOnboardingOpen: (open: boolean) => void;
  setCaptureSheetOpen: (open: boolean) => void;
  setProjectSheetOpen: (open: boolean) => void;
}

const SETTINGS_TAB_KEY = 'settings-tab';
const SETTINGS_TABS: SettingsTab[] = ['appearance', 'reminders', 'data', 'help'];

function storedSettingsTab(): SettingsTab {
  const stored = readLocal(SETTINGS_TAB_KEY);
  return SETTINGS_TABS.includes(stored as SettingsTab)
    ? (stored as SettingsTab)
    : 'appearance';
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
  onboardingOpen: false,
  captureSheetOpen: false,
  projectSheetOpen: false,
  returnRoute: { kind: 'today' },
  lastSettingsTab: storedSettingsTab(),
  helpAnchor: null,
  captureRequest: null,
  navigate: (target) => {
    if (target.kind === 'settings') writeLocal(SETTINGS_TAB_KEY, target.tab);
    set((st) => {
      if (target.kind === 'project') {
        return {
          route: { kind: 'library' } as Route,
          library: {
            ...st.library,
            searchQuery: '',
            filter: 'active' as const,
            projectFilter: { kind: 'project', name: target.name } as const,
            mode: 'list' as const,
            dayFilter: null,
          },
        };
      }
      return {
        route: target,
        // Going to the library plain means all tasks, not whichever
        // project filter was last open.
        library:
          target.kind === 'library'
            ? { ...st.library, projectFilter: { kind: 'all' } as const }
            : st.library,
        returnRoute:
          target.kind === 'settings' && st.route.kind !== 'settings'
            ? st.route
            : st.returnRoute,
        lastSettingsTab:
          target.kind === 'settings' ? target.tab : st.lastSettingsTab,
      };
    });
  },
  // No tab named: reopen where the user left off (general first
  // time), never dump them in Data. Explicit tabs (backup nag,
  // storage banner) still land exactly where named.
  openSettings: (tab) =>
    set((st) => {
      const next = tab ?? st.lastSettingsTab;
      writeLocal(SETTINGS_TAB_KEY, next);
      return {
        route: { kind: 'settings', tab: next } as Route,
        lastSettingsTab: next,
        returnRoute: st.route.kind === 'settings' ? st.returnRoute : st.route,
        helpAnchor: null,
      };
    }),
  openHelp: (anchor) => {
    writeLocal(SETTINGS_TAB_KEY, 'help');
    set((st) => ({
      route: { kind: 'settings', tab: 'help' } as Route,
      returnRoute: st.route.kind === 'settings' ? st.returnRoute : st.route,
      lastSettingsTab: 'help' as SettingsTab,
      helpAnchor: anchor,
    }));
  },
  closeSettings: () => set((st) => ({ route: st.returnRoute, helpAnchor: null })),
  requestCapture: (request) =>
    set((st) => ({
      route: { kind: 'today' },
      captureRequest: { ...request, nonce: (st.captureRequest?.nonce ?? 0) + 1 },
    })),
  clearCaptureRequest: () => set({ captureRequest: null }),
  setLibrary: (patch) => set((st) => ({ library: { ...st.library, ...patch } })),
  openEditor: (target, prefill) => set({ editor: target, editorPrefill: prefill ?? null }),
  closeEditor: () => set({ editor: null, editorPrefill: null }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setFocusTask: (focusTaskId) => set({ focusTaskId }),
  setChooseOpen: (chooseOpen) => set({ chooseOpen }),
  setOnboardingOpen: (onboardingOpen) => set({ onboardingOpen }),
  setCaptureSheetOpen: (captureSheetOpen) => set({ captureSheetOpen }),
  setProjectSheetOpen: (projectSheetOpen) => set({ projectSheetOpen }),
}));
