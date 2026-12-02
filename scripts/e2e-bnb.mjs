// Earth B&B across two real browsers: the host lists a home, the guest books it from the phone, the host is paid, the guest sleeps there.  npm run e2e:bnb
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8104';
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: join(outDir, `bnb-${Date.now()}.json`) }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const mk = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__f1 && window.__f1.watch.active && window.__f1.world.phone);
  await page.waitForTimeout(600);
  return page;
};
const W = (p) => p.evaluate(() => window.__f1.watch.debug());
const app = async (p, tab) => { await p.evaluate(() => window.__f1.watch.ui.phone.open('bnb')); await p.waitForTimeout(500); if (tab) { await p.click(`[data-bnb-tab=${tab}]`); await p.waitForTimeout(200); } };
try {
  const host = await mk('host');
  await host.evaluate(() => {
    const w = window.__f1.watch.wallet;
    w.data.money = 20000;
    w.buyProperty('studio'); // your residence
    const pid = w.buyProperty('studio');
    w.goTo(pid);
    for (const [kind, x, y] of [['bed', 3, 3], ['toilet', 6, 3]]) { w.data.stash[kind] = 1; w.place(kind, x, y, 0); }
    w.data.props.find((p) => p.pid === pid).name = 'Test Cabin';
    w.save();
    w.goTo(w.data.residence);
  });
  await host.waitForTimeout(800);
  const hd = await W(host); const hd0money = hd.money;
  check('host owns two homes with two different addresses', hd.homeAddrs && Object.values(hd.homeAddrs).length === 2 && new Set(Object.values(hd.homeAddrs)).size === 2);
  await app(host, 'host');
  check('the host tab lists both properties', (await host.$$('.p-bnb .p-card')).length === 2);
  check('the residence cannot be listed', (await host.$$('[data-list]')).length === 1);
  await host.fill('[data-rate-for]', '90');
  await host.click('[data-list]');
  await host.waitForTimeout(800);
  check('listing shows as listed', (await host.$$('[data-unlist]')).length === 1);

  const guest = await mk('guest');
  await guest.evaluate(() => { window.__f1.watch.wallet.data.money = 500; window.__f1.watch.wallet.save(); });
  await app(guest, 'stay');
  const rent = await guest.$('[data-rent]');
  check('the guest sees the host\'s listing', !!rent);
  const startMoney = (await W(guest)).money;
  await rent.click();
  await guest.waitForTimeout(2500);
  const gd = await W(guest);
  check('the guest paid for the night', gd.money === startMoney - 90, `$${gd.money}`);
  check('the guest is in the rented home', gd.state === 'home' && !!gd.visiting, `${gd.state} ${gd.visiting}`);
  check('the guest went to bed', gd.pose === 'lie', gd.pose);
  const hd2 = await W(host);
  check('the host was paid', hd2.money === hd0money + 90, `$${hd2.money}`);
  await guest.screenshot({ path: join(outDir, 'bnb-guest.png') });
  // sleep in your own place from the host tab
  await app(host, 'host');
  await host.locator('[data-sleep]').last().click();
  await host.waitForTimeout(800);
  const hd3 = await W(host);
  check('sleeping in your own home from the app puts you to bed', hd3.state === 'home' && hd3.pose === 'lie', `${hd3.state} ${hd3.pose}`);
} catch (e) { check('script ran', false, e.stack); }
await browser.close(); server.kill();
for (const p of problems.slice(0, 8)) console.log('  ' + p);
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
