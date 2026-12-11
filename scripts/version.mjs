#!/usr/bin/env node
/**
 * Keep every shipped version reference aligned with package.json.
 *
 *   npm run version:sync                 sync + verify
 *   npm run version:sync -- --check      verify only (CI drift gate)
 *   npm run release:prepare -- 6.2.0     bump, sync, scaffold changelog
 *
 * package.json is the single source of truth. Synced targets:
 * package-lock.json (root + packages[""]), diagnostics constants in
 * src/store/task-transfer.ts, and the .github/CONTRIBUTING.md header.
 * docs/changelog.md must contain a section for the current version.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER = /^\d+\.\d+\.\d+$/;
const args = process.argv.slice(2);
const command = args[0] ?? 'sync';

function fail(message) {
  console.error(`version: ${message}`);
  process.exit(1);
}

function read(rel) {
  return readFileSync(join(root, rel), 'utf8');
}

function write(rel, text) {
  writeFileSync(join(root, rel), text);
}

function packageVersion() {
  const version = JSON.parse(read('package.json')).version;
  if (!SEMVER.test(version ?? '')) fail(`package.json version "${version}" is not semver`);
  return version;
}

function replaceOnce(text, pattern, replacement, label) {
  if (!pattern.test(text)) fail(`could not find ${label}`);
  return text.replace(pattern, replacement);
}

/** Return [{rel, before, after}] for every synced file at `version`. */
function syncedFiles(version) {
  const files = [];

  const lock = JSON.parse(read('package-lock.json'));
  lock.version = version;
  if (lock.packages?.['']) lock.packages[''].version = version;
  files.push({
    rel: 'package-lock.json',
    before: read('package-lock.json'),
    after: `${JSON.stringify(lock, null, 2)}\n`,
  });

  const transfer = read('src/store/task-transfer.ts');
  files.push({
    rel: 'src/store/task-transfer.ts',
    before: transfer,
    after: replaceOnce(
      replaceOnce(
        transfer,
        /appVersion: '[^']+'/,
        `appVersion: '${version}'`,
        'appVersion in src/store/task-transfer.ts',
      ),
      /resourceVersion: '[^']+'/,
      `resourceVersion: '${version}'`,
      'resourceVersion in src/store/task-transfer.ts',
    ),
  });

  const contributing = read('.github/CONTRIBUTING.md');
  files.push({
    rel: '.github/CONTRIBUTING.md',
    before: contributing,
    after: replaceOnce(
      contributing,
      /Task Tracer \d+\.\d+\.\d+/,
      `Task Tracer ${version}`,
      'version header in .github/CONTRIBUTING.md',
    ),
  });

  return files;
}

function requireChangelogSection(version) {
  const changelog = read('docs/changelog.md');
  const heading = new RegExp(`^## ${version.replaceAll('.', '\\.')}(\\s|$)`, 'm');
  if (!heading.test(changelog)) {
    fail(`docs/changelog.md has no "## ${version}" section — add release notes first`);
  }
}

function sync({ checkOnly = false } = {}) {
  const version = packageVersion();
  requireChangelogSection(version);
  const drift = [];
  for (const file of syncedFiles(version)) {
    if (file.before === file.after) continue;
    drift.push(file.rel);
    if (!checkOnly) write(file.rel, file.after);
  }
  if (checkOnly && drift.length > 0) {
    fail(`version drift at ${version}: ${drift.join(', ')} — run "npm run version:sync"`);
  }
  console.log(
    drift.length === 0
      ? `version: ${version} already in sync`
      : `version: synced ${version} → ${drift.join(', ')}`,
  );
}

function prepare(version) {
  if (!SEMVER.test(version ?? '')) {
    fail('usage: npm run release:prepare -- <x.y.z>');
  }
  const pkg = JSON.parse(read('package.json'));
  pkg.version = version;
  write('package.json', `${JSON.stringify(pkg, null, 2)}\n`);

  const changelog = read('docs/changelog.md');
  if (!new RegExp(`^## ${version.replaceAll('.', '\\.')}(\\s|$)`, 'm').test(changelog)) {
    const date = new Date().toISOString().slice(0, 10);
    const scaffold = `## ${version} — ${date}\n\n- TODO: release notes.\n\n`;
    const firstSection = changelog.indexOf('\n## ');
    write(
      'docs/changelog.md',
      firstSection === -1
        ? `${changelog.trimEnd()}\n\n${scaffold}`
        : changelog.slice(0, firstSection + 1) + scaffold + changelog.slice(firstSection + 1),
    );
    console.log(`version: scaffolded docs/changelog.md section for ${version} — fill in the notes`);
  }

  sync();
  console.log('version: running npm run check…');
  execFileSync('npm', ['run', 'check'], { cwd: root, stdio: 'inherit' });
  console.log(`version: ${version} prepared. Next: finish changelog notes, commit, tag v${version}.`);
}

if (command === 'sync') {
  sync({ checkOnly: args.includes('--check') });
} else if (command === 'prepare') {
  prepare(args[1]);
} else {
  fail(`unknown command "${command}" (expected sync | prepare)`);
}
