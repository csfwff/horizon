// Visual tour of the rebuilt city: title, driving, planner, teleport spots and race page.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';

const outDir = 'shots/tour';
fs.mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: [
    '--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-webgl',
    '--ignore-gpu-blocklist', '--window-size=1440,900',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on('pageerror', (err) => logs.push(`[pageerror] ${err.stack ?? err.message}`));
page.on('console', (msg) => { if (msg.type() === 'error') logs.push(`[console] ${msg.text()}`); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { await page.screenshot({ path: `${outDir}/${name}.png` }); console.log('shot', name); };
const state = () => page.evaluate(() => {
  const d = window.__horizonDebug;
  return d ? {
    mode: d.getMode?.(),
    car: [d.playerCar.position.x, d.playerCar.position.y, d.playerCar.position.z].map((v) => +v.toFixed(1)),
    cam: [d.camera.position.x, d.camera.position.y, d.camera.position.z].map((v) => +v.toFixed(1)),
  } : null;
});

await page.goto('http://127.0.0.1:5173/', { waitUntil: 'domcontentloaded' });
await sleep(8000);
await shot('00-title');
await page.click('#btn-start-game');
await sleep(9000);
await shot('01-driving-bridge');
console.log('state', await state());

// planner / journey
await page.keyboard.press('v');
await sleep(1200);
await shot('02-planner-journey');

const stops = [
  ['03-oldtown', '106,-54,3.14159'],
  ['04-lake', '-128,576,1.5708'],
  ['05-stadium', '-20,583,0'],
  ['06-expressway', '433.76,-545.75,0.8'],
  ['07-west-tunnel', '-205,-87,0'],
  ['08-mountain-lake', '-173,-925,3.14159'],
  ['09-palace', '700,720,0'],
  ['10-market', '760,256,1.5708'],
  ['11-wanda', '199,76,3.14159'],
  ['12-oldstation', '-140,-130,1.5708'],
];
for (const [name, tp] of stops) {
  if (await page.evaluate(() => window.__horizonDebug.getMode() === 'menu')) {
    await page.keyboard.press('Escape');
    await sleep(700);
    await page.keyboard.press('v');
    await sleep(700);
  }
  await page.evaluate((value) => {
    const btn = document.querySelector(`[data-tp="${value}"]`);
    if (btn) btn.click();
  }, tp);
  await sleep(6500);
  await shot(name);
  const s = await state();
  console.log(name, JSON.stringify(s));
  // reopen planner for the next teleport
  await page.keyboard.press('v');
  await sleep(900);
  await page.evaluate(() => {
    const tab = document.querySelector('[data-tab="journey"]');
    if (tab) tab.click();
    const section = Array.from(document.querySelectorAll('details')).find((d) => d.innerText.includes('山河驿站'));
    if (section) section.open = true;
  });
  await sleep(300);
  if (await page.evaluate(() => window.__horizonDebug.getMode() !== 'menu')) {
    await page.keyboard.press('v');
    await sleep(900);
    await page.evaluate(() => {
      const section = Array.from(document.querySelectorAll('details')).find((d) => d.innerText.includes('山河驿站'));
      if (section) section.open = true;
    });
  }
}

// race menu
await page.keyboard.press('Escape');
await sleep(500);
await page.keyboard.press('v');
await sleep(1000);
await page.evaluate(() => document.querySelector('[data-tab="events"]')?.click());
await sleep(600);
await shot('13-events');
await page.evaluate(() => document.querySelector('[data-race="shanhe_circuit"]')?.click());
await sleep(7000);
await shot('14-race-start');
console.log('final', await state());

console.log('errors', logs.slice(0, 30));
await browser.close();
