import { describe, expect, it, vi } from 'vitest';
import { importWithRetry, isChunkLoadError } from './lazy';

const chunkError = () =>
  new TypeError(
    'Failed to fetch dynamically imported module: https://example.test/assets/LibraryView-abc123.js',
  );

describe('isChunkLoadError', () => {
  it('recognizes browser chunk-failure messages', () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(
      isChunkLoadError(new Error('Importing a module script failed.')),
    ).toBe(true);
    expect(
      isChunkLoadError(
        new Error('error loading dynamically imported module: /assets/x.js'),
      ),
    ).toBe(true);
    const named = new Error('Loading chunk 42 failed');
    named.name = 'ChunkLoadError';
    expect(isChunkLoadError(named)).toBe(true);
  });

  it('rejects ordinary errors and non-errors', () => {
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('importWithRetry', () => {
  it('retries a chunk failure once and resolves', async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(chunkError())
      .mockResolvedValueOnce('module');
    await expect(importWithRetry(load, 0)).resolves.toBe('module');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('propagates after the second chunk failure (boundary shows reload)', async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValue(chunkError());
    await expect(importWithRetry(load, 0)).rejects.toThrow(
      /Failed to fetch dynamically imported module/,
    );
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('does not retry non-chunk errors', async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockRejectedValue(new Error('module evaluation exploded'));
    await expect(importWithRetry(load, 0)).rejects.toThrow('exploded');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
