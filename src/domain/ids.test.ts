/**
 * User harm prevented: id reuse/collision cross-wires drafts,
 * notifications and repeat lineage between unrelated tasks; a mint
 * that hangs freezes capture. Churn at a frozen clock must stay
 * unique, safe-integer and fast.
 */
import { describe, expect, it } from 'vitest';
import { createUniqueNumericId } from './ids';

describe('id minting under churn', () => {
  it('constant clock/random still mints unique safe ids', () => {
    const used = new Set<number>();
    for (let i = 0; i < 20000; i++) {
      const id = createUniqueNumericId(used, { now: () => 1_760_000_000_000, random: () => 0 });
      expect(Number.isSafeInteger(id)).toBe(true);
    }
    expect(used.size).toBe(20000);
  });
});
