#!/usr/bin/env node
/**
 * Bake rounded corners + hairline border into README screenshots.
 * GitHub markdown cannot style images, so the frame lives in the asset.
 * Usage: node scripts/frame-screenshots.mjs [file.webp ...]
 * Defaults to the README set in docs/assets/. Idempotent enough for
 * freshly regenerated screenshots; run once per regeneration.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const defaults = ['hero', 'palette', 'library', 'focus', 'calendar'].map(
  (n) => join(root, 'docs/assets', `${n}.webp`),
);
const files = process.argv.slice(2).map((f) => resolve(f));
const targets = files.length ? files : defaults;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const file of targets) {
  const dataUrl = `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
  const out = await page.evaluate(async (src) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
    const { naturalWidth: w, naturalHeight: h } = img;
    const r = Math.round(w * 0.018);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, r);
    ctx.clip();
    ctx.drawImage(img, 0, 0);
    ctx.beginPath();
    ctx.roundRect(1, 1, w - 2, h - 2, r);
    ctx.strokeStyle = 'rgba(128,128,128,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    return canvas.toDataURL('image/webp', 0.88).split(',')[1];
  }, dataUrl);
  writeFileSync(file, Buffer.from(out, 'base64'));
  console.log('framed', file.replace(root + '/', ''));
}
await browser.close();
