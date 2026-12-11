/**
 * The one module allowed to touch localStorage directly (enforced by
 * the no-restricted-globals rule in eslint.config.js). Everything
 * else goes through these helpers, which swallow storage-unavailable
 * errors (private mode, quota, disabled storage) so callers never
 * need their own try/catch. Keys are a compatibility surface shared
 * with v5.3.0 (`theme`, editor draft, preferences) — do not rename.
 */

export function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: session-only value */
  }
}

export function removeLocal(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}
