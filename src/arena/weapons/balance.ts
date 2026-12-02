import type { MoveDef, WeaponDef } from './types';

/** Central balance pass: hammers (big, slow, armor-crushing) are scaled down hard but keep their poise/knock identity. */
const DAMAGE_SCALE: Record<string, number> = { hammer: 0.55, earthmaul: 0.55, greatsword: 0.9 };
const POISE_SCALE: Record<string, number> = { hammer: 0.85, earthmaul: 0.85 };

export function balance(w: WeaponDef): WeaponDef {
  const ds = DAMAGE_SCALE[w.id] ?? 1, ps = POISE_SCALE[w.id] ?? 1;
  if (ds === 1 && ps === 1) return w;
  const f = (m: MoveDef): MoveDef => ({ ...m, damage: +(m.damage * ds).toFixed(1), poise: Math.round(m.poise * ps), armorBreak: ds < 1 ? Math.max(1, m.armorBreak * 0.8) : m.armorBreak });
  return { ...w, light: w.light.map(f), heavy: f(w.heavy), special: f(w.special) };
}
