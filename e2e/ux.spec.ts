import { expect, test } from '@playwright/test';
import { capture, goLibrary, gotoApp, main, openEditor, taskRow, toast } from './helpers';

test.describe('UX chunk', () => {
  test('mobile + opens capture sheet with grammar, not the editor', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) > 760, 'bottom bar is mobile-only');
    await gotoApp(page);
    await page.getByRole('navigation').getByRole('button', { name: '快速捕获' }).click();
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
    await goLibrary(page);
    await capture(page, '库中任务E2E');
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
    // Back in the editor; the task was not deleted.
    await expect(dialog.getByRole('heading', { name: '编辑任务' })).toBeVisible();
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

test.describe('UX chunk P2', () => {
  test('onboarding: Next autofocused, Esc does not persist', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.removeItem('onboarding-done'));
    await page.reload();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/在今天写下就上桌面/)).toBeVisible();
    await expect(dialog.getByRole('button', { name: '下一步' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('onboarding-done'))).toBeNull();
    await page.reload();
    await expect(page.getByRole('dialog').getByText(/在今天写下就上桌面/)).toBeVisible();
    await page.getByRole('button', { name: '跳过' }).click();
    expect(await page.evaluate(() => localStorage.getItem('onboarding-done'))).toBe('1');
  });

  test('choose sheet: empty copy, planned count label, single close', async ({ page }) => {
    await gotoApp(page);
    await page.getByRole('button', { name: /为今天挑选/ }).click();
    const sheet = page.getByRole('dialog', { name: '为今天挑选' });
    await expect(sheet.getByText('任务库里没有可挑选的了')).toBeVisible();
    await expect(sheet.getByText(/0 件已加入今天/)).toBeVisible();
    await expect(sheet.getByRole('button', { name: '关闭' })).toHaveCount(0);
    await sheet.getByRole('button', { name: '完成', exact: true }).click();
    await expect(sheet).toBeHidden();
  });

  test('settings opens general, then last tab; storage folded', async ({ page }) => {
    await gotoApp(page);
    await page.keyboard.press('Control+,');
    await expect(page.getByRole('tab', { name: '通用' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: '数据' }).click();
    await expect(page.getByText('已用空间')).toBeHidden();
    await page.locator('summary:visible', { hasText: '存储' }).click();
    await expect(page.getByText('已用空间')).toBeVisible();
    await page.keyboard.press('Control+,');
    await page.keyboard.press('Control+,');
    await expect(page.getByRole('tab', { name: '数据' })).toHaveAttribute('aria-selected', 'true');
  });

  test('all done: brief says so and completed collapse', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '收尾任务E2E');
    await taskRow(page, '收尾任务E2E')
      .getByRole('checkbox', { name: '标记为已完成: 收尾任务E2E' })
      .click();
    await expect(main(page).getByText('今天的都完成了，其余放下')).toBeVisible();
    await expect(taskRow(page, '收尾任务E2E')).toBeHidden();
    await page.locator('summary:visible', { hasText: '已完成' }).click();
    await expect(taskRow(page, '收尾任务E2E')).toBeVisible();
  });

  test('calendar hides sort/select and shows empty line', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    await page.getByRole('tab', { name: /日历/ }).click();
    await expect(page.getByText('本月没有任务')).toBeVisible();
    await expect(main(page).getByRole('button', { name: /智能排序/ })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: '选择', exact: true })).toHaveCount(0);
  });

  test('next-up task is not duplicated as a row', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '今天 23:59 下一个E2E');
    await expect(main(page).getByRole('region', { name: '今日下一个截止' })).toContainText('下一个E2E');
    await expect(taskRow(page, '下一个E2E')).toHaveCount(0);
  });
});

test.describe('UX chunk keyboard + targets', () => {
  test('one tab stop per row list; arrows rove, Right enters controls', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    await capture(page, '键盘甲E2E');
    await capture(page, '键盘乙E2E');
    const rows = main(page).getByRole('article');
    await expect(rows).toHaveCount(2);
    const stops = await rows.evaluateAll((els) =>
      els.map((el) => (el as HTMLElement).tabIndex),
    );
    expect(stops.filter((v) => v === 0)).toHaveLength(1);
    await rows.first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
    const stopsAfter = await rows.evaluateAll((els) =>
      els.map((el) => (el as HTMLElement).tabIndex),
    );
    expect(stopsAfter).toEqual([-1, 0]);
    await page.keyboard.press('ArrowRight');
    const activeLabel = await page.evaluate(
      () => document.activeElement?.getAttribute('aria-label'),
    );
    expect(activeLabel).toContain('标记为已完成');
    await page.keyboard.press('Escape');
    await expect(rows.nth(1)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(rows.first()).toBeFocused();
  });

  test('320px EN: no horizontal overflow on today/library/settings', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'language', { get: () => 'en-US' });
      Object.defineProperty(navigator, 'languages', { get: () => ['en-US'] });
    });
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/');
    const enCapture = page.getByPlaceholder(/Add a task/);
    await expect(enCapture).toBeEnabled();
    await enCapture.fill('Narrow task with a fairly long name E2E');
    await enCapture.press('Enter');
    await expect(enCapture).toHaveValue('');
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.keyboard.press('Control+2');
    await expect(page.getByPlaceholder(/Search tasks/)).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
    await page.keyboard.press('Control+,');
    await expect(page.getByRole('tab', { name: 'General' })).toBeVisible();
    expect(await overflow()).toBeLessThanOrEqual(1);
  });
});
