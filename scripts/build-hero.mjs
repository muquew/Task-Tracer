#!/usr/bin/env node
/**
 * README hero: original composition — warm backdrop, floating card,
 * light/dark diagonal split — shot from the current UI with a rich
 * seed (5 planned today incl. 1 overdue, library stocked, review
 * brief expanded so the rail is filled).
 *
 * Usage: npm run build && npx vite preview --port 4179 &
 *        node scripts/build-hero.mjs [baseUrl]
 */
/* global document, Image, localStorage, NodeFilter, getComputedStyle -- browser context */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] ?? 'http://127.0.0.1:4179';
const W = 1280;
const H = 720;

const TODAY = [
  'Send weekly lab report today 09:30 #important /Lab',
  'Reply to collaborator today 10:30 /Work',
  'Review experiment results today 18:00 #research /Paper',
  'Finish reading chapter 4 today 20:00 /Personal',
  'Book gym session today 21:30 #health /Life',
];
const LIBRARY = [
  'Renew library books /Personal',
  'Book flights for the conference /Life',
  'Water the plants /Life',
  'Sketch onboarding flow /Design',
  'Read spatial crowdsourcing papers /Research',
  'Fix the kitchen shelf /Home',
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
// Fixed morning clock: Friday 10:00 JST, one task already overdue.
await page.clock.setFixedTime(new Date('2026-12-11T01:00:00Z'));
await page.addInitScript(() => localStorage.setItem('onboarding-done', '1'));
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

async function shot(theme) {
  await page.evaluate((t) => localStorage.setItem('theme', t), theme);
  await page.reload();
  await page.locator('input[placeholder^="Add a task"]').first().waitFor({ state: 'visible' });
    await page.waitForTimeout(500);
  // Expand the review brief so the rail is filled, as in the original.
  await page.locator('summary:visible').filter({ hasText: /Review brief/i }).click().catch(() => {});
  await page.waitForTimeout(400);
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
      if (/Export backup|Never backed up/.test(n.textContent ?? '')) {
        let el = n.parentElement;
        while (el && getComputedStyle(el).position !== 'fixed') el = el.parentElement;
        (el ?? n.parentElement)?.style.setProperty('visibility', 'hidden');
      }
    }
  });
  await page.mouse.move(W - 4, H - 4);
  await page.waitForTimeout(200);
  return page.screenshot({ type: 'png' });
}

const light = await shot('light');
const dark = await shot('dark');

// Composite: warm backdrop, floating rounded card, diagonal split
// (top 58.6% → bottom 36.9%, measured from the original), no seam decoration — the original framing.
const out = await page.evaluate(
  async ({ lightB64, darkB64 }) => {
    const load = (b64) =>
      new Promise((res, rej) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = rej;
        img.src = `data:image/png;base64,${b64}`;
      });
    const [li, di] = await Promise.all([load(lightB64), load(darkB64)]);
    const w = li.naturalWidth;
    const h = li.naturalHeight;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d');
    const bg = c.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#f3f0e8');
    bg.addColorStop(1, '#f0ece4');
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    const m = Math.round(w * 0.022);
    const cw = w - m * 2;
    const ch = h - m * 2;
    const r = Math.round(w * 0.014);
    c.save();
    c.shadowColor = 'rgba(60,45,20,0.32)';
    c.shadowBlur = w * 0.022;
    c.shadowOffsetY = h * 0.014;
    c.beginPath();
    c.roundRect(m, m, cw, ch, r);
    c.fillStyle = '#fff';
    c.fill();
    c.restore();
    c.save();
    c.beginPath();
    c.roundRect(m, m, cw, ch, r);
    c.clip();
    c.translate(m, m);
    c.scale(cw / w, ch / h);
    c.drawImage(di, 0, 0);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(w * 0.586, 0);
    c.lineTo(w * 0.369, h);
    c.lineTo(0, h);
    c.closePath();
    c.clip();
    c.drawImage(li, 0, 0);
    c.restore();
    return canvas.toDataURL('image/webp', 0.9).split(',')[1];
  },
  { lightB64: light.toString('base64'), darkB64: dark.toString('base64') },
);

const dest = process.env.HERO_OUT ?? join(root, 'docs/assets/hero.webp');
writeFileSync(dest, Buffer.from(out, 'base64'));
console.log('hero written', dest.replace(root + '/', ''));
await browser.close();
