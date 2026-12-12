import { expect, test } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * PWA update-prompt contract:
 *  - genuine first install (no prior service worker) must NOT show
 *    "new version available" when the first worker claims the page;
 *  - a later, genuinely newer worker installing behind a controlled
 *    page MUST show it.
 *
 * The suite's preview server cannot change its bundle mid-test, and
 * service-worker script fetches bypass page.route(), so this spec
 * serves the same production build (e2e/dist, built by the config's
 * webServer) from its own static server and flips the sw.js version
 * string to simulate the next deploy.
 */

const DIST = fileURLToPath(new URL('./dist', import.meta.url));
const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain',
  '.xml': 'application/xml',
};

interface FixtureServer {
  origin: string;
  /** From now on, serve sw.js with a different bundle version. */
  deployNewVersion: () => void;
  close: () => Promise<void>;
}

async function startFixtureServer(): Promise<FixtureServer> {
  let deployed = false;
  const server: Server = createServer((req, res) => {
    void (async () => {
      const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      const rel = pathname === '/' ? 'index.html' : normalize(pathname).replace(/^\/+/, '');
      try {
        let body: Buffer | string = await readFile(join(DIST, rel));
        if (rel === 'sw.js' && deployed) {
          body = body
            .toString('utf8')
            .replace(/const VERSION = '[^']+'/, "const VERSION = '6.0.0-e2eupdate'");
        }
        res.writeHead(200, {
          'content-type': MIME[extname(rel)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        });
        res.end(body);
      } catch {
        res.writeHead(404).end();
      }
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no server address');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    deployNewVersion: () => {
      deployed = true;
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}


/**
 * Condition wait replacing fixed sleeps: flush an explicit update
 * check, then wait until the registration is fully settled — an
 * active worker controlling the page, nothing installing or
 * waiting. A wrongly-marked update prompt is set synchronously
 * from the installing worker's statechange / the registration
 * check, both of which have necessarily fired by the time this
 * settles, so "no prompt" asserted after it is meaningful.
 */
async function settleServiceWorker(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    await registration.update().catch(() => undefined);
  });
  await page.waitForFunction(
    async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return Boolean(
        registration?.active &&
          !registration.installing &&
          !registration.waiting &&
          navigator.serviceWorker.controller,
      );
    },
    null,
    { timeout: 15_000 },
  );
}

test.describe('pwa update prompt', () => {
  test('no prompt on first install, prompt on genuine update', async ({ page }) => {
    const fixture = await startFixtureServer();
    try {
      const prompt = page.locator('[data-pwa-update-prompt]');

      // First install: fresh context, no prior worker. Wait until the
      // worker controls the page, then give any prompt a chance to
      // (wrongly) appear. The fixture origin is not the suite origin,
      // so the storageState onboarding flag does not apply there —
      // seed it directly or the intro dialog blocks capture.
      await page.addInitScript(() => localStorage.setItem('onboarding-done', '1'));
      await page.goto(`${fixture.origin}/`);
      await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
      // A task created under the old shell must survive the update.
      const captureBox = page.getByPlaceholder(/添加任务|今天要做什么/);
      await captureBox.click();
      await captureBox.fill('更新前任务E2E');
      await captureBox.press('Enter');
      await expect(page.getByRole('article', { name: '更新前任务E2E' })).toBeVisible();
      await settleServiceWorker(page);
      await expect(prompt).toHaveCount(0);

      // Reload under the same worker: still no prompt.
      await page.reload();
      await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
      await settleServiceWorker(page);
      await expect(prompt).toHaveCount(0);

      // Genuine update: a newer worker installs and waits behind the
      // controlled page; the prompt must appear.
      fixture.deployNewVersion();
      await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        await registration?.update();
      });
      await expect(prompt).toBeVisible({ timeout: 20_000 });
      await expect(prompt).toContainText('新版本可用');

      // Notification stack: install prompt + a toast coexist with the
      // update prompt without overlapping (regression: all three used
      // to share bottom-center fixed positioning and cover each other).
      await page.evaluate(() => {
        const event = new Event('beforeinstallprompt') as Event & {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: string }>;
        };
        event.prompt = () => Promise.resolve();
        event.userChoice = Promise.resolve({ outcome: 'dismissed' });
        window.dispatchEvent(event);
      });
      const install = page.locator('[data-pwa-install-prompt]');
      await expect(install).toBeVisible();
      await page
        .getByRole('checkbox', { name: '标为完成: 更新前任务E2E' })
        .click();
      // The update prompt is also role=status; wait for the
      // completed toast specifically, then for all three slots.
      const toast = page.locator('[data-notification-stack] [role="status"]', {
        hasText: '已完成',
      });
      await expect(toast).toBeVisible();
      const readBoxes = () =>
        page.evaluate(() => {
          const stack = document.querySelector('[data-notification-stack]');
          if (!stack) return [];
          return [...stack.children].map((el) => {
            const r = el.getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
          });
        });
      // Poll: the toast's enter animation translates it over the
      // slot below for a few frames; settled boxes must not overlap.
      await expect
        .poll(async () => {
          const boxes = await readBoxes();
          if (boxes.length < 3) return false;
          for (let i = 0; i < boxes.length; i += 1) {
            for (let j = i + 1; j < boxes.length; j += 1) {
              const a = boxes[i]!;
              const b = boxes[j]!;
              if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) {
                return false;
              }
            }
          }
          return true;
        })
        .toBe(true);

      // Apply the update: page reloads under the new worker, data intact.
      await prompt.getByRole('button', { name: '更新', exact: true }).click();
      await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled({ timeout: 20_000 });
      // The task was completed before the update, so it sits in the
      // collapsed completed fold after reload; open it.
      await page.locator('summary:visible', { hasText: '已完成' }).click({
        timeout: 20_000,
      });
      await expect(page.getByRole('article', { name: '更新前任务E2E' })).toBeVisible({
        timeout: 20_000,
      });
    } finally {
      await fixture.close();
    }
  });
});

test.describe('pwa install prompt dismissal', () => {
  async function fireInstallPrompt(page: import('@playwright/test').Page): Promise<void> {
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt') as Event & {
        prompt: () => Promise<void>;
        userChoice: Promise<{ outcome: string }>;
      };
      event.prompt = () => Promise.resolve();
      event.userChoice = Promise.resolve({ outcome: 'dismissed' });
      window.dispatchEvent(event);
    });
  }

  test('explicit dismiss persists across reload and re-fired events', async ({ page }) => {
    const install = page.locator('[data-pwa-install-prompt]');
    await page.goto('/');
    await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
    await fireInstallPrompt(page);
    await expect(install).toBeVisible();
    // Re-firing in the same session must not duplicate or resurrect.
    await install.getByRole('button', { name: /不用|Not now/ }).click();
    await expect(install).toHaveCount(0);
    await fireInstallPrompt(page);
    await expect(install).toHaveCount(0);

    // The regression: dismissal was in-memory only, so every refresh
    // (browser re-fires beforeinstallprompt) brought the banner back.
    await page.reload();
    await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
    await fireInstallPrompt(page);
    await expect(install).toHaveCount(0);
    const record = await page.evaluate(() =>
      localStorage.getItem('task-tracer-install-prompt'),
    );
    expect(record).toContain('"kind":"explicit"');
  });

  test('passive ignore (refresh without answering) does not re-show', async ({ page }) => {
    const install = page.locator('[data-pwa-install-prompt]');
    await page.goto('/');
    await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
    await fireInstallPrompt(page);
    await expect(install).toBeVisible();

    await page.reload();
    await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
    await fireInstallPrompt(page);
    await expect(install).toHaveCount(0);
    const record = await page.evaluate(() =>
      localStorage.getItem('task-tracer-install-prompt'),
    );
    expect(record).toContain('"kind":"passive"');
  });

  test('never shows in standalone display mode', async ({ page }) => {
    await page.addInitScript(() => {
      const original = window.matchMedia.bind(window);
      window.matchMedia = (query: string) =>
        query.includes('display-mode: standalone')
          ? ({
              matches: true,
              media: query,
              onchange: null,
              addListener: () => undefined,
              removeListener: () => undefined,
              addEventListener: () => undefined,
              removeEventListener: () => undefined,
              dispatchEvent: () => false,
            } as MediaQueryList)
          : original(query);
    });
    const install = page.locator('[data-pwa-install-prompt]');
    await page.goto('/');
    await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
    await fireInstallPrompt(page);
    await expect(install).toHaveCount(0);
  });
});
