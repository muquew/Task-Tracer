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

test.describe('library', () => {
  test.beforeEach(async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    await capture(page, '甲任务一E2E #红标签 /甲项目');
    await capture(page, '甲任务二E2E /甲项目');
    await capture(page, '乙任务E2E /乙项目');
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
  });

  test('search qualifiers filter by project and tag', async ({ page }) => {
    const search = page.getByPlaceholder(/搜索任务/);

    await search.fill('project:甲项目');
    await expect(taskRow(page, '甲任务一E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务二E2E')).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toHaveCount(0);

    await search.fill('tag:红标签');
    await expect(taskRow(page, '甲任务一E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务二E2E')).toHaveCount(0);

    await search.fill('乙任务');
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务一E2E')).toHaveCount(0);
  });

  test('batch select completes all matching tasks', async ({ page }) => {
    await page.getByPlaceholder(/搜索任务/).fill('project:甲项目');
    await expect(taskRow(page, '甲任务二E2E')).toBeVisible();

    await main(page).getByRole('button', { name: '选择', exact: true }).click();
    await page.getByRole('button', { name: '全选当前结果' }).click();
    const toolbar = page.getByRole('toolbar', { name: '选择' });
    await expect(toolbar).toContainText('已选');
    await expect(toolbar).toContainText('2');

    await toolbar.getByRole('button', { name: '完成', exact: true }).click();
    await expect(toast(page, /已完成/)).toBeVisible();

    // Gone from the active filter; present under 已完成. 乙任务 untouched.
    await expect(taskRow(page, '甲任务一E2E')).toHaveCount(0);
    await page.getByPlaceholder(/搜索任务/).fill('');
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
    await main(page).getByRole('button', { name: /^已完成/ }).first().click();
    await expect(taskRow(page, '甲任务一E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务二E2E')).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toHaveCount(0);
  });

  test('saved view: save current filter, appears in sidebar, click applies', async ({ page }) => {
    await page.getByPlaceholder(/搜索任务/).fill('project:甲项目');
    await expect(taskRow(page, '甲任务一E2E')).toBeVisible();

    await page.getByRole('button', { name: /保存视图/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('视图名称').fill('甲项目视图E2E');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();

    // Desktop: sidebar entry. Mobile: sidebar is hidden, the library
    // filter row carries a saved-views pill instead.
    const sidebarView = page
      .getByRole('complementary')
      .getByRole('button', { name: /^甲项目视图E2E/ });
    const viewsPill = page
      .getByRole('main')
      .getByRole('button', { name: /^应用保存视图 / });
    const onMobile = (page.viewportSize()?.width ?? 1440) <= 760;
    if (!onMobile) await expect(sidebarView).toBeVisible();

    // Clear the filter, then re-apply the saved view.
    await page.getByPlaceholder(/搜索任务/).fill('');
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
    if (onMobile) {
      await viewsPill.click();
      await page.getByRole('option', { name: '甲项目视图E2E', exact: true }).click();
    } else {
      await sidebarView.click();
    }
    await expect(page.getByPlaceholder(/搜索任务/)).toHaveValue('project:甲项目');
    await expect(taskRow(page, '甲任务一E2E')).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toHaveCount(0);
  });
});

test.describe('library calendar planned days (decision 11)', () => {
  test('due and planned markers are distinct, with legend', async ({ page }) => {
    await gotoApp(page);
    // Planned today, no due date.
    await capture(page, '仅计划任务E2E');
    // Due + planned tomorrow (future capture from Today).
    await capture(page, '明天 双标记任务E2E');
    // Due tomorrow, unplanned (library capture).
    await goLibrary(page);
    await capture(page, '明天 仅截止任务E2E');
    await goToday(page);
    await goLibrary(page);

    await main(page).getByRole('tab', { name: /日历/ }).click();
    await expect(main(page).getByText('截止日', { exact: true })).toBeVisible();
    await expect(main(page).getByText('计划日', { exact: true })).toBeVisible();
    await expect(
      main(page).getByRole('button', { name: '仅计划任务E2E · 计划日', exact: true }),
    ).toBeVisible();
    await expect(
      main(page).getByRole('button', { name: '仅截止任务E2E · 截止日', exact: true }),
    ).toBeVisible();
    // Same-day due+planned is one chip carrying both markers.
    await expect(
      main(page).getByRole('button', { name: '双标记任务E2E · 截止日 · 计划日', exact: true }),
    ).toHaveCount(1);
  });
});
