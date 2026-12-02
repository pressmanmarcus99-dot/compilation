// Needs: you get hungry and tired as you play, and it shows in a race. Fed and rested drivers handle a little better
// than average; hungry or sleepy ones lose grip (up to about 16 %). Pure functions over two 0..100 meters.

export interface Needs {
  /** How full you are: 100 = just ate, 0 = starving. */
  hunger: number;
  /** How rested you are: 100 = slept well, 0 = exhausted. */
  energy: number;
}

export const NEEDS_START: Needs = { hunger: 75, energy: 85 };
/** Seconds of play to go from 100 to 0. */
export const HUNGER_SECONDS = 40 * 60;
export const ENERGY_SECONDS = 60 * 60;
/** Seconds asleep in a bed to go from 0 to 100 (a good bed is faster). */
export const SLEEP_SECONDS = 60;

const clamp = (v: number): number => Math.max(0, Math.min(100, v));

/** Time passes while you are awake. */
export function drain(n: Needs, dt: number): Needs {
  return { hunger: clamp(n.hunger - (100 / HUNGER_SECONDS) * dt), energy: clamp(n.energy - (100 / ENERGY_SECONDS) * dt) };
}

/** Time passes while you sleep in a bed (comfort 1 = a plain bed; a better one is above 1). You get a little hungrier. */
export function sleep(n: Needs, dt: number, comfort = 1): Needs {
  return { hunger: clamp(n.hunger - (100 / HUNGER_SECONDS) * dt * 0.25), energy: clamp(n.energy + (100 / SLEEP_SECONDS) * dt * Math.max(0.5, comfort)) };
}

export function eatFood(n: Needs, fill: number): Needs {
  return { ...n, hunger: clamp(n.hunger + fill) };
}

/** Grip multiplier for a race: 1.03 when fed and rested, 1.0 when fine, down to 0.84 when starving and exhausted. */
export function handling(n: Needs): number {
  const part = (v: number): number => (v >= 50 ? 1 : 0.92 + (0.08 * v) / 50);
  let h = part(n.hunger) * part(n.energy);
  if (n.hunger >= 85 && n.energy >= 85) h = 1.03;
  return Math.round(h * 1000) / 1000;
}

/** Plain-language state for the phone and the race banner. */
export function describeNeeds(n: Needs): string {
  const bits: string[] = [];
  if (n.hunger < 25) bits.push('starving');
  else if (n.hunger < 50) bits.push('hungry');
  if (n.energy < 25) bits.push('exhausted');
  else if (n.energy < 50) bits.push('tired');
  if (!bits.length) return n.hunger >= 85 && n.energy >= 85 ? 'fed and rested: sharper handling' : 'fine';
  return bits.join(' and ');
}
