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
const W = 1280;
const H = 760;
const variant = process.argv[3] ?? 'b';
const VARIANTS = { a:{top:.58,bot:.42,zoom:1.12}, b:{top:.68,bot:.32,zoom:1.02}, c:{top:.52,bot:.48,zoom:1.22} };
const V = VARIANTS[variant] ?? VARIANTS.a;

const TASKS = [
  'Send weekly lab report today 08:00 #important /Lab',
  'Reply to collaborator about the schedule today 10:30 /Work',
  'Review experiment results today 18:00 #research /Paper',
  'Finish reading chapter 4 today 20:00 /Personal',
  'Book gym session for the weekend today 21:30 #health /Life',
  'Water the plants /Life',
  'Book train tickets /Personal',
  'Tidy the desk /Life',
];

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: W, height: H },
  deviceScaleFactor: 1.6,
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
  await page.getByText(/REVIEW BRIEF/i).click().catch(() => {});
  await page.waitForTimeout(400);
  await page.mouse.move(W - 4, H - 4);
  await page.waitForTimeout(200);
  return page.screenshot({ type: 'png' });
}

const light = await shot('light');
const dark = await shot('dark');

// Composite: light left of the diagonal, dark right of it.
const out = await page.evaluate(
  async ({ lightB64, darkB64, V }) => {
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
    // Warm stage backdrop; UI floats as a card (the old hero's impact).
    const bg = c.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#f3ead9'); bg.addColorStop(1, '#e7dcc4');
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    const m = Math.round(w * 0.035);
    const cw = w - m * 2, ch = h - m * 2;
    c.save();
    c.shadowColor = 'rgba(60,45,20,0.35)'; c.shadowBlur = w * 0.03; c.shadowOffsetY = h * 0.018;
    c.beginPath(); c.roundRect(m, m, cw, ch, Math.round(w * 0.016));
    c.fillStyle = '#fff'; c.fill();
    c.restore();
    c.save();
    c.beginPath(); c.roundRect(m, m, cw, ch, Math.round(w * 0.016)); c.clip();
    c.translate(m, m); c.scale(cw / w, ch / h);
    const r = Math.round(w * 0.018);
    // Seam: top at 63% width, bottom at 37% — the day tipping over.
    const topX = w * V.top;
    const botX = w * V.bot;
    const zw = w * V.zoom, zh = h * V.zoom, zx = (w - zw) / 2 + w * 0.022, zy = (h - zh) / 2 + h * 0.015;
    c.filter = 'brightness(0.9) contrast(1.12) saturate(1.08)';
    c.drawImage(di, zx, zy, zw, zh);
    c.filter = 'none';
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(topX, 0);
    c.lineTo(botX, h);
    c.lineTo(0, h);
    c.closePath();
    c.save();
    c.clip();
    c.filter = 'brightness(1.05) contrast(1.06)';
    c.drawImage(li, zx, zy, zw, zh);
    c.filter = 'none';
    c.restore();
    // Amber seam line.
    c.beginPath();
    c.moveTo(topX, -4);
    c.lineTo(botX, h + 4);
    c.strokeStyle = '#e8a33d';
    c.lineWidth = Math.max(5, w * 0.0038);
    c.stroke();
    // Day-arc dot riding the seam, late morning position.
    const t = 0.3;
    const dx = topX + (botX - topX) * t;
    const dy = h * t;
    const dr = w * 0.013;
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
    c.restore();
    return canvas.toDataURL('image/webp', 0.9).split(',')[1];
  },
  { lightB64: light.toString('base64'), darkB64: dark.toString('base64'), V },
);

const dest = process.env.HERO_OUT ?? join(root, 'docs/assets/hero.webp');
writeFileSync(dest, Buffer.from(out, 'base64'));
console.log('hero written', dest.replace(root + '/', ''));
await browser.close();
