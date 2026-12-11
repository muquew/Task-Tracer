#!/usr/bin/env node
/**
 * Generate the GitHub social preview (1280×640): logo, name, one tagline
 * on night blue. Nothing else — it is a share card, not a poster.
 * build:icons never touches it.
 *
 *   npm run build:social
 *
 * Output: docs/assets/social-preview.png (upload in repo Settings).
 */
/* global document -- used inside page.evaluate (browser context) */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logo = readFileSync(join(root, 'public/fav/task-tracer.svg'), 'utf8');
const font = readFileSync(join(root, 'public/fonts/Geist-Variable.woff2')).toString('base64');
const logoUri = `data:image/svg+xml,${encodeURIComponent(logo)}`;

const html = `<!doctype html>
<style>
  @font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format('woff2'); }
  * { margin: 0; box-sizing: border-box; }
  body {
    width: 1280px; height: 640px; overflow: hidden;
    font-family: Geist, -apple-system, 'Segoe UI', sans-serif;
    background: #171B28;
    color: #EDE6D6;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    text-align: center;
  }
  .logo { width: 120px; height: 120px; border-radius: 28px; }
  h1 { margin-top: 44px; font-size: 84px; line-height: 1; letter-spacing: -.035em; font-weight: 720; }
  .tagline { margin-top: 26px; font-size: 32px; letter-spacing: -.012em; color: rgba(237,230,214,.72); }
</style>
<img class="logo" src="${logoUri}" alt="">
<h1>Task Tracer</h1>
<p class="tagline">Plan today. Nothing leaves your device.</p>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const png = await page.screenshot({ type: 'png' });
await browser.close();

writeFileSync(join(root, 'docs/assets/social-preview.png'), png);
console.log('wrote docs/assets/social-preview.png (1280×640)');
