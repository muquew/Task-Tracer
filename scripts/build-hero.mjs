#!/usr/bin/env node
/**
 * README hero: light/dark diagonal split of the current UI.
 * Same seeded Today screen shot in both themes, composited on a
 * canvas with a clean diagonal seam, an amber seam line and the
 * day-arc dot riding it. GitHub markdown cannot do this, so the
 * graphic is baked into docs/assets/hero.webp.
 *
 * Usage: npm run build && npx vite preview --port 4179 &
 *        node scripts/build-hero.mjs [baseUrl]
 */
/* global document, Image, localStorage, NodeFilter -- browser context */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] ?? 'http://127.0.0.1:4179';
const W = 1600;
const H = 920;

const TASKS = [
  'Send weekly lab report today 09:30 #important /Lab',
  'Review experiment results today 18:00 #research /Paper',
  'Finish reading chapter 4 today 20:00 /Personal',
  'Water the plants /Life',
  'Book train tickets /Personal',
  'Tidy the desk /Life',
  'Plan the weekend hike /Life',
];

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1.28,
  locale: 'en-US',
  timezoneId: 'Asia/Tokyo',
  reducedMotion: 'reduce',
});
const page = await ctx.newPage();
// Fixed morning clock: Friday, next task still ahead.
await page.clock.install({ time: new Date('2026-12-11T00:00:00Z') });
await page.addInitScript(() => localStorage.setItem('onboarding-done', '1'));
await page.goto(base);
const input = page.getByPlaceholder(/Add a task/);
await input.waitFor({ state: 'visible' });
for (const task of TASKS) {
  await input.click();
  await input.fill(task);
  await input.press('Enter');
  await page.waitForFunction(
    (sel) => document.querySelector(sel)?.['value'] === '',
    'input[placeholder^="Add a task"]',
  );
}

async function shot(theme) {
  await page.evaluate((t) => localStorage.setItem('theme', t), theme);
  await page.reload();
  await page.getByPlaceholder(/Add a task/).waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  // Hero carries no status small-print (backup freshness line).
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent?.trim() === 'Never backed up') {
        n.parentElement?.style.setProperty('visibility', 'hidden');
      }
    }
  });
  // Move pointer off interactive elements; no hover states in hero.
  await page.mouse.move(W - 4, H - 4);
  await page.waitForTimeout(200);
  return page.screenshot({ type: 'png' });
}

const light = await shot('light');
const dark = await shot('dark');

// Composite: light left of the diagonal, dark right of it.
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
    const r = Math.round(w * 0.018);
    c.beginPath();
    c.roundRect(1, 1, w - 2, h - 2, r);
    c.clip();
    // Seam: top at 63% width, bottom at 37% — the day tipping over.
    const topX = w * 0.63;
    const botX = w * 0.37;
    c.drawImage(di, 0, 0);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(topX, 0);
    c.lineTo(botX, h);
    c.lineTo(0, h);
    c.closePath();
    c.save();
    c.clip();
    c.drawImage(li, 0, 0);
    c.restore();
    // Amber seam line.
    c.beginPath();
    c.moveTo(topX, -4);
    c.lineTo(botX, h + 4);
    c.strokeStyle = '#e8a33d';
    c.lineWidth = Math.max(3, w * 0.0022);
    c.stroke();
    // Day-arc dot riding the seam, late morning position.
    const t = 0.3;
    const dx = topX + (botX - topX) * t;
    const dy = h * t;
    const dr = w * 0.009;
    c.beginPath();
    c.arc(dx, dy, dr + w * 0.0035, 0, Math.PI * 2);
    c.fillStyle = '#171b28';
    c.fill();
    c.beginPath();
    c.arc(dx, dy, dr, 0, Math.PI * 2);
    c.fillStyle = '#e8a33d';
    c.fill();
    // Hairline frame, same as the other README assets.
    c.beginPath();
    c.roundRect(1, 1, w - 2, h - 2, r);
    c.strokeStyle = 'rgba(128,128,128,0.35)';
    c.lineWidth = 2;
    c.stroke();
    return canvas.toDataURL('image/webp', 0.9).split(',')[1];
  },
  { lightB64: light.toString('base64'), darkB64: dark.toString('base64') },
);

const dest = join(root, 'docs/assets/hero.webp');
writeFileSync(dest, Buffer.from(out, 'base64'));
console.log('hero written', dest.replace(root + '/', ''));
await browser.close();
