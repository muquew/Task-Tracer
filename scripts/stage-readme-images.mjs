#!/usr/bin/env node
/**
 * Stage README day-arc section screenshots in the hero's visual
 * system: warm backdrop, a day-arc whose amber dot travels with
 * the section's hour, and the screenshot as a floating card with
 * a focal crop. GitHub markdown cannot style images, so the
 * stage lives in the asset.
 *
 * Run after build-readme-screenshots.mjs (which writes the raw
 * full-frame shots); this replaces them in place. Do not run
 * twice on the same assets — re-shoot first.
 *
 * Usage: node scripts/stage-readme-images.mjs
 */
/* global document, Image -- used inside page.evaluate (browser context) */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Focal crops as fractions of the raw shot; arcT = dot position
// along the day arc (07:00 low-left → 21:00 low-right).
const sections = [
  { name: 'palette', arcT: 0.12, crop: [0.155, 0.05, 0.865, 0.62] },
  { name: 'library', arcT: 0.32, crop: [0.225, 0.0, 0.998, 0.955] },
  { name: 'focus', arcT: 0.62, crop: [0.06, 0.14, 0.955, 0.82] },
  { name: 'calendar', arcT: 0.9, crop: [0.21, 0.155, 0.998, 0.96] },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const { name, arcT, crop } of sections) {
  const file = join(root, 'docs/assets', `${name}.webp`);
  const dataUrl = `data:image/webp;base64,${readFileSync(file).toString('base64')}`;
  const out = await page.evaluate(
    async ({ src, arcT, crop }) => {
      const img = new Image();
      await new Promise((res, rej) => {
        img.onload = res;
        img.onerror = rej;
        img.src = src;
      });
      const W = 1600;
      const [cx0, cy0, cx1, cy1] = crop;
      const aspect = (img.naturalHeight * (cy1 - cy0)) / (img.naturalWidth * (cx1 - cx0));
      const H = Math.round(150 + (W - 208) * aspect + 84);
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const c = canvas.getContext('2d');

      // Warm backdrop, same family as the hero stage.
      const bg = c.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#f5f1e9');
      bg.addColorStop(1, '#e8dfcc');
      c.fillStyle = bg;
      c.fillRect(0, 0, W, H);

      // Day arc across the top; amber dot at this section's hour.
      const cx = W / 2;
      const cy = 215;
      const rx = W * 0.46;
      const ry = 175;
      c.beginPath();
      c.ellipse(cx, cy, rx, ry, 0, Math.PI, 2 * Math.PI);
      c.strokeStyle = 'rgba(23,27,40,0.16)';
      c.lineWidth = 3;
      c.stroke();
      const a = Math.PI + arcT * Math.PI;
      const dx = cx + rx * Math.cos(a);
      const dy = cy + ry * Math.sin(a);

      // Floating card with the focal crop.
      const [x0, y0, x1, y1] = crop;
      const sw = img.naturalWidth * (x1 - x0);
      const sh = img.naturalHeight * (y1 - y0);
      const cardX = 104;
      const cardY = 150;
      const cardW = W - cardX * 2;
      const cardH = Math.min(H - cardY - 84, (cardW * sh) / sw);
      const drawW = cardW;
      const drawH = (cardW * sh) / sw;
      const offY = cardY + (cardH - drawH) / 2;
      c.save();
      c.shadowColor = 'rgba(58,48,28,0.28)';
      c.shadowBlur = 56;
      c.shadowOffsetY = 26;
      c.beginPath();
      c.roundRect(cardX, offY, drawW, drawH, 30);
      c.fillStyle = '#fff';
      c.fill();
      c.restore();
      c.save();
      c.beginPath();
      c.roundRect(cardX, offY, drawW, drawH, 30);
      c.clip();
      c.drawImage(
        img,
        img.naturalWidth * x0,
        img.naturalHeight * y0,
        sw,
        sh,
        cardX,
        offY,
        drawW,
        drawH,
      );
      c.restore();
      c.beginPath();
      c.roundRect(cardX + 1, offY + 1, drawW - 2, drawH - 2, 29);
      c.strokeStyle = 'rgba(128,118,96,0.35)';
      c.lineWidth = 2;
      c.stroke();
      // Amber hour dot rides above the card edge.
      c.beginPath();
      c.arc(dx, dy, 14, 0, 2 * Math.PI);
      c.fillStyle = '#e8a33d';
      c.fill();
      c.lineWidth = 5;
      c.strokeStyle = '#f5f1e9';
      c.stroke();

      return canvas.toDataURL('image/webp', 0.88).split(',')[1];
    },
    { src: dataUrl, arcT, crop },
  );
  writeFileSync(file, Buffer.from(out, 'base64'));
  console.log('staged', `docs/assets/${name}.webp`);
}
await browser.close();
