# E2E behavior tests

Playwright suite over the production build (`playwright.config.ts` builds
into `e2e/dist` and serves it with `vite preview` on port 4179). Each test
gets a fresh browser context, hence fresh IndexedDB/localStorage; tests
create their own data through the UI with semantic locators
(role/label/placeholder), in zh-CN / Asia/Tokyo.

```bash
npm run test:e2e            # full suite (chromium)
npm run test:a11y           # axe audit only (a11y.spec.ts, serious/critical gate)
npx playwright test e2e/library.spec.ts
npx playwright show-report  # after a failure
```

`fixtures/task-backup-rich-5.3.0.json` is the synthetic 5.3.0 rich backup
from the Phase 0 audit (byte-identical to `src/dev/rich-fixture.json`),
used for the import/export round-trip tests. No real user backup belongs
in this directory.
