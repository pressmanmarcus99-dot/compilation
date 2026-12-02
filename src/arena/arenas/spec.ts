/** Collision-relevant description of an arena. The visual builder (arenas/colosseum.ts) must match it. */
import type { Platform } from './surface';
export type { Platform } from './surface';
/** Circular obstacle. `y0` = base height (built upper-floor walls), `h` = absolute top height. */
export interface Collider { x: number; z: number; r: number; h: number; y0?: number; b?: 1 }
export interface Building { x: number; z: number; hx: number; hz: number; h: number; c?: number }
export interface ArenaSpec {
  id: string; name: string;
  radius: number;                 // circular fighting floor
  colliders: Collider[];          // static cylinders (pillars, braziers)
  spawns: { x: number; z: number; yaw: number }[];
  size: 'small' | 'medium' | 'large' | 'xlarge' | 'huge';
  /** no base ground: only platforms can be stood on (falling = death) */ void?: boolean;
  platforms?: Platform[];
  /** visual boxes (their colliders are generated); style picks the look */ buildings?: Building[]; style?: 'city' | 'castle' | 'nature' | 'pillars' | 'custom';
  /** arena only offered for this mode */ only?: 'lucky'; custom?: boolean;
  maxPlayers: number;             // 6 for small/medium, 10 for large/xlarge
  blurb: string;
  theme: { floor: number; wall: number; sky: number; accent: number; fog: number };
}

/** Colosseum: 15m floor, four brazier plinths inside the ring act as real obstacles. */
export const COLOSSEUM: ArenaSpec = (() => {
  const colliders: Collider[] = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2;
    colliders.push({ x: Math.sin(a) * 9.5, z: Math.cos(a) * 9.5, r: 0.7, h: 1.6 });
  }
  return { id: 'colosseum', name: 'The Sunken Colosseum', radius: 15, colliders, size: 'medium', maxPlayers: 8, blurb: 'Sand floor, four brazier plinths.',
    theme: { floor: 0xc9a66b, wall: 0x8a7d68, sky: 0x6aa0d0, accent: 0xff9a3a, fog: 0xbfa98a },
    spawns: [{ x: 0, z: -5, yaw: 0 }, { x: 0, z: 5, yaw: Math.PI }] };
})();

// ---------------------------------------------------------------- additional arenas (collision data; visuals in arenas/generic.ts)
const wall = (out: Collider[], x1: number, z1: number, x2: number, z2: number, h = 2.4, r = 0.6) => {
  const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / (r * 1.3)));
  for (let i = 0; i <= n; i++) out.push({ x: x1 + (x2 - x1) * i / n, z: z1 + (z2 - z1) * i / n, r, h });
};
const ring = (out: Collider[], n: number, rad: number, r: number, h: number, off = 0) => { for (let i = 0; i < n; i++) { const a = off + i * Math.PI * 2 / n; out.push({ x: Math.sin(a) * rad, z: Math.cos(a) * rad, r, h }); } };
const rngOf = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const mk = (id: string, name: string, size: ArenaSpec['size'], radius: number, colliders: Collider[], blurb: string, theme: ArenaSpec['theme']): ArenaSpec =>
  ({ id, name, size, radius, colliders, blurb, theme, maxPlayers: size === 'small' ? 6 : size === 'medium' ? 8 : size === 'huge' ? 20 : 10, spawns: [{ x: 0, z: -radius * 0.4, yaw: 0 }, { x: 0, z: radius * 0.4, yaw: Math.PI }] });

export const EMBER_PIT: ArenaSpec = (() => { const c: Collider[] = []; ring(c, 4, 5.2, 0.8, 3, Math.PI / 4); c.push({ x: 0, z: 0, r: 0.9, h: 1.0 });
  return mk('emberpit', 'Ember Pit', 'small', 10, c, 'Tight volcanic ring with four stone pillars.', { floor: 0x4a3028, wall: 0x2b1a16, sky: 0x2a1410, accent: 0xff5a1a, fog: 0x3a1c12 }); })();
export const FROST_HOLLOW: ArenaSpec = (() => { const c: Collider[] = []; ring(c, 6, 6.6, 0.7, 3.2); wall(c, -1.8, -1.2, 1.8, -1.2, 1.6); wall(c, -1.8, 1.2, 1.8, 1.2, 1.6);
  return mk('frosthollow', 'Frost Hollow', 'small', 11.5, c, 'Ice spires and low barriers around a frozen pool.', { floor: 0xa9c8dc, wall: 0x6f93ad, sky: 0x9cc4e0, accent: 0x7fdcff, fog: 0xbcd6e8 }); })();
export const RUINED_CHAPEL: ArenaSpec = (() => { const c: Collider[] = []; wall(c, -4.5, -5, -4.5, -1, 2.6); wall(c, -4.5, 1, -4.5, 5, 2.6); wall(c, 4.5, -5, 4.5, -1, 2.6); wall(c, 4.5, 1, 4.5, 5, 2.6);
  ring(c, 4, 11, 0.8, 4, Math.PI / 4); wall(c, -9, 0, -7, 0, 1.4);
  return mk('chapel', 'Ruined Chapel', 'medium', 16, c, 'Broken nave walls split the floor into lanes.', { floor: 0x77706a, wall: 0x504a46, sky: 0x586070, accent: 0xe8d8a0, fog: 0x6a6866 }); })();
export const WHISPER_GROVE: ArenaSpec = (() => { const c: Collider[] = []; const r = rngOf(11);
  for (let i = 0; i < 16; i++) { const a = r() * Math.PI * 2, d = 6 + r() * 15; c.push({ x: Math.sin(a) * d, z: Math.cos(a) * d, r: 0.7 + r() * 0.5, h: 6 }); }
  wall(c, -6, 0, 6, 0, 1.5); wall(c, 0, -10, 0, -14, 1.5); wall(c, 0, 10, 0, 14, 1.5);
  return mk('grove', 'Whispering Grove', 'large', 24, c, 'Dense woodland with fallen-stone cover.', { floor: 0x4b6a3a, wall: 0x3a3a30, sky: 0x8ec0a0, accent: 0xa6f070, fog: 0x7fa088 }); })();
export const SKY_CITADEL: ArenaSpec = (() => { const c: Collider[] = []; ring(c, 8, 12, 0.9, 5, Math.PI / 8); ring(c, 12, 23, 1.0, 5.5);
  wall(c, -6, -6, 6, -6, 2.6); wall(c, -6, 6, 6, 6, 2.6); wall(c, -6, -6, -6, -2, 2.6); wall(c, 6, 6, 6, 2, 2.6); wall(c, -18, 0, -14, 0, 2.0); wall(c, 14, 0, 18, 0, 2.0);
  return mk('citadel', 'Sky Citadel', 'xlarge', 32, c, 'Vast ramparts, keep walls and many routes.', { floor: 0x8a8f9a, wall: 0x5a5f6a, sky: 0x7aa8e0, accent: 0xffd070, fog: 0xa0b4cc }); })();

// ---------------------------------------------------------------- huge worlds + lucky pillars
/** Solid rectangle as a ring of overlapping circle colliders (outer edge ~ the rectangle). */
export const rectColl = (out: Collider[], b: Building) => {
  const r = 1.4, x0 = b.x - b.hx + 1.2, x1 = b.x + b.hx - 1.2, z0 = b.z - b.hz + 1.2, z1 = b.z + b.hz - 1.2;
  if (x1 <= x0 || z1 <= z0) { out.push({ x: b.x, z: b.z, r: Math.max(b.hx, b.hz) + 0.2, h: b.h, b: 1 }); return; }
  const side = (ax: number, az: number, bx: number, bz: number) => { const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2)); for (let i = 0; i <= n; i++) out.push({ x: ax + (bx - ax) * i / n, z: az + (bz - az) * i / n, r, h: b.h, b: 1 }); };
  side(x0, z0, x1, z0); side(x1, z0, x1, z1); side(x1, z1, x0, z1); side(x0, z1, x0, z0);
};
/** Raised boxes need walls for anyone approaching from below (you can only step up 0.7 m). Gaps are left where ramps join. */
export const platformColliders = (plats: Platform[]): Collider[] => {
  const out: Collider[] = [], ramps = plats.filter(p => p.k === 'ramp');
  for (const b of plats) {
    if (b.k !== 'box' || b.y < 0.9) continue;
    const x0 = b.x - b.hx + 0.6, x1 = b.x + b.hx - 0.6, z0 = b.z - b.hz + 0.6, z1 = b.z + b.hz - 0.6, h = b.y - 0.6;
    const put = (x: number, z: number) => { if (!ramps.some(r => Math.abs(x - r.x) < r.hx + 0.3 && Math.abs(z - r.z) < r.hz + 1.4)) out.push({ x, z, r: 0.9, h, b: 1 }); };
    for (let x = x0; x <= x1 + 1e-6; x += 1.5) { put(x, z0); put(x, z1); } for (let z = z0 + 1.5; z < z1 - 1e-6; z += 1.5) { put(x0, z); put(x1, z); }
  }
  return out;
};
const hugeMk = (id: string, name: string, style: ArenaSpec['style'], R: number, blds: Building[], extra: Collider[], platforms: Platform[], blurb: string, theme: ArenaSpec['theme']): ArenaSpec => {
  const c: Collider[] = [...extra, ...platformColliders(platforms)]; for (const b of blds) rectColl(c, b);
  const base = mk(id, name, 'huge', R, c, blurb, theme); return { ...base, style, buildings: blds, platforms, spawns: [{ x: 0, z: -R * 0.5, yaw: 0 }, { x: 0, z: R * 0.5, yaw: Math.PI }] };
};
const rampsFor = (x: number, z: number, half: number, y: number): Platform[] => [
  { k: 'ramp', x, z: z + half + 4, hx: 3, hz: 4, y: 0, y1: y, dir: 2 }, { k: 'ramp', x, z: z - half - 4, hx: 3, hz: 4, y: 0, y1: y, dir: 0 },
  { k: 'ramp', x: x + half + 4, z, hx: 4, hz: 3, y: 0, y1: y, dir: 3 }, { k: 'ramp', x: x - half - 4, z, hx: 4, hz: 3, y: 0, y1: y, dir: 1 }];
const overlapsPlat = (x: number, z: number, m: number, ps: { x: number; z: number; d: number }[]) => ps.some(p => Math.hypot(x - p.x, z - p.z) < p.d + m);

export const NEON_METROPOLIS: ArenaSpec = (() => {
  const r = rngOf(31), blds: Building[] = [], extra: Collider[] = [];
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    if (i === 0 && j === 0) continue; const x = i * 26 + (r() - 0.5) * 3, z = j * 26 + (r() - 0.5) * 3;
    if (Math.hypot(x, z) > 62) continue; blds.push({ x, z, hx: 5 + r() * 3, hz: 5 + r() * 3, h: 10 + r() * 26, c: [0x39506e, 0x4a3a6e, 0x2f5a62, 0x5a3a52][Math.floor(r() * 4)] });
  }
  for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = 8 + r() * 52, x = Math.sin(a) * d, z = Math.cos(a) * d; if (Math.hypot(x, z) < 15) continue; if (blds.every(b => Math.abs(x - b.x) > b.hx + 3 && Math.abs(z - b.z) > b.hz + 3)) extra.push({ x, z, r: 1.1, h: 1.3 }); }
  return hugeMk('neonmetro', 'Neon Metropolis', 'city', 72, blds, extra, [{ k: 'box', x: 0, z: 0, hx: 8, hz: 8, y: 3 }, ...rampsFor(0, 0, 8, 3)], 'A futuristic city of glass towers around a raised central plaza.', { floor: 0x2a2f3c, wall: 0x39506e, sky: 0x1a2040, accent: 0x40f0ff, fog: 0x232a4a });
})();
export const KINGDOM: ArenaSpec = (() => {
  const r = rngOf(47), blds: Building[] = [], extra: Collider[] = [], gates = [0, Math.PI / 2, Math.PI, Math.PI * 1.5], R = 60;
  const n = Math.round(Math.PI * 2 * R / 1.8);
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; if (gates.some(g => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.07)) continue; extra.push({ x: Math.sin(a) * R, z: Math.cos(a) * R, r: 1.2, h: 7 }); }
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.26; extra.push({ x: Math.sin(a) * R, z: Math.cos(a) * R, r: 2.6, h: 11 }); }
  blds.push({ x: 0, z: 0, hx: 9, hz: 9, h: 15, c: 0x9a8f80 }); for (const [x, z] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) extra.push({ x, z, r: 2.4, h: 10 });
  const placed: { x: number; z: number; d: number }[] = [{ x: 0, z: 0, d: 17 }];
  for (let i = 0; i < 200 && blds.length < 26; i++) { const a = r() * 6.283, d = 24 + r() * 30, x = Math.sin(a) * d, z = Math.cos(a) * d, hx = 3 + r() * 2.5, hz = 3 + r() * 2.5;
    if (overlapsPlat(x, z, 6 + hx, placed) || [0, 1, 2, 3].some(k => Math.abs(Math.atan2(Math.sin(a - k * Math.PI / 2), Math.cos(a - k * Math.PI / 2))) < 0.22)) continue; placed.push({ x, z, d: hx + 2 }); blds.push({ x, z, hx, hz, h: 4.5 + r() * 3, c: [0x8a6a4a, 0x7a5a42, 0x9a7a58][Math.floor(r() * 3)] }); }
  return hugeMk('kingdom', 'Kingdom of Aldermere', 'castle', 66, blds, extra, [{ k: 'box', x: 0, z: 22, hx: 7, hz: 4, y: 2.4 }, { k: 'ramp', x: 0, z: 29, hx: 3, hz: 3, y: 0, y1: 2.4, dir: 2 }], 'Walled medieval kingdom: curtain wall, gates, village and a great keep.', { floor: 0x7b8a58, wall: 0x8f8a7e, sky: 0x8fb4e0, accent: 0xf0c050, fog: 0xb4c4d4 });
})();
export const VERDANT_EXPANSE: ArenaSpec = (() => {
  const r = rngOf(63), extra: Collider[] = [], plats: Platform[] = [];
  const mesas = [{ x: -26, z: 18 }, { x: 28, z: -20 }, { x: 4, z: 34 }];
  for (const m of mesas) { plats.push({ k: 'box', x: m.x, z: m.z, hx: 8, hz: 6, y: 2.4 }, { k: 'ramp', x: m.x, z: m.z - 10, hx: 3, hz: 4, y: 0, y1: 2.4, dir: 0 }, { k: 'ramp', x: m.x + 12, z: m.z, hx: 4, hz: 3, y: 0, y1: 2.4, dir: 3 }); }
  const avoid = mesas.map(m => ({ x: m.x, z: m.z, d: 14 }));
  for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = 8 + r() * 56, x = Math.sin(a) * d, z = Math.cos(a) * d; if (!overlapsPlat(x, z, 2, avoid)) extra.push({ x, z, r: 1.6 + r() * 2, h: 3 + r() * 2 }); }
  for (let i = 0; i < 130; i++) { const a = r() * 6.283, d = 5 + r() * 62, x = Math.sin(a) * d, z = Math.cos(a) * d; if (!overlapsPlat(x, z, 1.5, avoid) && extra.every(c => Math.hypot(x - c.x, z - c.z) > c.r + 1.8)) extra.push({ x, z, r: 0.7 + r() * 0.4, h: 7 + r() * 3 }); }
  return hugeMk('verdant', 'Verdant Expanse', 'nature', 70, [], extra, plats, 'Sprawling forest and boulder country with three high mesas.', { floor: 0x4f7a3c, wall: 0x6a6a5a, sky: 0x7fc0e8, accent: 0xb6f070, fog: 0xa0c8b0 });
})();
export const LUCKY_PILLARS: ArenaSpec = (() => {
  const plats: Platform[] = [{ k: 'disc', x: 0, z: 0, hx: 7, hz: 7, y: 0 }], spawns: ArenaSpec['spawns'] = [];
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, x = Math.sin(a) * 24, z = Math.cos(a) * 24; plats.push({ k: 'disc', x, z, hx: 4.5, hz: 4.5, y: 0 }); spawns.push({ x, z, yaw: Math.atan2(-x, -z) }); }
  return { id: 'luckypillars', name: 'Lucky Pillars', size: 'large', radius: 36, colliders: [], maxPlayers: 10, spawns, void: true, platforms: plats, style: 'pillars', only: 'lucky',
    blurb: 'Ten floating pillars in a ring around one central prize pillar, with nothing but void between and below. Knock rivals off.', theme: { floor: 0x9a8fe0, wall: 0x5a4a9a, sky: 0x04020a, accent: 0xffd060, fog: 0x04020a } };
})();

export const ARENAS: ArenaSpec[] = [EMBER_PIT, FROST_HOLLOW, COLOSSEUM, RUINED_CHAPEL, WHISPER_GROVE, SKY_CITADEL, NEON_METROPOLIS, KINGDOM, VERDANT_EXPANSE, LUCKY_PILLARS];
/** Player-made maps (see arenas/custom.ts) register here so they show up in the arena list. */
export const registerArena = (a: ArenaSpec) => { const i = ARENAS.findIndex(x => x.id === a.id); if (i >= 0) ARENAS[i] = a; else ARENAS.push(a); };
export const unregisterArena = (id: string) => { const i = ARENAS.findIndex(x => x.id === id && x.custom); if (i >= 0) ARENAS.splice(i, 1); };
export const getArena = (id: string): ArenaSpec => ARENAS.find(a => a.id === id) ?? COLOSSEUM;

/**
 * Fair spawn layout. Teams get evenly spaced sectors (FFA = every fighter is its own team), members spread along their
 * sector, everyone faces the centre. Points are nudged inward/around until clear of obstacles and of each other.
 */
export function makeSpawns(spec: ArenaSpec, teams: number[]): { x: number; z: number; yaw: number }[] {
  if (spec.custom && spec.spawns.length >= teams.length) return teams.map((_, i) => ({ ...spec.spawns[i] }));      // player-made maps: use the spawn points you placed
  const ids = [...new Set(teams)], T = ids.length, out: { x: number; z: number; yaw: number }[] = [], seen = new Map<number, number>();
  const count = new Map<number, number>(); for (const t of teams) count.set(t, (count.get(t) ?? 0) + 1);
  const R0 = Math.min(spec.radius * 0.62, spec.radius - 3), gap = 2.8;
  const clear = (x: number, z: number) => Math.hypot(x, z) < spec.radius - 1.2 && spec.colliders.every(c => Math.hypot(x - c.x, z - c.z) > c.r + 1.1) && out.every(o => Math.hypot(x - o.x, z - o.z) > 2.2);
  for (const t of teams) {
    const k = ids.indexOf(t), idx = seen.get(t) ?? 0; seen.set(t, idx + 1);
    const center = Math.PI + (k * Math.PI * 2) / T, n = count.get(t)!;
    let found: { x: number; z: number } | null = null;
    for (let tries = 0; tries < 200 && !found; tries++) {
      const R = R0 - Math.floor(tries / 20) * 0.6, jitter = (tries % 20 - (tries % 20 > 9 ? 10 : 0)) * 0.05 * (tries > 0 ? 1 : 0);
      const ang = center + ((idx - (n - 1) / 2) * gap) / R + jitter;
      const x = Math.sin(ang) * R, z = Math.cos(ang) * R;
      if (clear(x, z)) found = { x, z };
    }
    if (!found) found = { x: Math.sin(center) * R0 * 0.5, z: Math.cos(center) * R0 * 0.5 };
    out.push({ x: found.x, z: found.z, yaw: Math.atan2(-found.x, -found.z) });
  }
  return out;
}

/** Capture-the-flag geometry. Team 0 owns the z<0 half, team 1 the z>0 half. */
export interface CtfLayout { flags: { x: number; z: number }[]; jails: { x: number; z: number }[]; captureZ: number }
export const ctfSide = (team: number) => (team === 0 ? -1 : 1);
export function ctfLayout(spec: ArenaSpec): CtfLayout {
  const R = spec.radius, free = (x: number, z: number, m = 1.6) => Math.hypot(x, z) < R - 2 && spec.colliders.every(c => Math.hypot(x - c.x, z - c.z) > c.r + m);
  const spot = (x: number, z: number) => { for (let r = 0; r < 60; r++) for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, px = x + Math.cos(a) * r * 0.4, pz = z + Math.sin(a) * r * 0.4; if (free(px, pz)) return { x: px, z: pz }; } return { x, z }; };
  const flags = [0, 1].map(t => spot(0, ctfSide(t) * R * 0.82));
  const jails = [0, 1].map(t => spot((t === 0 ? 1 : -1) * R * 0.38, -ctfSide(t) * R * 0.5));     // team t's prisoners sit on the ENEMY half
  return { flags, jails, captureZ: R * 0.68 };
}
