// Render an Instagram feed post from HTML and check the profile-grid safe area.
// Usage: node tools/render.js <post.html> <out-dir> <name>
// Writes:
//   <name>.jpg        1080x1350 feed image (JPEG q92, small enough for upload_artwork)
//   <name>.png        same image, lossless
//   <name>-grid.png   the centre 3:4 crop the profile grid shows (x 34..1046)
// Safe area (owner rule 2026-12-10): every element that carries information
// (text, logo, faces, buttons, screenshots) stays inside x 74..1006.
// Mark decorative elements with data-decor to exclude them from the check
// (backgrounds, gradients, pitch lines, the lower part of an illustration).
// Exit code 2 = safe-area violation, fix the layout before uploading.
// Hermes keeps the downloaded browsers in /opt/data/.cache/ms-playwright; the container env points elsewhere.
const fsx = require('fs');
if (fsx.existsSync('/opt/data/.cache/ms-playwright')) process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/data/.cache/ms-playwright';
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const [input, outDir, name] = process.argv.slice(2);
if (!input || !outDir || !name) {
  console.error('usage: node tools/render.js <post.html> <out-dir> <name>');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
const SAFE = { left: 74, right: 1006 };

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 }, deviceScaleFactor: 1 });
  await page.goto('file://' + path.resolve(input), { waitUntil: 'networkidle', timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);

  const problems = await page.evaluate((safe) => {
    const out = [];
    const informative = (el) => {
      if (el.closest('[data-decor]')) return false;
      const tag = el.tagName.toLowerCase();
      if (['img', 'svg', 'video', 'canvas', 'button'].includes(tag)) return true;
      return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    };
    for (const el of document.body.querySelectorAll('*')) {
      if (!informative(el)) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (r.left < safe.left - 0.5 || r.right > safe.right + 0.5 || r.top < 0 || r.bottom > 1350) {
        out.push({ el: el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).split(' ')[0] : ''),
          text: (el.textContent || el.getAttribute('alt') || '').trim().slice(0, 40),
          left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) });
      }
    }
    return out;
  }, SAFE);

  const base = path.join(outDir, name);
  await page.screenshot({ path: base + '.png' });
  await page.screenshot({ path: base + '.jpg', type: 'jpeg', quality: 92 });
  await page.screenshot({ path: base + '-grid.png', clip: { x: 34, y: 0, width: 1012, height: 1350 } });
  await browser.close();

  const size = fs.statSync(base + '.jpg').size;
  const report = { ok: problems.length === 0, feed: base + '.jpg', png: base + '.png', grid: base + '-grid.png',
    jpgBytes: size, uploadable: size <= 5242880, safeArea: SAFE, problems };
  console.log(JSON.stringify(report, null, 1));
  process.exit(problems.length ? 2 : 0);
})().catch((e) => { console.error(e.message); process.exit(1); });
