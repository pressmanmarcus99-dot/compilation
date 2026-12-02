import type { V3 } from '../core/math';
import type { ArmorSlot } from '../armor/armor';
import type { DamageType, Element, OnHit } from '../weapons/types';

/** Everything a controller (keyboard, AI, future network/phone pad) can ask a fighter to do this tick. */
export interface Intent {
  move: { x: number; z: number };   // world-space desired direction, length <= 1
  faceYaw: number;                  // where the fighter wants to look
  sprint: boolean; blockHeld: boolean;
  jumpPressed: boolean; dodgePressed: boolean;
  lightPressed: boolean; heavyPressed: boolean; specialPressed: boolean; blockPressed: boolean;
  switchTo: 0 | 1 | 2 | 3 | 4;      // 1 main, 2 secondary, 3 third slot, 4 cycle
  interact: boolean; useItem: boolean; lookYaw: number; lookPitch: number;   // camera look (build preview targeting)
     // open a chest / use the first held item
  build: 0 | 1 | 2 | 3;             // build mode: 1 wall, 2 floor, 3 ramp (one-shot)
  aimPitch: number;                 // aim mode: crosshair pitch in radians (+ = up)
  crouch: boolean;                  // hold to duck (avoids arrows and high swings)
  emote: number;                    // 1..n starts that emote (0 = none)
}
export const emptyIntent = (): Intent => ({ move: { x: 0, z: 0 }, faceYaw: 0, sprint: false, blockHeld: false,
  jumpPressed: false, dodgePressed: false, lightPressed: false, heavyPressed: false, specialPressed: false, blockPressed: false, switchTo: 0, crouch: false, build: 0, aimPitch: 0, interact: false, useItem: false, lookYaw: 0, lookPitch: 0, emote: 0 });

export type EventType = 'swing' | 'hit' | 'block' | 'parry' | 'dodge' | 'guardbreak' | 'clang' | 'projectile' | 'special'
  | 'land' | 'jump' | 'step' | 'death' | 'armorbreak' | 'switch' | 'ward' | 'burst' | 'wave' | 'pulse' | 'dash' | 'riposte' | 'perfect' | 'heal' | 'ctf' | 'loot' | 'item';
export interface CombatEvent {
  type: EventType; pos: V3; attacker?: number; target?: number; element?: Element; heavy?: boolean;
  dmg?: number; perfect?: boolean; weaponId?: string; zone?: ArmorSlot; dir?: V3; radius?: number; blocked?: boolean;
}

/** Immutable description of one damaging effect, produced from a move (or projectile / burst). */
export interface HitSpec {
  damage: number; type: DamageType; poise: number; knock: number; armorPierce: number; armorBreak: number;
  unparryable: boolean; hitStop: number; heavy: boolean; element: Element; onHit: OnHit; weaponId: string;
  ranged: boolean; riposte: boolean; perfect: boolean; lifesteal?: number; pull?: number;
}
