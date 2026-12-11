import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

/**
 * Lazy chunk loading with one retry.
 *
 * A service-worker update can swap hashed assets under a long-lived tab:
 * the old tab then asks for a chunk hash that no longer exists and the
 * dynamic import rejects. One retry covers transient network failures;
 * a second failure propagates to the error boundary, which offers a
 * reload (the only way to pick up the new bundle's asset map).
 */

const CHUNK_ERROR =
  /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading chunk [\w-]+ failed|chunkloaderror/i;

export function isChunkLoadError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { name, message } = error as { name?: unknown; message?: unknown };
  if (name === 'ChunkLoadError') return true;
  return typeof message === 'string' && CHUNK_ERROR.test(message);
}

export async function importWithRetry<T>(
  load: () => Promise<T>,
  delayMs = 350,
): Promise<T> {
  try {
    return await load();
  } catch (first) {
    // Only chunk failures are worth a second attempt; a genuine module
    // evaluation error would throw identically and should surface fast.
    if (!isChunkLoadError(first)) throw first;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return load();
  }
}

// Mirrors React.lazy's own signature (ComponentType<any>) so prop types
// flow through inference exactly as with plain lazy().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() => importWithRetry(load));
}
