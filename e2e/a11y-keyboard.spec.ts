import { expect, test } from '@playwright/test';
import { capture, goLibrary, goToday, gotoApp, main, taskRow } from './helpers';

/**
 * Audit P3 keyboard contracts (behavior suite, chromium + others):
 * FocusView focus trap, Palette combobox/aria-activedescendant,
 * Library tablist roving tabindex + tabpanel, and the keyboard
 * alternative to manual drag-sort. Axe coverage for these surfaces
 * lives in a11y.spec.ts; project-color contrast is unit-tested in
 * src/styles/tokens.test.ts.
 */

test.describe('a11y keyboard (audit P3)', () => {
  test('FocusView traps Tab, Escape leaves and restores focus', async ({ page }) => {
    test.skip(
      (page.viewportSize()?.width ?? 1440) <= 760,
      'Rail "next up" (the Focus entry) is desktop-only',
    );
    await gotoApp(page);
    // Decisions 1/2: a tomorrow capture waits in the library and the
    // rail only speaks about today's desk — pick it for today first.
    await capture(page, '明天 10:00 专注键盘任务E2E');
    await goLibrary(page);
    await taskRow(page, '专注键盘任务E2E')
      .getByRole('button', { name: '更多操作' })
      .click();
    await page.getByRole('menuitem', { name: /加入今天/ }).click();
    await goToday(page);
    const opener = page.getByRole('button', { name: '开始专注' });
    await expect(opener).toBeVisible();
    await opener.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: '开始专注' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeFocused();

    // Tab cycles exit → complete → postpone → exit, never escaping.
    const exit = dialog.getByRole('button', { name: '退出专注' });
    const done = dialog.getByRole('button', { name: '完成', exact: true });
    const snooze = dialog.getByRole('button', { name: '推迟 1 小时', exact: true });
    await page.keyboard.press('Tab');
    await expect(exit).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(done).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(snooze).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(exit).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(snooze).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test('Palette is a combobox with aria-activedescendant and announcements', async ({
    page,
  }) => {
    await gotoApp(page);
    await capture(page, '面板键盘任务E2E');
    await page.keyboard.press('Control+k');

    const combobox = page.getByRole('combobox', { name: /搜索任务或命令/ });
    await expect(combobox).toBeVisible();
    await expect(combobox).toBeFocused();
    await expect(combobox).toHaveAttribute('aria-expanded', 'true');
    await expect(combobox).toHaveAttribute('aria-controls', 'palette-listbox');
    await expect(page.getByRole('listbox')).toBeVisible();

    const firstActive = await combobox.getAttribute('aria-activedescendant');
    expect(firstActive).toBeTruthy();
    const activeOption = page.locator(`#${firstActive}`);
    await expect(activeOption).toHaveAttribute('role', 'option');
    await expect(activeOption).toHaveAttribute('aria-selected', 'true');
    // Result-count announcement for screen readers.
    await expect(page.getByRole('status').filter({ hasText: /个结果/ })).toBeAttached();

    await page.keyboard.press('ArrowDown');
    const secondActive = await combobox.getAttribute('aria-activedescendant');
    expect(secondActive).not.toBe(firstActive);
    await expect(combobox).toBeFocused(); // focus never leaves the input

    await page.keyboard.press('End');
    const lastActive = await combobox.getAttribute('aria-activedescendant');
    expect(lastActive).not.toBe(secondActive);
    await page.keyboard.press('Home');
    await expect(combobox).toHaveAttribute('aria-activedescendant', firstActive as string);

    // Filtering to one result announces the singular form.
    await combobox.fill('面板键盘任务E2E');
    await expect(page.getByRole('option', { name: '面板键盘任务E2E', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(combobox).toBeHidden();
  });

  test('Library tabs: roving tabindex, arrow keys, tabpanel wiring', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);

    const tablist = page.getByRole('tablist', { name: '任务库视图' });
    const listTab = tablist.getByRole('tab', { name: /列表/ });
    const calendarTab = tablist.getByRole('tab', { name: /日历/ });
    await expect(listTab).toHaveAttribute('aria-selected', 'true');
    await expect(listTab).toHaveAttribute('tabindex', '0');
    await expect(calendarTab).toHaveAttribute('tabindex', '-1');

    const panel = page.getByRole('tabpanel');
    await expect(panel).toHaveAttribute('aria-labelledby', 'library-tab-list');
    await expect(listTab).toHaveAttribute('aria-controls', 'library-panel-list');

    await listTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(calendarTab).toBeFocused();
    await expect(calendarTab).toHaveAttribute('aria-selected', 'true');
    await expect(calendarTab).toHaveAttribute('tabindex', '0');
    await expect(listTab).toHaveAttribute('tabindex', '-1');
    await expect(page.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'library-tab-calendar',
    );

    await page.keyboard.press('ArrowLeft');
    await expect(listTab).toBeFocused();
    await expect(listTab).toHaveAttribute('aria-selected', 'true');
  });

  test('manual drag-sort has a keyboard alternative with announcement', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    await capture(page, '排序键盘甲E2E');
    await capture(page, '排序键盘乙E2E');
    await expect(taskRow(page, '排序键盘乙E2E')).toBeVisible();

    // Switch sort to manual via the sort pill.
    await main(page).getByRole('button', { name: /推荐排序/ }).click();
    await page.getByRole('option', { name: '手动排序', exact: true }).click();

    const rows = page.getByRole('article');
    const firstName = await rows.nth(0).getAttribute('aria-label');
    const secondName = await rows.nth(1).getAttribute('aria-label');
    expect(firstName).toBeTruthy();
    expect(secondName).toBeTruthy();
    expect(firstName).not.toBe(secondName);

    const grip = page.getByRole('button', {
      name: new RegExp(`拖动排序: ${firstName}`),
    });
    await grip.focus();
    await expect(grip).toBeFocused();
    await page.keyboard.press('ArrowDown');

    // Order swapped, focus stayed on the moved row's grip, and the
    // live region announced the new position. The reorder commits
    // through IndexedDB, so allow a slow CI runner more than the
    // default expect window (Checks #94, 2026-12-12).
    await expect(rows.nth(0)).toHaveAttribute('aria-label', secondName as string, {
      timeout: 30_000,
    });
    await expect(rows.nth(1)).toHaveAttribute('aria-label', firstName as string, {
      timeout: 30_000,
    });
    await expect(grip).toBeFocused({ timeout: 30_000 });
    await expect(
      page.getByRole('status').filter({ hasText: new RegExp(`已移动「${firstName}」，第 2 / 2 项`) }),
    ).toBeAttached();

    await page.keyboard.press('ArrowUp');
    await expect(rows.nth(0)).toHaveAttribute('aria-label', firstName as string, { timeout: 30_000 });
    await expect(grip).toBeFocused({ timeout: 30_000 });

    // The row itself offers the same move via Alt+Arrow; focus must
    // stay on the moved row so the next press keeps moving it.
    const firstRow = taskRow(page, firstName as string);
    await firstRow.focus();
    await expect(firstRow).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(rows.nth(0)).toHaveAttribute('aria-label', secondName as string, {
      timeout: 30_000,
    });
    await expect(rows.nth(1)).toHaveAttribute('aria-label', firstName as string, {
      timeout: 30_000,
    });
    await expect(firstRow).toBeFocused({ timeout: 30_000 });
    await page.keyboard.press('Alt+ArrowUp');
    await expect(rows.nth(0)).toHaveAttribute('aria-label', firstName as string, {
      timeout: 30_000,
    });
    await expect(firstRow).toBeFocused({ timeout: 30_000 });
  });
});
