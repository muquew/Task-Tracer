import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  clickUndo,
  goLibrary,
  gotoApp,
  main,
  taskRow,
  toast,
  tokyoDateKey,
} from './helpers';

test.describe('quick capture', () => {
  test('grammar: date + time + tag + project are previewed and parsed', async ({ page }) => {
    await gotoApp(page);
    const input = captureInput(page);
    await input.click();
    await input.fill('明天 14:00 语法任务E2E #e2e标签 /E2E项目');

    // Parse preview chips appear before submitting.
    await expect(page.getByText('明天 14:00', { exact: true })).toBeVisible();
    await expect(page.getByText('#e2e标签', { exact: true })).toBeVisible();
    await expect(page.getByText('E2E项目', { exact: true })).toBeVisible();

    await input.press('Enter');
    await expect(toast(page, /已添加/)).toBeVisible();

    // Captured from Today, so it is planned into today with parsed meta.
    const row = taskRow(page, '语法任务E2E');
    await expect(row).toBeVisible();
    await expect(row).toContainText('E2E项目');
    await expect(row).toContainText('#e2e标签');
    const tomorrow = tokyoDateKey(1);
    await expect(row).toContainText(tomorrow.slice(5).replace('-', '/'));

    // And it is findable in the library by project qualifier.
    await goLibrary(page);
    await page.getByPlaceholder(/搜索任务/).fill('project:E2E项目');
    await expect(taskRow(page, '语法任务E2E')).toBeVisible();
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
    await expect(
      row.getByRole('checkbox', { name: '标记为未完成: 待完成任务E2E' }),
    ).toBeChecked();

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
    const row = taskRow(page, '每日重复E2E');
    await row.getByRole('button', { name: '每日重复E2E', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '编辑任务' })).toBeVisible();
    // The repeat <select> is the one offering 每天 (daily).
    const repeatSelect = dialog
      .locator('select')
      .filter({ has: page.getByRole('option', { name: '每天', exact: true }) });
    await repeatSelect.selectOption({ label: '每天' });
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(toast(page, /已保存/)).toBeVisible();
    await expect(dialog).toBeHidden();
  }

  test('completing a recurring task creates the next occurrence', async ({ page }) => {
    await gotoApp(page);
    await createDailyTask(page);

    await taskRow(page, '每日重复E2E')
      .getByRole('checkbox', { name: '标记为已完成: 每日重复E2E' })
      .click();
    // Toast announces the successor date (tomorrow).
    await expect(toast(page, new RegExp(`下一次 ${tokyoDateKey(1)}`))).toBeVisible();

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

    await taskRow(page, '每日重复E2E')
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
