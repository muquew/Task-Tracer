import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  goLibrary,
  gotoApp,
  openEditor,
  taskRow,
  toast,
  tokyoDateKey,
} from './helpers';

/**
 * User journeys added in the 6.0.0 test rewrite. Each test names the
 * harm it prevents; locators are semantic only.
 */

test.describe('custom pickers', () => {
  test('date/time fields show localized values; Esc closes only the panel', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 10:00 选择器任务E2E');
    // Decision 1: future capture waits in the library, off the desk.
    await goLibrary(page);
    const dialog = await openEditor(page, '选择器任务E2E');

    // No native mm/dd/yyyy or AM/PM anywhere in the zh editor.
    const dateField = dialog.getByRole('button', { name: /^截止日期 / });
    await expect(dateField).toContainText(/明天 · \d+月\d+日/);
    await expect(dialog.getByRole('button', { name: /^时间 / })).toContainText(
      '10:00上午',
    );
    await expect(dialog.locator('input[type="date"], input[type="time"], select')).toHaveCount(0);

    // Open the calendar, Esc closes the panel but not the editor.
    await dateField.click();
    const panel = page.getByRole('dialog', { name: '截止日期' });
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(dialog).toBeVisible();

    // Keyboard: arrows move the day, Enter picks it.
    await dateField.click();
    await expect(panel).toBeVisible();
    const now = Date.now();
    await expect(panel.getByRole('button', { name: tokyoDateKey(1, now) })).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(panel.getByRole('button', { name: tokyoDateKey(2, now) })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panel).toBeHidden();
    await expect(dateField).toContainText(/^\d+月\d+日/);
  });
});

test.describe('capture tag suggestions', () => {
  test('typing #partial offers existing tags and completes the token', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '第一件 #工作E2E');
    const input = captureInput(page);
    await input.click();
    await input.pressSequentially('第二件 #工');
    await page.getByRole('button', { name: '标签建议: #工作E2E' }).click();
    await expect(input).toHaveValue(/第二件 #工作E2E /);
    await input.press('Enter');
    await expect(taskRow(page, '第二件')).toBeVisible();
  });
});

test.describe('library sentinel projects', () => {
  // Project/tag filtering is search-only now (chips are status):
  // sentinel project names still filter as themselves.
  test('projects named all/__none__/Unassigned filter via search', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '甲任务E2E /all');
    await capture(page, '乙任务E2E /__none__');
    await capture(page, '丙任务E2E');
    await goLibrary(page);

    const search = page.getByPlaceholder(/搜索任务/);
    await search.fill('project:all');
    await expect(taskRow(page, '甲任务E2E')).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toHaveCount(0);
    await expect(taskRow(page, '丙任务E2E')).toHaveCount(0);

    await search.fill('project:__none__');
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务E2E')).toHaveCount(0);

    await search.fill('project:未分组');
    await expect(taskRow(page, '丙任务E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务E2E')).toHaveCount(0);
  });
});

test.describe('cross-tab', () => {
  test('a write in one tab appears in the other without reload or focus', async ({
    page,
    context,
  }) => {
    await gotoApp(page);
    const other = await context.newPage();
    await gotoApp(other);
    await capture(page, '跨标签任务E2E');
    // No reload, no focus event on `other`: BroadcastChannel refresh.
    await expect(taskRow(other, '跨标签任务E2E')).toBeVisible({ timeout: 5_000 });
  });

  test('editor shows remote-change notice before save is attempted', async ({ page, context }) => {
    await gotoApp(page);
    await capture(page, '远端变更E2E');
    const other = await context.newPage();
    await gotoApp(other);

    const dialog = await openEditor(page, '远端变更E2E');
    const otherDialog = await openEditor(other, '远端变更E2E');
    await otherDialog.getByLabel('任务名称').fill('远端新版E2E');
    await otherDialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(toast(other, /已保存/)).toBeVisible();

    await expect(dialog.getByText(/已在其他窗口变更/)).toBeVisible({ timeout: 5_000 });
    await dialog.getByRole('button', { name: '载入最新版本' }).click();
    await expect(dialog.getByLabel('任务名称')).toHaveValue('远端新版E2E');
  });
});

test.describe('keyboard-only journey', () => {
  test('capture, complete and undo without touching the mouse', async ({ page }) => {
    await gotoApp(page);
    const input = captureInput(page);
    await input.focus();
    await page.keyboard.type('键盘任务E2E');
    await page.keyboard.press('Enter');
    await expect(taskRow(page, '键盘任务E2E')).toBeVisible();

    const checkbox = page.getByRole('checkbox', { name: '标记为已完成: 键盘任务E2E' });
    await checkbox.focus();
    await page.keyboard.press('Space');
    // All done: the row collapses into the completed fold; open it
    // from the keyboard to see the checked box.
    const fold = page.locator('summary:visible', { hasText: '已完成' });
    await expect(fold).toBeVisible();
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('checkbox', { name: '标记为未完成: 键盘任务E2E' }),
    ).toBeChecked();

    await page.getByRole('button', { name: '撤销', exact: true }).last().focus();
    await page.keyboard.press('Enter');
    await expect(toast(page, /已撤销/)).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: '标记为已完成: 键盘任务E2E' }),
    ).not.toBeChecked();
  });
});

test.describe('5.3.0 same-origin database', () => {
  test('legacy DB with unknown fields opens intact and stays editable', async ({ page }) => {
    // Seed a 5.3.0-shaped TaskTrackerDB v2 before the app first runs,
    // including an unknown field that must round-trip untouched.
    await page.addInitScript(() => {
      const request = indexedDB.open('TaskTrackerDB', 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('tasks')) {
          const tasks = db.createObjectStore('tasks', { keyPath: 'id' });
          tasks.createIndex('dueDate', 'dueDate', { unique: false });
        }
        if (!db.objectStoreNames.contains('config')) {
          db.createObjectStore('config', { keyPath: 'key' });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        const check = db.transaction('tasks', 'readonly').objectStore('tasks').get(1796967505733);
        check.onsuccess = () => {
          if (check.result) { db.close(); return; }
          const tx = db.transaction(['tasks', 'config'], 'readwrite');
          tx.objectStore('tasks').put({
          id: 1796967505733,
          createdAt: '2026-12-11T05:36:44.054Z',
          completed: false,
          completedAt: null,
          archived: false,
          archivedAt: null,
          focusDate: null,
          snoozedUntil: null,
          lastReminderAt: null,
          repeatSourceId: null,
          repeatCreatedFrom: null,
          nextRepeatTaskId: null,
          repeatWeekdays: [],
          repeatPaused: false,
          name: '旧版任务E2E',
          description: '',
          project: '旧项目',
          tags: ['旧标签'],
          subtasks: [{ id: 42, text: '旧子任务', completed: false, legacyFlag: true }],
          dueDate: null,
          dueAt: null,
          dueLocalDate: null,
          dueLocalTime: null,
          dueTimeZone: null,
          reminderOffset: 15,
          reminderRepeat: -1,
          repeatType: 'none',
          repeatInterval: 1,
          order: 10000,
            legacyUnknownField: { keep: 'me' },
          });
          tx.objectStore('config').put({ key: 'taskRevision', value: 7 });
          tx.oncomplete = () => db.close();
        };
      };
    });
    await gotoApp(page);
    await goLibrary(page);
    await expect(taskRow(page, '旧版任务E2E')).toBeVisible();

    // Editable: rename through the editor and confirm it persists.
    const dialog = await openEditor(page, '旧版任务E2E');
    await dialog.getByLabel('任务名称').fill('旧版任务改名E2E');
    await dialog.getByRole('button', { name: '保存', exact: true }).click();
    await expect(toast(page, /已保存/)).toBeVisible();
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await goLibrary(page);
    await expect(taskRow(page, '旧版任务改名E2E')).toBeVisible();

    // Unknown field survived the edit round-trip.
    const legacy = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const request = indexedDB.open('TaskTrackerDB', 2);
          request.onsuccess = () => {
            const tx = request.result.transaction('tasks', 'readonly');
            const get = tx.objectStore('tasks').get(1796967505733);
            get.onsuccess = () => resolve(get.result?.legacyUnknownField ?? null);
            get.onerror = () => resolve(null);
          };
          request.onerror = () => resolve(null);
        }),
    );
    expect(legacy).toEqual({ keep: 'me' });
  });
});

test.describe('storage failure', () => {
  test('IndexedDB unavailable shows the banner instead of a blank app', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        value: {
          open: () => {
            throw new DOMException('blocked', 'SecurityError');
          },
        },
      });
    });
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('存储不可用', { timeout: 10_000 });
  });
});
