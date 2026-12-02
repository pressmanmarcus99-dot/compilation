import type { Defense, MoveDef, MoveKind } from './types';
export type MoveIn = Partial<MoveDef> & Pick<MoveDef, 'id' | 'name' | 'style' | 'windup' | 'active' | 'recovery' | 'damage' | 'stamina' | 'reach'>;
export const mv = (kind: MoveKind, o: MoveIn): MoveDef => ({
  kind, arc: 1.0, radius: 0.18, poise: 14, knock: 1.6, lunge: 0, hitStop: kind === 'heavy' ? 0.09 : 0.05,
  melee: true, multi: 1, armorPierce: 0, armorBreak: 1, unparryable: false, cooldown: kind === 'special' ? 8 : 0, ...o,
});
export const L = (o: MoveIn) => mv('light', o), H = (o: MoveIn) => mv('heavy', o), S = (o: MoveIn) => mv('special', o);
export const def = (blockReduction: number, blockStamina: number, parryWindow: number, blockArc: number, counterPulse = false): Defense =>
  ({ blockReduction, blockStamina, parryWindow, blockArc, counterPulse });

