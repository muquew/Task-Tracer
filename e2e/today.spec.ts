import { expect, test } from '@playwright/test';
import {
  capture,
  captureInput,
  goLibrary,
  goToday,
  gotoApp,
  main,
  openReviewBrief,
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

    await dialog.getByRole('button', { name: '完成', exact: true }).click();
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
      .getByRole('option', { name: /^面板项目E2E/ })
      .click();

    await expect(
      main(page).getByRole('heading', { name: '面板项目E2E' }),
    ).toBeVisible();
    await expect(taskRow(page, '面板任务E2E')).toBeVisible();
  });
});

test.describe('palette core commands', () => {
  test('choose-for-today and start-focus commands', async ({ page }) => {
    await gotoApp(page);
    await goLibrary(page);
    await capture(page, '面板挑选E2E');
    await goToday(page);
    await capture(page, '今天 23:59 面板专注E2E');

    await page.keyboard.press('Control+k');
    const palette = page.getByPlaceholder(/搜索或输入命令/);
    await palette.fill('为今天挑选');
    await page.getByRole('option', { name: '为今天挑选', exact: true }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('heading', { name: '为今天挑选' })).toBeVisible();
    await sheet.getByRole('button', { name: '完成', exact: true }).click();
    await expect(sheet).toBeHidden();

    await page.keyboard.press('Control+k');
    await page.getByPlaceholder(/搜索或输入命令/).fill('开始专注');
    await page.getByRole('option', { name: /开始专注.*面板专注E2E/ }).click();
    await expect(page.getByRole('dialog', { name: '开始专注' })).toBeVisible();
    await expect(page.getByText('面板专注E2E').first()).toBeVisible();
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
    await expect(page.getByText(/1 件已回到任务库/)).toBeVisible();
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

test.describe('rail + sidebar quiet warehouse (decisions 2/3/6)', () => {
  test('rail ignores warehouse deadlines; sidebar keeps today count only', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1440) <= 1100, 'rail/sidebar are wide-screen surfaces');
    await gotoApp(page);
    // Warehouse: overdue + upcoming, neither planned for today.
    await goLibrary(page);
    await capture(page, '昨天 仓库逾期E2E');
    await capture(page, '明天 23:59 仓库截止E2E');
    await goToday(page);

    const rail = page.getByRole('complementary', { name: '今日简报' });
    // Rail is brief only: no next-up, no warehouse names.
    await expect(rail.getByText('今日下一个截止')).toHaveCount(0);
    await expect(rail.getByText('仓库逾期E2E')).toHaveCount(0);
    await expect(rail.getByText('仓库截止E2E')).toHaveCount(0);
    await expect(rail.getByText(/今日计划逾期/)).toHaveCount(0);
    await expect(main(page).getByText('今日下一个截止')).toHaveCount(0);

    // Sidebar: today/library/projects/search/settings only — no
    // overdue presets, no saved-views section, today count only.
    await expect(page.getByRole('button', { name: '任务库', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '逾期', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '本周截止', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '无截止日期', exact: true })).toHaveCount(0);
    await expect(page.getByText('保存视图', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '今天', exact: true })).toBeVisible();

    // Desk tasks surface in the main column: next-up strip there,
    // rail still brief only (count, not a second list).
    await capture(page, '昨天 桌面逾期E2E');
    await capture(page, '今天 23:59 桌面截止E2E');
    const nextUp = main(page).getByRole('region', { name: '今日下一个截止' });
    await expect(nextUp).toContainText('桌面截止E2E');
    await expect(rail.getByText('桌面截止E2E')).toHaveCount(0);
    await expect(rail.getByText('桌面逾期E2E')).toHaveCount(0);
    await expect(rail.getByText(/今日计划逾期/)).toContainText('1 件');
    await expect(rail.getByText('仓库逾期E2E')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^今天\s*2$/ })).toBeVisible();
  });

  test('tomorrow + week stats are collapsed in the review brief', async ({ page }) => {
    await gotoApp(page);
    await capture(page, '明天 明日任务E2E');
    await capture(page, '桌面任务E2E');
    await expect(taskRow(page, '桌面任务E2E')).toBeVisible();
    // Not in Today's main flow.
    await expect(main(page).getByRole('article', { name: '明日任务E2E' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /明日任务E2E/ }).filter({ visible: true })).toHaveCount(0);

    await openReviewBrief(page);
    const tomorrow = page.getByRole('region', { name: '明天预告' }).filter({ visible: true });
    await expect(tomorrow.getByRole('button', { name: /明日任务E2E/ })).toBeVisible();
    await expect(
      page.getByRole('region', { name: '本周完成' }).filter({ visible: true }),
    ).toBeVisible();
  });
});

test.describe('example tasks (decision 7)', () => {
  test('one on the desk, the rest wait in the library', async ({ page }) => {
    await gotoApp(page);
    await page.getByRole('button', { name: '添加示例任务' }).click();
    await expect(taskRow(page, '示例：这一件在今天的桌面上')).toBeVisible();
    await expect(
      main(page).getByRole('article', { name: /示例：我在任务库里等待/ }),
    ).toHaveCount(0);
    await expect(
      main(page).getByRole('article', { name: /示例：挑选后才会来到今天/ }),
    ).toHaveCount(0);

    await goLibrary(page);
    await expect(taskRow(page, '示例：这一件在今天的桌面上')).toBeVisible();
    await expect(taskRow(page, '示例：我在任务库里等待')).toBeVisible();
    await expect(taskRow(page, '示例：挑选后才会来到今天')).toBeVisible();
  });
});
