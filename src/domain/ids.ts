/**
 * Unique numeric id minting (legacy scheme): Date.now() + random < 1e6,
 * checked against the caller's used-id set. Never derive ids from
 * max(existing)+1 (reuses ids after deletion, and overflows the
 * safe-integer range beside legacy-scale ids ~1.76e15) or by scaling
 * another id. Every id minted in this session is remembered, so
 * delete-then-create in the same session cannot reuse an id either —
 * drafts, notifications, and repeat lineage are keyed by task id.
 */

export interface IdMintOptions {
  /** Clock for generated ids. Defaults to Date.now. */
  now?: () => number;
  /** Random source for generated ids. Defaults to Math.random. */
  random?: () => number;
}

const mintedThisSession = new Set<number>();
/**
 * Highest id minted this session. New candidates start above it, so
 * bulk minting under a constant/slow clock is O(1) amortized instead
 * of rescanning every previously minted id on each call (quadratic
 * under churn: 20k mints at a frozen clock used to take >5s).
 */
let lastMinted = 0;

export function createUniqueNumericId(usedIds: Set<number>, options: IdMintOptions = {}): number {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const base = now() + Math.floor(random() * 1000000);
  let id = Number.isFinite(base) ? Math.floor(base) : 1;
  if (id <= lastMinted && lastMinted < Number.MAX_SAFE_INTEGER) id = lastMinted + 1;
  // Step forward on collision instead of re-rolling: terminates even
  // with a constant injected clock/random. Wrap at the safe-integer
  // ceiling instead of re-reading the clock (which could return the
  // same colliding value forever).
  while (!Number.isSafeInteger(id) || id < 1 || usedIds.has(id) || mintedThisSession.has(id)) {
    id = Number.isSafeInteger(id) && id >= 1 && id < Number.MAX_SAFE_INTEGER ? id + 1 : 1;
  }
  usedIds.add(id);
  mintedThisSession.add(id);
  if (id > lastMinted) lastMinted = id;
  return id;
}
