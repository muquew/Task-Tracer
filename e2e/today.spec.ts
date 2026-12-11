import { expect, test } from '@playwright/test';
import {
  capture,
  goLibrary,
  goToday,
  gotoApp,
  main,
  taskRow,
  toast,
} from './helpers';

test.describe('today planning', () => {
  test('choose-tasks sheet adds a library task to today', async ({ page }) => {
    await gotoApp(page);
    // Captured from the library: not planned into today.
    await goLibrary(page);
    await capture(page, '未计划任务E2E');
    await expect(taskRow(page, '未计划任务E2E')).toBeVisible();

    await goToday(page);
    await expect(main(page).getByRole('article', { name: '未计划任务E2E' })).toHaveCount(0);

    await page.getByRole('button', { name: /为今天挑选/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '为今天挑选' })).toBeVisible();
    const candidate = dialog.getByRole('article', { name: '未计划任务E2E', exact: true });
    await candidate.getByRole('button', { name: '加入今日计划' }).click();
    await expect(toast(page, /已加入今日计划/)).toBeVisible();

    await dialog.getByRole('button', { name: '关闭' }).click();
    await expect(dialog).toBeHidden();
    await expect(taskRow(page, '未计划任务E2E')).toBeVisible();
  });

  test('command palette jumps to a project', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '面板任务E2E /面板项目E2E');
    await expect(taskRow(page, '面板任务E2E')).toBeVisible();

    await page.keyboard.press('Control+k');
    const palette = page.getByPlaceholder(/搜索或输入命令/);
    await expect(palette).toBeVisible();
    await palette.fill('面板项目E2E');
    // Task results rank above project results, so click the project
    // option explicitly instead of pressing Enter on the first hit.
    await page
      .getByRole('option', { name: /打开项目「面板项目E2E」/ })
      .click();

    await expect(
      main(page).getByRole('heading', { name: '面板项目E2E' }),
    ).toBeVisible();
    await expect(taskRow(page, '面板任务E2E')).toBeVisible();
  });
});
