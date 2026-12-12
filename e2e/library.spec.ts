import { expect, test } from '@playwright/test';
import {
  capture,
  goLibrary,
  goToday,
  gotoApp,
  main,
  taskRow,
  toast,
  tokyoDateKey,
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

  // A project is the library filtered to it: header with rename +
  // selectable color, capture lands in the project, no stats zone.
  test('project filter header: color, capture, rename', async ({ page }) => {
    await main(page).getByRole('button', { name: /^甲项目/ }).click();
    await expect(main(page).getByRole('heading', { name: '甲项目' })).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toHaveCount(0);

    const swatch = main(page).getByRole('button', { name: '项目颜色 3' });
    await swatch.click();
    await expect(swatch).toHaveAttribute('aria-pressed', 'true');

    await capture(page, '甲任务三E2E');
    await expect(taskRow(page, '甲任务三E2E')).toBeVisible();

    await main(page).getByRole('button', { name: '重命名项目: 甲项目' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('重命名项目').fill('甲项目改名');
    await dialog.getByRole('button', { name: '确认' }).click();
    await expect(main(page).getByRole('heading', { name: '甲项目改名' })).toBeVisible();
    await expect(
      main(page).getByRole('button', { name: '项目颜色 3' }),
    ).toHaveAttribute('aria-pressed', 'true');

    // Color choice persists across reload.
    await page.reload();
    await expect(page.getByPlaceholder(/添加任务|今天要做什么/)).toBeEnabled();
    await goLibrary(page);
    await main(page).getByRole('button', { name: /^甲项目改名/ }).click();
    await expect(
      main(page).getByRole('button', { name: '项目颜色 3' }),
    ).toHaveAttribute('aria-pressed', 'true');

    await main(page).getByRole('button', { name: /全部任务/ }).click();
    await expect(main(page).getByRole('heading', { name: '全部任务' })).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
  });
});

test.describe('library calendar planned days (decision 11)', () => {
  test('due and planned markers are distinct; legend lives in Help', async ({ page }) => {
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
    // No legend row on the page; the title-side info icon links to
    // the Help chapter explaining the markers.
    await expect(main(page).getByText('截止日', { exact: true })).toHaveCount(0);
    await expect(
      main(page).getByRole('button', { name: '帮助: 今天与任务库' }),
    ).toBeVisible();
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

  test('plus on a day creates a task that day; day click filters', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    await main(page).getByRole('tab', { name: /日历/ }).click();
    const todayLabel = new Intl.DateTimeFormat('zh-CN', {
      month: 'long',
      day: 'numeric',
      weekday: 'short',
    }).format(new Date(`${tokyoDateKey(0)}T00:00:00`));

    await main(page)
      .getByRole('button', { name: `在这一天新建任务: ${todayLabel}` })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '新建任务' })).toBeVisible();
    await dialog.getByLabel('任务名称').fill('日历新建E2E');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      main(page).getByRole('button', {
        name: '日历新建E2E · 截止日 · 计划日',
        exact: true,
      }),
    ).toBeVisible();

    // Clicking the day number filters the list to that day.
    await main(page).getByRole('button', { name: todayLabel, exact: true }).click();
    await expect(taskRow(page, '日历新建E2E')).toBeVisible();
    await expect(
      main(page).getByRole('button', { name: /在这一天新建任务/ }),
    ).toBeVisible();
  });
});
