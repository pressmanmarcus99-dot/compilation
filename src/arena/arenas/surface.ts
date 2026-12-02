/** Walkable surfaces above (or instead of) the base ground: platforms, pillars over a void, and built floors/ramps. */
export interface Platform { k: 'box' | 'ramp' | 'disc'; x: number; z: number; hx: number; hz: number; y: number; y1?: number; dir?: 0 | 1 | 2 | 3 }
export const STEP_UP = 0.7;

/** Height of the platform's top at (x,z), or -Infinity when (x,z) is outside it. */
export function surfaceHeight(p: Platform, x: number, z: number): number {
  const dx = x - p.x, dz = z - p.z;
  if (p.k === 'disc') return dx * dx + dz * dz <= p.hx * p.hx ? p.y : -Infinity;
  if (Math.abs(dx) > p.hx || Math.abs(dz) > p.hz) return -Infinity;
  if (p.k === 'box') return p.y;
  const u = p.dir === 0 ? dz / p.hz : p.dir === 1 ? dx / p.hx : p.dir === 2 ? -dz / p.hz : -dx / p.hx;     // -1 (low edge) .. 1 (high edge)
  return p.y + ((p.y1 ?? p.y) - p.y) * (u + 1) / 2;
}
/** Highest surface a fighter at height `fromY` can stand on (steps up at most STEP_UP). `base` = ground level, -Infinity over a void. */
export function groundHeight(lists: Platform[][], base: number, x: number, z: number, fromY: number): number {
  let best = base;
  for (const l of lists) for (const p of l) { const h = surfaceHeight(p, x, z); if (h > best && h <= fromY + STEP_UP) best = h; }
  return best;
}
