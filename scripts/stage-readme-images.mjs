#!/usr/bin/env node
/**
 * Stage README images in one visual system (v2): every image —
 * hero and the four day-arc sections — shares the same warm
 * stage, card geometry, shadow, and day arc. Uniform 1600×1060
 * canvas so the page rhythm never jumps; the amber dot travels
 * with the section's hour and always sits inside the canvas.
 *
 * Run after build-readme-screenshots.mjs (raw section shots) and
 * build-hero.mjs (raw hero). Replaces assets in place; re-shoot
 * before running again.
 *
 * Usage: node scripts/stage-readme-images.mjs
 */
/* global document, Image -- used inside page.evaluate (browser context) */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// arcT: dot position along the day arc (07:00 low-left → 21:00
// low-right; hero sits at the arc's apex, midday). crop: focal
// region of the raw shot, fractions [x0, y0, x1, y1]; the card
// cover-fills from it, so keep cut edges on natural boundaries.
const sections = [
  { name: 'hero', arcT: 0.5, crop: [0.008, 0.03, 0.992, 0.97] },
  { name: 'palette', arcT: 0.2, crop: [0.17, 0.1, 0.83, 0.68] },
  { name: 'library', arcT: 0.38, crop: [0.225, 0.0, 1.0, 0.69], anchor: 'top-left' },
  { name: 'focus', arcT: 0.64, crop: [0.07, 0.16, 0.93, 0.84] },
  { name: 'calendar', arcT: 0.8, crop: [0.225, 0.02, 1.0, 0.71], anchor: 'top-left' },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { name, arcT, crop, anchor } of sections) {
  const file = join(root, 'docs/assets', `${name}.webp`);
  const dataUrl = `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
  const out = await page.evaluate(
    async ({ src, arcT, crop, anchor }) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = src;
      });
      const W = 1600;
      const H = 1060;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const c = canvas.getContext('2d');

      // Warm stage, identical for hero and sections.
      const bg = c.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#f6f2ea');
      bg.addColorStop(1, '#e9e0cd');
      c.fillStyle = bg;
      c.fillRect(0, 0, W, H);

      // Day arc, inset so the dot is never clipped.
      const cx = W / 2;
      const cy = 238;
      const rx = 620;
      const ry = 162;
      c.beginPath();
      c.ellipse(cx, cy, rx, ry, 0, Math.PI, 2 * Math.PI);
      c.strokeStyle = 'rgba(23,27,40,0.18)';
      c.lineWidth = 3;
      c.stroke();
      const a = Math.PI + arcT * Math.PI;
      const dx = cx + rx * Math.cos(a);
      const dy = cy + ry * Math.sin(a);

      // Card: one geometry for every image.
      const cardX = 104;
      const cardY = 176;
      const cardW = W - cardX * 2;
      const cardH = 800;
      const [x0, y0, x1, y1] = crop;
      let sw = img.naturalWidth * (x1 - x0);
      let sh = img.naturalHeight * (y1 - y0);
      // Cover-fill: trim the longer axis around the focal center.
      const target = cardW / cardH;
      if (sw / sh > target) sw = sh * target;
      else sh = sw / target;
      const sx = img.naturalWidth * x0 + (anchor === 'top-left' ? 0 : (img.naturalWidth * (x1 - x0) - sw) / 2);
      const sy = img.naturalHeight * y0 + (anchor?.startsWith('top') ? 0 : (img.naturalHeight * (y1 - y0) - sh) / 2);

      c.save();
      c.shadowColor = 'rgba(58,48,28,0.26)';
      c.shadowBlur = 52;
      c.shadowOffsetY = 24;
      c.beginPath();
      c.roundRect(cardX, cardY, cardW, cardH, 28);
      c.fillStyle = '#fff';
      c.fill();
      c.restore();
      c.save();
      c.beginPath();
      c.roundRect(cardX, cardY, cardW, cardH, 28);
      c.clip();
      c.drawImage(img, sx, sy, sw, sh, cardX, cardY, cardW, cardH);
      c.restore();
      c.beginPath();
      c.roundRect(cardX + 1, cardY + 1, cardW - 2, cardH - 2, 27);
      c.strokeStyle = 'rgba(128,118,96,0.32)';
      c.lineWidth = 2;
      c.stroke();

      // Amber hour dot, ringed in stage color.
      c.beginPath();
      c.arc(dx, dy, 15, 0, 2 * Math.PI);
      c.fillStyle = '#e8a33d';
      c.fill();
      c.lineWidth = 6;
      c.strokeStyle = '#f6f2ea';
      c.stroke();

      return canvas.toDataURL('image/webp', 0.88).split(',')[1];
    },
    { src: dataUrl, arcT, crop, anchor },
  );
  writeFileSync(file, Buffer.from(out, 'base64'));
  console.log('staged', `docs/assets/${name}.webp`);
}
await browser.close();
