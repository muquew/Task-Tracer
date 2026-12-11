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

  // Decision 5: per-task sound/vibration opt-in in the editor,
  // off by default, persisted on the task.
  test('per-task reminder sound opt-in persists, vibration stays off', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 10:00 声音任务E2E');
    await goLibrary(page);
    const dialog = await openEditor(page, '声音任务E2E');
    const sound = dialog.getByRole('switch', { name: '此任务的提醒声音' });
    const vibration = dialog.getByRole('switch', { name: '此任务的提醒振动' });
    await expect(sound).toHaveAttribute('aria-checked', 'false');
    await expect(vibration).toHaveAttribute('aria-checked', 'false');
    await sound.click();
    await expect(sound).toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(dialog).toBeHidden();

    const reopened = await openEditor(page, '声音任务E2E');
    await expect(
      reopened.getByRole('switch', { name: '此任务的提醒声音' }),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(
      reopened.getByRole('switch', { name: '此任务的提醒振动' }),
    ).toHaveAttribute('aria-checked', 'false');
  });
});
