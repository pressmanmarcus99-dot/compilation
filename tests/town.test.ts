import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILDINGS, Crowd, LOTS, SHOPS, TOWN_BOUNDS, TOWN_SPAWN, nearestPoi, townBlocked, townPois } from '../src/watch/town';
import { FOODS } from '../src/watch/catalog';
import { NEEDS_START, describeNeeds, drain, eatFood, handling, sleep } from '../src/watch/needs';

test('the spawn point and every door are walkable, and buildings and houses are solid', () => {
  assert.equal(townBlocked(TOWN_SPAWN.x, TOWN_SPAWN.y), false);
  for (const q of BUILDINGS) {
    assert.equal(townBlocked(q.door.x, q.door.y), false, `${q.id} door is reachable`);
    assert.equal(townBlocked((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2), true, `${q.id} is solid`);
  }
  for (const l of LOTS) {
    assert.equal(townBlocked(l.door.x, l.door.y), false, 'house door is reachable');
    assert.equal(townBlocked((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2), true);
  }
  assert.equal(townBlocked(TOWN_BOUNDS.x1 + 1, 0), true);
});

test('buildings and lots do not overlap', () => {
  const all = [...BUILDINGS.map((q) => ({ id: q.id, ...q })), ...LOTS.map((l) => ({ id: `lot${l.index}`, x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1 }))];
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i];
      const b = all[j];
      assert.ok(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0, `${a.id} overlaps ${b.id}`);
    }
});

test('doors are found by walking up to them; house doors only exist for lots you use', () => {
  const pois = townPois([0, 2]);
  assert.equal(pois.filter((p) => p.kind === 'house').length, 2);
  const stadium = BUILDINGS.find((q) => q.id === 'stadium')!;
  assert.equal(nearestPoi(pois, stadium.door.x, stadium.door.y)?.id, 'stadium');
  assert.equal(nearestPoi(pois, 0, -12), null, 'the middle of the street is not at a door');
  assert.equal(nearestPoi(townPois([]), LOTS[0].door.x, LOTS[0].door.y), null);
});

test('every shop sells foods that exist', () => {
  for (const s of SHOPS) {
    assert.ok(BUILDINGS.some((q) => q.id === s.id && q.kind === 'shop'));
    for (const f of s.foods) assert.ok(FOODS.some((x) => x.id === f), `${s.id}: ${f}`);
  }
});

test('residents wander without walking into buildings or leaving town', () => {
  const c = new Crowd(14, 3);
  const start = c.people.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('|');
  for (let i = 0; i < 4000; i++) {
    c.step(0.1);
    for (const p of c.people) assert.equal(townBlocked(p.x, p.y, 0), false, 'never inside something');
  }
  assert.notEqual(c.people.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('|'), start);
  assert.ok(c.people.every((p) => p.id < 0), 'resident ids are negative so they never clash with real people');
});

test('needs: you drain while awake, sleep restores energy, food restores fullness', () => {
  let n = { ...NEEDS_START };
  n = drain(n, 600);
  assert.ok(n.hunger < NEEDS_START.hunger && n.energy < NEEDS_START.energy);
  const tired = { hunger: 80, energy: 10 };
  const rested = sleep(tired, 60, 1);
  assert.ok(rested.energy >= 99);
  assert.ok(rested.hunger < 80, 'sleeping makes you a little hungry');
  assert.equal(eatFood({ hunger: 90, energy: 50 }, 40).hunger, 100, 'capped at 100');
});

test('handling: fed and rested is sharper, hungry or tired is worse, and it is always bounded', () => {
  assert.equal(handling({ hunger: 100, energy: 100 }), 1.03);
  assert.equal(handling({ hunger: 60, energy: 60 }), 1);
  assert.ok(handling({ hunger: 10, energy: 90 }) < 1);
  assert.ok(handling({ hunger: 0, energy: 0 }) >= 0.84 && handling({ hunger: 0, energy: 0 }) < 0.86);
  assert.ok(handling({ hunger: 20, energy: 20 }) < handling({ hunger: 40, energy: 40 }), 'worse needs, worse handling');
  assert.match(describeNeeds({ hunger: 10, energy: 20 }), /starving and exhausted/);
});
