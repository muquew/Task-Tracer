import { expect, test, type Page } from '@playwright/test';
import axe from 'axe-core';
import { capture, goLibrary, goSettings, gotoApp, openEditor, taskRow } from './helpers';

/**
 * Scripted axe-core audit (npm run test:a11y, playwright.a11y.config.ts;
 * excluded from the default e2e run so behavior tests stay fast).
 *
 * Matrix: Today / Focus / Library / Settings / Editor / Palette in zh light and
 * zh dark, Today/Editor/Palette in en light, Library/Settings in en
 * dark, and mobile Today in both themes. Fails on any serious or
 * critical violation; minor/moderate findings are logged, not gated.
 * This replaces the one-off M6 manual axe baseline — automated scans
 * still do not replace the bilingual/keyboard/narrow walkthrough.
 */

interface ViolationSummary {
  id: string;
  impact: string | null;
  help: string;
  nodes: string[];
}

async function scan(page: Page, label: string): Promise<void> {
  // Let toasts (3s plain / 6.5s actionable) leave before scanning, so
  // exit-animation opacity cannot produce contrast false positives.
  await page
    .waitForFunction(() => !document.querySelector('span[role="status"]'), null, {
      timeout: 10_000,
    })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const hasAxe = await page.evaluate(() => 'axe' in window);
  if (!hasAxe) await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async (): Promise<ViolationSummary[]> => {
    const runner = (window as unknown as { axe: typeof axe }).axe;
    const results = await runner.run(document, { resultTypes: ['violations'] });
    return results.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? null,
      help: v.help,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
  });
  const gated = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const advisory = violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
  for (const v of advisory) {
    console.log(`[a11y] ${label}: advisory ${v.impact} ${v.id} — ${v.help} (${v.nodes.join('; ')})`);
  }
  expect(
    gated,
    `${label}: serious/critical axe violations:\n${gated
      .map((v) => `  ${v.impact} ${v.id} — ${v.help} (${v.nodes.join('; ')})`)
      .join('\n')}`,
  ).toEqual([]);
  console.log(`[a11y] ${label}: no serious/critical violations (${advisory.length} advisory)`);
}

async function seedZh(page: Page): Promise<void> {
  await gotoApp(page);
  // Decisions 1/2: the tomorrow capture waits in the library; pick
  // it for today so Today's desk (and the rail next-up / Focus
  // opener) actually carries it.
  await capture(page, '明天 10:00 无障碍任务一 #检查 /项目甲');
  await capture(page, '无障碍任务二');
  // Pick it through the choose sheet (the row menu does not open
  // reliably under mobile Firefox touch emulation).
  await page.getByRole('button', { name: /为今天挑选/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet
    .getByRole('article', { name: '无障碍任务一', exact: true })
    .getByRole('button', { name: '加入今日计划' })
    .click();
  await sheet.getByRole('button', { name: '完成', exact: true }).click();
  await expect(sheet).toBeHidden();
  // Planned today + due tomorrow: shown once as the next-up card.
  await expect(
    page.getByRole('region', { name: '今日下一个截止' }),
  ).toContainText('无障碍任务一');
}

/** The five zh surfaces, in an order that reuses the seeded task. */
async function scanZhSurfaces(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await scan(page, `zh ${theme} Today`);
  // FocusView (audit P3): aria-modal dialog, entered via Rail next-up
  // (seeded task is planned today, due tomorrow). Desktop-only surface.
  const focusOpener = page.getByRole('button', { name: '开始专注' });
  if (await focusOpener.isVisible().catch(() => false)) {
    await focusOpener.click();
    await expect(page.getByRole('dialog', { name: '开始专注' })).toBeVisible();
    await scan(page, `zh ${theme} Focus`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: '开始专注' })).toBeHidden();
  }
  await page
    .getByRole('region', { name: '今日下一个截止' })
    .getByRole('button', { name: '无障碍任务一', exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '编辑任务' })).toBeVisible();
  await scan(page, `zh ${theme} Editor`);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await goLibrary(page);
  await scan(page, `zh ${theme} Library`);

  await goSettings(page);
  await scan(page, `zh ${theme} Settings`);

  await page.keyboard.press('Control+k');
  await expect(page.getByPlaceholder(/搜索或输入命令/)).toBeVisible();
  await scan(page, `zh ${theme} Palette`);
  await page.keyboard.press('Escape');
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`axe zh ${theme}`, () => {
    test.setTimeout(120_000);
    test(`Today/Library/Settings/Editor/Palette (${theme})`, async ({ page }) => {
      // Set-if-absent so a later in-test theme switch + reload sticks.
      await page.addInitScript((t) => {
        if (!localStorage.getItem('theme')) localStorage.setItem('theme', t);
      }, theme);
      await seedZh(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await scanZhSurfaces(page, theme);
    });
  });
}

test.describe('axe en', () => {
  test.use({ locale: 'en-US' });
  test.setTimeout(120_000);
  test('Today/Editor/Palette light, Library/Settings dark', async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'light');
    });
    await page.goto('/');
    const input = page.getByPlaceholder(/Add a task/);
    await expect(input).toBeEnabled();
    await input.click();
    await input.fill('Accessibility task #check /ProjectA');
    await input.press('Enter');
    await expect(page.getByRole('article', { name: 'Accessibility task', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await scan(page, 'en light Today');

    await page
      .getByRole('article', { name: 'Accessibility task', exact: true })
      .getByRole('button', { name: 'Accessibility task', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Edit task' })).toBeVisible();
    await scan(page, 'en light Editor');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.keyboard.press('Control+k');
    await expect(page.getByPlaceholder(/Search or type a command/)).toBeVisible();
    await scan(page, 'en light Palette');
    await page.keyboard.press('Escape');

    // Same context, dark theme: language persists in IndexedDB.
    await page.evaluate(() => localStorage.setItem('theme', 'dark'));
    await page.reload();
    await expect(page.getByPlaceholder(/Add a task/)).toBeEnabled();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.getByRole('button', { name: /^Library/ }).first().click();
    await expect(page.getByPlaceholder(/Search tasks/)).toBeVisible();
    await scan(page, 'en dark Library');

    // Desktop sidebar says "Settings & data"; the mobile bottom bar
    // shortens it to "Settings" (same split goSettings handles in zh).
    await page.getByRole('button', { name: /Settings & data|^Settings$/ }).click();
    await expect(page.getByRole('tablist', { name: 'Settings & data' })).toBeVisible();
    await scan(page, 'en dark Settings');
  });
});

test.describe('axe mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test.setTimeout(90_000);
  test('mobile Today, light and dark', async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'light');
    });
    await seedZh(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await scan(page, 'zh light mobile Today');

    await page.evaluate(() => localStorage.setItem('theme', 'dark'));
    await page.reload();
    await expect(
      page.getByRole('region', { name: '今日下一个截止' }),
    ).toContainText('无障碍任务一');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await scan(page, 'zh dark mobile Today');
  });
});
