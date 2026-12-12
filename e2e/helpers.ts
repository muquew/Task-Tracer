import { expect, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Shared drivers for the E2E suite. Semantic locators only
 * (role/label/placeholder/text) — no CSS classes or ids — so the suite
 * tracks user-visible behavior, not markup. UI language is zh-CN
 * (pinned via `locale` in playwright.config.ts).
 *
 * The import fixture is the synthetic 5.3.0 rich backup in
 * `src/data/fixtures/` (single source of truth; no real user data).
 */
export const FIXTURE_PATH = fileURLToPath(
  new URL('../src/data/fixtures/task-backup-rich-5.3.0.json', import.meta.url),
);

export interface FixtureTask {
  name: string;
  project: string;
  tags: string[];
  repeatType: string;
  completed: boolean;
  archived: boolean;
  [key: string]: unknown;
}

export function readFixture(): { version: string; tasks: FixtureTask[] } {
  return JSON.parse(readFileSync(FIXTURE_PATH, 'utf8')) as {
    version: string;
    tasks: FixtureTask[];
  };
}

/** YYYY-MM-DD for `offsetDays` from today in Asia/Tokyo (app timezone). */
export function tokyoDateKey(offsetDays = 0, now: number = Date.now()): string {
  // Assemble from parts: 'en-CA' formatting is YYYY-MM-DD in current
  // ICU but that ordering is locale data, not a contract. Offset is
  // applied to the Tokyo wall date (via a UTC-noon anchor), not by
  // adding 86_400_000 ms to the instant, so the result is the
  // calendar day offsetDays after Tokyo-today regardless of when
  // in the day `now` falls. Callers needing several related keys
  // (e.g. +1 and +2 around midnight) pass one captured `now` so
  // the keys cannot straddle a midnight boundary inconsistently.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const anchor = new Date(Date.UTC(part('year'), part('month') - 1, part('day'), 12));
  anchor.setUTCDate(anchor.getUTCDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${anchor.getUTCFullYear()}-${pad(anchor.getUTCMonth() + 1)}-${pad(anchor.getUTCDate())}`;
}

/** Load the app and wait until the data layer reports ready. */
export async function gotoApp(page: Page): Promise<void> {
  await page.goto('/');
  // Capture input is disabled until IndexedDB load completes.
  await expect(captureInput(page)).toBeEnabled();
}

export function captureInput(page: Page): Locator {
  return page.getByPlaceholder(/添加任务|今天要做什么/);
}

/** Type into quick capture and submit; asserts the input cleared. */
export async function capture(page: Page, text: string): Promise<void> {
  const input = captureInput(page);
  await input.click();
  await input.fill(text);
  await input.press('Enter');
  await expect(input).toHaveValue('');
}

/** A task row, located by its accessible name (the task title). */
export function taskRow(page: Page, title: string): Locator {
  return page.getByRole('article', { name: title, exact: true });
}

export function main(page: Page): Locator {
  return page.getByRole('main');
}

export async function goToday(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^今天/ }).first().click();
  await expect(captureInput(page)).toBeVisible();
}

export async function goLibrary(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^任务库/ }).first().click();
  await expect(page.getByPlaceholder(/搜索任务/)).toBeVisible();
}

export async function goSettings(page: Page): Promise<void> {
  await page.getByRole('button', { name: /设置|^设置$/ }).click();
  await expect(page.getByRole('tablist', { name: '设置' })).toBeVisible();
}

/** The single-toast status line, filtered by message text. */
export function toast(page: Page, text: string | RegExp): Locator {
  return page.getByRole('status').filter({ hasText: text });
}

/**
 * Click the current toast's 撤销 (undo) action. Exiting toasts linger in
 * the DOM during their exit animation, so several 撤销 buttons can
 * coexist; the newest toast is last.
 */
export async function clickUndo(page: Page): Promise<void> {
  await page.getByRole('button', { name: '撤销', exact: true }).last().click();
}

/** Open the editor sheet for a task by clicking its title. */
export async function openEditor(page: Page, title: string): Promise<Locator> {
  await taskRow(page, title).getByRole('button', { name: title, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '编辑任务' })).toBeVisible();
  return dialog;
}

/**
 * Import the 5.3.0 rich fixture through Settings → 数据 → 导入备份,
 * accepting the default replace mode. Assumes an empty database, so no
 * pre-import snapshot step is required.
 */
export async function importFixture(page: Page): Promise<void> {
  const fixture = readFixture();
  await goSettings(page);
  await page.getByRole('tab', { name: '数据' }).click();
  await page.getByLabel('导入备份', { exact: true }).setInputFiles(FIXTURE_PATH);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: '导入备份' })).toBeVisible();
  await expect(dialog.getByText('文件校验通过')).toBeVisible();
  await dialog
    .getByRole('button', { name: `继续替换 ${fixture.tasks.length}` })
    .click();
  // Wait on the durable success signal, not the toast: the dialog
  // only closes after applyImport returns 'ok' (a failed/stale
  // import keeps it open), while the 已导入 toast lives ~6.5s and
  // a slow CI runner can miss that window entirely
  // (Checks/Release 2026-12-12). Callers assert the imported
  // tasks themselves, which is the real proof.
  await expect(dialog.getByRole('heading', { name: '导入备份' })).toBeHidden({
    timeout: 30_000,
  });
}

/** Expand the (default-collapsed) review brief, wherever it renders. */
export async function openReviewBrief(page: Page): Promise<void> {
  await page.locator('summary:visible', { hasText: '回顾' }).click();
}
