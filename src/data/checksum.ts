/**
 * Backup integrity checksum (§5.2): FNV-1a-32 over a stable stringification
 * (object keys sorted recursively, arrays in order, undefined object
 * properties dropped, undefined array items → null). Characters are UTF-16
 * code units (charCodeAt), not UTF-8 bytes — surrogate pairs count twice.
 */

export function stableStringify(value: unknown): string | undefined {
  if (value === null) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value) ?? undefined;
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item) ?? 'null').join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .sort()
    .map((key) => {
      const serialized = stableStringify(record[key]);
      return serialized === undefined ? null : `${JSON.stringify(key)}:${serialized}`;
    })
    .filter(Boolean);
  return `{${entries.join(',')}}`;
}

export function createStableHash(value: unknown): string {
  const text = stableStringify(value) ?? '';
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Checksum of a payload object, ignoring any existing `checksum` field. */
export function createChecksum(payload: Record<string, unknown>): string {
  const copy = { ...payload };
  delete copy.checksum;
  return `fnv1a32:${createStableHash(copy)}`;
}
