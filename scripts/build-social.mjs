#!/usr/bin/env node
/**
 * Generate the GitHub social preview (1280×640): an independent product
 * introduction image — logo, name, tagline, and a real UI screenshot.
 * It is not an icon derivative; build:icons never touches it.
 *
 *   npm run build:social
 *
 * Output: docs/assets/social-preview.png (upload in repo Settings).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const logo = readFileSync(join(root, 'public/fav/task-tracer.svg'), 'utf8');
const hero = readFileSync(join(root, 'docs/assets/hero.webp')).toString('base64');
const font = readFileSync(join(root, 'public/fonts/Geist-Variable.woff2')).toString('base64');
const logoUri = `data:image/svg+xml,${encodeURIComponent(logo)}`;

const html = `<!doctype html>
<style>
  @font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format('woff2'); }
  * { margin: 0; box-sizing: border-box; }
  body {
    width: 1280px; height: 640px; overflow: hidden;
    font-family: Geist, -apple-system, 'Segoe UI', sans-serif;
    background:
      radial-gradient(720px 460px at 88% -10%, rgba(232,163,61,.16), transparent 62%),
      radial-gradient(640px 520px at -8% 112%, rgba(237,230,214,.08), transparent 60%),
      #171B28;
    color: #EDE6D6;
    display: flex; align-items: center; gap: 56px; padding: 64px 72px;
  }
  .copy { width: 430px; flex: none; }
  .logo { width: 76px; height: 76px; border-radius: 19px; box-shadow: 0 18px 44px rgba(0,0,0,.38); }
  .eyebrow {
    margin-top: 34px; font-size: 15px; font-weight: 650;
    letter-spacing: .18em; color: #E8A33D;
  }
  h1 { margin-top: 14px; font-size: 68px; line-height: .98; letter-spacing: -.035em; font-weight: 720; }
  .tagline { margin-top: 22px; font-size: 27px; line-height: 1.28; color: rgba(237,230,214,.82); letter-spacing: -.012em; }
  .meta { margin-top: 34px; display: flex; align-items: center; gap: 12px; font-size: 16px; color: rgba(237,230,214,.58); }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: #E8A33D; }
  .shot {
    flex: 1; height: 408px; border-radius: 26px; overflow: hidden;
    border: 1px solid rgba(237,230,214,.16);
    box-shadow: 0 34px 90px rgba(0,0,0,.46);
    background: #10131D;
  }
  .shot img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 50%; display: block; }
</style>
<section class="copy">
  <img class="logo" src="${logoUri}" alt="">
  <div class="eyebrow">LOCAL-FIRST TASK PLANNER</div>
  <h1>Task<br>Tracer</h1>
  <p class="tagline">Plan today.<br>Nothing leaves your device.</p>
  <div class="meta"><span class="dot"></span><span>Today · Library · Focus · Offline PWA</span></div>
</section>
<section class="shot"><img src="data:image/webp;base64,${hero}" alt=""></section>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const png = await page.screenshot({ type: 'png' });
await browser.close();

writeFileSync(join(root, 'docs/assets/social-preview.png'), png);
console.log('wrote docs/assets/social-preview.png (1280×640)');
