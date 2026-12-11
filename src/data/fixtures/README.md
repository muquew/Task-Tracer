# Data-compatibility fixtures

Synthetic 5.3.0 backups generated from the legacy app during the Phase 0
audit (2026-12); no real user data. They are the in-repo source of truth
for the zero-difference round-trip contract — nothing here depends on
paths outside this repository.

- `task-backup-rich-5.3.0.json` — 15 tasks exercising every field
  (byte-identical copies: `src/dev/rich-fixture.json`,
  `e2e/fixtures/task-backup-rich-5.3.0.json`).
- `task-backup-5.3.0.json` — 8-task plain backup.
- `saved-views-5.3.0.json` — 2 saved views.

Verified by `npm run test:roundtrip` (`scripts/verify-roundtrip.mjs`,
part of `npm run check` and CI): fixture checksums, import through the
real repository/backup code, export, field-by-field diff — zero
differences required. Do not regenerate or edit these files to make a
failing round-trip pass; a diff means the data layer broke compatibility.
