// Browser test of the open-world start: town, realty, first home, shops, stadium lobby, needs.  npm run e2e:town
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
let server = null;
let url = process.env.E2E_URL;
if (!url) {
  const port = process.env.E2E_PORT ?? '8101';
  server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port }, stdio: 'ignore' });
  url = `http://localhost:${port}/`;
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(url)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
}
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
const problems = [];
page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push('console.error: ' + m.text()); });
const W = () => page.evaluate(() => window.__f1.watch.debug());
const sleep = (ms) => page.waitForTimeout(ms);
const shot = (n) => page.screenshot({ path: join(outDir, `town-${n}.png`) });
const goto = (id) => page.evaluate((i) => window.__f1.watch.devGoto(i), id);
const press = async (k) => { await page.keyboard.press(k); await sleep(150); };

try {
  await page.goto(url + '?localworld');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.__f1 && window.__f1.watch.active);
  await sleep(600);
  let d = await W();
  check('the game starts in the open-world town, not a menu', d.state === 'town');
  check('nobody starts with a home', d.hasHome === false && d.props === 0);
  check('residents walk around the town', d.npcs >= 8);
  check('starting money is small', d.money === 300, `$${d.money}`);
  await shot('start');

  // walking
  const x0 = d.walker.x, y0 = d.walker.y;
  await page.keyboard.down('KeyW'); await sleep(1500); await page.keyboard.up('KeyW');
  d = await W();
  check('W walks in town', Math.hypot(d.walker.x - x0, d.walker.y - y0) > 1.5);
  check('the old lobby is not shown', !(await page.isVisible('#lobby-watch')));

  // realty: buying the first home
  await goto('realty'); await sleep(200);
  d = await W();
  check('the realty door shows an enter prompt', /Realty/.test(d.prompt), d.prompt);
  await press('KeyE');
  d = await W();
  check('E opens the realty panel', d.panel === 'realty');
  check('the studio is not affordable at the start', await page.evaluate(() => document.querySelector('#w-panel button[data-panel="buy:studio"]').disabled));
  await page.keyboard.press('Escape'); await sleep(100);
  await shot('realty');

  // shop: work a shift to earn money
  await goto('burger'); await sleep(200);
  await press('KeyE');
  d = await W();
  check('E opens the Burger Shack panel', d.panel === 'shop:burger');
  await page.click('#w-panel button[data-panel="buy:burger"]');
  d = await W();
  check('buying food fills you up', d.hunger > 75, `fullness ${d.hunger.toFixed(0)}`);
  await page.click('#w-panel button[data-panel="work"]');
  await sleep(300);
  check('work starts a shift', await page.evaluate(() => window.__f1.watch.vendor !== null));
  await page.evaluate(() => { window.__f1.watch.vendor.earned = 1500; window.__f1.watch.vendor.time = 0; });
  await page.evaluate(() => window.__f1.watch.ui.onVendorClose());
  await sleep(200);
  d = await W();
  check('finishing a shift pays money', d.money > 1500, `$${d.money}`);

  // realty again: buy the studio
  await goto('realty'); await sleep(150); await press('KeyE');
  await page.click('#w-panel button[data-panel="buy:studio"]');
  await sleep(500);
  d = await W();
  check('buying a studio gives you a home', d.hasHome && d.props === 1);
  check('the new property is registered with its own address', Object.keys(d.homeAddrs).length === 1, JSON.stringify(d.homeAddrs));
  await page.keyboard.press('Escape'); await sleep(100);
  await goto('lot0'); await sleep(200);
  d = await W();
  check('your house has a door in town', /house/.test(d.prompt), d.prompt);
  await shot('house');
  await press('KeyE'); await sleep(300);
  d = await W();
  check('E goes into your house', d.state === 'home');
  check('the house place uses the property address', d.place.startsWith('home:'), d.place);
  await press('Escape'); await sleep(300);
  d = await W();
  check('Esc leaves the house back to town', d.state === 'town');

  // stadium lobby
  await goto('stadium'); await sleep(200); await press('KeyE'); await sleep(300);
  d = await W();
  check('the stadium shows a lobby (watch live or race)', d.state === 'menu' && (await page.isVisible('#w-go-live')) && (await page.isVisible('#w-go-race')));
  check('the lobby has no home option', !(await page.isVisible('#w-go-home')));
  await shot('stadium');
  await page.click('#w-go-live'); await sleep(500);
  d = await W();
  check('Watch live goes to the stands', d.state === 'live');
  await press('Escape'); await sleep(200); await press('Escape'); await sleep(300);
  d = await W();
  check('Esc twice goes back to town', d.state === 'town');

  // race from the lobby, and back
  await goto('stadium'); await press('KeyE'); await sleep(200);
  await page.click('#w-go-race'); await sleep(500);
  check('Race opens the race setup screen', await page.isVisible('#lobby-watch'));
  await page.click('#lobby-watch'); await sleep(400);
  d = await W();
  check('Leave returns to town', d.state === 'town');

  // needs
  const before = d.hunger;
  await page.evaluate(() => { for (let i = 0; i < 600; i++) window.__f1.watch.wallet.tickNeeds(1); });
  d = await W();
  check('hunger and energy drain over time', d.hunger < before && d.energy < 85);
  check('no page errors', problems.length === 0, problems.slice(0, 3).join(' | '));
} catch (e) {
  check('script completed', false, String(e).slice(0, 300));
}
await browser.close();
server?.kill();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
