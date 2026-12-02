/**
 * Evasive moves (RMB + direction, or the dodge key). Each has a tight i-frame window [i0, i1] measured from the
 * start of the move. A hit landing inside the window is evaded; landing in the first part (<= perfectEnd) is a
 * PERFECT evade. Hits outside the window connect normally, so the move must be timed.
 */
export type EvadeKind = 'roll' | 'backflip' | 'sidestep' | 'cartwheel' | 'sideflip' | 'backstep';
export interface EvadeDef { dur: number; speed: number; i0: number; i1: number; perfectEnd: number; cost: number }
export const EVADE: Record<EvadeKind, EvadeDef> = {
  roll:      { dur: 0.46, speed: 9.5, i0: 0.04, i1: 0.30, perfectEnd: 0.15, cost: 16 },
  backflip:  { dur: 0.58, speed: 9.0, i0: 0.03, i1: 0.38, perfectEnd: 0.18, cost: 18 },
  sidestep:  { dur: 0.28, speed: 8.5, i0: 0.02, i1: 0.17, perfectEnd: 0.09, cost: 9 },
  cartwheel: { dur: 0.50, speed: 8.5, i0: 0.05, i1: 0.33, perfectEnd: 0.17, cost: 17 },
  sideflip:  { dur: 0.50, speed: 8.5, i0: 0.04, i1: 0.32, perfectEnd: 0.16, cost: 17 },
  backstep:  { dur: 0.32, speed: 6.5, i0: 0.02, i1: 0.20, perfectEnd: 0.09, cost: 8 },
};
/** along: +1 forward, -1 back (relative to facing); lateral: +1 right. */
export function classifyEvade(along: number, lateral: number): EvadeKind {
  const side = Math.abs(lateral) > 0.5, fwd = along > 0.5, back = along < -0.5;
  if (side && fwd) return 'cartwheel';
  if (side && back) return 'sideflip';
  if (side) return 'sidestep';
  return back ? 'backflip' : 'roll';
}
/** Ideal time-before-impact at which to press an evade so the hit lands mid-perfect-window. */
export const perfectLead = (k: EvadeKind) => (EVADE[k].i0 + EVADE[k].perfectEnd) / 2;
