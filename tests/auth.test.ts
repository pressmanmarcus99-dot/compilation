import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Social, type Hasher } from '../src/server/social';
import { Wallet } from '../src/watch/save';
import { oldWallet } from './helpers';

const hasher: Hasher = { hash: (p) => `h:${p.split('').reverse().join('')}`, verify: (p, s) => s === `h:${p.split('').reverse().join('')}` };
const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
function setup(file?: { text: string | null }) {
  const out: Array<{ id: number; m: Record<string, unknown> }> = [];
  const storage = file ? { load: () => file.text, save: (t: string) => void (file.text = t) } : undefined;
  const s = new Social((id, m) => out.push({ id, m }), storage, undefined, undefined, hasher);
  const last = (id: number, type: string) => out.filter((o) => o.id === id && o.m.type === type).at(-1)?.m as Record<string, unknown> | undefined;
  return { s, out, last };
}

test('creating an account validates the name and password, and names are unique', () => {
  const { s, last } = setup();
  s.connect(1, 'x');
  s.hello(1, 'Driver', 'cid-111111');
  s.signup(1, 'ab', 'secret1', '');
  assert.match(String(last(1, 'auth')!.error), /3 to 16/);
  s.signup(1, 'Alice!', 'secret1', '');
  assert.equal(last(1, 'auth')!.ok, false);
  s.signup(1, 'alice', '123', '');
  assert.match(String(last(1, 'auth')!.error), /6 characters/);
  s.signup(1, 'Alice', 'secret1', '{"money":5}');
  assert.equal(last(1, 'auth')!.ok, true);
  assert.equal(last(1, 'auth')!.user, 'alice');
  s.connect(2, 'y');
  s.hello(2, 'Driver', 'cid-222222');
  s.signup(2, 'ALICE', 'whatever', '');
  assert.match(String(last(2, 'auth')!.error), /taken/);
});

test('signing in on another device brings the saved game, phone number and name', () => {
  const { s, last } = setup();
  s.connect(1, 'x');
  const a = s.hello(1, 'Driver', 'cid-111111');
  s.signup(1, 'alice', 'secret1', '{"money":5}');
  s.saveData(1, '{"money":999}');
  s.connect(2, 'y');
  const guest = s.hello(2, 'Driver', 'cid-222222');
  assert.notEqual(guest.phone, a.phone);
  s.login(2, 'alice', 'wrong!');
  assert.equal(last(2, 'auth')!.ok, false);
  s.login(2, 'Alice', 'secret1');
  const ok = last(2, 'auth')!;
  assert.equal(ok.ok, true);
  assert.equal(ok.save, '{"money":999}');
  assert.equal(ok.cid, 'cid-111111');
  assert.equal(s.hello(2, 'Driver', ok.cid).phone, a.phone, 'same number on every device');
  assert.equal(s.hello(2, 'Driver', ok.cid).name, 'alice', 'signed-in people use their user name');
});

test('guests cannot save to the server, bad saves are refused, and repeated wrong passwords lock the connection out', () => {
  const { s, last } = setup();
  s.connect(1, 'x');
  s.hello(1, 'Driver', 'cid-111111');
  s.saveData(1, '{"money":1}'); // guest: ignored
  s.signup(1, 'bob', 'secret1', '');
  s.saveData(1, 'not json');
  s.saveData(1, 'x'.repeat(300000));
  s.connect(2, 'y');
  s.hello(2, 'Driver', 'cid-222222');
  s.login(2, 'bob', 'secret1');
  assert.equal(last(2, 'auth')!.save, '', 'nothing was stored');
  s.connect(3, 'z');
  s.hello(3, 'Driver', 'cid-333333');
  for (let i = 0; i < 9; i++) s.login(3, 'bob', `nope${i}`);
  assert.match(String(last(3, 'auth')!.error), /Too many/);
  s.login(3, 'bob', 'secret1');
  assert.equal(last(3, 'auth')!.ok, false, 'still locked out');
});

test('accounts survive a server restart; the password is stored hashed, never as text', () => {
  const file: { text: string | null } = { text: null };
  const a = setup(file);
  a.s.connect(1, 'x');
  a.s.hello(1, 'Driver', 'cid-111111');
  a.s.signup(1, 'carol', 'hunter22', '{"money":42}');
  a.s.save();
  assert.ok(file.text && !file.text.includes('hunter22'), 'no plain password on disk');
  const b = setup(file);
  b.s.connect(5, 'x');
  b.s.hello(5, 'Driver', 'cid-555555');
  b.s.login(5, 'carol', 'hunter22');
  assert.equal(b.last(5, 'auth')!.ok, true);
  assert.equal(b.last(5, 'auth')!.save, '{"money":42}');
});

test('without a password hasher (the offline world) accounts are unavailable', () => {
  const out: Array<Record<string, unknown>> = [];
  const s = new Social((_i, m) => out.push(m));
  s.connect(1, 'x');
  s.hello(1, 'Driver', 'cid-111111');
  s.signup(1, 'dave', 'secret1', '');
  assert.match(String(out.at(-1)!.error), /online server/);
});

test('a wallet exports and imports, and bad saves are rejected without changing anything', () => {
  const a = oldWallet(mem());
  a.add(4321);
  const text = a.exportJson();
  const b = new Wallet(mem());
  assert.equal(b.importJson(text), true);
  assert.equal(b.money, a.money);
  assert.equal(b.data.props.length, 1);
  const before = b.exportJson();
  assert.equal(b.importJson('{"props":"nope"}'), false);
  assert.equal(b.importJson('garbage'), false);
  assert.equal(b.exportJson(), before);
  let saved = 0;
  b.onSaved = () => saved++;
  b.add(1);
  assert.equal(saved, 1, 'every save notifies the cloud pusher');
});

test('a game saved by the previous version loads in this one with homes, money and items kept', () => {
  const prev = oldWallet(mem());
  prev.add(7777);
  const o = JSON.parse(prev.exportJson());
  for (const k of ['hunger', 'energy', 'weapon', 'emotes', 'wheel']) delete o[k];
  delete o.stats.arenaFights;
  delete o.stats.arenaWins;
  delete o.stats.arenaEarned;
  const store = mem();
  store.setItem('f1game.watch.save.v2', JSON.stringify(o));
  const w = new Wallet(store);
  assert.equal(w.money, prev.money);
  assert.equal(w.data.props.length, 1, 'the home is kept');
  assert.equal(w.data.residence, 1);
  assert.equal(w.data.weapon, 'longsword');
  assert.deepEqual(w.data.emotes, ['wave', 'cheer']);
  assert.ok(w.data.hunger > 0 && w.data.stats.arenaWins === 0);
  assert.equal(w.importJson(JSON.stringify(o)), true, 'the same file also loads through the save-file import');
});
