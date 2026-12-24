// Local smoke test: boots the Vite page in headless Chrome and reports console errors.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/';
const out = process.argv[3] ?? 'shots/smoke.png';
const waitMs = Number(process.argv[4] ?? 6000);
fs.mkdirSync(path.dirname(out), { recursive: true });
const browser = await puppeteer.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--window-size=1440,900'],
  defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
});
const page = await browser.newPage();
const logs = [];
page.on('console', (msg) => logs.push(`[${msg.type()}] ${msg.text()}`));
page.on('pageerror', (err) => logs.push(`[pageerror] ${err.stack ?? err.message}`));
page.on('requestfailed', (req) => logs.push(`[requestfailed] ${req.url()} ${req.failure()?.errorText}`));
try {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  console.log('status', resp?.status());
  await new Promise((r) => setTimeout(r, waitMs));
  await page.screenshot({ path: out });
  console.log('title', await page.title());
  console.log('canvas', await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return c ? { w: c.width, h: c.height, clientW: c.clientWidth, clientH: c.clientHeight } : null;
  }));
  console.log('bodyText', (await page.evaluate(() => document.body.innerText)).slice(0, 400).replace(/\n/g, ' | '));
} catch (error) {
  logs.push(`[fatal] ${error.stack ?? error}`);
} finally {
  console.log(logs.slice(0, 80).join('\n'));
  await browser.close();
}
