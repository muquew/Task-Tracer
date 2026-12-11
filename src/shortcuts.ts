import type { UiStrings } from './i18n/ui';

/**
 * The single shortcut registry. Bindings (App / TaskRow), the Help
 * table, menu hints and tooltips all read from here, so a key can
 * never be documented one way and bound another.
 *
 * `mod` is ⌘ on Apple platforms and Ctrl elsewhere — both in what
 * we listen for and in what we display. Plain keys (no mod) only
 * fire outside text fields; row keys only while a task row itself
 * is focused.
 */
export type ShortcutId =
  | 'palette'
  | 'newToday'
  | 'capture'
  | 'search'
  | 'goToday'
  | 'goLibrary'
  | 'settings'
  | 'help'
  | 'undo'
  | 'close'
  | 'rowMove'
  | 'rowActions'
  | 'rowHomeEnd'
  | 'rowReorder'
  | 'rowEdit'
  | 'rowComplete'
  | 'rowFocus'
  | 'rowPlan';

export interface ShortcutDef {
  id: ShortcutId;
  labelKey: keyof UiStrings;
  /** Primary key, lowercase; display derives from it. */
  key: string;
  mod?: boolean;
  shift?: boolean;
  /** Display override when the key glyph differs (Esc, Space, ?). */
  display?: string;
  /** Row-scoped: only while a task row is focused. */
  row?: boolean;
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: 'palette', labelKey: 'shortcutPalette', key: 'k', mod: true },
  { id: 'newToday', labelKey: 'shortcutEditor', key: 'i', mod: true },
  { id: 'capture', labelKey: 'shortcutCapture', key: 'c' },
  { id: 'search', labelKey: 'shortcutSearch', key: '/', display: '/' },
  { id: 'goToday', labelKey: 'shortcutGoToday', key: '1', mod: true },
  { id: 'goLibrary', labelKey: 'shortcutGoLibrary', key: '2', mod: true },
  { id: 'settings', labelKey: 'shortcutSettings', key: ',', mod: true, display: ',' },
  { id: 'help', labelKey: 'shortcutHelp', key: '?', shift: true, display: '?' },
  { id: 'undo', labelKey: 'shortcutUndo', key: 'z', mod: true },
  { id: 'close', labelKey: 'close', key: 'escape', display: 'Esc' },
  { id: 'rowMove', labelKey: 'shortcutRowMove', key: 'j', display: '↑ / ↓ / J / K', row: true },
  { id: 'rowActions', labelKey: 'shortcutRowActions', key: 'arrowright', display: '← / →', row: true },
  { id: 'rowHomeEnd', labelKey: 'shortcutRowHomeEnd', key: 'home', display: 'Home / End', row: true },
  { id: 'rowReorder', labelKey: 'shortcutRowReorder', key: 'arrowdown', display: 'Alt+↑ / Alt+↓', row: true },
  { id: 'rowEdit', labelKey: 'shortcutRowEdit', key: 'enter', display: 'Enter', row: true },
  { id: 'rowComplete', labelKey: 'shortcutRowComplete', key: ' ', display: 'Space', row: true },
  { id: 'rowFocus', labelKey: 'shortcutRowFocus', key: 'f', row: true },
  { id: 'rowPlan', labelKey: 'shortcutRowPlan', key: 't', row: true },
];

export function shortcutById(id: ShortcutId): ShortcutDef {
  const def = SHORTCUTS.find((d) => d.id === id);
  if (!def) throw new Error(`unknown shortcut ${id}`);
  return def;
}

export type Platform = 'apple' | 'other';

export function detectPlatform(): Platform {
  if (typeof navigator === 'undefined') return 'other';
  const uaData = (navigator as { userAgentData?: { platform?: string } }).userAgentData;
  const hint = uaData?.platform ?? navigator.platform ?? navigator.userAgent;
  return /mac|iphone|ipad|ipod/i.test(hint) ? 'apple' : 'other';
}

let cachedPlatform: Platform | null = null;
export function platform(): Platform {
  cachedPlatform ??= detectPlatform();
  return cachedPlatform;
}

/** "⌘K" on Apple, "Ctrl+K" elsewhere; plain keys as-is. */
export function formatShortcut(def: ShortcutDef, plat: Platform = platform()): string {
  const key = def.display ?? def.key.toUpperCase();
  if (plat === 'apple') {
    return `${def.mod ? '⌘' : ''}${def.shift && def.key !== '?' ? '⇧' : ''}${key}`;
  }
  const parts: string[] = [];
  if (def.mod) parts.push('Ctrl');
  if (def.shift && def.key !== '?') parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

export function shortcutLabel(id: ShortcutId, plat?: Platform): string {
  return formatShortcut(shortcutById(id), plat);
}

/** Does this keydown trigger the shortcut? Mod = ⌘ or Ctrl. */
export function matchesShortcut(e: KeyboardEvent, def: ShortcutDef): boolean {
  const key = e.key.toLowerCase();
  if (def.id === 'help') return (key === '?' || (key === '/' && e.shiftKey)) && !e.metaKey && !e.ctrlKey && !e.altKey;
  if (def.id === 'rowMove') return key === 'j' || key === 'k' || key === 'arrowdown' || key === 'arrowup';
  if (def.id === 'rowActions') return key === 'arrowleft' || key === 'arrowright';
  if (def.id === 'rowHomeEnd') return key === 'home' || key === 'end';
  if (def.id === 'rowReorder') return e.altKey && (key === 'arrowdown' || key === 'arrowup');
  if (key !== def.key) return false;
  if (def.mod) return (e.metaKey || e.ctrlKey) && !e.altKey;
  // Plain keys: no modifiers (Shift only where the glyph needs it, ?).
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  if (def.shift) return e.shiftKey;
  return !e.shiftKey || def.key === ' ';
}
