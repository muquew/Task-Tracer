import { create } from 'zustand';
import { readLocal, writeLocal } from '../local-storage';

/**
 * Theme variants. `system` resolves to the default light/dark pair;
 * paper/contrast are light-scheme, night is dark-scheme. The DOM
 * carries both: data-theme=<variant> (token blocks) and
 * data-scheme=<light|dark> (component dark overrides).
 */
export type ThemePreference = 'light' | 'dark' | 'system' | 'paper' | 'night' | 'contrast';
export type ResolvedTheme = Exclude<ThemePreference, 'system'>;
export type ColorScheme = 'light' | 'dark';

export const THEME_PREFERENCES: ThemePreference[] = [
  'system',
  'light',
  'dark',
  'paper',
  'night',
  'contrast',
];

/** localStorage key shared with v5.3.0 (`theme`: light|dark|system). */
const STORAGE_KEY = 'theme';

/** Browser-chrome / first-paint background per variant. */
const THEME_BG: Record<ResolvedTheme, string> = {
  light: '#f6f2ea',
  dark: '#171512',
  paper: '#f8efdb',
  night: '#101827',
  contrast: '#ffffff',
};

export function schemeOf(theme: ResolvedTheme): ColorScheme {
  return theme === 'dark' || theme === 'night' ? 'dark' : 'light';
}

function readPreference(): ThemePreference {
  const v = readLocal(STORAGE_KEY);
  return (THEME_PREFERENCES as string[]).includes(v ?? '')
    ? (v as ThemePreference)
    : 'system';
}

function resolve(pref: ThemePreference): ResolvedTheme {
  if (pref !== 'system') return pref;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function apply(theme: ResolvedTheme) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.scheme = schemeOf(theme);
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
    meta.content = THEME_BG[theme];
  });
}

interface ThemeState {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  scheme: ColorScheme;
  setPreference: (pref: ThemePreference) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  preference: readPreference(),
  resolved: resolve(readPreference()),
  scheme: schemeOf(resolve(readPreference())),
  setPreference: (pref) => {
    writeLocal(STORAGE_KEY, pref);
    const resolved = resolve(pref);
    apply(resolved);
    set({ preference: pref, resolved, scheme: schemeOf(resolved) });
  },
  toggle: () => {
    get().setPreference(get().scheme === 'dark' ? 'light' : 'dark');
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
      useThemeStore.setState({ resolved, scheme: schemeOf(resolved) });
    }
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY) return;
    const pref = readPreference();
    const resolved = resolve(pref);
    apply(resolved);
    useThemeStore.setState({ preference: pref, resolved, scheme: schemeOf(resolved) });
  });
}
