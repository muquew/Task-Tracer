#!/usr/bin/env node
/**
 * Generate every icon derivative from the single logo source
 * (public/fav/task-tracer.svg). Change the logo there, then:
 *
 *   npm run build:icons
 *
 * Outputs are committed (PWA manifest / favicon links need static files);
 * this script makes them reproducible. Rasterization uses the Playwright
 * Chromium already in devDependencies — no extra image dependency.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fav = join(root, 'public/fav');
const svg = readFileSync(join(fav, 'task-tracer.svg'), 'utf8');
/** Full-bleed variant (square corners) for apple-touch / maskable. */
const bleedSvg = svg.replace('rx="112"', 'rx="0"');
const uri = (s) => `data:image/svg+xml,${encodeURIComponent(s)}`;

const browser = await chromium.launch();
const page = await browser.newPage();

async function render(html, width, height, { transparent = true } = {}) {
  await page.setViewportSize({ width, height });
  await page.setContent(
    `<style>*{margin:0}body{display:grid;place-items:center;width:${width}px;height:${height}px}</style>${html}`,
  );
  return page.screenshot({ omitBackground: transparent });
}
const img = (src, size) => `<img src="${src}" width="${size}" height="${size}">`;

const jobs = [
  ['favicon-16x16.png', img(uri(svg), 16), 16],
  ['favicon-32x32.png', img(uri(svg), 32), 32],
  ['favicon-48x48.png', img(uri(svg), 48), 48],
  ['apple-touch-icon.png', img(uri(bleedSvg), 180), 180],
  ['android-chrome-192x192.png', img(uri(svg), 192), 192],
  ['android-chrome-512x512.png', img(uri(svg), 512), 512],
  // Maskable: artwork inside the 80% safe zone on a full-bleed tile.
  [
    'android-chrome-maskable-512x512.png',
    `<div style="width:512px;height:512px;background:linear-gradient(180deg,#1e4d3f,#153a2f);display:grid;place-items:center">${img(uri(bleedSvg), 410)}</div>`,
    512,
  ],
];

const pngs = {};
for (const [name, html, size] of jobs) {
  pngs[name] = await render(html, size, size);
  writeFileSync(join(fav, name), pngs[name]);
  console.log('wrote public/fav/' + name);
}

/** favicon.ico: PNG-in-ICO container (16/32/48). */
function ico(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(entries.length, 4);
  let offset = 6 + entries.length * 16;
  const dirs = entries.map(({ size, data }) => {
    const d = Buffer.alloc(16);
    d[0] = size >= 256 ? 0 : size;
    d[1] = size >= 256 ? 0 : size;
    d.writeUInt16LE(1, 4); // planes
    d.writeUInt16LE(32, 6); // bpp
    d.writeUInt32LE(data.length, 8);
    d.writeUInt32LE(offset, 12);
    offset += data.length;
    return d;
  });
  return Buffer.concat([header, ...dirs, ...entries.map((e) => e.data)]);
}
writeFileSync(
  join(fav, 'favicon.ico'),
  ico([
    { size: 16, data: pngs['favicon-16x16.png'] },
    { size: 32, data: pngs['favicon-32x32.png'] },
    { size: 48, data: pngs['favicon-48x48.png'] },
  ]),
);
console.log('wrote public/fav/favicon.ico');

/** GitHub social preview source (1280×640), upload in repo Settings. */
const social = await render(
  `<div style="width:1280px;height:640px;background:linear-gradient(178deg,#fcfaf6,#f2eee5);display:grid;place-items:center">${img(uri(svg), 400)}</div>`,
  1280,
  640,
  { transparent: false },
);
writeFileSync(join(root, 'docs/assets/social-preview.png'), social);
console.log('wrote docs/assets/social-preview.png');

await browser.close();
