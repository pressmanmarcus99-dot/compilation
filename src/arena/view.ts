// Drawing the arena fight with the game's own renderer: the sand ring, and a matrix to hold a blade between two points.
import { MeshBuilder, hex, type MeshData } from '../engine/mesh';
import type { Mat4 } from '../engine/mat4';
import { COLOSSEUM } from './arenas/spec';

/** The arena as one static mesh. Arena coordinates map straight to the world: x east, y north, z up. */
export function buildArenaMesh(): MeshData {
  const b = new MeshBuilder();
  const R = COLOSSEUM.radius;
  const th = COLOSSEUM.theme;
  // The floor is a disc in the x-y plane: a fan of thin boxes would be heavy, so use a big octagon of wedge quads.
  const seg = 48;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const c = i % 2 ? hex(th.floor) : hex(shadeHex(th.floor, 0.94));
    b.quad([0, 0, 0.01], [Math.cos(a0) * R, Math.sin(a0) * R, 0.01], [Math.cos(a1) * R, Math.sin(a1) * R, 0.01], [Math.cos(a1) * R, Math.sin(a1) * R, 0.011], c, [0, 0, 1]);
  }
  // Ring wall with tiered seating behind it.
  for (let i = 0; i < seg; i++) {
    const a = ((i + 0.5) / seg) * Math.PI * 2;
    const x = Math.cos(a) * (R + 0.6);
    const y = Math.sin(a) * (R + 0.6);
    const w = (Math.PI * 2 * R) / seg + 0.15;
    const box = (r: number, h: number, z: number, col: number) => {
      b.setTransform(rotZ(a, x * (r / (R + 0.6)), y * (r / (R + 0.6))));
      b.box(0, 0, z, 0.8, w, h, hex(col));
      b.setTransform(null);
    };
    box(R + 0.6, 2.4, 1.2, th.wall);
    box(R + 2.2, 3.4, 1.7, shadeHex(th.wall, 0.85));
    box(R + 3.8, 4.8, 2.4, shadeHex(th.wall, 0.7));
    box(R + 5.4, 6.4, 3.2, shadeHex(th.wall, 0.58));
  }
  for (const c of COLOSSEUM.colliders) {
    b.cylinderZ(c.x, c.z, 0, c.r, c.h, 12, hex(0x6d6657));
    b.cylinderZ(c.x, c.z, c.h, c.r * 0.7, 0.3, 10, hex(th.accent));
  }
  // Banners on the wall at the four compass points.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.setTransform(rotZ(a, Math.cos(a) * (R + 0.15), Math.sin(a) * (R + 0.15)));
    b.box(0, 0, 3.4, 0.1, 1.6, 2.6, hex(i % 2 ? 0x8a1c26 : 0x2a5cb0));
    b.setTransform(null);
  }
  return b.build();
}

function shadeHex(c: number, k: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * k));
  const bl = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | bl;
}

/** Rotate about z by `a` then move to (x, y). */
function rotZ(a: number, x: number, y: number): Mat4 {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, y, 0, 1]);
}

/** A unit blade along +x (length 1) and its hilt, to be placed with `bladeMatrix`. */
export function buildBlade(color: number): MeshData {
  const b = new MeshBuilder();
  b.box(0.5, 0, 0, 1, 0.07, 0.035, hex(color)); // blade
  b.box(0.04, 0, 0, 0.1, 0.07, 0.07, hex(0x4a3a2a)); // grip
  b.box(0.1, 0, 0, 0.03, 0.26, 0.05, hex(0xb8b2a4)); // guard
  return b.build();
}

/** Matrix that places a unit blade (+x) so it runs from a to b. */
export function bladeMatrix(a: readonly number[], b: readonly number[]): Mat4 {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz) || 0.001;
  const X: [number, number, number] = [dx / len, dy / len, dz / len];
  // any vector not parallel to X
  const t: [number, number, number] = Math.abs(X[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let Y: [number, number, number] = [X[1] * t[2] - X[2] * t[1], X[2] * t[0] - X[0] * t[2], X[0] * t[1] - X[1] * t[0]];
  const yl = Math.hypot(...Y) || 1;
  Y = [Y[0] / yl, Y[1] / yl, Y[2] / yl];
  const Z: [number, number, number] = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]];
  return new Float32Array([X[0] * len, X[1] * len, X[2] * len, 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, a[0], a[1], a[2], 1]);
}

/**
 * Turn arena snapshots into smooth positions: keep the last few with their arrival times and read the state `delay` seconds in the past,
 * blending between the two snapshots either side of that moment.
 */
export class SnapBuffer<T extends { fighters: Array<{ id: number; x: number; y: number; z: number; yaw: number; bl: number[] }> }> {
  private readonly snaps: Array<{ at: number; s: T }> = [];
  push(s: T, at: number): void {
    const last = this.snaps[this.snaps.length - 1];
    if (last && last.s === s) return;
    this.snaps.push({ at, s });
    if (this.snaps.length > 8) this.snaps.shift();
  }
  clear(): void {
    this.snaps.length = 0;
  }
  get latest(): T | null {
    return this.snaps[this.snaps.length - 1]?.s ?? null;
  }
  /** The latest snapshot, but with every fighter's pose blended to the moment `now - delay`. */
  sample(now: number, delay = 0.07): T | null {
    const n = this.snaps.length;
    if (!n) return null;
    const t = now - delay;
    let i = n - 1;
    while (i > 0 && this.snaps[i].at > t) i--;
    const a = this.snaps[i];
    const b = this.snaps[Math.min(n - 1, i + 1)];
    if (a === b || b.at <= a.at) return b.s;
    const k = Math.max(0, Math.min(1, (t - a.at) / (b.at - a.at)));
    const prev = new Map(a.s.fighters.map((f) => [f.id, f]));
    const lerp = (p: number, q: number) => p + (q - p) * k;
    const lerpAng = (p: number, q: number) => p + Math.atan2(Math.sin(q - p), Math.cos(q - p)) * k;
    return {
      ...b.s,
      fighters: b.s.fighters.map((f) => {
        const p = prev.get(f.id);
        if (!p) return f;
        return { ...f, x: lerp(p.x, f.x), y: lerp(p.y, f.y), z: lerp(p.z, f.z), yaw: lerpAng(p.yaw, f.yaw), bl: f.bl.map((v, j) => lerp(p.bl[j] ?? v, v)) };
      }),
    };
  }
}
