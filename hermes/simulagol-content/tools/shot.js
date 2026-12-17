// Capture a SimulaGol screen (lab, public site or any URL) as a PNG.
// Usage: node tools/shot.js <url> <out.png> [--desktop] [--wait=ms] [--full] [--selector=css] [--keep-tips]
//   default: phone 390x844 at 3x (1170x2532 px), the LAB ribbon hidden, assistant tips closed.
//   --selector=css captures only that element (e.g. a card), still at 3x.
// Hermes keeps the downloaded browsers in /opt/data/.cache/ms-playwright; the container env points elsewhere.
const fsx = require('fs');
if (fsx.existsSync('/opt/data/.cache/ms-playwright')) process.env.PLAYWRIGHT_BROWSERS_PATH = '/opt/data/.cache/ms-playwright';
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}`));
const [url, out] = args.filter((a) => !a.startsWith('--'));
if (!url || !out) {
  console.error('usage: node tools/shot.js <url> <out.png> [--desktop] [--wait=ms] [--full] [--selector=css]');
  process.exit(1);
}
const desktop = !!flag('desktop');
const wait = Number((flag('wait') || '--wait=4000').split('=')[1]);
const selector = flag('selector') ? flag('selector').slice('--selector='.length) : null;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage(desktop
    ? { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }
    : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.goto(url, { waitUntil: 'networkidle', timeout: 120000 }).catch(() => {});
  // The lab badge never appears in published images.
  await page.addStyleTag({ content: '.lab-ribbon{display:none!important}' }).catch(() => {});
  await page.waitForTimeout(wait);
  // Assistant tips ("Entendi") cover the screen in fresh mock sessions: close them unless --keep-tips.
  if (!flag('keep-tips')) {
    for (let i = 0; i < 4; i++) {
      const tip = page.getByRole('button', { name: /^entendi$/i }).first();
      if (!(await tip.isVisible().catch(() => false))) break;
      await tip.click().catch(() => {});
      await page.waitForTimeout(700);
    }
  }
  if (selector) {
    await page.locator(selector).first().screenshot({ path: out });
  } else {
    await page.screenshot({ path: out, fullPage: !!flag('full') });
  }
  await browser.close();
  console.log(JSON.stringify({ ok: true, out, url, mode: desktop ? 'desktop' : 'phone' }));
})().catch((e) => { console.error(e.message); process.exit(1); });
