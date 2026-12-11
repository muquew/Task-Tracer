#!/usr/bin/env node
/**
 * Bake rounded corners + hairline border into README screenshots.
 * GitHub markdown cannot style images, so the frame lives in the asset.
 * Day-arc section images also get transparent padding baked on the
 * text side (float layout gap; hspace is stripped by GitHub) plus a
 * bottom pad for section spacing.
 * Usage: node scripts/frame-screenshots.mjs [--pad] [file.webp ...]
 * Defaults to the README section set in docs/assets/ — hero is
 * excluded: build-hero.mjs bakes its own frame, and re-framing it
 * here would double the border. Pass hero.webp explicitly only to
 * override that. Run once per regeneration; --pad applies padding
 * only (already-framed assets).
 */
/* global document, Image -- used inside page.evaluate (browser context) */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const defaults = ['palette', 'library', 'focus', 'calendar'].map(
  (n) => join(root, 'docs/assets', `${n}.webp`),
);
const padOnly = process.argv.includes('--pad');
const files = process.argv.slice(2).filter((a) => a !== '--pad').map((f) => resolve(f));
const targets = files.length ? files : defaults;
// Float side per README day-arc section; padding goes on the text side.
const floatSide = { palette: 'left', library: 'right', focus: 'left', calendar: 'right' };

const browser = await chromium.launch();
const page = await browser.newPage();
for (const file of targets) {
  const name = file.split('/').pop().replace(/\.webp$/, '');
  const side = floatSide[name] ?? null;
  const dataUrl = `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
  const out = await page.evaluate(async ({ src, side, padOnly }) => {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = src; });
    const { naturalWidth: w, naturalHeight: h } = img;
    const padX = side ? Math.round(w * 0.045) : 0;
    const padBottom = side ? Math.round(w * 0.025) : 0;
    const canvas = document.createElement('canvas');
    canvas.width = w + padX; canvas.height = h + padBottom;
    const ctx = canvas.getContext('2d');
    const dx = side === 'right' ? padX : 0;
    if (padOnly) {
      ctx.drawImage(img, dx, 0);
    } else {
      const r = Math.round(w * 0.018);
      ctx.beginPath();
      ctx.roundRect(dx + 1, 1, w - 2, h - 2, r);
      ctx.clip();
      ctx.drawImage(img, dx, 0);
      ctx.beginPath();
      ctx.roundRect(dx + 1, 1, w - 2, h - 2, r);
      ctx.strokeStyle = 'rgba(128,128,128,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    return canvas.toDataURL('image/webp', 0.88).split(',')[1];
  }, { src: dataUrl, side, padOnly });
  writeFileSync(file, Buffer.from(out, 'base64'));
  console.log('framed', file.replace(root + '/', ''));
}
await browser.close();
