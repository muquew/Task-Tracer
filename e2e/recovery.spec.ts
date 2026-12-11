import { expect, test } from '@playwright/test';
import { gotoApp } from './helpers';

/**
 * Stale-tab chunk failure: a service-worker update swaps hashed assets,
 * the old tab clicks a lazy route whose chunk no longer exists. The app
 * must show a reload prompt inside the shell, not a white screen.
 * Service workers are blocked in this spec: with one active, its
 * precache would serve the chunk and mask the failure (and SW fetches
 * bypass page.route). The stale-tab case is exactly "chunk in neither
 * cache nor server", which abort + no SW reproduces.
 */
test.use({ serviceWorkers: 'block' });
test('failed lazy chunk shows reload prompt, shell survives', async ({ page }) => {
  await page.route('**/assets/LibraryView-*.js', (route) => route.abort());
  await gotoApp(page);

  await page.getByRole('button', { name: /^任务库/ }).first().click();

  await expect(page.getByRole('heading', { name: '应用已更新' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重新载入' })).toBeVisible();
  // Shell is intact: sidebar navigation still there, and leaving the
  // broken route clears the boundary.
  await page.getByRole('button', { name: /^今天/ }).first().click();
  await expect(page.getByRole('heading', { name: '应用已更新' })).toHaveCount(0);
});
