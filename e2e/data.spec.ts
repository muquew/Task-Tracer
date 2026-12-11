import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
  goLibrary,
  gotoApp,
  importFixture,
  main,
  readFixture,
  taskRow,
} from './helpers';

test.describe('backup import/export (5.3.0 fixture)', () => {
  test('importing the rich fixture brings its tasks into the library', async ({ page }) => {
    await gotoApp(page);
    await importFixture(page);

    await goLibrary(page);
    // Active tasks from the fixture (default filter is 进行中/active).
    await expect(taskRow(page, '组会汇报 CDTA 进度')).toBeVisible();
    await expect(taskRow(page, '买树莓派配件')).toBeVisible();
    await expect(taskRow(page, '每周健身三次')).toBeVisible();
    // Completed and archived fixture tasks are not in the active filter.
    await expect(taskRow(page, '补交报销单')).toHaveCount(0);
    await expect(taskRow(page, '整理 PT 站做种列表')).toHaveCount(0);

    await main(page).getByRole('button', { name: /^已完成/ }).first().click();
    await expect(taskRow(page, '补交报销单')).toBeVisible();

    await main(page).getByRole('button', { name: /^已归档/ }).first().click();
    await expect(taskRow(page, '整理 PT 站做种列表')).toBeVisible();
  });

  test('export after import round-trips count and fields', async ({ page }) => {
    const fixture = readFixture();
    await gotoApp(page);
    await importFixture(page);

    // Still on Settings → 数据 after import.
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出备份 JSON' }).click();
    const download = await downloadPromise;
    const path = await download.path();
    expect(path).toBeTruthy();
    const exported = JSON.parse(readFileSync(path as string, 'utf8')) as {
      version: string;
      checksum?: string;
      tasks: Array<Record<string, unknown>>;
    };

    expect(exported.version).toBe(fixture.version);
    expect(exported.checksum).toMatch(/^fnv1a32:/);
    expect(exported.tasks).toHaveLength(fixture.tasks.length);

    const byName = (tasks: Array<Record<string, unknown>>) =>
      tasks.map((t) => t.name as string).sort();
    expect(byName(exported.tasks)).toEqual(
      byName(fixture.tasks as unknown as Array<Record<string, unknown>>),
    );

    // Spot-check preserved fields on distinctive fixture tasks.
    const find = (name: string) => exported.tasks.find((t) => t.name === name);
    expect(find('每周健身三次')).toMatchObject({
      project: '生活',
      tags: ['health'],
      repeatType: 'weekly-days',
    });
    expect(find('交房租')).toMatchObject({
      project: '生活',
      tags: ['admin', 'money'],
      repeatType: 'monthly-last',
    });
    expect(find('补交报销单')).toMatchObject({ completed: true });
    expect(find('整理 PT 站做种列表')).toMatchObject({ archived: true });
    expect(find('组会汇报 CDTA 进度')).toMatchObject({
      project: '实验室',
      tags: ['research'],
    });
  });
});
