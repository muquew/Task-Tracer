import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  goLibrary,
  gotoApp,
  openEditor,
  taskRow,
  toast,
} from './helpers';

test.describe('editor', () => {
  test('rename a task and save', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '原标题E2E');
    const dialog = await openEditor(page, '原标题E2E');

    const title = dialog.getByLabel('任务名称');
    await expect(title).toHaveValue('原标题E2E');
    await title.fill('新标题E2E');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();

    await expect(toast(page, /已保存/)).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(taskRow(page, '新标题E2E')).toBeVisible();
    await expect(taskRow(page, '原标题E2E')).toHaveCount(0);
  });

  test('unsaved draft is restored after reload', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '草稿任务E2E');
    const dialog = await openEditor(page, '草稿任务E2E');
    await dialog.getByLabel('任务名称').fill('草稿改名E2E');

    // Reload without saving. The dirty editor registers a beforeunload
    // guard; accept it like a user confirming "leave".
    page.once('dialog', (d) => void d.accept());
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    // The saved task still has its old title…
    await expect(taskRow(page, '草稿任务E2E')).toBeVisible();

    // …but reopening the editor restores the unsaved draft.
    const reopened = await openEditor(page, '草稿任务E2E');
    // The restored draft value is the contract; the toast is transient
    // and can expire before a slow browser finishes opening the editor.
    await expect(reopened.getByLabel('任务名称')).toHaveValue('草稿改名E2E');
  });

  test('stale editor save is refused until latest is loaded', async ({ page, context }) => {
    await gotoApp(page);
    await capture(page, '跨窗口任务E2E');
    const dialog = await openEditor(page, '跨窗口任务E2E');
    await dialog.getByLabel('任务名称').fill('本窗口旧草稿E2E');

    // Another tab saves a newer version of the same task.
    const other = await context.newPage();
    await gotoApp(other);
    const otherDialog = await openEditor(other, '跨窗口任务E2E');
    await otherDialog.getByLabel('任务名称').fill('另一窗口新版E2E');
    await otherDialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(otherDialog).toBeHidden();
    await other.close();

    // Back in the first tab, saving the stale draft is refused: banner,
    // dialog stays, draft intact — and retrying is still refused.
    await page.bringToFront();
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('已在其他窗口变更');
    await expect(dialog.getByLabel('任务名称')).toHaveValue('本窗口旧草稿E2E');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog.getByRole('alert')).toBeVisible();

    // Loading the latest version re-baselines; saving then succeeds.
    await dialog.getByRole('button', { name: '载入最新版本' }).click();
    await expect(dialog.getByLabel('任务名称')).toHaveValue('另一窗口新版E2E');
    await dialog.getByLabel('任务名称').fill('载入后保存E2E');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(taskRow(page, '载入后保存E2E')).toBeVisible();
  });

  // Progressive disclosure: name / planned / due by default,
  // the rest behind 更多 (tags included).
  test('editor defaults to name/plan/due, rest behind 更多', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '折叠任务E2E');
    const dialog = await openEditor(page, '折叠任务E2E');
    await expect(dialog.getByLabel('任务名称')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /安排在哪天/ })).toBeVisible();
    await expect(dialog.getByRole('switch', { name: '截止日期' })).toBeVisible();
    await expect(dialog.getByPlaceholder(/标签，逗号分隔/)).toHaveCount(0);
    await expect(dialog.getByPlaceholder('添加子任务')).toHaveCount(0);
    await expect(dialog.getByPlaceholder(/备注/)).toHaveCount(0);

    await dialog.getByRole('button', { name: '更多', exact: true }).click();
    await expect(dialog.getByPlaceholder(/标签，逗号分隔/)).toBeVisible();
    await expect(dialog.getByPlaceholder('添加子任务')).toBeVisible();
    await expect(dialog.getByPlaceholder(/备注/)).toBeVisible();
  });

  // One ring switch (sound + vibration), off by default, persisted.
  test('per-task ring opt-in persists', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 10:00 响铃任务E2E');
    await goLibrary(page);
    const dialog = await openEditor(page, '响铃任务E2E');
    await dialog.getByRole('button', { name: '更多', exact: true }).click();
    const ring = dialog.getByRole('switch', { name: /这个任务的声音与振动/ });
    await expect(ring).toHaveAttribute('aria-checked', 'false');
    // No repeat-interval knob anymore.
    await expect(dialog.getByText('重复提醒', { exact: true })).toHaveCount(0);
    await ring.click();
    await expect(ring).toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();

    const reopened = await openEditor(page, '响铃任务E2E');
    // Ring is set, so the editor opens expanded.
    await expect(
      reopened.getByRole('switch', { name: /这个任务的声音与振动/ }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  // Repeat: four choices; weekly picks days, monthly has the
  // last-day toggle; pause lives in the row menu.
  test('repeat converges to four choices, pause in row menu', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 10:00 重复任务E2E');
    await goLibrary(page);
    const dialog = await openEditor(page, '重复任务E2E');
    await dialog.getByRole('button', { name: '更多', exact: true }).click();
    await dialog.getByRole('button', { name: /^重复 / }).click();
    for (const label of ['不重复', '每天', '每周', '每月', '每 N 天']) {
      await expect(page.getByRole('option', { name: label, exact: true })).toBeVisible();
    }
    await expect(page.getByRole('option', { name: '每周几' })).toHaveCount(0);
    await expect(page.getByRole('option', { name: '每月最后一天' })).toHaveCount(0);

    await page.getByRole('option', { name: '每周', exact: true }).click();
    await expect(dialog.getByRole('group', { name: '每周' })).toBeVisible();

    await dialog.getByRole('button', { name: /^重复 / }).click();
    await page.getByRole('option', { name: '每月', exact: true }).click();
    const lastDay = dialog.getByRole('switch', { name: '每月最后一天' });
    await expect(lastDay).toHaveAttribute('aria-checked', 'false');
    await lastDay.click();
    await expect(lastDay).toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(taskRow(page, '重复任务E2E')).toContainText('每月最后一天');

    const row = taskRow(page, '重复任务E2E');
    await row.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('menuitem', { name: '暂停重复' }).click();
    await expect(row).toContainText('已暂停');
    await row.getByRole('button', { name: '更多操作' }).click();
    await page.getByRole('menuitem', { name: '恢复重复' }).click();
    await expect(row).toContainText('每月最后一天');
  });
});
