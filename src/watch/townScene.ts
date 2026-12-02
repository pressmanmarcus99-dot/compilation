// Meshes for the open-world town (see town.ts for the layout).
import { MeshBuilder, hex, type MeshData, type RGB } from '../engine/mesh';
import { BUILDINGS, LOTS, TOWN_BOUNDS, TREES, type Building } from './town';

const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

function addBuilding(b: MeshBuilder, q: Building): void {
  const w = q.x1 - q.x0;
  const d = q.y1 - q.y0;
  const cx = (q.x0 + q.x1) / 2;
  const cy = (q.y0 + q.y1) / 2;
  const c = hex(q.color);
  b.box(cx, cy, q.h / 2, w, d, q.h, c);
  b.box(cx, cy, q.h + 0.25, w + 0.8, d + 0.8, 0.5, shade(c, 0.6)); // roof slab
  // Door and a lit sign band above it, on the south wall.
  b.box(cx, q.y0 - 0.05, 1.2, 2.2, 0.25, 2.4, hex(0x2b2118));
  b.box(cx, q.y0 - 0.12, 2.9, Math.min(w - 1, 9), 0.2, 1.1, hex(0xf4efe0));
  if (q.kind === 'shop') {
    b.box(cx, q.y0 - 1.0, 3.7, w - 1, 2.2, 0.15, c); // awning
    for (let i = -3; i <= 3; i += 2) b.box(cx + i * (w / 8), q.y0 - 1.0, 3.72, w / 8, 2.2, 0.16, hex(0xf2f2f2));
    for (const sx of [-1, 1]) b.box(cx + sx * (w / 2 - 1.8), q.y0 - 0.3, 1.6, 2.8, 0.1, 1.6, hex(0xbfe0f0)); // windows
  } else if (q.kind === 'stadium') {
    // Tiered bowl look: banded walls, flood-light towers and a big front arch.
    for (let i = 0; i < 4; i++) b.box(cx, cy, 4 + i * 3.4, w + 1.2 - i * 0.4, d + 1.2 - i * 0.4, 0.5, i % 2 ? hex(0xd7dae0) : hex(0x7c828d));
    for (const sx of [-1, 1]) for (const sy of [0, 1]) b.box(cx + sx * (w / 2 + 2), q.y0 + sy * d, 11, 1.2, 1.2, 22, hex(0x555a63));
    b.box(cx, q.y0 - 0.2, 7, 10, 0.5, 8, hex(0x3d424b));
    b.box(cx, q.y0 - 0.5, 6.5, 6.5, 0.4, 7, hex(0x15181c)); // the entrance
    for (let i = -2; i <= 2; i++) b.box(cx + i * 3.2, q.y0 - 0.2, 14.5, 1.4, 0.4, 1.4, i % 2 ? hex(0xffffff) : hex(0xe10600)); // flag blocks
  } else if (q.kind === 'arena') {
    for (let i = -3; i <= 3; i++) b.box(cx + i * (w / 7), q.y0 - 0.5, q.h / 2, 1.6, 1.6, q.h, hex(0xcfc6dd)); // columns
    b.box(cx, q.y0 - 0.5, q.h + 1.2, w - 2, 1.6, 1.6, hex(0xcfc6dd));
    b.box(cx, q.y0 - 0.55, 3, 5, 0.4, 6, hex(0x1a1224));
    for (const sx of [-1, 1]) b.box(cx + sx * 3.4, q.y0 - 1.2, 2.4, 0.9, 0.9, 4.8, hex(0xb08a2e)); // gate torches
    for (const sx of [-1, 1]) b.box(cx + sx * 3.4, q.y0 - 1.2, 5.1, 1.1, 1.1, 0.6, hex(0xff9a2a));
  } else if (q.kind === 'sports') {
    for (let i = 0; i < 3; i++) b.box(q.x0 + 5 + i * 6, q.y0 - 0.12, 3.6, 4.4, 0.15, 2.4, i === 1 ? hex(0x38d35a) : hex(0x1e90ff)); // screens
  } else if (q.kind === 'realty') {
    b.box(cx - 3.5, q.y0 - 0.2, 2.2, 0.15, 0.15, 4.4, hex(0xe9e6df));
    b.box(cx - 3.5, q.y0 - 0.5, 3.6, 3.2, 0.6, 1.4, hex(0xf2c230)); // "for sale" board
  }
}

/** Ground, roads, buildings, trees and lamps: everything fixed. */
export function buildTown(): MeshData {
  const b = new MeshBuilder();
  const { x0, y0, x1, y1 } = TOWN_BOUNDS;
  const W = x1 - x0 + 40;
  const D = y1 - y0 + 40;
  b.box((x0 + x1) / 2, (y0 + y1) / 2, -0.25, W, D, 0.5, hex(0x5e9a52)); // grass
  const road = hex(0x42454c);
  const pave = hex(0xb4b0a6);
  const mark = hex(0xf4efe0);
  // Main street (east-west) and the avenue to the stadium (north-south), plus the street the houses face.
  b.box(0, -12, 0.01, x1 - x0, 12, 0.04, road);
  b.box(0, 4, 0.02, x1 - x0 - 10, 8, 0.04, pave);
  b.box(0, 30, 0.01, 12, 70, 0.04, road);
  b.box(0, -37, 0.01, x1 - x0, 10, 0.04, road);
  b.box(0, -30, 0.012, 12, 14, 0.04, road);
  b.box(-62, 28, 0.02, 12, 46, 0.04, pave); // path to the arena
  for (let x = x0 + 6; x < x1 - 4; x += 8) {
    b.box(x, -12, 0.05, 3.6, 0.3, 0.02, mark);
    b.box(x, -37, 0.05, 3.6, 0.3, 0.02, mark);
  }
  for (const q of BUILDINGS) addBuilding(b, q);
  // Fences and lamp posts along the pavement.
  for (let x = x0 + 8; x < x1 - 4; x += 12) {
    b.box(x, 8.4, 2.1, 0.18, 0.18, 4.2, hex(0x30343b));
    b.box(x, 8.4, 4.3, 0.7, 0.7, 0.3, hex(0xfff2c0));
  }
  for (const t of TREES) {
    b.box(t.x, t.y, 1.0, 0.45, 0.45, 2.0, hex(0x6b4a2a));
    b.box(t.x, t.y, 3.0, 2.8, 2.8, 2.4, hex(0x2f7d3a));
    b.box(t.x, t.y, 4.4, 1.8, 1.8, 1.4, hex(0x3b9447));
  }
  // The empty house lots: a grass plot with a kerb and a For Sale sign.
  for (const l of LOTS) {
    b.box((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2, 0.02, l.x1 - l.x0 + 1.5, l.y1 - l.y0 + 1.5, 0.05, hex(0x76ad5f));
    b.box(l.door.x + 2.5, l.y1 + 1.2, 0.7, 0.1, 0.1, 1.4, hex(0xe9e6df));
    b.box(l.door.x + 2.5, l.y1 + 1.2, 1.3, 1.1, 0.12, 0.7, hex(0xf2c230));
  }
  return b.build();
}

/** A house standing on lot `index`, coloured by its type; `tier` makes bigger properties taller. */
export function buildHouse(index: number, typeId: string): MeshData {
  const b = new MeshBuilder();
  const l = LOTS[index];
  const cx = (l.x0 + l.x1) / 2;
  const cy = (l.y0 + l.y1) / 2;
  const w = l.x1 - l.x0;
  const d = l.y1 - l.y0;
  const palette: Record<string, [number, number]> = {
    studio: [0xd8c9a8, 3.2],
    cabin: [0x8a5a34, 3.4],
    flat: [0xc9ccd4, 5.4],
    loft: [0xb9bfc8, 5.8],
    house: [0xe3d3b8, 5.2],
    mansion: [0xf0e8dc, 7.2],
  };
  const [col, h] = palette[typeId] ?? palette.studio;
  const c = hex(col);
  b.box(cx, cy, h / 2, w, d, h, c);
  b.box(cx, cy, h + 0.9, w + 1, d + 1, 1.8, hex(typeId === 'cabin' ? 0x4a2f1a : 0x8b3a2f)); // roof
  b.box(cx, l.y1 + 0.05, 1.1, 1.6, 0.2, 2.2, hex(0x2b2118)); // door facing the street
  b.box(cx, l.y1 + 0.02, h * 0.62, 5, 0.12, 1.2, hex(0xf4efe0)); // address plate
  for (const sx of [-1, 1]) b.box(cx + sx * 2.9, l.y1 + 0.05, h * 0.45, 1.5, 0.1, 1.4, hex(0xbfe0f0));
  return b.build();
}
