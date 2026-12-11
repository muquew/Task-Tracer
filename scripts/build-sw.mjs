#!/usr/bin/env node
/**
 * Generate dist/sw.js from the public/sw.js template.
 *
 * Scans dist/ (after `vite build`), builds the precache manifest,
 * derives the bundle version `<semver>-<content-hash>` and injects
 * both into the template. Idempotent: the template is always read
 * from public/, so re-running after a previous generation is safe.
 *
 * Precache = app shell + hashed build assets + manifest + icons +
 * font. Excluded: screenshots/ (large, runtime-cached on demand),
 * robots.txt / sitemap.xml (hosted-origin files, also excluded from
 * the portable ZIP — precaching them would break its atomic SW
 * install), sw.js itself, integrity.json.
 *
 * Usage: node scripts/build-sw.mjs [--dist <dir>]
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const distFlag = args.indexOf('--dist');
const dist = resolve(root, distFlag >= 0 ? args[distFlag + 1] : 'dist');

if (!existsSync(join(dist, 'index.html'))) {
  console.error(`build-sw: ${dist}/index.html missing — run "vite build" first.`);
  process.exit(1);
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const semver = String(pkg.version).replace(/-.*$/, '');
if (!/^\d+\.\d+\.\d+$/.test(semver)) {
  console.error(`build-sw: package.json version "${pkg.version}" is not semver.`);
  process.exit(1);
}

const EXCLUDED_PREFIXES = ['screenshots/'];
const EXCLUDED_FILES = new Set(['sw.js', 'integrity.json', 'vercel.json', 'robots.txt', 'sitemap.xml']);

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const files = walk(dist)
  .map((full) => relative(dist, full).split(sep).join('/'))
  .filter((rel) => !EXCLUDED_FILES.has(rel))
  .filter((rel) => !EXCLUDED_PREFIXES.some((prefix) => rel.startsWith(prefix)))
  .sort();

for (const required of ['index.html', 'manifest.json', 'theme-init.js']) {
  if (!files.includes(required)) {
    console.error(`build-sw: required precache file missing from dist: ${required}`);
    process.exit(1);
  }
}
if (!files.some((rel) => rel.startsWith('assets/') && rel.endsWith('.js'))) {
  console.error('build-sw: no JS assets under dist/assets — build looks incomplete.');
  process.exit(1);
}

// Cross-check: every local asset referenced by index.html is precached,
// so the shell can never boot into a half-cached bundle.
const indexHtml = readFileSync(join(dist, 'index.html'), 'utf8');
const referenced = [...indexHtml.matchAll(/(?:src|href)="([^"]+)"/g)]
  .map((match) => match[1].replace(/^\.\//, '').replace(/^\//, ''))
  .filter((ref) => ref && !/^(?:https?:|data:|#)/.test(ref));
for (const ref of referenced) {
  if (!files.includes(ref)) {
    console.error(`build-sw: index.html references ${ref} but it is not in the precache set.`);
    process.exit(1);
  }
}

// Content hash over (path, bytes) pairs: any bundle change produces a
// new cache name; identical rebuilds keep the same version.
const hash = createHash('sha256');
let totalBytes = 0;
for (const rel of files) {
  const bytes = readFileSync(join(dist, rel));
  totalBytes += bytes.length;
  hash.update(rel);
  hash.update('\0');
  hash.update(bytes);
  hash.update('\0');
}
const version = `${semver}-${hash.digest('hex').slice(0, 8)}`;

// './' first so the scope URL itself is cached, then explicit files.
const precache = ['./', ...files.map((rel) => `./${rel}`)];

const template = readFileSync(join(root, 'public', 'sw.js'), 'utf8');
if (!template.includes('__SW_VERSION__') || !template.includes('__PRECACHE_MANIFEST__')) {
  console.error('build-sw: public/sw.js is missing its placeholders.');
  process.exit(1);
}
const generated = template
  .replaceAll('__SW_VERSION__', version)
  .replace('/* __PRECACHE_MANIFEST__ */ []', JSON.stringify(precache, null, 2))
  .replaceAll('__PRECACHE_MANIFEST__', 'the precache manifest');

writeFileSync(join(dist, 'sw.js'), generated);
console.log(
  `build-sw: dist/sw.js version=${version} precache=${precache.length} files ` +
    `(${(totalBytes / 1024).toFixed(1)} KiB) cache=task-tracer-v${version}`,
);
