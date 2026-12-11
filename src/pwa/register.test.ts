import { describe, expect, it } from 'vitest';
import {
  shouldRunPeriodicCheck,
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
