#!/usr/bin/env node
/**
 * Build the portable ZIP: release/task-tracer-<version>.zip
 * plus its .sha256 sidecar (same format as the legacy releases).
 *
 * Payload = dist/, plus
 * LICENSE / README.md / README_zh_cn.md / docs/third-party-notices.md
 * (shipped at the ZIP root as third-party-notices.md), a
 * standalone vercel.json (framework/build/install empty, output ".",
 * same security + cache headers as the hosted config), and an
 * integrity.json with per-file SHA-256 — mirroring the v5.3.0 story.
 * The ZIP is a GitHub Release asset only; it is never committed.
 *
 * Deterministic: entries sorted, fixed 2025-01-01 timestamps, deflate
 * level 9, pure Node (node:zlib) — no new dependencies. Run after
 * `vite build && node scripts/build-sw.mjs`.
 *
 * Usage: node scripts/build-zip.mjs [--version 6.0.0]
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const args = process.argv.slice(2);
const versionFlag = args.indexOf('--version');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version =
  versionFlag >= 0 ? args[versionFlag + 1] : String(pkg.version).replace(/-.*$/, '');
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`build-zip: version "${version}" is not semver.`);
  process.exit(1);
}

const distSw = join(dist, 'sw.js');
if (!existsSync(join(dist, 'index.html')) || !existsSync(distSw)) {
  console.error('build-zip: dist/ incomplete — run "vite build && node scripts/build-sw.mjs" first.');
  process.exit(1);
}
if (readFileSync(distSw, 'utf8').includes('__SW_VERSION__')) {
  console.error('build-zip: dist/sw.js is still the raw template — run scripts/build-sw.mjs.');
  process.exit(1);
}

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/** @type {Map<string, Buffer>} archive path -> bytes */
const payload = new Map();
for (const full of walk(dist)) {
  const rel = relative(dist, full).split(sep).join('/');
  if (rel === 'integrity.json' || rel === 'vercel.json') continue; // regenerated below
  payload.set(rel, readFileSync(full));
}
for (const name of ['LICENSE', 'README.md', 'README_zh_cn.md']) {
  const full = join(root, name);
  if (existsSync(full)) payload.set(name, readFileSync(full));
}
{
  const notices = join(root, 'docs', 'third-party-notices.md');
  if (existsSync(notices)) payload.set('third-party-notices.md', readFileSync(notices));
}

// Standalone deployment config: serve the extracted app directly, with
// exactly the hosted headers (single source: root vercel.json).
const hosted = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const standalone = {
  framework: null,
  installCommand: '',
  buildCommand: '',
  outputDirectory: '.',
  headers: hosted.headers,
};
payload.set('vercel.json', Buffer.from(`${JSON.stringify(standalone, null, 2)}\n`));

function git(args) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}
const fileHashes = {};
for (const name of [...payload.keys()].sort()) {
  fileHashes[name] = createHash('sha256').update(payload.get(name)).digest('hex');
}
const integrity = {
  app: 'Task Tracer',
  version,
  commit: git(['rev-parse', 'HEAD']),
  working_tree_dirty: git(['status', '--porcelain']).length > 0,
  files: fileHashes,
};
payload.set('integrity.json', Buffer.from(`${JSON.stringify(integrity, null, 2)}\n`));

// --- minimal deterministic ZIP writer (store/deflate, no zip64) ---
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
// DOS date/time for 2025-01-01 00:00:00 (legacy fixed timestamp).
const DOS_TIME = 0;
const DOS_DATE = ((2025 - 1980) << 9) | (1 << 5) | 1;

const names = [...payload.keys()].sort();
const localParts = [];
const centralParts = [];
let offset = 0;
for (const name of names) {
  const data = payload.get(name);
  const compressed = deflateRawSync(data, { level: 9 });
  const useDeflate = compressed.length < data.length;
  const body = useDeflate ? compressed : data;
  const nameBytes = Buffer.from(name, 'utf8');
  const crc = crc32(data);

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
  local.writeUInt16LE(useDeflate ? 8 : 0, 8);
  local.writeUInt16LE(DOS_TIME, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(body.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBytes.length, 26);
  local.writeUInt16LE(0, 28);
  localParts.push(local, nameBytes, body);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4); // version made by
  central.writeUInt16LE(20, 6); // version needed
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(useDeflate ? 8 : 0, 10);
  central.writeUInt16LE(DOS_TIME, 12);
  central.writeUInt16LE(DOS_DATE, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(body.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt32LE((0o100644 * 65536) >>> 0, 38); // external attrs: regular file 0644
  central.writeUInt32LE(offset, 42);
  centralParts.push(central, nameBytes);

  offset += local.length + nameBytes.length + body.length;
}
const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(names.length, 8);
end.writeUInt16LE(names.length, 10);
end.writeUInt32LE(centralSize, 12);
end.writeUInt32LE(offset, 16);

const zip = Buffer.concat([...localParts, ...centralParts, end]);
const releaseDir = join(root, 'release');
mkdirSync(releaseDir, { recursive: true });
const zipName = `task-tracer-${version}.zip`;
writeFileSync(join(releaseDir, zipName), zip);
const digest = createHash('sha256').update(zip).digest('hex');
writeFileSync(join(releaseDir, `${zipName}.sha256`), `${digest}  ${zipName}\n`);
console.log(
  `build-zip: release/${zipName} ${names.length} files, ` +
    `${(zip.length / 1024).toFixed(1)} KiB, sha256=${digest}`,
);
