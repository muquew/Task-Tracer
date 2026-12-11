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

export function createUniqueNumericId(usedIds: Set<number>, options: IdMintOptions = {}): number {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  let id = now() + Math.floor(random() * 1000000);
  // Step forward on collision instead of re-rolling: terminates even with
  // a constant injected clock/random, and stays a safe integer.
  while (!Number.isSafeInteger(id) || usedIds.has(id) || mintedThisSession.has(id)) {
    id = Number.isSafeInteger(id) && id < Number.MAX_SAFE_INTEGER ? id + 1 : now();
  }
  usedIds.add(id);
  mintedThisSession.add(id);
  return id;
}
