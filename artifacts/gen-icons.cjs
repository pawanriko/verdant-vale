const { chromium } = require('E:/dev/browser-qa/node_modules/playwright');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svgMarkup = fs.readFileSync(path.join(root, 'public/logo.svg'), 'utf8');

async function shoot(browser, size, outPath, scale = 1) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const inner = scale === 1
    ? `<div style="width:100vw;height:100vh">${svgMarkup}</div>`
    : `<div style="width:100vw;height:100vh;display:flex;align-items:center;justify-content:center"><div style="width:${scale * 100}%;height:${scale * 100}%">${svgMarkup}</div></div>`;
  await page.setContent(`<body style="margin:0;background:transparent"><style>svg{width:100%;height:100%;display:block}</style>${inner}</body>`);
  await page.waitForTimeout(350);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const jobs = [];
  for (const size of [1024, 512, 192, 180, 152, 144, 128, 96, 72, 48]) {
    jobs.push(shoot(browser, size, path.join(root, `public/icons/icon-${size}.png`)));
  }
  const densities = [
    ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192],
  ];
  for (const [density, size] of densities) {
    const dir = path.join(root, `android/app/src/main/res/mipmap-${density}`);
    jobs.push(shoot(browser, size, path.join(dir, 'ic_launcher.png')));
    jobs.push(shoot(browser, size, path.join(dir, 'ic_launcher_round.png')));
  }
  // Adaptive foregrounds (72% safe zone) into the template's mipmap slots,
  // which mipmap-anydpi-v26/ic_launcher.xml references as @mipmap/ic_launcher_foreground.
  for (const [density, size] of [['mdpi', 108], ['hdpi', 162], ['xhdpi', 216], ['xxhdpi', 288], ['xxxhdpi', 432]]) {
    jobs.push(shoot(browser, size, path.join(root, `android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`), 0.72));
  }
  await Promise.all(jobs);
  await browser.close();
  console.log('icons written');
})().catch(e => { console.error(e); process.exit(1); });
