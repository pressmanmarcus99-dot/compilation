// The open world you start in: a small town with shops you can work at, a stadium, a fight arena, a realty office
// and a street of house lots (one per property you own, each with its own address). Pure data and logic; the meshes
// are in townScene.ts and the input handling is in watchMode.ts. Coordinates are metres, x east, y north, z up.

export type BuildingKind = 'stadium' | 'arena' | 'shop' | 'realty' | 'sports';

export interface Building {
  id: string;
  kind: BuildingKind;
  label: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  h: number;
  color: number;
  /** The door: standing within DOOR_REACH of this point and pressing E goes in. It is on the south wall. */
  door: { x: number; y: number };
}

export const DOOR_REACH = 2.6;
export const TOWN_BOUNDS = { x0: -95, y0: -62, x1: 95, y1: 78 };
export const TOWN_SPAWN = { x: 0, y: -12, yaw: Math.PI / 2 };

const b = (id: string, kind: BuildingKind, label: string, x0: number, y0: number, x1: number, y1: number, h: number, color: number): Building => ({
  id,
  kind,
  label,
  x0,
  y0,
  x1,
  y1,
  h,
  color,
  door: { x: (x0 + x1) / 2, y: y0 - 1.2 },
});

export const BUILDINGS: ReadonlyArray<Building> = [
  b('stadium', 'stadium', 'GRAND PRIX STADIUM', -30, 38, 30, 72, 16, 0x9aa0aa),
  b('arena', 'arena', 'AETHERFALL ARENA', -82, 14, -50, 42, 13, 0x6b4a8a),
  b('burger', 'shop', 'Burger Shack', 14, 10, 26, 20, 5, 0xd9481f),
  b('pizza', 'shop', 'Pizza Place', 31, 10, 43, 20, 5, 0xc9362f),
  b('market', 'shop', 'Corner Market', -26, 10, -14, 20, 5, 0x2a8f4f),
  b('realty', 'realty', 'Realty Office', -7, 10, 7, 20, 6, 0x2a5fb0),
  b('sports', 'sports', 'Sports Center', 52, 10, 70, 22, 6, 0x1f3f6b),
];

/** What each shop sells and how well it pays a shift. */
export interface ShopDef {
  id: string;
  foods: string[];
  pay: number;
  blurb: string;
}
export const SHOPS: ReadonlyArray<ShopDef> = [
  { id: 'burger', foods: ['burger', 'fries', 'drink'], pay: 1, blurb: 'Fast burgers. Working the counter pays the standard rate.' },
  { id: 'pizza', foods: ['pizza', 'hotdog', 'drink'], pay: 1.25, blurb: 'Pizza by the slice. Busier counter, better tips.' },
  { id: 'market', foods: ['sandwich', 'fruit', 'drink'], pay: 0.9, blurb: 'Groceries and sandwiches. Quiet shifts.' },
];
export const shopDef = (id: string): ShopDef | undefined => SHOPS.find((s) => s.id === id);

// ------------------------------------------------------------------ house lots
export const LOT_W = 9;
export const LOT_D = 8;
export const LOT_STEP = 13;
export const LOT_COUNT = 12;
const LOT_Y0 = -50;

export interface Lot {
  index: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** The front door (north wall: the street is to the north of the houses). */
  door: { x: number; y: number };
}

export const LOTS: ReadonlyArray<Lot> = Array.from({ length: LOT_COUNT }, (_, i) => {
  const x0 = -78 + i * LOT_STEP;
  return { index: i, x0, y0: LOT_Y0, x1: x0 + LOT_W, y1: LOT_Y0 + LOT_D, door: { x: x0 + LOT_W / 2, y: LOT_Y0 + LOT_D + 1.2 } };
});

/** Which lot each of your properties stands on: the first free lot in the order you bought them. */
export function lotOf(index: number): Lot | null {
  return LOTS[index] ?? null;
}

// ------------------------------------------------------------------ collision
const BLOCKS: Array<{ x0: number; y0: number; x1: number; y1: number }> = [
  ...BUILDINGS.map((q) => ({ x0: q.x0, y0: q.y0, x1: q.x1, y1: q.y1 })),
  ...LOTS.map((l) => ({ x0: l.x0, y0: l.y0, x1: l.x1, y1: l.y1 })),
];

/** Is a person unable to stand here? (Outside the town, inside a building, a house or a tree.) */
export function townBlocked(x: number, y: number, pad = 0.3): boolean {
  if (x < TOWN_BOUNDS.x0 || x > TOWN_BOUNDS.x1 || y < TOWN_BOUNDS.y0 || y > TOWN_BOUNDS.y1) return true;
  for (const q of BLOCKS) if (x > q.x0 - pad && x < q.x1 + pad && y > q.y0 - pad && y < q.y1 + pad) return true;
  for (const t of TREES) if (Math.hypot(x - t.x, y - t.y) < 0.6 + pad) return true;
  return false;
}

export const TREES: ReadonlyArray<{ x: number; y: number }> = [
  { x: -40, y: -2 }, { x: -34, y: 6 }, { x: 46, y: -4 }, { x: 46, y: 6 }, { x: -60, y: -12 }, { x: 62, y: -14 },
  { x: -88, y: -30 }, { x: 88, y: -30 }, { x: -46, y: 52 }, { x: 46, y: 56 }, { x: 80, y: 40 }, { x: -90, y: 60 },
  { x: 20, y: -30 }, { x: -20, y: -26 }, { x: 8, y: -24 }, { x: -8, y: -33 },
];

// ------------------------------------------------------------------ what you can do where
export interface TownPoi {
  id: string;
  kind: 'building' | 'house';
  label: string;
  x: number;
  y: number;
  /** For a house: the index of the lot. */
  lot?: number;
}

/** Every door in town. The doors of lots are only included for the lots in `usedLots`. */
export function townPois(usedLots: number[]): TownPoi[] {
  const out: TownPoi[] = BUILDINGS.map((q) => ({ id: q.id, kind: 'building', label: q.label, x: q.door.x, y: q.door.y }));
  for (const i of usedLots) {
    const l = LOTS[i];
    if (l) out.push({ id: `lot${i}`, kind: 'house', label: 'your house', x: l.door.x, y: l.door.y, lot: i });
  }
  return out;
}

export function nearestPoi(pois: ReadonlyArray<TownPoi>, x: number, y: number): TownPoi | null {
  let best: TownPoi | null = null;
  let bd = DOOR_REACH;
  for (const p of pois) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

// ------------------------------------------------------------------ pedestrians
/** Where pedestrians stroll between: points on the pavements and the plaza (all walkable). */
const WAYPOINTS: ReadonlyArray<[number, number]> = [
  [0, -12], [-30, -12], [30, -12], [60, -12], [-60, -12], [0, 4], [-20, 4], [20, 4], [40, 4], [-40, 4], [0, 30], [-20, 30], [20, 30], [0, -30],
  [-40, -36], [40, -36], [0, -36], [60, 30], [-62, 4], [-62, 44], [62, 30],
];

export interface Pedestrian {
  id: number;
  name: string;
  x: number;
  y: number;
  yaw: number;
  tx: number;
  ty: number;
  speed: number;
  wait: number;
  moving: boolean;
}

const NAMES = ['Ava', 'Ben', 'Chloe', 'Dev', 'Elif', 'Finn', 'Gia', 'Hugo', 'Iris', 'Jon', 'Kira', 'Leo', 'Mia', 'Noor', 'Omar', 'Pia'];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Residents who wander the town so it is never empty, even when you are the only real person there. */
export class Crowd {
  readonly people: Pedestrian[] = [];
  private readonly rnd: () => number;

  constructor(count = 12, seed = 7) {
    this.rnd = mulberry32(seed);
    for (let i = 0; i < count; i++) {
      const w = WAYPOINTS[Math.floor(this.rnd() * WAYPOINTS.length)];
      const p: Pedestrian = { id: -(i + 1), name: NAMES[i % NAMES.length], x: w[0], y: w[1], yaw: 0, tx: w[0], ty: w[1], speed: 1.1 + this.rnd() * 0.9, wait: this.rnd() * 3, moving: false };
      this.pick(p);
      this.people.push(p);
    }
  }

  private pick(p: Pedestrian): void {
    const w = WAYPOINTS[Math.floor(this.rnd() * WAYPOINTS.length)];
    p.tx = w[0];
    p.ty = w[1];
  }

  step(dt: number): void {
    for (const p of this.people) {
      if (p.wait > 0) {
        p.wait -= dt;
        p.moving = false;
        continue;
      }
      const dx = p.tx - p.x;
      const dy = p.ty - p.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.3) {
        p.wait = 1 + this.rnd() * 4;
        this.pick(p);
        p.moving = false;
        continue;
      }
      const s = Math.min(d, p.speed * dt);
      const nx = p.x + (dx / d) * s;
      const ny = p.y + (dy / d) * s;
      if (townBlocked(nx, ny, 0.1)) {
        // walked into something: choose somewhere else
        this.pick(p);
        p.wait = 0.5;
        continue;
      }
      p.x = nx;
      p.y = ny;
      p.yaw = Math.atan2(dy, dx);
      p.moving = true;
    }
  }
}
