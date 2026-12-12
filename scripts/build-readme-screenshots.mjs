#!/usr/bin/env node
/**
 * README day-arc section screenshots: full-frame current UI, no
 * stage-card cropping. palette / library / focus / calendar at
 * 1280×800, framed (rounded corners + hairline + float-side pad)
 * by frame-screenshots.mjs conventions baked in here.
 *
 * Usage: npm run build && npx vite preview --port 4179 &
 *        node scripts/build-readme-screenshots.mjs [baseUrl]
 */
/* global document, Image, localStorage, NodeFilter, getComputedStyle -- browser context */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] ?? 'http://127.0.0.1:4179';
const W = 1280;
const H = 800;

const TODAY = [
  'Send weekly lab report today 08:00 #important /Lab',
  'Reply to collaborator about the schedule today 10:30 /Work',
  'Review experiment results today 18:00 #research /Paper',
  'Finish reading chapter 4 today 20:00 /Personal',
  'Book gym session today 21:30 #health /Life',
];
const LIBRARY = [
  'Renew library books /Personal',
  'Book flights for the conference /Life',
  'Water the plants /Life',
];

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1.25,
  locale: 'en-US',
  timezoneId: 'Asia/Tokyo',
  reducedMotion: 'reduce',
});
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date('2026-12-11T00:00:00Z'));
await page.addInitScript(() => {
  localStorage.setItem('onboarding-done', '1');
  localStorage.setItem('theme', 'light');
});
await page.goto(base);

async function capture(tasks) {
  const input = page.locator('input[placeholder^="Add a task"]').first();
  await input.waitFor({ state: 'visible' });
  for (const task of tasks) {
    await input.click();
    await input.fill(task);
    await input.press('Enter');
    await page.waitForFunction(
      () => document.querySelector('input[placeholder^="Add a task"]')?.['value'] === '',
    );
  }
}
await capture([...TODAY, 'Prepare slides for group meeting tomorrow 10:00 /Paper']);
await page.getByRole('button', { name: /^Library/ }).first().click();
await capture(LIBRARY);
await page.getByRole('button', { name: /^Today/ }).first().click();
await page.waitForTimeout(500);

async function clean() {
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent?.trim() === 'Never backed up') {
        n.parentElement?.style.setProperty('visibility', 'hidden');
      }
    }
    document.querySelectorAll('span[role="status"]').forEach((el) => el.remove());
    const walker2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker2.nextNode(); n; n = walker2.nextNode()) {
      if (/Export backup|Undo/.test(n.textContent ?? '')) {
        let el = n.parentElement;
        while (el && getComputedStyle(el).position !== 'fixed') el = el.parentElement;
        (el ?? n.parentElement)?.style.setProperty('visibility', 'hidden');
      }
    }
  });
  await page.mouse.move(W - 4, H - 4);
  await page.waitForTimeout(250);
}

// Frame: rounded corners + hairline; transparent pad on the text
// side of the float layout plus bottom spacing (GitHub strips hspace).
async function frame(png, side) {
  return page.evaluate(
    async ({ b64, side }) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = `data:image/png;base64,${b64}`;
      });
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const padX = Math.round(w * 0.045);
      const padBottom = Math.round(w * 0.025);
      const canvas = document.createElement('canvas');
      canvas.width = w + padX;
      canvas.height = h + padBottom;
      const c = canvas.getContext('2d');
      const dx = side === 'right' ? padX : 0;
      const r = Math.round(w * 0.014);
      c.beginPath();
      c.roundRect(dx + 1, 1, w - 2, h - 2, r);
      c.clip();
      c.drawImage(img, dx, 0);
      c.beginPath();
      c.roundRect(dx + 1, 1, w - 2, h - 2, r);
      c.strokeStyle = 'rgba(128,128,128,0.35)';
      c.lineWidth = 2;
      c.stroke();
      return canvas.toDataURL('image/webp', 0.88).split(',')[1];
    },
    { b64: png.toString('base64'), side },
  );
}

async function shoot(name, side) {
  await clean();
  const png = await page.screenshot({ type: 'png' });
  const out = await frame(png, side);
  writeFileSync(join(root, 'docs/assets', `${name}.webp`), Buffer.from(out, 'base64'));
  console.log('wrote', `docs/assets/${name}.webp`);
}

// 07:00 Capture — command palette over Today.
await page.keyboard.press('Control+k');
await page.waitForTimeout(400);
await page.keyboard.type('review');
await page.waitForTimeout(400);
await shoot('palette', 'left');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// 09:00 Plan today — the library, full frame.
await page.getByRole('button', { name: /^Library/ }).first().click();
await page.waitForTimeout(500);
await shoot('library', 'right');

// 21:00 Review — calendar month.
await page.getByRole('tab', { name: /Calendar/ }).first().click();
await page.waitForTimeout(500);
await shoot('calendar', 'right');

// 15:00 Focus — single task full screen.
await page.getByRole('button', { name: /^Today\s+5$/ }).click();
await page.waitForTimeout(400);
await page.locator('button:visible').filter({ hasText: /Start focus/ }).first().click();
await page.locator('button:visible').filter({ hasText: /Complete/ }).first().waitFor({ state: 'visible' });
await page.waitForTimeout(900);
await shoot('focus', 'left');

await browser.close();
