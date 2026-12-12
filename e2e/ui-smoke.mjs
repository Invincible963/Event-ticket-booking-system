// End-to-end UI smoke test (real browser, real API) that also produces the README screenshots.
//
//   1. start the API   (backend:  python manage.py seed && python manage.py runserver 4000)
//   2. start the web   (frontend: npm run dev)
//   3. cd e2e && npm install && npm run ui
//
// Env: WEB_URL (default http://localhost:5173), CHROME_PATH (Chrome/Edge executable),
//      SCREENSHOT_DIR (default ../docs/screenshots). Needs the seeded admin@example.com account.
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.SCREENSHOT_DIR ?? join(here, '..', 'docs', 'screenshots');
mkdirSync(OUT, { recursive: true });
const BASE = process.env.WEB_URL ?? 'http://localhost:5173';

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge found. Set CHROME_PATH.');
const log = (...a) => console.log(...a);
const failures = [];
const check = (name, ok, extra = '') => {
  log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${extra}`);
  if (!ok) failures.push(name);
};

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  userDataDir: mkdtempSync(join(tmpdir(), 'etb-e2e-')),
  args: ['--no-sandbox', '--headless=new', '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const consoleErrors = [];
// The browser logs every 4xx fetch as a console error; we provoke some on purpose (409 duplicate code / too many tickets).
page.on('console', (m) => m.type() === 'error' && !/status of 409/.test(m.text()) && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(String(e)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name, opts = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });

async function clickText(selector, text) {
  const handle = await page.evaluateHandle(
    (sel, t) => [...document.querySelectorAll(sel)].find((el) => (el.getAttribute('aria-label') || el.textContent || '').trim().toLowerCase().includes(t.toLowerCase())),
    selector,
    text,
  );
  const el = handle.asElement();
  if (!el) throw new Error(`No ${selector} containing "${text}"`);
  await el.click();
}

async function setValue(selector, value) {
  await page.$eval(
    selector,
    (el, v) => {
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    },
    value,
  );
}
const byLabel = async (label) => {
  const id = await page.evaluate((l) => [...document.querySelectorAll('label')].find((x) => x.textContent.trim().toLowerCase().startsWith(l.toLowerCase()))?.htmlFor, label);
  if (!id) throw new Error('no label ' + label);
  return `[id="${id}"]`;
};

const email = `demo${Date.now()}@example.com`;

// 1. Anonymous visitors are redirected to login
await page.goto(BASE + '/', { waitUntil: 'networkidle0' });
check('anonymous / redirects to /login', page.url().endsWith('/login'));
await shot('01-login');

// 2. Register
await page.goto(BASE + '/register', { waitUntil: 'networkidle0' });
await shot('02-register');
await page.type(await byLabel('Name'), 'Riya Sharma');
await page.type(await byLabel('Email'), email);
await page.type(await byLabel('Password'), 'Passw0rd!x');
await clickText('button', 'Create account');
await page.waitForSelector('article', { timeout: 10000 });
check('register lands on dashboard with events', (await page.$$('article')).length >= 5);
await sleep(400);
await shot('03-dashboard', { fullPage: true });

// 3. Search / filter
await page.type(await byLabel('Search events'), 'jazz');
await sleep(900);
const afterSearch = await page.$$eval('article h3', (els) => els.map((e) => e.textContent));
check('search "jazz" narrows the list', afterSearch.length === 1 && /Jazz/.test(afterSearch[0]), JSON.stringify(afterSearch));
await shot('04-search');
await clickText('button', 'Clear filters');
await sleep(900);
await setValue(await byLabel('Category'), 'sports');
await sleep(900);
const sports = await page.$$eval('article h3', (els) => els.map((e) => e.textContent));
const sportsChips = await page.$$eval('article', (as) => as.map((a) => /sports/i.test(a.textContent)));
check('category filter works (only sports, includes the derby)', sports.some((t) => /Derby/.test(t)) && sportsChips.every(Boolean), JSON.stringify(sports));
await clickText('button', 'Clear filters');
await sleep(900);

// 4. Sold-out event has a disabled Book button
const soldOutDisabled = await page.evaluate(() => {
  const card = [...document.querySelectorAll('article')].find((a) => a.textContent.includes('Indie Sunset'));
  return { disabled: card?.querySelector('button')?.disabled, text: card?.textContent.includes('Sold out') };
});
check('sold-out event: Book disabled and labelled', soldOutDisabled.disabled === true && soldOutDisabled.text === true);

// 5. Book 2 tickets for Midnight Jazz Revival
await clickText('button', 'Book Midnight Jazz');
await page.waitForSelector('[role=dialog]');
await setValue(await byLabel('Number of tickets'), '0');
await clickText('[role=dialog] button', 'Confirm booking');
await sleep(200);
const zeroErr = await page.$eval('[role=dialog] [role=alert]', (e) => e.textContent).catch(() => '');
check('0 tickets is rejected client-side', /at least 1/i.test(zeroErr), zeroErr);
await setValue(await byLabel('Number of tickets'), '99999');
await clickText('[role=dialog] button', 'Confirm booking');
await sleep(200);
const bigErr = await page.$eval('[role=dialog] [role=alert]', (e) => e.textContent).catch(() => '');
check('too many tickets rejected', /left/i.test(bigErr), bigErr);
await setValue(await byLabel('Number of tickets'), '2');
await sleep(100);
await shot('05-book-dialog');
await clickText('[role=dialog] button', 'Confirm booking');
await page.waitForFunction(() => !document.querySelector('[role=dialog]'), { timeout: 8000 });
await sleep(300);
const seatsText = await page.evaluate(() => [...document.querySelectorAll('article')].find((a) => a.textContent.includes('Midnight Jazz'))?.textContent);
check('seats dropped 120 -> 118 after booking', /118 seats left/.test(seatsText ?? ''), (seatsText ?? '').slice(-40));

// 6. My bookings
await clickText('nav a', 'My bookings');
await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'My bookings' && document.querySelector('article dl'), { timeout: 8000 });
// Newest booking is listed first, so the first card is the one we just made.
const bookingText = await page.evaluate(() => document.querySelector('article').textContent);
check('booking listed: 2 tickets, $90.00, confirmed', /\$90\.00/.test(bookingText) && /Confirmed/.test(bookingText));
await shot('06-my-bookings');

// 7. Cancel it
await clickText('button', 'Cancel booking for');
await page.waitForSelector('[role=dialog]');
await shot('07-cancel-confirm');
await clickText('[role=dialog] button', 'Yes, cancel booking');
await page.waitForFunction(() => document.querySelector('main').textContent.includes('Cancelled'), { timeout: 8000 });
const cancelButtons = await page.$$eval('button', (bs) => bs.filter((b) => /cancel booking for/i.test(b.getAttribute('aria-label') || '')).length);
check('booking shows Cancelled and Cancel button is gone', cancelButtons === 0);
await clickText('nav a', 'Events');
await page.waitForSelector('article');
await sleep(300);
const seatsBack = await page.evaluate(() => [...document.querySelectorAll('article')].find((a) => a.textContent.includes('Midnight Jazz'))?.textContent);
check('seats returned (120) after cancel', /120 seats left/.test(seatsBack ?? ''));

// 8. Regular user cannot reach /admin
await page.goto(BASE + '/admin', { waitUntil: 'networkidle0' });
check('non-admin /admin redirects away', !page.url().endsWith('/admin'));
const adminLink = await page.$$eval('nav a', (as) => as.some((a) => a.textContent.trim() === 'Admin'));
check('non-admin sees no Admin link', adminLink === false);

// 9. Sign out, log in as admin
await clickText('button', 'Sign out');
await page.waitForFunction(() => location.pathname === '/login');
await page.type(await byLabel('Email'), 'admin@example.com');
await page.type(await byLabel('Password'), 'Admin123!');
await clickText('button', 'Sign in');
await page.waitForSelector('article');
await clickText('nav a', 'Admin');
await page.waitForSelector('table');
await sleep(300);
check('admin sees management table', (await page.$$('tbody tr')).length >= 5);
await shot('08-admin', { fullPage: true });

// 10. Admin creates an event through the UI
await clickText('button', 'Add event');
await page.waitForSelector('[role=dialog]');
await page.type(await byLabel('Event code'), 'E2E-001');
await page.type(await byLabel('Name'), 'Sunrise Yoga Retreat');
await page.type(await byLabel('Venue'), 'Hilltop Garden');
await setValue(await byLabel('Date and time'), '2031-03-01T07:00');
await page.type(await byLabel('Ticket price'), '15');
await page.type(await byLabel('Seats available'), '20');
await shot('09-admin-form');
await clickText('[role=dialog] button', 'Save event');
await page.waitForFunction(() => !document.querySelector('[role=dialog]') && document.body.textContent.includes('Sunrise Yoga'), { timeout: 8000 });
check('admin created an event', true);

// 11. Duplicate code is rejected with a clear message
await clickText('button', 'Add event');
await page.waitForSelector('[role=dialog]');
await page.type(await byLabel('Event code'), 'e2e-001');
await page.type(await byLabel('Name'), 'Dupe');
await page.type(await byLabel('Venue'), 'X');
await setValue(await byLabel('Date and time'), '2031-03-01T07:00');
await page.type(await byLabel('Ticket price'), '15');
await page.type(await byLabel('Seats available'), '20');
await clickText('[role=dialog] button', 'Save event');
await page.waitForSelector('[role=dialog] [role=alert]');
const dupe = await page.$eval('[role=dialog] [role=alert]', (e) => e.textContent);
check('duplicate event code rejected with clear error', /already exists/i.test(dupe), dupe);
await clickText('[role=dialog] button', 'Cancel');

// 12. Add seats
await clickText('button', 'Add seats to Sunrise Yoga');
await page.waitForSelector('[role=dialog]');
await page.type(await byLabel('Seats to add'), '5');
await clickText('[role=dialog] button', 'Add seats');
await page.waitForFunction(() => !document.querySelector('[role=dialog]'));
await sleep(300);
const yogaRow = await page.evaluate(() => [...document.querySelectorAll('tbody tr')].find((r) => r.textContent.includes('Sunrise'))?.textContent);
check('add-seats 20 -> 25', /25/.test(yogaRow ?? ''), yogaRow);

// 13. Delete it
await clickText('button', 'Delete Sunrise Yoga');
await page.waitForSelector('[role=dialog]');
await clickText('[role=dialog] button', 'Yes, delete');
await page.waitForFunction(() => !document.body.textContent.includes('Sunrise Yoga Retreat'), { timeout: 8000 });
check('admin deleted the event', true);

// 14. Mobile layout
await page.setViewport({ width: 390, height: 844, isMobile: true });
await clickText('nav a', 'Events');
await page.waitForSelector('article');
await sleep(400);
await shot('10-dashboard-mobile', { fullPage: false });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
check('no horizontal overflow on mobile dashboard', !overflow);

check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));
await browser.close();
log(failures.length ? `\n${failures.length} FAILED` : '\nALL E2E CHECKS PASSED');
process.exit(failures.length ? 1 : 0);
