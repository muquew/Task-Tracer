import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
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
    await expect(toast(page, /已恢复未保存的草稿/)).toBeVisible();
    await expect(reopened.getByLabel('任务名称')).toHaveValue('草稿改名E2E');
  });
});
