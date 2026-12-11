import { create } from 'zustand';
import { readLocal, writeLocal } from '../local-storage';
import { projectColor } from './selectors';

/**
 * User-chosen project colors: a device-local preference (like the
 * theme), keyed by project name — projects are plain strings with
 * no entity to hang a color on, and task records / backups stay
 * untouched. Value is a palette index 0–7 (the --proj-* tokens);
 * absent = the deterministic hash color.
 */
const STORAGE_KEY = 'projectColors';
export const PROJECT_COLOR_COUNT = 8;

export type ProjectColors = Record<string, number>;

/** Validate the stored map: localStorage is user-writable. */
export function parseProjectColors(raw: string | null): ProjectColors {
  if (!raw) return {};
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
  const out: ProjectColors = {};
  for (const [name, value] of Object.entries(data as Record<string, unknown>)) {
    if (
      name &&
      typeof value === 'number' &&
      Number.isInteger(value) &&
      value >= 0 &&
      value < PROJECT_COLOR_COUNT
    ) {
      out[name] = value;
    }
  }
  return out;
}

interface ProjectColorState {
  colors: ProjectColors;
  /** index null = back to the automatic hash color. */
  setProjectColor: (name: string, index: number | null) => void;
  /** Carry a chosen color across a project rename. */
  renameProjectColor: (previous: string, next: string) => void;
}

export const useProjectColorStore = create<ProjectColorState>((set, get) => {
  const persist = (colors: ProjectColors) => {
    writeLocal(STORAGE_KEY, JSON.stringify(colors));
    set({ colors });
  };
  return {
    colors: parseProjectColors(readLocal(STORAGE_KEY)),
    setProjectColor: (name, index) => {
      const colors = { ...get().colors };
      if (index === null) delete colors[name];
      else colors[name] = index;
      persist(colors);
    },
    renameProjectColor: (previous, next) => {
      const colors = { ...get().colors };
      const chosen = colors[previous];
      if (chosen === undefined) return;
      delete colors[previous];
      colors[next] = chosen;
      persist(colors);
    },
  };
});

/** Reactive project color: chosen palette color, else hash color. */
export function useProjectColor(name: string): string {
  const chosen = useProjectColorStore((st) => st.colors[name]);
  return name ? projectColor(name, chosen) : 'var(--ink3)';
}
