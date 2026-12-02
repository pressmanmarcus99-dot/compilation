// Sign-up, sign-out and sign-in across two separate browsers against the real server, plus the save file.  npm run e2e:auth
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = resolve(process.env.E2E_OUT ?? join(root, 'e2e-out'));
await mkdir(outDir, { recursive: true });
const port = process.env.E2E_PORT ?? '8103';
const data = join(outDir, `auth-test-${Date.now()}.json`);
const server = spawn(process.execPath, [join(root, 'scripts/dev.mjs')], { env: { ...process.env, PORT: port, WORLD_DATA: data }, stdio: 'ignore' });
const url = `http://localhost:${port}/`;
for (let i = 0; i < 80; i++) { try { if ((await fetch(url)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 150)); }
const results = [];
const check = (n, ok, d = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const problems = [];
const mk = async (name) => {
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 576 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name} console.error: ${m.text()}`); });
  await page.goto(url);
  await page.waitForFunction(() => window.__f1 && window.__f1.watch.active);
  await page.waitForTimeout(800);
  return page;
};
const W = (p) => p.evaluate(() => window.__f1.watch.debug());
const settings = async (p) => { await p.evaluate(() => window.__f1.watch.ui.phone.open('settings')); await p.waitForTimeout(200); };
try {
  const a = await mk('A');
  // give A a game worth saving
  await a.evaluate(() => { const w = window.__f1.watch.wallet; w.data.money = 4321; w.save(); });
  await settings(a);
  await a.fill('#p-user', 'tester_one'); await a.fill('#p-pass', 'hunter22');
  await a.click('#p-signup'); await a.waitForTimeout(1200);
  check('sign-up works', (await a.textContent('#p-user-name').catch(() => '')) === 'tester_one');
  await a.evaluate(() => { const w = window.__f1.watch.wallet; w.data.money = 5555; w.save(); });
  await a.waitForTimeout(4500); // debounced save push
  const dl = a.waitForEvent('download');
  await a.click('#p-export');
  const file = await dl; const path = join(outDir, 'auth-save.json'); await file.saveAs(path);
  check('save file downloads', file.suggestedFilename().endsWith('.json'));

  // B: a brand new browser (another device) signs in
  const b = await mk('B');
  check('device B starts as a fresh guest', (await W(b)).money === 300);
  await settings(b);
  await b.fill('#p-user', 'tester_one'); await b.fill('#p-pass', 'wrong-pass');
  await b.click('#p-login'); await b.waitForTimeout(800);
  check('wrong password is refused', ((await b.textContent('#p-auth-msg')) || '').length > 0 && (await W(b)).money === 300);
  await b.fill('#p-pass', 'hunter22'); await b.click('#p-login');
  await b.waitForFunction(() => window.__f1.watch.debug().money === 5555, null, { timeout: 8000 }).catch(() => {});
  check('sign-in on another device brings the saved game', (await W(b)).money === 5555, `$${(await W(b)).money}`);

  // C: load the save file with no account
  const c = await mk('C');
  await settings(c);
  await c.setInputFiles('#p-import', path); await c.waitForTimeout(800);
  const msg = await c.textContent('#p-file-msg').catch(() => '');
  await c.waitForTimeout(1500).catch(() => {});
  check('a save file loads in a fresh browser', /loaded/i.test(msg || ''));
  const cm = await c.evaluate(() => JSON.parse(localStorage.getItem('f1game.watch.save.v2') || '{}').money);
  check('...and the money is kept', cm === 5555, String(cm));
  // duplicate name
  const d = await mk('D'); await settings(d);
  await d.fill('#p-user', 'tester_one'); await d.fill('#p-pass', 'another1'); await d.click('#p-signup'); await d.waitForTimeout(800);
  check('a taken name is refused', !(await d.$('#p-user-name')));
} catch (e) { check('script ran', false, e.stack); }
await browser.close(); server.kill();
for (const p of problems.slice(0, 8)) console.log('  ' + p);
const bad = results.filter((x) => !x).length;
console.log(`\n${results.length - bad}/${results.length} passed`);
process.exit(bad ? 1 : 0);
