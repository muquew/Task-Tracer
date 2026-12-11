import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  goLibrary,
  goToday,
  gotoApp,
  main,
  taskRow,
  toast,
  tokyoDateKey,
} from './helpers';

test.describe('today planning', () => {
  test('choose-tasks sheet adds a library task to today', async ({ page }) => {
    await gotoApp(page);
    // Captured from the library: not planned into today.
    await goLibrary(page);
    await capture(page, '未计划任务E2E');
    await expect(taskRow(page, '未计划任务E2E')).toBeVisible();

    await goToday(page);
    await expect(main(page).getByRole('article', { name: '未计划任务E2E' })).toHaveCount(0);

    await page.getByRole('button', { name: /为今天挑选/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '为今天挑选' })).toBeVisible();
    const candidate = dialog.getByRole('article', { name: '未计划任务E2E', exact: true });
    await candidate.getByRole('button', { name: '加入今日计划' }).click();
    await expect(toast(page, /已加入今日计划/)).toBeVisible();

    await dialog.getByRole('button', { name: '关闭' }).click();
    await expect(dialog).toBeHidden();
    await expect(taskRow(page, '未计划任务E2E')).toBeVisible();
  });

  test('command palette jumps to a project', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '面板任务E2E /面板项目E2E');
    await expect(taskRow(page, '面板任务E2E')).toBeVisible();

    await page.keyboard.press('Control+k');
    const palette = page.getByPlaceholder(/搜索或输入命令/);
    await expect(palette).toBeVisible();
    await palette.fill('面板项目E2E');
    // Task results rank above project results, so click the project
    // option explicitly instead of pressing Enter on the first hit.
    await page
      .getByRole('option', { name: /打开项目「面板项目E2E」/ })
      .click();

    await expect(
      main(page).getByRole('heading', { name: '面板项目E2E' }),
    ).toBeVisible();
    await expect(taskRow(page, '面板任务E2E')).toBeVisible();
  });
});

test.describe('day rollover (decision 4)', () => {
  test('stale planned task returns to library with a one-time note', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '昨日计划E2E');
    await expect(taskRow(page, '昨日计划E2E')).toBeVisible();

    // Simulate yesterday's plan: rewrite focusDate in IndexedDB,
    // then reload so load-time rollover runs.
    const yesterday = tokyoDateKey(-1);
    await page.evaluate(
      (focusDate) =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('TaskTrackerDB', 2);
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('tasks', 'readwrite');
            const store = tx.objectStore('tasks');
            const all = store.getAll();
            all.onsuccess = () => {
              for (const task of all.result) store.put({ ...task, focusDate });
            };
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          };
          request.onerror = () => reject(request.error);
        }),
      yesterday,
    );
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();

    // Gentle note once; desk is clean; task waits in the library.
    await expect(page.getByText(/1 件来自此前的计划，已回到任务库/)).toBeVisible();
    await expect(main(page).getByRole('article', { name: '昨日计划E2E' })).toHaveCount(0);
    await page.getByRole('button', { name: '知道了', exact: true }).click();
    await expect(page.getByText(/已回到任务库/)).toHaveCount(0);

    // Dismissal persists across reload.
    await page.reload();
    await expect(captureInput(page)).toBeEnabled();
    await expect(page.getByText(/已回到任务库/)).toHaveCount(0);

    await goLibrary(page);
    await expect(taskRow(page, '昨日计划E2E')).toBeVisible();
    await goToday(page);
    await expect(main(page).getByRole('article', { name: '昨日计划E2E' })).toHaveCount(0);
  });
});

test.describe('batch add-to-today (decision 10)', () => {
  test('adding 9 at once hints the desk is full but still plans them', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    for (let i = 1; i <= 9; i++) {
      await capture(page, `批量任务${i}E2E`);
    }
    await main(page).getByRole('button', { name: '选择', exact: true }).click();
    await page.getByRole('button', { name: '全选当前结果' }).click();
    const toolbar = page.getByRole('toolbar', { name: '选择' });
    await toolbar.getByRole('button', { name: '加入今日', exact: true }).click();
    await expect(toast(page, /已加入今日计划 · 今天有点满/)).toBeVisible();

    await goToday(page);
    await expect(main(page).getByRole('article', { name: /批量任务\dE2E/ })).toHaveCount(9);
  });
});
