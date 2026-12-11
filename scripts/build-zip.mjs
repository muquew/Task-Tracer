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
 * The ZIP README copies also gain a serve-over-HTTP banner at the top
 * (injected here, not in the repo README facade): opening index.html
 * via file:// breaks the service worker, manifest and module loading.
 *
 * ZIP copies are made self-contained: README image/link targets that
 * point into the repo (docs/, public/) are rewritten to absolute
 * raw.githubusercontent.com URLs, third-party-notices links are
 * rebased to the ZIP root, and any remaining relative link that does
 * not resolve inside the ZIP fails the build. Hosted-only files are
 * excluded: robots.txt / sitemap.xml (they name todo.muquew.com) and
 * screenshots/ (PWA install screenshots, ~300 KiB; the ZIP manifest
 * copy drops its screenshots array to match). scripts/build-sw.mjs
 * likewise keeps robots/sitemap out of the precache, so the shipped
 * service worker never expects files the ZIP does not contain.
 * Missing required files are a build error, never silently skipped.
 *
 * Entry order and timestamps are fixed (sorted, 2025-01-01) and
 * compression is deflate level 9 via node:zlib, but the archive is
 * NOT byte-for-byte deterministic across builds: integrity.json
 * records the git commit and dirty flag, and deflate output can vary
 * with the zlib version. Run after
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
if (
  !existsSync(join(dist, 'index.html')) ||
  !existsSync(join(dist, 'manifest.json')) ||
  !existsSync(distSw)
) {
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
// Hosted-only files: robots/sitemap name the production origin, and
// screenshots/ only feeds the hosted PWA install UI.
const EXCLUDED_FILES = new Set(['integrity.json', 'vercel.json', 'robots.txt', 'sitemap.xml']);
for (const full of walk(dist)) {
  const rel = relative(dist, full).split(sep).join('/');
  if (EXCLUDED_FILES.has(rel) || rel.startsWith('screenshots/')) continue;
  payload.set(rel, readFileSync(full));
}

function required(rel) {
  const full = join(root, rel);
  if (!existsSync(full)) {
    console.error(`build-zip: required file missing: ${rel}`);
    process.exit(1);
  }
  return readFileSync(full, 'utf8');
}

const RAW_BASE = 'https://raw.githubusercontent.com/muquew/Task-Tracer/main/';

/**
 * README copies: repo-relative targets (docs/assets/…, public/fav/…)
 * do not exist inside the ZIP, so point them at the repo. Targets
 * that ship in the ZIP (LICENSE, the other README) stay relative.
 * A referenced repo file that does not exist is a build error.
 */
const ZIP_README_BANNER = {
  'README.md':
    '> **Portable ZIP:** extract, then serve this folder over HTTP — ' +
    'for example `python3 -m http.server 8000`, then open ' +
    '`http://localhost:8000/`. Do not open `index.html` via `file://`: ' +
    'the service worker, install manifest and module scripts need an ' +
    'HTTP(S) origin, and each origin is its own workspace (data does ' +
    'not carry over from todo.muquew.com).\n\n',
  'README_zh_cn.md':
    '> **便携 ZIP：** 解压后用 HTTP 方式打开本文件夹——例如运行 ' +
    '`python3 -m http.server 8000`，再访问 `http://localhost:8000/`。' +
    '不要用 `file://` 直接打开 `index.html`：Service Worker、安装清单与' +
    '模块脚本都需要 HTTP(S) origin，且每个 origin 是独立工作区' +
    '（数据不会从 todo.muquew.com 自动带过来）。\n\n',
};

function zipReadme(rel) {
  return (ZIP_README_BANNER[rel] ?? '') + required(rel).replace(
    /((?:src|href)="|\]\()((?:docs|public)\/[^")\s]+)/g,
    (match, prefix, target) => {
      if (!existsSync(join(root, target))) {
        console.error(`build-zip: ${rel} references missing repo file: ${target}`);
        process.exit(1);
      }
      return `${prefix}${RAW_BASE}${target}`;
    },
  );
}
payload.set('README.md', Buffer.from(zipReadme('README.md')));
payload.set('README_zh_cn.md', Buffer.from(zipReadme('README_zh_cn.md')));
payload.set('LICENSE', Buffer.from(required('LICENSE')));

/**
 * third-party-notices.md ships at the ZIP root, one level up from
 * docs/: rebase its links so none escape the archive
 * (../LICENSE → LICENSE, ../public/fonts/… → fonts/…, since dist/
 * mirrors public/ at the root).
 */
payload.set(
  'third-party-notices.md',
  Buffer.from(
    required('docs/third-party-notices.md')
      .replaceAll('](../public/', '](')
      .replaceAll('](../LICENSE)', '](LICENSE)'),
  ),
);

// The ZIP excludes screenshots/, so its manifest must not advertise
// install screenshots that are not in the archive.
{
  const manifest = JSON.parse(payload.get('manifest.json').toString('utf8'));
  delete manifest.screenshots;
  payload.set('manifest.json', Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`));
}

// Every relative link left in the shipped markdown must resolve to a
// file inside the ZIP; a dangling link is a build error.
for (const name of ['README.md', 'README_zh_cn.md', 'third-party-notices.md']) {
  const text = payload.get(name).toString('utf8');
  const targets = [
    ...text.matchAll(/(?:src|href)="([^"]+)"/g),
    ...text.matchAll(/\]\(([^)\s]+)\)/g),
  ].map((match) => match[1]);
  for (const target of targets) {
    if (/^(?:https?:|mailto:|#)/.test(target)) continue;
    const path = target.split('#')[0];
    if (path && !payload.has(path)) {
      console.error(`build-zip: ${name} links to ${target}, which is not in the ZIP`);
      process.exit(1);
    }
  }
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
