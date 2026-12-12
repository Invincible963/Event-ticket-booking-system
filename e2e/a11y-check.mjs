// Automated accessibility scan (axe-core, WCAG 2.1 A/AA rules) of every page and dialog.
// Same prerequisites and env vars as ui-smoke.mjs. Automated scans catch only part of WCAG:
// keyboard and screen-reader behaviour still need a manual pass.
import puppeteer from 'puppeteer-core';
import { createRequire } from 'node:module';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BASE = process.env.WEB_URL ?? 'http://localhost:5173';
const executablePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((p) => existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge found. Set CHROME_PATH.');

const browser = await puppeteer.launch({ executablePath, headless: true, userDataDir: mkdtempSync(join(tmpdir(), 'etb-a11y-')), args: ['--no-sandbox', '--headless=new'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let total = 0;

async function scan(name) {
  await page.evaluate(axeSource);
  const result = await page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }));
  console.log(`${result.violations.length ? 'FAIL' : 'PASS'}  ${name}  (${result.passes.length} rules passed)`);
  for (const v of result.violations) {
    total += v.nodes.length;
    console.log(`      [${v.impact}] ${v.id}: ${v.help}`);
    for (const n of v.nodes.slice(0, 3)) console.log(`         ${n.target.join(' ')}  ${n.failureSummary?.split('\n')[1] ?? ''}`);
  }
}
const clickText = async (selector, text) => {
  const h = await page.evaluateHandle((s, t) => [...document.querySelectorAll(s)].find((e) => (e.getAttribute('aria-label') || e.textContent).toLowerCase().includes(t.toLowerCase())), selector, text);
  await h.asElement().click();
};
const login = async (email, password) => {
  await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
  await page.type('input[type=email]', email);
  await page.type('input[type=password]', password);
  await clickText('button', 'Sign in');
  await page.waitForSelector('article');
};

await page.goto(BASE + '/login', { waitUntil: 'networkidle0' });
await scan('Login page');
await page.goto(BASE + '/register', { waitUntil: 'networkidle0' });
await scan('Register page');

await login('admin@example.com', 'Admin123!');
await sleep(500);
await scan('Dashboard (events list + filters)');
await clickText('button', 'Book Midnight Jazz');
await page.waitForSelector('[role=dialog]');
await sleep(200);
await scan('Book dialog');
await page.keyboard.press('Escape');
await clickText('nav a', 'My bookings');
await page.waitForSelector('h1');
await sleep(500);
await scan('My bookings');
await clickText('nav a', 'Admin');
await page.waitForSelector('table');
await scan('Admin table');
await clickText('button', 'Add event');
await page.waitForSelector('[role=dialog]');
await scan('Admin event form dialog');

console.log(`\n${total === 0 ? 'No automated WCAG 2.1 A/AA violations found.' : total + ' violating element(s) found.'}`);
await browser.close();
process.exit(total ? 1 : 0);
