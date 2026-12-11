#!/usr/bin/env node
/**
 * Probe for prepareChangelog (npm run test:scripts, part of check):
 * release:prepare must convert the Unreleased heading into the
 * release heading preserving entries, never scaffold a TODO section
 * above a full Unreleased.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareChangelog } from './version.mjs';

const FULL = `# Changelog

Intro.

## Unreleased

Today is the desk.

### Added

- Accents.

### Removed

- Saved-views UI.

## 6.2.0 — 2026-12-11

- Old.
`;

test('converts Unreleased, preserving entries and subheadings verbatim', () => {
  const { text, action } = prepareChangelog(FULL, '6.3.0', '2026-12-20');
  assert.equal(action, 'converted');
  assert.equal(
    text,
    `# Changelog

Intro.

## Unreleased

## 6.3.0 — 2026-12-20

Today is the desk.

### Added

- Accents.

### Removed

- Saved-views UI.

## 6.2.0 — 2026-12-11

- Old.
`,
  );
  assert.ok(!text.includes('TODO'));
});

test('empty Unreleased gains a TODO placeholder under the new heading', () => {
  const { text, action } = prepareChangelog(
    '# Changelog\n\n## Unreleased\n\n## 6.2.0 — 2026-12-11\n\n- Old.\n',
    '6.3.0',
    '2026-12-20',
  );
  assert.equal(action, 'converted');
  assert.ok(text.includes('## Unreleased\n\n## 6.3.0 — 2026-12-20\n\n- TODO: release notes.\n\n## 6.2.0'));
});

test('existing version section is left untouched', () => {
  const { text, action } = prepareChangelog(FULL, '6.2.0', '2026-12-20');
  assert.equal(action, 'exists');
  assert.equal(text, FULL);
});

test('no Unreleased section scaffolds a TODO section first', () => {
  const { text, action } = prepareChangelog(
    '# Changelog\n\n## 6.2.0 — 2026-12-11\n\n- Old.\n',
    '6.3.0',
    '2026-12-20',
  );
  assert.equal(action, 'scaffolded');
  assert.ok(text.indexOf('## 6.3.0') < text.indexOf('## 6.2.0'));
  assert.ok(text.includes('- TODO: release notes.'));
});

test('version dots are not wildcards', () => {
  const { action } = prepareChangelog('## 6x3x0\n', '6.3.0', '2026-12-20');
  assert.equal(action, 'scaffolded');
});
