import { expect, test } from '@playwright/test';
import { capture, goLibrary, gotoApp, main, openEditor, taskRow, toast } from './helpers';

test.describe('UX chunk', () => {
  test('mobile + opens capture sheet with grammar, not the editor', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) > 760, 'bottom bar is mobile-only');
    await gotoApp(page);
    await page.getByRole('button', { name: '快速捕获' }).click();
    const sheet = page.getByRole('dialog', { name: '快速捕获' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { name: '新建任务' })).toHaveCount(0);
    const input = sheet.getByPlaceholder(/添加任务/);
    await expect(input).toBeFocused();
    await input.fill('明天 10:00 表单任务E2E');
    await expect(sheet.getByText('明天 10:00 · 任务库')).toBeVisible();
    await input.fill('表单任务E2E');
    await expect(sheet.getByText('今天', { exact: true })).toBeVisible();
    await input.press('Enter');
    await expect(sheet).toBeHidden();
    await expect(taskRow(page, '表单任务E2E')).toBeVisible();
  });

  test('mobile library capture docks above bottom bar, no duplicate new-task link', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) > 760, 'docked capture is mobile-only');
    await gotoApp(page);
    await capture(page, '库中任务E2E');
    await goLibrary(page);
    await expect(main(page).getByRole('button', { name: '新建任务', exact: true })).toHaveCount(0);
    const input = page.getByPlaceholder('添加任务…');
    await expect(input).toBeVisible();
    const box = await input.boundingBox();
    const viewport = page.viewportSize();
    expect(box).not.toBeNull();
    expect(viewport).not.toBeNull();
    // Capture sits above the bottom bar (~84px incl. safe area).
    expect(box!.y + box!.height).toBeLessThan(viewport!.height - 60);
    // Add-to-today is visible on touch without hover.
    const add = taskRow(page, '库中任务E2E').getByRole('button', { name: '加入今日计划' });
    await expect(add).toBeVisible();
    expect(await add.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  });

  test('editor delete is separated and confirmed', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '待删任务E2E');
    const dialog = await openEditor(page, '待删任务E2E');
    await dialog.getByRole('button', { name: '删除', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: '删除任务？' });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: '取消', exact: true }).click();
    await expect(taskRow(page, '待删任务E2E')).toBeVisible();
    await dialog.getByRole('button', { name: '删除', exact: true }).click();
    await page
      .getByRole('dialog', { name: '删除任务？' })
      .getByRole('button', { name: '删除', exact: true })
      .click();
    await expect(taskRow(page, '待删任务E2E')).toHaveCount(0);
  });

  test('toast docks above an open sheet, not over its footer', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 10:00 挑选任务E2E');
    await page.getByRole('button', { name: /为今天挑选/ }).click();
    const sheet = page.getByRole('dialog', { name: '为今天挑选' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: '加入今日计划' }).click();
    const undoToast = toast(page, /已加入今日计划/);
    await expect(undoToast).toBeVisible();
    const toastBox = await undoToast.boundingBox();
    const sheetBox = await sheet.boundingBox();
    expect(toastBox).not.toBeNull();
    expect(sheetBox).not.toBeNull();
    expect(toastBox!.y).toBeLessThan(sheetBox!.y + sheetBox!.height / 2);
  });
});
