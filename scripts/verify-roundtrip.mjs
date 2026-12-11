#!/usr/bin/env node
/**
 * Round-trip proof for the data layer.
 *
 * Imports the 5.3.0 fixtures through the real repository + backup code
 * (parse → replaceAll / saved-views store → snapshot → load-normalize →
 * export) and diffs field-by-field against the originals. Zero differences
 * required. Also checks fixture checksums and the saved-views merge path.
 *
 * The TypeScript sources in src/data (plus src/domain/types.ts) are compiled to a temp dir with the
 * repo's own typescript devDependency, then required as CommonJS.
 *
 * Usage: node scripts/verify-roundtrip.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');
const fixturesDir = resolve(repoRoot, 'src', 'data', 'fixtures');
const require = createRequire(join(repoRoot, 'package.json'));

const buildDir = mkdtempSync(join(tmpdir(), 'task-tracer-data-'));
let failures = 0;
const check = (label, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};

/** Recursive field-by-field diff; returns list of differing paths. */
function diffValues(a, b, path, out) {
  if (Object.is(a, b)) return;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    out.push(`${path}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push(`${path}: array vs non-array`);
    return;
  }
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) diffValues(a[key], b[key], `${path}.${key}`, out);
}

function diffById(original, roundTripped, label) {
  const before = new Map(original.map((item) => [item.id, item]));
  const after = new Map(roundTripped.map((item) => [item.id, item]));
  const diffs = [];
  if (before.size !== after.size) diffs.push(`count: ${before.size} !== ${after.size}`);
  for (const [id, item] of before) {
    if (!after.has(id)) diffs.push(`${label} ${id}: missing after round-trip`);
    else diffValues(item, after.get(id), `${label} ${id}`, diffs);
  }
  for (const id of after.keys()) {
    if (!before.has(id)) diffs.push(`${label} ${id}: unexpected after round-trip`);
  }
  return diffs;
}

try {
  execFileSync(
    process.execPath,
    [
      join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc'),
      join(repoRoot, 'src', 'domain', 'types.ts'),
      ...['normalize.ts', 'checksum.ts', 'saved-views.ts', 'backup.ts', 'repository.ts'].map(
        (file) => join(repoRoot, 'src', 'data', file),
      ),
      '--outDir', buildDir,
      '--module', 'commonjs',
      '--target', 'ES2022',
      '--moduleResolution', 'node',
      '--esModuleInterop',
      '--skipLibCheck',
    ],
    { stdio: 'inherit' },
  );

  const { IDBFactory } = require('fake-indexeddb');
  const { openTaskRepository } = require(join(buildDir, 'data', 'repository.js'));
  const backup = require(join(buildDir, 'data', 'backup.js'));
  const { normalizeLoadedTasks } = require(join(buildDir, 'data', 'normalize.js'));
  const { planSavedViewsMerge } = require(join(buildDir, 'data', 'saved-views.js'));

  const readFixture = (name) => JSON.parse(readFileSync(join(fixturesDir, name), 'utf8'));

  // --- Task backups -------------------------------------------------------
  for (const name of ['task-backup-rich-5.3.0.json', 'task-backup-5.3.0.json']) {
    const original = readFixture(name);
    check(
      `${name}: fixture checksum verifies`,
      backup.createChecksum(original) === original.checksum,
      original.checksum,
    );

    const repo = await openTaskRepository({ indexedDB: new IDBFactory() });
    const parsed = backup.parseTaskBackup(original);
    check(
      `${name}: parse checksumStatus`,
      parsed.checksumStatus === 'valid',
      `${parsed.tasks.length} tasks, sourceVersion=${parsed.sourceVersion}`,
    );
    const { taskRevision } = await repo.replaceAll(parsed.tasks, 0);
    const snapshot = await repo.readTaskSnapshot();
    const exported = backup.createTaskBackup(normalizeLoadedTasks(snapshot.tasks).tasks, 'backup');
    const diffs = diffById(original.tasks, exported.tasks, 'task');
    check(
      `${name}: import → store → export round-trip`,
      diffs.length === 0,
      `${original.tasks.length} tasks, ${diffs.length} field differences, revision=${taskRevision}`,
    );
    diffs.slice(0, 20).forEach((diff) => console.log(`       ${diff}`));
    check(
      `${name}: exported checksum self-verifies`,
      backup.createChecksum(exported) === exported.checksum,
      exported.checksum,
    );
    repo.close();
  }

  // --- Saved views --------------------------------------------------------
  const viewsOriginal = readFixture('saved-views-5.3.0.json');
  check(
    'saved-views-5.3.0.json: fixture checksum verifies',
    backup.createChecksum(viewsOriginal) === viewsOriginal.checksum,
    viewsOriginal.checksum,
  );
  const incoming = backup.parseSavedViewsBackup(viewsOriginal);
  const repo = await openTaskRepository({ indexedDB: new IDBFactory() });
  await repo.updateSavedViews(() => incoming);
  const stored = await repo.getSavedViews();
  const exportedViews = backup.createSavedViewsBackup(stored, { date: viewsOriginal.date });
  const viewDiffs = diffById(viewsOriginal.savedViews, exportedViews.savedViews, 'view');
  check(
    'saved-views-5.3.0.json: parse → store → export round-trip',
    viewDiffs.length === 0,
    `${viewsOriginal.savedViews.length} views, ${viewDiffs.length} field differences`,
  );
  viewDiffs.slice(0, 20).forEach((diff) => console.log(`       ${diff}`));
  check(
    'saved-views-5.3.0.json: exported checksum matches fixture (same date)',
    exportedViews.checksum === viewsOriginal.checksum,
    exportedViews.checksum,
  );

  // The real import path merges with fresh ids (§5.3); verify counts.
  const plan = planSavedViewsMerge([], incoming);
  check(
    'saved-views merge plan into empty store',
    plan.added === incoming.length && plan.duplicate === 0 && plan.capacity === 0,
    `added=${plan.added} duplicate=${plan.duplicate} capacity=${plan.capacity}`,
  );
  const replan = planSavedViewsMerge(plan.views, incoming);
  check(
    'saved-views merge plan re-import is all duplicates',
    replan.added === 0 && replan.duplicate === incoming.length,
    `added=${replan.added} duplicate=${replan.duplicate} capacity=${replan.capacity}`,
  );
  repo.close();
} finally {
  rmSync(buildDir, { recursive: true, force: true });
}

console.log(failures === 0 ? '\nROUND-TRIP: PASS (0 differences)' : `\nROUND-TRIP: FAIL (${failures} checks failed)`);
process.exit(failures === 0 ? 0 : 1);
