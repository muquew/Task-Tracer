import { describe, expect, it } from 'vitest';
import {
  INSTALL_AUTO_DISMISS_MS,
  INSTALL_EXPLICIT_COOLDOWN_MS,
  INSTALL_PASSIVE_COOLDOWN_MS,
  parseInstallPromptRecord,
  shouldRunPeriodicCheck,
  shouldShowInstallPrompt,
  UPDATE_CHECK_INTERVAL_MS,
  UPDATE_CHECK_MIN_GAP_MS,
} from './register';

describe('periodic SW update checks (audit P6)', () => {
  it('checks hourly, throttling visibility returns to a minute', () => {
    expect(UPDATE_CHECK_INTERVAL_MS).toBe(60 * 60 * 1000);
    expect(UPDATE_CHECK_MIN_GAP_MS).toBe(60 * 1000);
  });

  it('runs when online, no update waiting, and the gap has passed', () => {
    expect(
      shouldRunPeriodicCheck({ updateReady: false, online: true, lastCheckAt: 0, now: 120_000 }),
    ).toBe(true);
  });

  it('never undismisses a waiting update, never checks offline or too soon', () => {
    const base = { updateReady: false, online: true, lastCheckAt: 0, now: 120_000 };
    expect(shouldRunPeriodicCheck({ ...base, updateReady: true })).toBe(false);
    expect(shouldRunPeriodicCheck({ ...base, online: false })).toBe(false);
    expect(shouldRunPeriodicCheck({ ...base, lastCheckAt: 90_000 })).toBe(false);
  });
});

describe('install prompt dismissal persistence', () => {
  const now = 1_800_000_000_000;
  const day = 24 * 60 * 60 * 1000;

  it('explicit dismiss suppresses for 180d, passive ignore for 30d, auto-dismiss 30s', () => {
    expect(INSTALL_EXPLICIT_COOLDOWN_MS).toBe(180 * day);
    expect(INSTALL_PASSIVE_COOLDOWN_MS).toBe(30 * day);
    expect(INSTALL_AUTO_DISMISS_MS).toBe(30_000);
  });

  it('shows with no record, hides during cooldown, shows again after expiry', () => {
    expect(shouldShowInstallPrompt({ now, record: null, standalone: false })).toBe(true);
    const explicit = { until: now + INSTALL_EXPLICIT_COOLDOWN_MS, kind: 'explicit' as const };
    expect(shouldShowInstallPrompt({ now: now + 90 * day, record: explicit, standalone: false })).toBe(false);
    expect(shouldShowInstallPrompt({ now: explicit.until, record: explicit, standalone: false })).toBe(true);
    const passive = { until: now + INSTALL_PASSIVE_COOLDOWN_MS, kind: 'passive' as const };
    expect(shouldShowInstallPrompt({ now: now + 29 * day, record: passive, standalone: false })).toBe(false);
    expect(shouldShowInstallPrompt({ now: now + 31 * day, record: passive, standalone: false })).toBe(true);
  });

  it('never shows when already installed / standalone', () => {
    expect(shouldShowInstallPrompt({ now, record: null, standalone: true })).toBe(false);
  });

  it('parses stored records and rejects corrupt or implausible ones', () => {
    const good = JSON.stringify({ until: now + day, kind: 'explicit' });
    expect(parseInstallPromptRecord(good, now)).toEqual({ until: now + day, kind: 'explicit' });
    expect(parseInstallPromptRecord(null, now)).toBeNull();
    expect(parseInstallPromptRecord('not json', now)).toBeNull();
    expect(parseInstallPromptRecord(JSON.stringify({ until: 'soon', kind: 'explicit' }), now)).toBeNull();
    expect(parseInstallPromptRecord(JSON.stringify({ until: now + day, kind: 'maybe' }), now)).toBeNull();
    expect(
      parseInstallPromptRecord(JSON.stringify({ until: now + 10 * 365 * day, kind: 'explicit' }), now),
    ).toBeNull();
  });
});
