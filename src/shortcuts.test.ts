import { describe, expect, it } from 'vitest';
import { formatShortcut, matchesShortcut, shortcutById } from './shortcuts';

describe('shortcut registry', () => {
  it('formats per platform: ⌘ on Apple, Ctrl elsewhere', () => {
    expect(formatShortcut(shortcutById('palette'), 'apple')).toBe('⌘K');
    expect(formatShortcut(shortcutById('palette'), 'other')).toBe('Ctrl+K');
    expect(formatShortcut(shortcutById('settings'), 'apple')).toBe('⌘,');
    expect(formatShortcut(shortcutById('settings'), 'other')).toBe('Ctrl+,');
    expect(formatShortcut(shortcutById('capture'), 'apple')).toBe('C');
    expect(formatShortcut(shortcutById('help'), 'other')).toBe('?');
    expect(formatShortcut(shortcutById('close'), 'apple')).toBe('Esc');
  });

  it('mod matches either ⌘ or Ctrl, plain keys reject modifiers', () => {
    const ev = (init: Partial<KeyboardEvent>) =>
      ({ key: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...init }) as KeyboardEvent;
    expect(matchesShortcut(ev({ key: 'k', metaKey: true }), shortcutById('palette'))).toBe(true);
    expect(matchesShortcut(ev({ key: 'k', ctrlKey: true }), shortcutById('palette'))).toBe(true);
    expect(matchesShortcut(ev({ key: 'k' }), shortcutById('palette'))).toBe(false);
    expect(matchesShortcut(ev({ key: 'c' }), shortcutById('capture'))).toBe(true);
    expect(matchesShortcut(ev({ key: 'c', ctrlKey: true }), shortcutById('capture'))).toBe(false);
    expect(matchesShortcut(ev({ key: '?', shiftKey: true }), shortcutById('help'))).toBe(true);
  });
});
