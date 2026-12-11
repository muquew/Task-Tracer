import { create } from 'zustand';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

/** localStorage key shared with v5.3.0 (`theme`: light|dark|system). */
const STORAGE_KEY = 'theme';

function readPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    /* storage unavailable */
  }
  return 'system';
}

function resolve(pref: ThemePreference): ResolvedTheme {
  if (pref !== 'system') return pref;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(theme: ResolvedTheme) {
  document.documentElement.dataset.theme = theme;
  // index.html carries media-scoped theme-color metas; the resolved
  // theme (persisted preference included) wins, so set them all.
  let metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (metas.length === 0) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
    metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  }
  metas.forEach((meta) => {
    meta.content = theme === 'dark' ? '#171512' : '#f6f2ea';
  });
}

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  preference: readPreference(),
  resolved: resolve(readPreference()),
  setPreference: (pref) => {
    try {
      localStorage.setItem(STORAGE_KEY, pref);
    } catch {
      /* storage unavailable */
    }
    const resolved = resolve(pref);
    apply(resolved);
    set({ preference: pref, resolved });
  },
  toggle: () => {
    get().setPreference(get().resolved === 'dark' ? 'light' : 'dark');
  },
}));

/** Wire system-scheme and cross-tab sync; call once at startup. */
export function initThemeSync() {
  apply(useThemeStore.getState().resolved);
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  mq.addEventListener('change', () => {
    const { preference } = useThemeStore.getState();
    if (preference === 'system') {
      const resolved = resolve('system');
      apply(resolved);
      useThemeStore.setState({ resolved });
    }
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    const pref = readPreference();
    const resolved = resolve(pref);
    apply(resolved);
    useThemeStore.setState({ preference: pref, resolved });
  });
}
