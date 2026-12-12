import { expect, test } from '@playwright/test';
import { capture, captureInput, gotoApp, taskRow } from './helpers';

test('global shortcuts: navigate, capture, search, help deep-link highlight', async ({ page }) => {
  await gotoApp(page);
  await capture(page, '快捷键任务');

  // Mod+2 → library, / → search focused, Mod+1 → today.
  await page.keyboard.press('Control+2');
  await expect(page.getByRole('heading', { name: '全部任务' })).toBeVisible();
  await page.keyboard.press('/');
  await expect(page.getByPlaceholder(/搜索任务/)).toBeFocused();
  await page.keyboard.press('Control+1');
  await expect(captureInput(page)).toBeVisible();

  // c focuses capture from anywhere outside a field.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('c');
  await expect(captureInput(page)).toBeFocused();
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());

  // ? opens Help at the model chapter, highlighted.
  await page.keyboard.press('Shift+/');
  const model = page.locator('#help-model');
  await expect(model).toBeVisible();
  await expect(model).toHaveClass(/helpHighlight/);
  // Shortcut table is registry-generated, platform-formatted.
  await expect(page.locator('#help-shortcuts')).toContainText(/Ctrl\+K|⌘K/);
  // Row arrow pattern is documented from the same registry.
  await expect(page.locator('#help-shortcuts')).toContainText('← / →');
  await expect(page.locator('#help-shortcuts')).toContainText('Home / End');
});

test('row shortcuts: t toggles today, f opens focus', async ({ page }) => {
  await gotoApp(page);
  await page.keyboard.press('Control+2');
  await capture(page, '行内快捷键任务');
  const row = taskRow(page, '行内快捷键任务');
  await row.focus();
  await page.keyboard.press('t');
  await page.keyboard.press('Control+1');
  await expect(taskRow(page, '行内快捷键任务')).toBeVisible();
  await taskRow(page, '行内快捷键任务').focus();
  await page.keyboard.press('f');
  await expect(page.getByRole('dialog')).toContainText('行内快捷键任务');
});

test('onboarding: first run once, skippable, replayable from settings', async ({ page }) => {
  await gotoApp(page);
  await page.evaluate(() => localStorage.removeItem('onboarding-done'));
  await page.reload();
  await expect(page.getByRole('dialog')).toContainText('在「今天」写下的');
  await expect(page.locator('[data-tour-spotlight]')).toBeVisible();
  await page.getByRole('button', { name: '下一步' }).click();
  await expect(page.getByRole('dialog')).toContainText('只把今天要做的');
  await expect(page.locator('[data-tour-spotlight]')).toBeVisible();
  await page.getByRole('button', { name: '跳过' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Once only: reload does not bring it back.
  await page.reload();
  await expect(captureInput(page)).toBeEnabled();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Replay from Settings > Appearance.
  await page.keyboard.press('Control+,');
  await page.getByRole('tab', { name: /通用|外观|General|Appearance/ }).click();
  await page.getByRole('button', { name: '重看引导' }).click();
  await expect(page.getByRole('dialog')).toContainText('在「今天」写下的');
  await expect(page.locator('[data-tour-spotlight]')).toBeVisible();
});

test('today list: one tab stop, arrows cross sections into actions', async ({ page }) => {
  await gotoApp(page);
  await capture(page, '今天 00:01 上午键盘E2E');
  await capture(page, '不限时键盘E2E');
  const morning = taskRow(page, '上午键盘E2E');
  const anytime = taskRow(page, '不限时键盘E2E');
  await expect(morning).toBeVisible();
  await expect(anytime).toBeVisible();
  // Exactly one row in the whole desk list is a Tab stop.
  await expect(page.locator('[data-task-row][tabindex="0"]')).toHaveCount(1);
  await morning.focus();
  await page.keyboard.press('ArrowDown');
  await expect(anytime).toBeFocused();
  await page.keyboard.press('ArrowRight');
  // Focus moved into the row's actions; Esc returns to the row.
  await expect(anytime).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(anytime).toBeFocused();
  await page.keyboard.press('Home');
  await expect(morning).toBeFocused();
});
