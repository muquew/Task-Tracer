import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  goSettings,
  gotoApp,
  taskRow,
} from './helpers';

test.describe('settings', () => {
  test('last settings tab persists after reload', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    await page.getByRole('tab', { name: '数据' }).click();
    await expect(page.getByRole('tab', { name: '数据' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await goSettings(page);
    await expect(page.getByRole('tab', { name: '数据' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('dark theme persists after reload', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    await page.getByRole('tab', { name: '通用' }).click();

    await page.getByRole('button', { name: /^主题 / }).click();
    await page.getByRole('option', { name: '深色' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('theme variant + accent persist after reload', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    await page.getByRole('tab', { name: '通用' }).click();

    await page.getByRole('button', { name: /^主题 / }).click();
    await page.getByRole('option', { name: '夜蓝' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');

    await page.getByRole('radio', { name: '琥珀' }).check();
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'amber');

    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'night');
    await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'amber');
  });

  test('language switch zh → en changes UI and persists', async ({ page }) => {
    await gotoApp(page);
    await expect(page.getByRole('button', { name: /^任务库/ }).first()).toBeVisible();
    await goSettings(page);
    await page.getByRole('tab', { name: '通用' }).click();

    await page.getByRole('button', { name: /^语言 / }).click();
    await page.getByRole('option', { name: 'English' }).click();
    await expect(page.getByRole('button', { name: /^Library/ }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /^Today/ }).first()).toBeVisible();

    await page.reload();
    await expect(page.getByPlaceholder(/Add a task/)).toBeEnabled();
    await expect(page.getByRole('button', { name: /^Library/ }).first()).toBeVisible();
  });

  // One ring switch (sound + vibration): off by default (fresh
  // profile), labelled as all-tasks; explicit on persists.
  test('reminder ring defaults off, explicit on persists', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    await page.getByRole('tab', { name: '提醒' }).click();
    const ring = page.getByRole('switch', { name: '声音与振动', exact: true });
    await expect(ring).toHaveAttribute('aria-checked', 'false');
    // Clean page: no per-task hint sentence; the info icon deep-links
    // to the Help chapter that explains ring scope.
    await expect(page.getByText(/也可以只为单个任务开启/)).toHaveCount(0);
    await page.getByRole('button', { name: '帮助: 重复与提醒' }).click();
    await expect(page.getByRole('heading', { name: '重复与提醒' })).toBeVisible();
    await expect(page.getByText(/只为单个任务开启/)).toBeVisible();
    await page.getByRole('tab', { name: '提醒' }).click();

    await ring.click();
    await expect(ring).toHaveAttribute('aria-checked', 'true');
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await goSettings(page);
    await page.getByRole('tab', { name: '提醒' }).click();
    await expect(
      page.getByRole('switch', { name: '声音与振动', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  test('help explains the quiet desk and reminder defaults', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    await page.getByRole('tab', { name: /帮助/ }).click();
    await expect(page.getByText(/提前 15 分钟提醒/)).toBeVisible();
    await expect(page.getByText(/计划也会一起推迟/)).toBeVisible();
    await expect(page.getByText(/今天是桌面/)).toBeVisible();
    await expect(page.getByText(/子任务只是这件任务的清单/)).toBeVisible();
    // Version line must load on Help itself, not only after visiting
    // Data (regression: it showed '—' when Help was opened first).
    await expect(page.getByText(/^\d+\.\d+\.\d+$/)).toBeVisible();
  });

  // Settings is four pages: 通用 / 提醒 / 数据 / 帮助与关于. Cleanup lives
  // in 数据; recovery points and diagnostics fold at its bottom;
  // no CSV or saved-views entries anywhere.
  test('four tabs; cleanup in data, recovery + diagnostics folded', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    for (const name of ['通用', '提醒', '数据', '帮助与关于']) {
      await expect(page.getByRole('tab', { name })).toBeVisible();
    }
    await expect(page.getByRole('tab', { name: '体验' })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: '清理' })).toHaveCount(0);

    await page.getByRole('tab', { name: '数据' }).click();
    await expect(page.getByRole('button', { name: '导出 JSON 备份' })).toBeVisible();
    await expect(page.getByRole('button', { name: /导出 CSV/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /保存视图/ })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '清理' })).toBeVisible();
    await expect(page.getByRole('button', { name: '清除全部数据' })).toBeVisible();
    // Folded: summaries visible, contents hidden until opened.
    await expect(page.getByText('暂无恢复点')).toBeHidden();
    await page.locator('summary:visible', { hasText: '恢复点' }).click();
    await expect(page.getByText('暂无恢复点')).toBeVisible();
  });

  test('Ctrl+, toggles settings', async ({ page }) => {
    await gotoApp(page);
    await page.keyboard.press('Control+,');
    await expect(page.getByRole('tablist', { name: '设置' })).toBeVisible();
    await page.keyboard.press('Control+,');
    await expect(page.getByRole('tablist', { name: '设置' })).toHaveCount(0);
  });

  // Regression: the diagnostics user-agent (long, unbroken) widened
  // the settings grid past the viewport. It now wraps in full inside
  // its row (folded at the data page bottom): complete text visible,
  // no sideways scroll.
  test('data tab diagnostics show full user-agent without horizontal overflow', async ({ page }) => {
    await gotoApp(page);
    await goSettings(page);
    await page.getByRole('tab', { name: '数据' }).click();
    await page.locator('summary:visible', { hasText: '诊断信息' }).click();
    const ua = page.getByTestId('diagnostics-user-agent');
    await expect(ua).toHaveText(await page.evaluate(() => navigator.userAgent));
    const overflow = await page.evaluate(() => {
      const bad: string[] = [];
      for (const el of document.querySelectorAll('main, main section')) {
        if (el.scrollWidth > el.clientWidth + 1) {
          bad.push(`${el.tagName} ${el.scrollWidth}>${el.clientWidth}`);
        }
      }
      return bad;
    });
    expect(overflow).toEqual([]);
  });

});

test.describe('offline / persistence', () => {
  // Service worker precaches the shell: offline reload must serve the
  // app and local data (IndexedDB) must persist.
  test('task created and completed offline persists after reload', async ({ page, context }) => {
    await gotoApp(page);
    await capture(page, '离线任务E2E');
    await expect(taskRow(page, '离线任务E2E')).toBeVisible();

    await context.setOffline(true);
    await taskRow(page, '离线任务E2E')
      .getByRole('checkbox', { name: '标为完成: 离线任务E2E' })
      .click();
    await page.locator('summary:visible', { hasText: '已完成' }).click();
    await expect(
      taskRow(page, '离线任务E2E').getByRole('checkbox', {
        name: '标为未完成: 离线任务E2E',
      }),
    ).toBeChecked();
    // Back online: wait for the SW to control the page and precache,
    // reload once online (first load may predate SW control), then
    // reload fully offline.
    await context.setOffline(false);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      // Precache must be populated before going offline.
      for (let i = 0; i < 50; i += 1) {
        const keys = await caches.keys();
        if (keys.length > 0) {
          const cache = await caches.open(keys[0]!);
          if ((await cache.keys()).length > 10) break;
        }
        await new Promise((r) => setTimeout(r, 200));
      }
    });
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await context.setOffline(true);
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await page.locator('summary:visible', { hasText: '已完成' }).click();
    await expect(
      taskRow(page, '离线任务E2E').getByRole('checkbox', {
        name: '标为未完成: 离线任务E2E',
      }),
    ).toBeChecked();
    await context.setOffline(false);
  });
});
