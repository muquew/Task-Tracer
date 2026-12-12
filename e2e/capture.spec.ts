import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  clickUndo,
  goLibrary,
  gotoApp,
  main,
  openReviewBrief,
  taskRow,
  toast,
  tokyoDateKey,
} from './helpers';

test.describe('quick capture', () => {
  // Clean-page rule: the capture bar carries no syntax lesson or
  // shortcut hint; its info icon deep-links to the Help chapter.
  test('info icon deep-links to capture syntax in Help', async ({ page }) => {
    await gotoApp(page);
    await expect(captureInput(page)).toHaveAttribute('placeholder', '添加任务到今天…');
    await page.getByRole('button', { name: '帮助: 快速记录语法' }).click();
    await expect(page.getByRole('heading', { name: '快速记录语法' })).toBeVisible();
    await expect(page.getByText(/明天 10:00 开会/)).toBeVisible();
  });

  test('grammar: date + time + tag + project are previewed and parsed', async ({ page }) => {
    await gotoApp(page);
    const input = captureInput(page);
    await input.click();
    await input.fill('明天 14:00 语法任务E2E #e2e标签 /E2E项目');

    // Parse preview chips appear before submitting.
    await expect(page.getByText('明天 14:00 · 任务库', { exact: true })).toBeVisible();
    await expect(page.getByText('#e2e标签', { exact: true })).toBeVisible();
    await expect(page.getByText('E2E项目', { exact: true })).toBeVisible();

    await input.press('Enter');
    // Future-dated capture on Today reroutes to the library, planned
    // for tomorrow — the toast says so (decision 1).
    await expect(
      toast(page, new RegExp(`已放入任务库 · 计划于 ${tokyoDateKey(1)}`)),
    ).toBeVisible();

    // Not on today's desk, and not in the main flow: tomorrow lives
    // in the collapsed review brief (decision 3).
    await expect(main(page).getByRole('article', { name: '语法任务E2E' })).toHaveCount(0);
    await openReviewBrief(page);
    const tomorrowSection = page.getByRole('region', { name: '明天预告' }).filter({ visible: true });
    const row = tomorrowSection.getByRole('button', { name: /语法任务E2E/ });
    await expect(row).toBeVisible();
    await expect(row).toContainText('E2E项目');
    // Tomorrow-preview items show the time; the date is in the toast.
    await expect(row).toContainText('14:00');

    // And it is findable in the library by project qualifier, dated tomorrow.
    await goLibrary(page);
    await page.getByPlaceholder(/搜索任务/).fill('project:E2E项目');
    await expect(taskRow(page, '语法任务E2E')).toBeVisible();
    await expect(taskRow(page, '语法任务E2E')).toContainText('明天 14:00');
  });

  test('mobile + capture destination follows the current route', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page);
    // On Today the sheet plans for today.
    await page.getByRole('button', { name: '快速记录', exact: true }).last().click();
    let sheet = page.getByRole('dialog');
    await expect(sheet.getByPlaceholder('添加任务到今天…')).toBeVisible();
    await sheet.getByRole('button', { name: '关闭' }).click();

    // On Library the same + waits in the library, off today's desk.
    await page.getByRole('button', { name: '任务库', exact: true }).click();
    await page.getByRole('button', { name: '快速记录', exact: true }).last().click();
    sheet = page.getByRole('dialog');
    const input = sheet.getByPlaceholder('添加任务…', { exact: true });
    await input.fill('库里等待E2E');
    await expect(sheet.getByText('任务库', { exact: true })).toBeVisible();
    await input.press('Enter');
    await expect(sheet).toBeHidden();
    await expect(taskRow(page, '库里等待E2E')).toBeVisible();

    await page.getByRole('button', { name: '今天', exact: true }).click();
    await expect(main(page).getByRole('article', { name: '库里等待E2E' })).toHaveCount(0);
  });

  test('plain capture lands in today and survives reload', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '普通任务E2E');
    await expect(taskRow(page, '普通任务E2E')).toBeVisible();

    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await expect(taskRow(page, '普通任务E2E')).toBeVisible();
  });

  test('complete shows undo toast and undo restores the task', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '待完成任务E2E');
    const row = taskRow(page, '待完成任务E2E');
    await row.getByRole('checkbox', { name: '标记为已完成: 待完成任务E2E' }).click();

    await expect(toast(page, /^已完成$/)).toBeVisible();
    // All done: completed collapse under the brief.
    await expect(main(page).getByText('今天的都完成了，其余放下')).toBeVisible();
    await expect(row).toBeHidden();

    await clickUndo(page);
    await expect(toast(page, /已撤销/)).toBeVisible();
    await expect(
      row.getByRole('checkbox', { name: '标记为已完成: 待完成任务E2E' }),
    ).not.toBeChecked();
  });
});

test.describe('recurrence', () => {
  /** Create a daily-recurring task due today 23:59 via capture + editor. */
  async function createDailyTask(page: Parameters<typeof gotoApp>[0]) {
    await capture(page, '今天 23:59 每日重复E2E');
    // Due today: it is the next-up card (not duplicated as a row);
    // its title opens the editor.
    await main(page)
      .getByRole('region', { name: '今日下一个截止' })
      .getByRole('button', { name: '每日重复E2E', exact: true })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '编辑任务' })).toBeVisible();
    // Repeat lives behind 更多; open it, then the repeat field.
    await dialog.getByRole('button', { name: '更多', exact: true }).click();
    await dialog.getByRole('button', { name: /^重复 / }).click();
    await page.getByRole('option', { name: '每天', exact: true }).click();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(toast(page, /已保存/)).toBeVisible();
    await expect(dialog).toBeHidden();
  }

  test('completing a recurring task creates the next occurrence', async ({ page }) => {
    await gotoApp(page);
    await createDailyTask(page);

    await page
      .getByRole('checkbox', { name: '标记为已完成: 每日重复E2E' })
      .click();
    // Toast announces the successor date (tomorrow).
    await expect(toast(page, new RegExp(`下一次 ${tokyoDateKey(1)}`))).toBeVisible();

    // Successor is auto-planned for tomorrow (decision 9): it shows
    // in the review brief's tomorrow preview, not on today's desk.
    await openReviewBrief(page);
    await expect(
      page
        .getByRole('region', { name: '明天预告' })
        .filter({ visible: true })
        .getByRole('button', { name: /每日重复E2E/ }),
    ).toBeVisible();

    await goLibrary(page);
    await main(page).getByRole('button', { name: /^全部/ }).first().click();
    // Completed original + active successor, same title.
    await expect(taskRow(page, '每日重复E2E')).toHaveCount(2);
    await expect(
      page.getByRole('checkbox', { name: '标记为已完成: 每日重复E2E' }),
    ).toHaveCount(1);
    await expect(
      page.getByRole('checkbox', { name: '标记为未完成: 每日重复E2E' }),
    ).toHaveCount(1);
  });

  test('undo after completing a recurring task removes the successor', async ({ page }) => {
    await gotoApp(page);
    await createDailyTask(page);

    await page
      .getByRole('checkbox', { name: '标记为已完成: 每日重复E2E' })
      .click();
    await expect(toast(page, /下一次/)).toBeVisible();

    await clickUndo(page);
    await expect(toast(page, /已撤销/)).toBeVisible();

    await goLibrary(page);
    await main(page).getByRole('button', { name: /^全部/ }).first().click();
    await expect(taskRow(page, '每日重复E2E')).toHaveCount(1);
    await expect(
      page.getByRole('checkbox', { name: '标记为已完成: 每日重复E2E' }),
    ).toHaveCount(1);
  });
});

test.describe('future capture routing (decision 1)', () => {
  test('day-after-tomorrow capture leaves the desk, undo removes it', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '后天 远期任务E2E');
    await expect(
      toast(page, new RegExp(`已放入任务库 · 计划于 ${tokyoDateKey(2)}`)),
    ).toBeVisible();
    // Nowhere on Today's desk; waiting in library.
    await expect(main(page).getByRole('article', { name: '远期任务E2E' })).toHaveCount(0);
    await goLibrary(page);
    await expect(taskRow(page, '远期任务E2E')).toBeVisible();
  });

  test('?add= and share captures route the same way', async ({ page }) => {
    await page.goto(`/?add=${encodeURIComponent('后天 链接任务E2E')}`);
    const input = captureInput(page);
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue('后天 链接任务E2E');
    await input.press('Enter');
    await expect(toast(page, /已放入任务库/)).toBeVisible();
    await expect(main(page).getByRole('article', { name: '链接任务E2E' })).toHaveCount(0);

    await page.goto(
      `/?capture=1&title=${encodeURIComponent('后天 分享任务E2E')}&text=${encodeURIComponent('分享备注')}`,
    );
    await expect(captureInput(page)).toBeEnabled();
    await expect(captureInput(page)).toHaveValue('后天 分享任务E2E');
    await captureInput(page).press('Enter');
    await expect(toast(page, /已放入任务库/)).toBeVisible();
    await expect(main(page).getByRole('article', { name: '分享任务E2E' })).toHaveCount(0);

    await goLibrary(page);
    await expect(taskRow(page, '链接任务E2E')).toBeVisible();
    await expect(taskRow(page, '分享任务E2E')).toBeVisible();
  });

  test('past-dated capture stays on today’s desk', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '昨天 逾期任务E2E');
    await expect(toast(page, /已添加/)).toBeVisible();
    await expect(taskRow(page, '逾期任务E2E')).toBeVisible();
  });
});
