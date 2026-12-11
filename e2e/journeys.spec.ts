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

/**
 * User journeys added in the 6.0.0 test rewrite. Each test names the
 * harm it prevents; locators are semantic only.
 */

test.describe('custom pickers', () => {
  test('date/time fields show localized values; Esc closes only the panel', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 10:00 选择器任务E2E');
    const dialog = await openEditor(page, '选择器任务E2E');

    // No native mm/dd/yyyy or AM/PM anywhere in the zh editor.
    await expect(dialog.getByRole('button', { name: /明天.*月.*日/ })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /10:00 上午/ })).toBeVisible();
    await expect(dialog.locator('input[type="date"], input[type="time"], select')).toHaveCount(0);

    // Open the calendar, Esc closes the panel but not the editor.
    await dialog.getByRole('button', { name: /明天.*月.*日/ }).click();
    await expect(page.getByRole('grid')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('grid')).toBeHidden();
    await expect(dialog).toBeVisible();

    // Keyboard: arrows move the day, Enter picks it.
    await dialog.getByRole('button', { name: /明天.*月.*日/ }).click();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('grid')).toBeHidden();
    await expect(dialog.getByRole('button', { name: /后天.*月.*日/ })).toBeVisible();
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
  test('projects named all/__none__/Unassigned filter as themselves', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '甲任务E2E /all');
    await capture(page, '乙任务E2E /__none__');
    await capture(page, '丙任务E2E');
    await goLibrary(page);

    const pill = page.getByRole('button', { name: /全部项目/ });
    await pill.click();
    await page.getByRole('option', { name: 'all', exact: true }).click();
    await expect(taskRow(page, '甲任务E2E')).toBeVisible();
    await expect(taskRow(page, '乙任务E2E')).toBeHidden();
    await expect(taskRow(page, '丙任务E2E')).toBeHidden();

    await page.getByRole('button', { name: /^all/ }).click();
    await page.getByRole('option', { name: '__none__', exact: true }).click();
    await expect(taskRow(page, '乙任务E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务E2E')).toBeHidden();

    await page.getByRole('button', { name: /__none__/ }).click();
    await page.getByRole('option', { name: '未分组', exact: true }).click();
    await expect(taskRow(page, '丙任务E2E')).toBeVisible();
    await expect(taskRow(page, '甲任务E2E')).toBeHidden();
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
    await expect(page.getByText('存储不可用')).toBeVisible({ timeout: 10_000 });
  });
});
