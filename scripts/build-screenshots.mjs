#!/usr/bin/env node
/**
 * Regenerate the PWA install screenshots in public/screenshots/ from the
 * current UI (production build, synthetic tasks, fixed clock):
 *
 *   task-list-en.jpg / add-task-en.jpg   library + editor, English
 *   task-list.jpg    / add-task.jpg      library + editor, Chinese
 *   mobile-today.jpg                     Today, Chinese, 390×844
 *
 * task-list-en.jpg doubles as the Open Graph / Twitter image
 * (index.html), so regenerating these also refreshes the social card.
 * Manifest entries (sizes, labels) live in public/manifest.json — keep
 * them in step when a capture changes shape.
 *
 * Usage: npm run build && npm run build:screenshots
 * The script serves dist/ itself on a scratch port; pass a base URL to
 * shoot an already-running preview instead. The base URL must be
 * http on localhost: seeding writes synthetic tasks into whatever
 * origin it is pointed at, so a remote/production URL is refused.
 */
/* global document, fetch, localStorage, setTimeout, URL -- fetch/setTimeout are Node 22 globals; document/localStorage run in browser context */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'public/screenshots');
const PORT = 4181;

let server = null;
let base = process.argv[2];
if (base) {
  let parsed;
  try {
    parsed = new URL(base);
  } catch {
    console.error(`build-screenshots: invalid base URL: ${base}`);
    process.exit(1);
  }
  const localHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
  if (parsed.protocol !== 'http:' || !localHosts.has(parsed.hostname)) {
    console.error(
      `build-screenshots: refusing non-local base URL ${base} ` +
        '(seeding would write synthetic tasks into that origin)',
    );
    process.exit(1);
  }
  base = parsed.href.replace(/\/$/, '');
}

/** Kill the preview server's whole process group (npx → vite). */
function killServer() {
  if (!server?.pid) return;
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {
    server.kill();
  }
  server = null;
}
process.on('exit', killServer);
for (const [signal, code] of /** @type {Array<[NodeJS.Signals, number]>} */ (
  [['SIGINT', 130], ['SIGTERM', 143]]
)) {
  process.on(signal, () => {
    killServer();
    process.exit(code);
  });
}
if (!base) {
  if (!existsSync(join(root, 'dist/index.html'))) {
    console.error('build-screenshots: dist/ missing — run "npm run build" first.');
    process.exit(1);
  }
  base = `http://127.0.0.1:${PORT}`;
  server = spawn(
    'npx',
    ['vite', 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'],
    // detached: own process group so killServer reaches vite,
    // not just the npx wrapper (which would orphan the server).
    { cwd: root, stdio: 'ignore', detached: true },
  );
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      const res = await fetch(base);
      if (res.ok) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() > deadline) {
      killServer();
      console.error('build-screenshots: preview server did not start.');
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

const LOCALES = {
  en: {
    locale: 'en-US',
    capture: /Add a task/,
    library: /^Library/,
    search: /Search tasks/,
    editorHeading: 'Edit task',
    openTitle: 'Review experiment results',
    tasks: [
      'Send weekly lab report today 09:30 #important /Lab',
      'Review experiment results today 18:00 #research /Paper',
      'Finish reading chapter 4 today 20:00 /Personal',
      'Water the plants tomorrow 08:00 /Life',
      'Book train tickets /Personal',
      'Tidy the desk /Life',
    ],
    files: { library: 'task-list-en.jpg', editor: 'add-task-en.jpg' },
  },
  zh: {
    locale: 'zh-CN',
    capture: /添加任务/,
    library: /^任务库/,
    search: /搜索任务/,
    editorHeading: '编辑任务',
    openTitle: '复核实验结果',
    tasks: [
      '今天 09:30 提交实验室周报 #重要 /实验室',
      '今天 18:00 复核实验结果 #研究 /论文',
      '今天 20:00 读完第四章 /个人',
      '明天 08:00 给植物浇水 /生活',
      '订火车票 /个人',
      '整理桌面 /生活',
    ],
    files: { library: 'task-list.jpg', editor: 'add-task.jpg' },
  },
};

async function seed(page, cfg) {
  // Fixed morning clock (Friday 08:00 JST): the day is still ahead.
  await page.clock.install({ time: new Date('2026-12-10T23:00:00Z') });
  await page.addInitScript(() => {
    localStorage.setItem('onboarding-done', '1');
    localStorage.setItem('theme', 'light');
  });
  await page.goto(base);
  const input = page.getByPlaceholder(cfg.capture).first();
  await input.waitFor({ state: 'visible' });
  for (const task of cfg.tasks) {
    await input.click();
    await input.fill(task);
    await input.press('Enter');
    await page.waitForFunction(
      (sel) => document.querySelector(sel)?.['value'] === '',
      'input[placeholder]',
    );
  }
  // The installed clock freezes timers, so run it past the toast's
  // lifetime explicitly; then let animations settle and park the pointer.
  await page.clock.runFor(8000);
  await page.waitForTimeout(600);
  await page.mouse.move(4, 4);
}

async function shoot(page, file) {
  // No toast in a store screenshot: run the mock clock past its
  // lifetime (hover-pause can keep it alive through seeding).
  await page.mouse.move(4, 4);
  await page.clock.runFor(8000);
  await page
    .waitForFunction(() => !document.querySelector('span[role="status"]'), null, {
      timeout: 5000,
    })
    .catch(() => undefined);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(outDir, file), type: 'jpeg', quality: 88 });
  console.log('wrote', `public/screenshots/${file}`);
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
try {
  for (const cfg of Object.values(LOCALES)) {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      locale: cfg.locale,
      timezoneId: 'Asia/Tokyo',
      reducedMotion: 'reduce',
      colorScheme: 'light',
    });
    const page = await ctx.newPage();
    await seed(page, cfg);
    await page.getByRole('button', { name: cfg.library }).first().click();
    await page.getByPlaceholder(cfg.search).waitFor({ state: 'visible' });
    await page.mouse.move(4, 4);
    await shoot(page, cfg.files.library);
    await page
      .getByRole('article', { name: cfg.openTitle, exact: true })
      .getByRole('button', { name: cfg.openTitle, exact: true })
      .click();
    await page
      .getByRole('dialog')
      .getByRole('heading', { name: cfg.editorHeading })
      .waitFor({ state: 'visible' });
    await page.mouse.move(4, 4);
    await shoot(page, cfg.files.editor);
    await ctx.close();
  }

  const zh = LOCALES.zh;
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: zh.locale,
    timezoneId: 'Asia/Tokyo',
    reducedMotion: 'reduce',
    colorScheme: 'light',
  });
  const page = await mobile.newPage();
  await seed(page, zh);
  await shoot(page, 'mobile-today.jpg');
  await mobile.close();
} finally {
  await browser.close();
  killServer();
}
