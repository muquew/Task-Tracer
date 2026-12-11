#!/usr/bin/env node
/**
 * Keep every shipped version reference aligned with package.json.
 *
 *   npm run version:sync                 sync + verify
 *   npm run version:sync -- --check      verify only (CI drift gate)
 *   npm run release:prepare -- 6.2.0     bump, sync, convert Unreleased
 *
 * package.json is the single source of truth. Synced targets:
 * package-lock.json (root + packages[""]), diagnostics constants in
 * src/store/task-transfer.ts, and the .github/CONTRIBUTING.md header.
 * docs/changelog.md must contain a section for the current version.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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

/**
 * Turn the changelog's Unreleased section into the release section,
 * preserving its entries verbatim (subheadings included), and leave a
 * fresh empty Unreleased above it. An empty Unreleased gains a TODO
 * placeholder so the release workflow's TODO gate still trips. With
 * no Unreleased section, scaffold a TODO section before the first
 * release. A version that already has a section is left untouched.
 * Pure (exported for scripts/version.test.mjs).
 */
export function prepareChangelog(changelog, version, date) {
  const heading = new RegExp(`^## ${version.replaceAll('.', '\\.')}(\\s|$)`, 'm');
  if (heading.test(changelog)) return { text: changelog, action: 'exists' };

  const unreleased = /^## Unreleased[ \t]*$/m.exec(changelog);
  if (unreleased) {
    const bodyStart = unreleased.index + unreleased[0].length;
    const rest = changelog.slice(bodyStart);
    const nextSection = /^## /m.exec(rest);
    const body = nextSection ? rest.slice(0, nextSection.index) : rest;
    const entries = body.trim() ? body : '\n\n- TODO: release notes.\n\n';
    const text =
      changelog.slice(0, unreleased.index) +
      `## Unreleased\n\n## ${version} — ${date}` +
      entries +
      (nextSection ? rest.slice(nextSection.index) : '');
    return { text, action: 'converted' };
  }

  const scaffold = `## ${version} — ${date}\n\n- TODO: release notes.\n\n`;
  const firstSection = changelog.indexOf('\n## ');
  const text =
    firstSection === -1
      ? `${changelog.trimEnd()}\n\n${scaffold}`
      : changelog.slice(0, firstSection + 1) + scaffold + changelog.slice(firstSection + 1);
  return { text, action: 'scaffolded' };
}

function prepare(version) {
  if (!SEMVER.test(version ?? '')) {
    fail('usage: npm run release:prepare -- <x.y.z>');
  }
  const pkg = JSON.parse(read('package.json'));
  pkg.version = version;
  write('package.json', `${JSON.stringify(pkg, null, 2)}\n`);

  const date = new Date().toISOString().slice(0, 10);
  const { text, action } = prepareChangelog(read('docs/changelog.md'), version, date);
  if (action !== 'exists') {
    write('docs/changelog.md', text);
    console.log(
      action === 'converted'
        ? `version: converted Unreleased into docs/changelog.md section for ${version} (entries preserved)`
        : `version: scaffolded docs/changelog.md section for ${version} — fill in the notes`,
    );
  }

  sync();
  console.log('version: running npm run check…');
  execFileSync('npm', ['run', 'check'], { cwd: root, stdio: 'inherit' });
  console.log(`version: ${version} prepared. Next: finish changelog notes, commit, tag v${version}.`);
}

// Run only as a script; importing (the test) must not execute.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (command === 'sync') {
    sync({ checkOnly: args.includes('--check') });
  } else if (command === 'prepare') {
    prepare(args[1]);
  } else {
    fail(`unknown command "${command}" (expected sync | prepare)`);
  }
}
