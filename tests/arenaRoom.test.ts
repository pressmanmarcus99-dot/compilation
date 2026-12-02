import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ArenaHub, ArenaRoom, FULL_LOBBY_SECONDS, LOBBY_SECONDS, MAX_FIGHTERS, PICKABLE, PVP_BONUS, TIERS, tierById, type Outcome } from '../src/arena/room';

const run = (r: ArenaRoom, secs: number, dt = 1 / 30, each?: (t: number) => void): Outcome[] | null => {
  let res: Outcome[] | null = null;
  for (let t = 0; t < secs; t += dt) {
    each?.(t);
    res = r.step(dt) ?? res;
    if (res) break;
  }
  return res;
};

test('every tier is valid and weapons are pickable', () => {
  assert.equal(TIERS.length, 4);
  assert.ok(TIERS.every((t) => t.prize > t.entry));
  assert.ok(TIERS[0].entry === 0, 'the first tier is free');
  assert.ok(PICKABLE.length >= 20 && PICKABLE.includes('longsword') && !PICKABLE.includes('kiteshield'));
  assert.equal(tierById('nope'), undefined);
});

test('a lobby waits, then fills with bots and starts; one person always gets an opponent', () => {
  const r = new ArenaRoom('a1', TIERS[0], 5);
  assert.ok(r.join(7, 'Ann', 'longsword'));
  run(r, LOBBY_SECONDS - 1);
  assert.equal(r.phase, 'lobby');
  run(r, 2);
  assert.equal(r.phase, 'fight');
  assert.equal(r.entrants.length, 2);
  assert.equal(r.entrants.filter((e) => e.pid === 0).length, 1);
});

test('a full lobby starts early, and nobody can join a fight in progress', () => {
  const r = new ArenaRoom('a1', TIERS[1], 6);
  for (let i = 1; i <= MAX_FIGHTERS; i++) assert.ok(r.join(i, `P${i}`, 'axe'));
  assert.equal(r.join(99, 'Late', 'axe'), false, 'room full');
  run(r, FULL_LOBBY_SECONDS + 0.5);
  assert.equal(r.phase, 'fight');
  assert.equal(r.entrants.length, MAX_FIGHTERS, 'no bots needed');
  assert.equal(r.canJoin(), false);
});

test('a fight ends with a winner and finite state; idle people lose to the bot, and a lost fight pays nothing', () => {
  const r = new ArenaRoom('a1', TIERS[2], 9);
  r.join(1, 'Idle', 'longsword');
  const out = run(r, 200, 1 / 30, () => {
    for (const e of r.entrants) for (const v of [e.fighter.pos.x, e.fighter.pos.y, e.fighter.pos.z, e.fighter.health]) assert.ok(Number.isFinite(v));
  });
  assert.ok(out, 'the fight ended');
  assert.equal(out![0].pid, 1);
  assert.equal(out![0].won, false);
  assert.equal(out![0].prize, 0);
});

test('a scripted fighter can beat a rookie bot and is paid the prize', () => {
  let won = 0;
  for (let seed = 1; seed <= 6 && !won; seed++) {
    const r = new ArenaRoom('a1', TIERS[0], seed);
    r.join(1, 'Hero', 'greatsword');
    const out = run(r, 400, 1 / 30, () => {
      if (r.phase !== 'fight') return;
      const me = r.entrants.find((e) => e.pid === 1)!.fighter;
      const foe = r.entrants.find((e) => e.pid === 0)!.fighter;
      const dx = foe.pos.x - me.pos.x;
      const dz = foe.pos.z - me.pos.z;
      const d = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      r.input(1, { mx: d > 2 ? dx / d : 0, mz: d > 2 ? dz / d : 0, yaw, light: d < 2.6, heavy: d < 2.2 && Math.floor(r.clock * 30) % 50 === 0 });
    });
    if (out?.[0].won) {
      won++;
      assert.equal(out[0].prize, TIERS[0].prize, 'the tier prize, no PvP bonus against a bot');
    }
  }
  assert.ok(won >= 1, 'a simple attacker beats the rookie bot at least once in six tries');
});

test('players fight each other (PvP): the survivor wins and gets a bonus per real opponent beaten', () => {
  const r = new ArenaRoom('a1', TIERS[1], 3);
  r.join(1, 'A', 'longsword');
  r.join(2, 'B', 'longsword');
  run(r, LOBBY_SECONDS + 0.5);
  assert.equal(r.phase, 'fight');
  assert.equal(r.entrants.length, 3, 'two people plus one bot');
  // person 2 leaves: they are out; kill the bot so person 1 is the last one standing
  r.leave(2);
  const bot = r.entrants.find((e) => e.pid === 0)!;
  r.world.kill(bot.fighter, 1);
  const out = run(r, 5)!;
  const a = out.find((o) => o.pid === 1)!;
  assert.ok(a.won);
  assert.equal(a.prize, Math.round(TIERS[1].prize * (1 + PVP_BONUS * 1)), 'one real opponent beaten');
  assert.equal(out.find((o) => o.pid === 2)!.won, false);
});

test('inputs are sanitised: junk numbers, huge moves and unknown emotes do nothing harmful', () => {
  const r = new ArenaRoom('a1', TIERS[0], 2);
  r.join(1, 'X', 'definitely-not-a-weapon');
  assert.equal(r.entrants[0].fighter.loadout.main, 'longsword', 'unknown weapons fall back');
  r.input(1, { mx: 1e9, mz: NaN, yaw: 'no', emote: 9999, sw: 99, light: 'yes' });
  const i = r.entrants[0].intent;
  assert.ok(Math.hypot(i.move.x, i.move.z) <= 1.0001);
  assert.ok(Number.isFinite(i.faceYaw));
  assert.equal(r.entrants[0].latch.emote, 0);
  assert.equal(r.entrants[0].latch.light, false, 'only true counts');
  run(r, LOBBY_SECONDS + 3);
  assert.equal(r.phase, 'fight');
});

test('hub: people joining the same tier share a lobby, snapshots go to every person, and results are reported once', () => {
  const sent: Array<{ pid: number; m: Record<string, unknown> }> = [];
  const outs: Outcome[] = [];
  const hub = new ArenaHub((pid, m) => sent.push({ pid, m }), (o) => outs.push(o));
  assert.ok(hub.join(1, 'A', 'rookie', 'axe'));
  assert.ok(hub.join(2, 'B', 'rookie', 'spear'));
  assert.ok(hub.join(3, 'C', 'champion', 'axe'));
  assert.equal(hub.roomCount, 2);
  assert.equal(hub.roomOf(1), hub.roomOf(2));
  assert.notEqual(hub.roomOf(1), hub.roomOf(3));
  assert.equal(hub.join(4, 'D', 'bogus', 'axe'), false);
  assert.deepEqual(hub.census().rookie, { waiting: 2, fighting: 0 });
  for (let t = 0; t < 12; t += 1 / 30) hub.tick(1 / 30);
  assert.deepEqual(hub.census().rookie, { waiting: 0, fighting: 2 });
  const snap = sent.filter((s) => s.pid === 2 && s.m.type === 'arena').at(-1)!.m as { fighters: Array<{ pid: number; bl: number[] }>; phase: string };
  assert.equal(snap.phase, 'fight');
  assert.equal(snap.fighters.length, 3);
  assert.ok(snap.fighters.every((f) => f.bl.length === 6 && f.bl.every(Number.isFinite)));
  hub.leave(1);
  hub.leave(2);
  hub.leave(3);
  for (let t = 0; t < 2; t += 1 / 30) hub.tick(1 / 30);
  assert.equal(hub.roomCount, 0, 'empty rooms are closed');
  assert.equal(outs.filter((o) => o.pid === 1).length <= 1, true);
});
