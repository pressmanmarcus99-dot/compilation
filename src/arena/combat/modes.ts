import type { CombatWorld } from './world';
import type { Fighter } from './fighter';
import { ARMOR_SLOTS, ArmorSlot, getArmor, totalPoise } from '../armor/armor';
import { WEAPON_ORDER } from '../weapons/definitions';
import { makeRng } from '../core/math';

/** Rules for the special modes: battle royale (storm + chests), giant hunt, lucky pillars (items). Pure sim, host-authoritative. */
export type ModeKind = 'br' | 'giant' | 'lucky';
export interface Chest { id: number; x: number; z: number; open: boolean; special: boolean }
export interface Storm { cx: number; cz: number; r: number; ox: number; oz: number; or: number; nx: number; nz: number; nr: number; t: number; phase: number }
export interface Drop { id: number; x: number; z: number; kind: 'w' | 'a'; item: string }
export interface ModeState { kind: ModeKind; chests: Chest[]; drops: Drop[]; nextDrop: number; seenDead: Set<number>; storm: Storm | null; giant: number; itemT: number; rng: () => number }
export const STORM_HOLD = 40, STORM_SHRINK = 20, STORM_MIN = 3, ITEM_EVERY = 5;

// ------------------------------------------------------------------ items (lucky pillars)
export interface ItemDef { id: string; name: string; desc: string; move: boolean }
export const ITEMS: ItemDef[] = [
  { id: 'blink', name: 'Blink Pearl', desc: 'Teleport up to 14 m ahead.', move: true },
  { id: 'rocket', name: 'Rocket Boots', desc: 'Blast up and forward.', move: true },
  { id: 'leap', name: 'Leap Charm', desc: 'One huge forward leap.', move: true },
  { id: 'grapple', name: 'Grapple Line', desc: 'Zip forward fast.', move: true },
  { id: 'spring', name: 'Spring Boots', desc: 'Jump much higher for 20 s.', move: true },
  { id: 'feather', name: 'Feather Fall', desc: 'Float gently for 8 s.', move: true },
  { id: 'skybridge', name: 'Sky Bridge', desc: 'Lay a 24 m bridge ahead.', move: true },
  { id: 'windrun', name: 'Wind Run', desc: 'Move 60% faster for 8 s.', move: true },
  { id: 'updraft', name: 'Updraft', desc: 'Launch straight up.', move: true },
  { id: 'swap', name: 'Shadow Swap', desc: 'Swap places with the nearest foe.', move: true },
  { id: 'recall', name: 'Recall Stone', desc: 'Teleport back to your pillar.', move: true },
  { id: 'surge', name: 'Surge Dash', desc: 'Burst forward at speed.', move: true },
  { id: 'galeburst', name: 'Gale Burst', desc: 'Blast nearby foes away.', move: false },
  { id: 'thunderclap', name: 'Thunderclap', desc: 'Shock and drain nearby foes.', move: false },
  { id: 'heal', name: 'Healing Draught', desc: 'Restore 35 health.', move: false },
  { id: 'anchor', name: 'Anchor Stance', desc: 'Cannot be knocked back for 10 s.', move: false },
  { id: 'ward', name: 'Ward Charm', desc: 'Absorb 40 damage for 10 s.', move: false },
];
export const TITAN: ItemDef = { id: 'titan', name: "Titan's Might", desc: 'Triple damage, massive knockback, unshakable. 25 s.', move: false };
export const getItem = (id: string): ItemDef => id === 'titan' ? TITAN : ITEMS.find(i => i.id === id) ?? ITEMS[0];
export const MOVE_ITEM_COUNT = ITEMS.filter(i => i.move).length;

const GRID = 4, LEVEL = 3;
const emit = (w: CombatWorld, f: Fighter, id: string) => w.emit({ type: 'item', pos: { x: f.pos.x, y: f.pos.y + 1, z: f.pos.z }, attacker: f.id, weaponId: id });

export function grantItem(w: CombatWorld, f: Fighter, id: string) { if (f.items.length >= 3) f.items.shift(); f.items.push(id); w.emit({ type: 'loot', pos: { ...f.pos }, attacker: f.id, weaponId: 'item:' + id }); }

export function useItem(w: CombatWorld, f: Fighter) {
  const m = w.mx; if (!m || m.kind !== 'lucky' || !f.items.length || f.action === 'stagger') return;
  const id = f.items.shift()!, fw = f.forward;
  emit(w, f, id);
  const launch = (vx: number, vy: number, vz: number) => { f.vel.x = vx; f.vel.z = vz; f.vel.y = vy; f.onGround = false; f.groundedT = 1; f.pos.y += 0.05; };
  const foes = () => w.enemiesOf(f);
  switch (id) {
    case 'blink': {
      let best = -1;
      for (let d = 14; d >= 2; d -= 1) { const x = f.pos.x + fw.x * d, z = f.pos.z + fw.z * d, g = w.groundAt(x, z, f.pos.y + 0.5); if (g > -1e8 && g <= f.pos.y + 3 && w.arena.colliders.every(c => Math.hypot(x - c.x, z - c.z) > c.r + 0.5 || c.h <= g)) { best = d; break; } }
      const d = best > 0 ? best : 6, x = f.pos.x + fw.x * d, z = f.pos.z + fw.z * d, g = w.groundAt(x, z, f.pos.y + 0.5);
      f.pos.x = x; f.pos.z = z; f.pos.y = g > -1e8 ? g : f.pos.y; f.vel.x = f.vel.z = 0; break;
    }
    case 'rocket': launch(fw.x * 7, 14, fw.z * 7); break;
    case 'leap': launch(fw.x * 17, 9, fw.z * 17); break;
    case 'grapple': launch(fw.x * 24, 5, fw.z * 24); break;
    case 'surge': launch(fw.x * 20, 0, fw.z * 20); f.vel.y = 0; break;
    case 'updraft': launch(0, 18, 0); break;
    case 'spring': f.springT = 20; break;
    case 'feather': f.floatT = 8; break;
    case 'windrun': f.st.hasteT = 8; f.st.haste = 0.6; break;
    case 'skybridge': {
      const dir = (Math.round(f.yaw / (Math.PI / 2)) + 4) % 4 as 0 | 1 | 2 | 3, ux = dir === 1 ? 1 : dir === 3 ? -1 : 0, uz = dir === 0 ? 1 : dir === 2 ? -1 : 0;
      const level = Math.max(0, Math.round(f.pos.y / LEVEL) * LEVEL), ix = Math.round(f.pos.x / GRID), iz = Math.round(f.pos.z / GRID);
      for (let i = 0; i <= 6; i++) w.addPiece('floor', (ix + ux * i) * GRID, (iz + uz * i) * GRID, level, dir, 18, f.id, f.team);
      break;
    }
    case 'swap': {
      const t = foes().sort((a, b) => Math.hypot(a.pos.x - f.pos.x, a.pos.z - f.pos.z) - Math.hypot(b.pos.x - f.pos.x, b.pos.z - f.pos.z))[0];
      if (t) { const p = { x: f.pos.x, y: f.pos.y, z: f.pos.z }; f.pos.x = t.pos.x; f.pos.y = t.pos.y; f.pos.z = t.pos.z; t.pos.x = p.x; t.pos.y = p.y; t.pos.z = p.z; }
      break;
    }
    case 'recall': f.pos.x = f.homeX; f.pos.z = f.homeZ; f.pos.y = Math.max(f.pos.y, 0.2); f.vel.x = f.vel.z = 0; f.vel.y = 0; break;
    case 'galeburst': for (const t of foes()) { const dx = t.pos.x - f.pos.x, dz = t.pos.z - f.pos.z, d = Math.hypot(dx, dz); if (d < 7 && d > 0.01) { const k = 17 / t.scale * (t.anchorT > 0 ? 0 : 1); t.vel.x = dx / d * k; t.vel.z = dz / d * k; t.vel.y = 4; t.onGround = false; } } break;
    case 'thunderclap': for (const t of foes()) if (Math.hypot(t.pos.x - f.pos.x, t.pos.z - f.pos.z) < 6) { t.st.shockT = 2.5; t.spendStamina(35, 1.5); t.lastHitBy = f.id; } break;
    case 'heal': f.health = Math.min(f.maxHealth, f.health + 35); break;
    case 'anchor': f.anchorT = 10; break;
    case 'ward': f.st.wardHp = 40; f.st.wardT = 10; break;
    case 'titan': f.powerT = 25; f.power = 3; f.knockPow = 2.5; f.anchorT = 25; f.st.hasteT = 25; f.st.haste = 0.4; break;
  }
}

// ------------------------------------------------------------------ chests + dropped loot
export const OPEN_TIME = 0.7, PICKUP_TIME = 0.35, REACH = 2.8;
/** Start opening the nearest chest / picking up the nearest drop. Takes a moment, so nothing happens "instantly" and you must stand next to it. */
export function interactChest(w: CombatWorld, f: Fighter): boolean {
  const m = w.mx; if (!m || f.chan || Math.abs(f.pos.y) > 6) return false;
  let best: { id: number; drop: boolean } | null = null, bd = REACH;
  for (const c of m.chests) { if (c.open) continue; const d = Math.hypot(c.x - f.pos.x, c.z - f.pos.z); if (d < bd) { bd = d; best = { id: c.id, drop: false }; } }
  for (const d0 of m.drops) { const d = Math.hypot(d0.x - f.pos.x, d0.z - f.pos.z); if (d < bd) { bd = d; best = { id: d0.id, drop: true }; } }
  if (!best) return false;
  f.chan = { id: best.id, drop: best.drop, t: best.drop ? PICKUP_TIME : OPEN_TIME }; return true;
}
function finishChan(w: CombatWorld, f: Fighter, m: ModeState) {
  const ch = f.chan!; f.chan = null;
  if (!ch.drop) {
    const c = m.chests.find(k => k.id === ch.id); if (!c || c.open) return; c.open = true;
    if (c.special) grantItem(w, f, 'titan'); else lootChest(w, f, m);
    w.emit({ type: 'loot', pos: { x: c.x, y: 0.6, z: c.z }, attacker: f.id, weaponId: c.special ? 'titanchest' : 'chest' }); return;
  }
  const i = m.drops.findIndex(d => d.id === ch.id); if (i < 0) return; const d = m.drops.splice(i, 1)[0];
  if (d.kind === 'w') {
    const lo = f.loadout, slots = ['main', 'secondary', 'tertiary'] as const, free = slots.find(s => lo[s] === 'fists'), slot = free ?? f.slot;
    if (!free && lo[slot] !== 'fists') dropAt(m, f.pos.x, f.pos.z, 'w', lo[slot]);
    lo[slot] = d.item; if (free && f.weapon.id === 'fists') f.slot = free;
  } else equipArmor(f, d.item, m, true);
  w.emit({ type: 'loot', pos: { x: d.x, y: 0.6, z: d.z }, attacker: f.id, weaponId: 'pickup' });
}
function dropAt(m: ModeState, x: number, z: number, kind: 'w' | 'a', item: string) { const a = m.rng() * 6.283, r = 0.6 + m.rng() * 0.8; m.drops.push({ id: m.nextDrop++, x: x + Math.sin(a) * r, z: z + Math.cos(a) * r, kind, item }); }
function equipArmor(f: Fighter, id: string, m: ModeState, swapOld: boolean) {
  const d = getArmor(id), cur = f.armor[d.slot];
  if (swapOld && !cur.broken && !cur.def.id.endsWith('_none')) dropAt(m, f.pos.x, f.pos.z, 'a', cur.def.id);
  f.armor[d.slot] = { def: d, dur: d.durability, broken: false }; f.loadout.armor[d.slot] = id; f.maxPoise = 40 + totalPoise(f.armor);
}
/** Everything a eliminated fighter was carrying falls to the ground (battle royale). */
function dropLoot(m: ModeState, f: Fighter) {
  for (const s of ['main', 'secondary', 'tertiary'] as const) if (f.loadout[s] !== 'fists') dropAt(m, f.pos.x, f.pos.z, 'w', f.loadout[s]);
  for (const sl of ARMOR_SLOTS) { const a = f.armor[sl]; if (!a.broken && !a.def.id.endsWith('_none')) dropAt(m, f.pos.x, f.pos.z, 'a', a.def.id); }
}
export const armorRank = (id: string) => (id.endsWith('_none') ? 0 : TIER_RANK[getArmor(id).tier] ?? 0);
/** Would picking this drop up improve the fighter? (bots use it) */
export const dropUseful = (f: Fighter, d: Drop) => d.kind === 'w' ? (['main', 'secondary', 'tertiary'] as const).some(s => f.loadout[s] === 'fists') : armorRank(d.item) > (f.armor[getArmor(d.item).slot].broken ? 0 : armorRank(f.armor[getArmor(d.item).slot].def.id));
const TIER_RANK: Record<string, number> = { none: 0, light: 1, medium: 2, heavy: 3 };
function lootChest(w: CombatWorld, f: Fighter, m: ModeState) {
  const r = m.rng;
  if (r() < 0.75 || m.kind !== 'br') {                                                  // weapon
    const id = WEAPON_ORDER[Math.floor(r() * WEAPON_ORDER.length)], lo = f.loadout, slots = ['main', 'secondary', 'tertiary'] as const;
    const free = slots.find(s => lo[s] === 'fists'); const slot = free ?? f.slot; lo[slot] = id; if (free && f.weapon.id === 'fists') f.slot = free;
  }
  if (r() < 0.6) {                                                                     // armor piece
    const slot = ARMOR_SLOTS[Math.floor(r() * 4)] as ArmorSlot, t = r(), tier = t < 0.45 ? 'light' : t < 0.82 ? 'medium' : 'heavy', id = `${slot}_${tier}`;
    const cur = f.armor[slot], curRank = cur.broken || cur.def.id.endsWith('_none') ? 0 : TIER_RANK[cur.def.tier];
    if (TIER_RANK[tier] > curRank) equipArmor(f, id, m, true);
  }
  if (r() < 0.3) f.health = Math.min(f.maxHealth, f.health + 25);
}

// ------------------------------------------------------------------ setup
const clearSpot = (w: CombatWorld, x: number, z: number, m = 1.8) => Math.hypot(x, z) < w.arena.radius - 3 && w.groundAt(x, z, 0) > -1e8 && w.arena.colliders.every(c => Math.hypot(x - c.x, z - c.z) > c.r + m);
export function setupBR(w: CombatWorld, seed: number) {
  const rng = makeRng(seed ^ 0x5bd1), R = w.arena.radius, chests: Chest[] = [], want = Math.max(8, Math.round(R * 0.45));
  for (let tries = 0; tries < 2000 && chests.length < want; tries++) {
    const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * (R - 5), x = Math.sin(a) * d, z = Math.cos(a) * d;
    if (clearSpot(w, x, z) && chests.every(c => Math.hypot(c.x - x, c.z - z) > 7)) chests.push({ id: chests.length, x, z, open: false, special: false });
  }
  const st: Storm = { cx: 0, cz: 0, r: R, ox: 0, oz: 0, or: R, nx: 0, nz: 0, nr: R, t: 0, phase: 0 };
  w.mx = { kind: 'br', chests, drops: [], nextDrop: 1, seenDead: new Set(), storm: st, giant: -1, itemT: 0, rng }; pickNext(w.mx, st);
}
function pickNext(m: ModeState, st: Storm) {
  const nr = Math.max(STORM_MIN, st.nr * 0.62), a = m.rng() * Math.PI * 2, d = m.rng() * Math.max(0, st.nr - nr) * 0.9;
  st.ox = st.nx; st.oz = st.nz; st.or = st.nr; st.nx = st.ox + Math.sin(a) * d; st.nz = st.oz + Math.cos(a) * d; st.nr = nr;
}
export const stormDps = (phase: number) => Math.min(12, 1.5 + 1.5 * phase);
export function setupGiant(w: CombatWorld, giantId: number) {
  const g = w.fighters.find(f => f.id === giantId)!, civ = w.fighters.filter(f => f !== g).length;
  g.scale = 2.6; g.power = 3.5; g.knockPow = 2; g.speedMult = 0.55; g.maxHealth = g.health = 600 + 160 * civ; g.maxStamina = g.stamina = 200; g.maxPoise = g.poise = g.maxPoise * 4 + 60;
  w.mx = { kind: 'giant', chests: [], drops: [], nextDrop: 1, seenDead: new Set(), storm: null, giant: giantId, itemT: 0, rng: makeRng(7) };
}
export function setupLucky(w: CombatWorld, seed: number) {
  w.dmgMult = 0.6; w.knockMult = 1.9;
  const special: Chest = { id: 0, x: 0, z: 0, open: false, special: true };
  w.mx = { kind: 'lucky', chests: [special], drops: [], nextDrop: 1, seenDead: new Set(), storm: null, giant: -1, itemT: ITEM_EVERY, rng: makeRng(seed ^ 0x7777) };
  for (const f of w.fighters) { f.homeX = f.pos.x; f.homeZ = f.pos.z; }
}

// ------------------------------------------------------------------ per-tick
export function updateMode(w: CombatWorld, dt: number) {
  const m = w.mx!;
  for (const f of w.fighters) {
    if (f.dead) continue;
    if (f.springT > 0) f.springT -= dt; if (f.anchorT > 0) f.anchorT -= dt;
    if (f.floatT > 0) { f.floatT -= dt; if (!f.onGround && f.vel.y < -2.2) f.vel.y = -2.2; }
    if (f.powerT > 0) { f.powerT -= dt; if (f.powerT <= 0) { f.power = 1; f.knockPow = 1; } }
  }
  for (const f of w.fighters) {
    if (f.chan) {
      const ch = f.chan, tgt = ch.drop ? m.drops.find(d => d.id === ch.id) : m.chests.find(c => c.id === ch.id && !c.open);
      if (f.dead || !tgt || Math.hypot(tgt.x - f.pos.x, tgt.z - f.pos.z) > REACH + 0.6 || f.action === 'stagger') f.chan = null;
      else { ch.t -= dt; if (ch.t <= 0) finishChan(w, f, m); }
    }
    if (f.dead && !m.seenDead.has(f.id)) { m.seenDead.add(f.id); f.chan = null; if (m.kind === 'br') dropLoot(m, f); }
  }
  if (m.kind === 'br' && m.storm) {
    const s = m.storm; s.t += dt;
    if (s.t >= STORM_HOLD) { const k = Math.min(1, (s.t - STORM_HOLD) / STORM_SHRINK); s.r = s.or + (s.nr - s.or) * k; s.cx = s.ox + (s.nx - s.ox) * k; s.cz = s.oz + (s.nz - s.oz) * k; }
    if (s.t >= STORM_HOLD + STORM_SHRINK) { s.t = 0; s.phase++; s.r = s.nr; s.cx = s.nx; s.cz = s.nz; pickNext(m, s); }
    const dps = stormDps(s.phase);
    for (const f of w.fighters) if (!f.dead && Math.hypot(f.pos.x - s.cx, f.pos.z - s.cz) > s.r) { f.health -= dps * dt; if (f.health <= 0) w.kill(f, -1); }
  }
  if (m.kind === 'lucky') {
    m.itemT -= dt;
    if (m.itemT <= 0) { m.itemT = ITEM_EVERY; for (const f of w.fighters) if (!f.dead) grantItem(w, f, ITEMS[Math.floor(m.rng() * ITEMS.length)].id); }
  }
}
export const stormEta = (m: ModeState) => m.storm ? (m.storm.t < STORM_HOLD ? STORM_HOLD - m.storm.t : STORM_HOLD + STORM_SHRINK - m.storm.t) : 0;
