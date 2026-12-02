import type { WeaponDef } from './types';
import { L, H, S, def, type MoveIn } from './helpers';

/** Ranged cast move shorthand. */
const shot = (o: Omit<MoveIn, 'style' | 'reach'> & { reach?: number }): MoveIn => ({ style: 'shoot', melee: false, reach: 1, ...o });

export const NEW_WEAPONS: WeaponDef[] = [
  // ---------------------------------------------------------------- MAGIC
  { id: 'crystalwand', name: 'Crystal Wand', category: 'magical', grip: 'one', element: 'light', damageType: 'energy', length: 0.7, moveMult: 1.08, weight: 1, color: 0xb9a8ff,
    blurb: 'Fast, accurate crystal bolts. Light and quick.', defense: def(0.2, 1.2, 0.14, 0.8), onHit: {},
    light: [L(shot({ id: 'cw_l1', name: 'Crystal Bolt', windup: .22, active: .05, recovery: .22, damage: 7, stamina: 6, poise: 6, fx: { type: 'projectile', speed: 30, life: 1.6, shape: 'bolt' } }))],
    heavy: H(shot({ id: 'cw_h', name: 'Prism Burst', windup: .45, active: .05, recovery: .40, damage: 6, stamina: 14, poise: 14, fx: { type: 'projectile', speed: 28, count: 3, spread: .16, life: 1.5, shape: 'bolt' } })),
    special: S(shot({ id: 'cw_s', name: 'Seeker Shards', windup: .35, active: .05, recovery: .45, damage: 7, stamina: 22, poise: 8, cooldown: 8, fx: { type: 'projectile', speed: 15, count: 2, spread: .5, life: 2.4, homing: 2.4, shape: 'orb' } })) },

  { id: 'spelltome', name: 'Spell Tome', category: 'magical', grip: 'one', element: 'fire', damageType: 'fire', length: 0.5, moveMult: 1.0, weight: 2, color: 0xd0643a,
    blurb: 'Rapid-cycling spells: fire bolt, fire spread and a wide scorch.', defense: def(0.25, 1.2, 0.12, 0.8), onHit: { burn: 2 },
    light: [L(shot({ id: 'st_l1', name: 'Ember', windup: .26, active: .05, recovery: .26, damage: 8, stamina: 7, poise: 8, fx: { type: 'projectile', speed: 22, life: 1.8, shape: 'orb' } }))],
    heavy: H(shot({ id: 'st_h', name: 'Fire Fan', windup: .50, active: .05, recovery: .45, damage: 6, stamina: 16, poise: 14, fx: { type: 'projectile', speed: 20, count: 5, spread: .22, life: 1.2, shape: 'orb' } })),
    special: S({ id: 'st_s', name: 'Scorch Ring', style: 'spin', windup: .40, active: .12, recovery: .50, damage: 14, stamina: 24, reach: 1.2, poise: 28, cooldown: 9, fx: { type: 'burst', radius: 3.2 } }) },

  { id: 'arcanestaff', name: 'Arcane Staff', category: 'magical', grip: 'two', element: 'energy', damageType: 'energy', length: 1.9, moveMult: .94, weight: 4, color: 0x7a5cff,
    blurb: 'Heavy arcane orbs and a ground-rolling shockwave. Slow but strong.', defense: def(0.4, 1.0, 0.14, 0.9), onHit: { poiseDmg: 6 },
    light: [L({ id: 'as_l1', name: 'Staff Strike', style: 'diag', windup: .30, active: .12, recovery: .40, damage: 9, stamina: 9, reach: 1.7 }),
            L(shot({ id: 'as_l2', name: 'Arcane Orb', windup: .38, active: .05, recovery: .38, damage: 13, stamina: 12, poise: 16, fx: { type: 'projectile', speed: 17, life: 2, radius: .3, shape: 'orb' } }))],
    heavy: H(shot({ id: 'as_h', name: 'Arc Blast', windup: .65, active: .05, recovery: .55, damage: 22, stamina: 22, poise: 36, fx: { type: 'projectile', speed: 20, life: 2, radius: .5, shape: 'orb' } })),
    special: S({ id: 'as_s', name: 'Shockwave', style: 'smash', windup: .50, active: .10, recovery: .55, damage: 16, stamina: 24, reach: 1.2, poise: 40, cooldown: 9, fx: { type: 'wave', speed: 13, radius: 1.0, life: 1.4 } }) },

  { id: 'frostscepter', name: 'Frost Scepter', category: 'magical', grip: 'one', element: 'ice', damageType: 'frost', length: 1.0, moveMult: 1.0, weight: 3, color: 0x8fe3ff,
    blurb: 'Chilling shards slow opponents; freezing nova.', defense: def(0.35, 1.0, 0.14, 0.9), onHit: { chill: 2 },
    light: [L(shot({ id: 'fsc_l1', name: 'Frost Shard', windup: .28, active: .05, recovery: .28, damage: 8, stamina: 8, poise: 10, fx: { type: 'projectile', speed: 26, life: 1.8, shape: 'bolt' } }))],
    heavy: H(shot({ id: 'fsc_h', name: 'Ice Lance', windup: .55, active: .05, recovery: .48, damage: 19, stamina: 18, poise: 26, fx: { type: 'projectile', speed: 38, life: 1.8, pierce: true, shape: 'bolt' } })),
    special: S({ id: 'fsc_s', name: 'Frost Nova', style: 'spin', windup: .40, active: .12, recovery: .50, damage: 12, stamina: 24, reach: 1.2, poise: 30, cooldown: 10, fx: { type: 'burst', radius: 3.6 } }) },

  { id: 'stormrod', name: 'Storm Rod', category: 'magical', grip: 'one', element: 'lightning', damageType: 'shock', length: 1.1, moveMult: 1.03, weight: 2, color: 0xfff27a,
    blurb: 'Lightning that shocks: stamina drain and rapid chain bolts.', defense: def(0.3, 1.1, 0.13, 0.8), onHit: { shock: 1.2, staminaDmg: 5 },
    light: [L(shot({ id: 'sr_l1', name: 'Spark', windup: .20, active: .05, recovery: .22, damage: 6, stamina: 6, poise: 6, fx: { type: 'projectile', speed: 40, life: 1.2, shape: 'bolt' } }))],
    heavy: H(shot({ id: 'sr_h', name: 'Chain Bolt', windup: .45, active: .05, recovery: .42, damage: 7, stamina: 16, poise: 14, fx: { type: 'projectile', speed: 34, count: 3, spread: .12, life: 1.3, shape: 'bolt' } })),
    special: S({ id: 'sr_s', name: 'Thunder Call', style: 'smash', windup: .50, active: .10, recovery: .50, damage: 20, stamina: 26, reach: 1.1, poise: 40, unparryable: true, cooldown: 11, fx: { type: 'burst', radius: 3.0 } }) },

  // ---------------------------------------------------------------- RANGED
  { id: 'warbow', name: 'War Longbow', category: 'physical', grip: 'bow', element: 'none', damageType: 'pierce', length: 0, moveMult: .9, weight: 3, color: 0x6a4a2a,
    blurb: 'Slow charged draws: the longer the windup, the harder and faster the arrow.', defense: def(0.15, 1.5, 0.08, 0.7), onHit: {},
    light: [L(shot({ id: 'wb2_l1', name: 'Snap Shot', windup: .40, active: .06, recovery: .38, damage: 8, stamina: 8, poise: 8, fx: { type: 'projectile', speed: 30, gravity: 4, life: 2.2 } }))],
    heavy: H(shot({ id: 'wb2_h', name: 'Charged Shot', windup: 1.05, active: .06, recovery: .55, damage: 30, stamina: 20, poise: 36, armorPierce: .3, fx: { type: 'projectile', speed: 56, gravity: 1.5, life: 2.4, pierce: true } })),
    special: S(shot({ id: 'wb2_s', name: 'Rain of Arrows', windup: .55, active: .06, recovery: .60, damage: 8, stamina: 26, poise: 8, cooldown: 10, fx: { type: 'projectile', speed: 30, count: 5, spread: .13, gravity: 5, life: 2.3 } })) },

  { id: 'crossbow', name: 'Crossbow', category: 'physical', grip: 'one', element: 'none', damageType: 'pierce', length: 0.8, moveMult: .98, weight: 4, color: 0x5b4636,
    blurb: 'Slow reload, high impact bolts that punch through armor.', defense: def(0.25, 1.2, 0.1, 0.8), onHit: {},
    light: [L(shot({ id: 'xb_l1', name: 'Bolt', windup: .45, active: .05, recovery: .60, damage: 15, stamina: 11, poise: 20, armorPierce: .25, fx: { type: 'projectile', speed: 46, gravity: 1.2, life: 2 } }))],
    heavy: H(shot({ id: 'xb_h', name: 'Heavy Bolt', windup: .70, active: .05, recovery: .75, damage: 26, stamina: 20, poise: 40, armorPierce: .45, fx: { type: 'projectile', speed: 52, life: 2, pierce: true } })),
    special: S(shot({ id: 'xb_s', name: 'Scatter Shot', windup: .50, active: .05, recovery: .60, damage: 8, stamina: 24, poise: 10, cooldown: 9, fx: { type: 'projectile', speed: 34, count: 4, spread: .16, life: 1.2 } })) },

  { id: 'throwknives', name: 'Throwing Knives', category: 'physical', grip: 'one', element: 'none', damageType: 'pierce', length: 0.5, moveMult: 1.2, weight: 1, color: 0xcfd5de,
    blurb: 'Rapid knife throws; light and mobile.', defense: def(0.15, 1.3, 0.14, 0.7), onHit: {},
    light: [L(shot({ id: 'tk_l1', name: 'Throw', windup: .16, active: .05, recovery: .20, damage: 5, stamina: 5, poise: 4, fx: { type: 'projectile', speed: 36, gravity: 2, life: 1.4, radius: .1, shape: 'knife' } }))],
    heavy: H(shot({ id: 'tk_h', name: 'Knife Fan', windup: .36, active: .05, recovery: .36, damage: 5, stamina: 14, poise: 8, fx: { type: 'projectile', speed: 34, count: 3, spread: .2, gravity: 2, life: 1.3, radius: .1, shape: 'knife' } })),
    special: S(shot({ id: 'tk_s', name: 'Blade Storm', windup: .30, active: .05, recovery: .45, damage: 4, stamina: 22, poise: 6, cooldown: 8, fx: { type: 'projectile', speed: 32, count: 7, spread: .12, gravity: 2, life: 1.3, radius: .1, shape: 'knife' } })) },

  { id: 'boomerang', name: 'Boomerang', category: 'physical', grip: 'one', element: 'wind', damageType: 'slash', length: 0.7, moveMult: 1.1, weight: 2, color: 0xc89a5a,
    blurb: 'Thrown arc that hits on the way out and on the way back.', defense: def(0.2, 1.2, 0.12, 0.8), onHit: {},
    light: [L(shot({ id: 'bm_l1', name: 'Toss', windup: .26, active: .05, recovery: .30, damage: 8, stamina: 8, poise: 8, fx: { type: 'projectile', speed: 18, life: 2.2, radius: .35, boomerang: true, shape: 'boomerang' } }))],
    heavy: H(shot({ id: 'bm_h', name: 'Heavy Toss', windup: .45, active: .05, recovery: .42, damage: 14, stamina: 16, poise: 24, fx: { type: 'projectile', speed: 16, life: 2.6, radius: .5, boomerang: true, shape: 'boomerang' } })),
    special: S(shot({ id: 'bm_s', name: 'Twin Return', windup: .36, active: .05, recovery: .45, damage: 8, stamina: 22, poise: 12, cooldown: 8, fx: { type: 'projectile', speed: 18, count: 2, spread: .5, life: 2.2, radius: .35, boomerang: true, shape: 'boomerang' } })) },

  { id: 'handcannon', name: 'Hand Cannon', category: 'physical', grip: 'one', element: 'fire', damageType: 'pierce', length: 0.8, moveMult: .97, weight: 4, color: 0x6e6e78,
    blurb: 'One devastating shot, long recovery. Rewards timing.', defense: def(0.25, 1.2, 0.1, 0.8), onHit: { poiseDmg: 8 },
    light: [L(shot({ id: 'hc_l1', name: 'Shot', windup: .40, active: .05, recovery: .75, damage: 19, stamina: 14, poise: 30, armorPierce: .3, fx: { type: 'projectile', speed: 62, life: 1.5, radius: .12, shape: 'bullet' } }))],
    heavy: H(shot({ id: 'hc_h', name: 'Overcharged Shot', windup: .80, active: .05, recovery: .90, damage: 32, stamina: 24, poise: 55, armorPierce: .45, fx: { type: 'projectile', speed: 70, life: 1.5, pierce: true, shape: 'bullet' } })),
    special: S({ id: 'hc_s', name: 'Blast Back', style: 'smash', windup: .30, active: .10, recovery: .55, damage: 14, stamina: 22, reach: 1.0, poise: 50, knock: 6, cooldown: 9, fx: { type: 'burst', radius: 2.8 } }) },

  // ---------------------------------------------------------------- SUPPORT / HEALERS
  { id: 'healstaff', name: 'Healing Staff', category: 'magical', grip: 'two', element: 'light', damageType: 'energy', length: 1.8, moveMult: .97, weight: 3, color: 0xfff0b0,
    blurb: 'Heals teammates (self only in free-for-all). Never heals opponents.', defense: def(0.4, 1.0, 0.14, 0.9), onHit: {},
    light: [L({ id: 'hs_l1', name: 'Staff Tap', style: 'diag', windup: .28, active: .12, recovery: .36, damage: 7, stamina: 8, reach: 1.7 })],
    heavy: H(shot({ id: 'hs_h', name: 'Healing Bolt', windup: .50, active: .05, recovery: .50, damage: 0, stamina: 16, poise: 0, cooldown: 3, fx: { type: 'healbolt', speed: 18, radius: .5, life: 2, amount: 24 } })),
    special: S({ id: 'hs_s', melee: false, name: 'Restoring Light', style: 'smash', windup: .55, active: .10, recovery: .55, damage: 0, stamina: 26, reach: 1.0, poise: 0, cooldown: 14, fx: { type: 'heal', radius: 4.5, amount: 32 } }) },

  { id: 'sacredbell', name: 'Sacred Bell', category: 'magical', grip: 'one', element: 'light', damageType: 'energy', length: 0.6, moveMult: 1.02, weight: 2, color: 0xe8c860,
    blurb: 'Ringing pulses mend nearby allies. Rings stagger enemies.', defense: def(0.3, 1.1, 0.13, 0.8), onHit: {},
    light: [L({ id: 'sb_l1', name: 'Chime', style: 'bash', windup: .24, active: .10, recovery: .34, damage: 6, stamina: 7, reach: 1.0, radius: .3, poise: 14 })],
    heavy: H({ id: 'sb_h', name: 'Toll', style: 'smash', windup: .40, active: .10, recovery: .45, damage: 8, stamina: 14, reach: 1.0, poise: 36, fx: { type: 'burst', radius: 2.6 } }),
    special: S({ id: 'sb_s', melee: false, name: 'Mending Chorus', style: 'spin', windup: .45, active: .10, recovery: .50, damage: 0, stamina: 24, reach: 1.0, poise: 0, cooldown: 12, fx: { type: 'heal', radius: 5.5, amount: 18 } }) },

  { id: 'soulorb', name: 'Soul Orb', category: 'magical', grip: 'one', element: 'energy', damageType: 'energy', length: 0.5, moveMult: 1.05, weight: 1, color: 0x9affc8,
    blurb: 'Drains life: damage dealt returns as health.', defense: def(0.2, 1.2, 0.12, 0.8), onHit: {},
    light: [L(shot({ id: 'so_l1', name: 'Soul Bolt', windup: .28, active: .05, recovery: .30, damage: 7, stamina: 7, poise: 8, lifesteal: .35, fx: { type: 'projectile', speed: 20, life: 1.8, shape: 'orb', homing: 1.2 } }))],
    heavy: H(shot({ id: 'so_h', name: 'Siphon', windup: .50, active: .05, recovery: .46, damage: 13, stamina: 16, poise: 20, lifesteal: .5, fx: { type: 'projectile', speed: 16, life: 2.2, radius: .4, shape: 'orb', homing: 1.8 } })),
    special: S({ id: 'so_s', name: 'Life Drain', style: 'spin', windup: .42, active: .12, recovery: .50, damage: 14, stamina: 24, reach: 1.2, poise: 20, lifesteal: .6, cooldown: 10, fx: { type: 'burst', radius: 3.0 } }) },

  { id: 'naturestaff', name: 'Nature Staff', category: 'magical', grip: 'two', element: 'earth', damageType: 'blunt', length: 1.9, moveMult: .96, weight: 4, color: 0x7ac060,
    blurb: 'Thorn waves hurt foes; a bloom heals allies in a wide radius.', defense: def(0.4, 1.0, 0.14, 0.9), onHit: {},
    light: [L({ id: 'ns_l1', name: 'Branch Swing', style: 'diag', windup: .30, active: .12, recovery: .40, damage: 9, stamina: 9, reach: 1.8 })],
    heavy: H({ id: 'ns_h', name: 'Thorn Wave', style: 'smash', windup: .50, active: .10, recovery: .50, damage: 14, stamina: 18, reach: 1.2, poise: 30, fx: { type: 'wave', speed: 11, radius: .9, life: 1.4 } }),
    special: S({ id: 'ns_s', melee: false, name: 'Bloom', style: 'smash', windup: .55, active: .10, recovery: .55, damage: 0, stamina: 26, reach: 1.0, poise: 0, cooldown: 13, fx: { type: 'heal', radius: 6, amount: 26 } }) },

  { id: 'prayerbook', name: 'Prayer Book', category: 'magical', grip: 'one', element: 'light', damageType: 'energy', length: 0.5, moveMult: 1.0, weight: 2, color: 0xf4f0d8,
    blurb: 'Protective prayers: wards allies, mends over a short range.', defense: def(0.3, 1.1, 0.13, 0.8), onHit: {},
    light: [L(shot({ id: 'pb_l1', name: 'Smite', windup: .26, active: .05, recovery: .28, damage: 7, stamina: 7, poise: 8, fx: { type: 'projectile', speed: 28, life: 1.5, shape: 'bolt' } }))],
    heavy: H(shot({ id: 'pb_h', name: 'Blessed Mending', windup: .50, active: .05, recovery: .46, damage: 0, stamina: 16, poise: 0, cooldown: 4, fx: { type: 'healbolt', speed: 20, radius: .5, life: 1.8, amount: 18 } })),
    special: S({ id: 'pb_s', melee: false, name: 'Sanctuary', style: 'smash', windup: .45, active: .10, recovery: .50, damage: 0, stamina: 24, reach: 1.0, poise: 0, cooldown: 14, fx: { type: 'heal', radius: 4.0, amount: 14, ward: 18, dur: 5 } }) },

  // ---------------------------------------------------------------- MELEE
  { id: 'chainwhip', name: 'Chain Whip', category: 'physical', grip: 'one', element: 'none', damageType: 'slash', length: 2.6, moveMult: 1.05, weight: 3, color: 0xa8aeb8,
    blurb: 'Long reach lash. The special drags opponents in.', defense: def(0.3, 1.1, 0.12, 0.9), onHit: {},
    light: [L({ id: 'cw2_l1', name: 'Lash', style: 'slash', windup: .26, active: .12, recovery: .36, damage: 9, stamina: 9, reach: 2.6, radius: .14, poise: 10 }),
            L({ id: 'cw2_l2', name: 'Back Lash', style: 'diag', windup: .26, active: .12, recovery: .36, damage: 9, stamina: 9, reach: 2.6, radius: .14, poise: 10 })],
    heavy: H({ id: 'cw2_h', name: 'Crack', style: 'overhead', windup: .46, active: .12, recovery: .50, damage: 18, stamina: 18, reach: 2.7, radius: .14, poise: 30 }),
    special: S({ id: 'cw2_s', name: 'Hook Pull', style: 'thrust', windup: .30, active: .12, recovery: .55, damage: 10, stamina: 20, reach: 2.8, radius: .16, poise: 24, pull: 2.6, cooldown: 8 }) },

  { id: 'twinblades', name: 'Twin Blades', category: 'physical', grip: 'dual', element: 'none', damageType: 'slash', length: 1.0, moveMult: 1.15, weight: 2, color: 0xdde3ee,
    blurb: 'Very fast blade combos, low poise damage.', defense: def(0.3, 1.1, 0.14, 0.9), onHit: {},
    light: [L({ id: 'tb_l1', name: 'Cross Cut', style: 'slash', windup: .12, active: .09, recovery: .18, damage: 6, stamina: 5, reach: 1.1, poise: 6, lunge: 1.5 }),
            L({ id: 'tb_l2', name: 'Reverse Cut', style: 'slash', windup: .12, active: .09, recovery: .18, damage: 6, stamina: 5, reach: 1.1, poise: 6, lunge: 1.5 }),
            L({ id: 'tb_l3', name: 'Rising Cut', style: 'diag', windup: .14, active: .09, recovery: .30, damage: 8, stamina: 6, reach: 1.1, poise: 8, lunge: 1.5 })],
    heavy: H({ id: 'tb_h', name: 'Whirl', style: 'spin', windup: .32, active: .18, recovery: .42, damage: 14, stamina: 15, reach: 1.1, arc: 2.4, poise: 22, multi: 2 }),
    special: S({ id: 'tb_s', name: 'Flurry', style: 'slash', windup: .16, active: .30, recovery: .45, damage: 4, stamina: 22, reach: 1.1, poise: 8, multi: 5, lunge: 5, cooldown: 8 }) },

  { id: 'scythe', name: 'Reaper Scythe', category: 'physical', grip: 'two', element: 'none', damageType: 'slash', length: 2.3, moveMult: .92, weight: 6, color: 0x6a6a78,
    blurb: 'Wide sweeping arcs that reap life from foes.', defense: def(0.45, 1.0, 0.13, 1.0), onHit: {},
    light: [L({ id: 'sc_l1', name: 'Reap', style: 'sweep', windup: .34, active: .14, recovery: .44, damage: 13, stamina: 12, reach: 2.2, arc: 1.8, poise: 18, lifesteal: .12 }),
            L({ id: 'sc_l2', name: 'Back Reap', style: 'sweep', windup: .34, active: .14, recovery: .44, damage: 13, stamina: 12, reach: 2.2, arc: 1.8, poise: 18, lifesteal: .12 })],
    heavy: H({ id: 'sc_h', name: 'Harvest', style: 'overhead', windup: .50, active: .14, recovery: .55, damage: 24, stamina: 22, reach: 2.2, poise: 36, lifesteal: .2 }),
    special: S({ id: 'sc_s', name: 'Soul Reap', style: 'spin', windup: .45, active: .22, recovery: .55, damage: 10, stamina: 26, reach: 2.2, arc: 3.1, poise: 28, multi: 2, lifesteal: .3, cooldown: 11 }) },

  { id: 'chakram', name: 'Chakram', category: 'physical', grip: 'dual', element: 'wind', damageType: 'slash', length: 0.9, moveMult: 1.1, weight: 2, color: 0xe0c050,
    blurb: 'Quick melee rings; throw one to return like a boomerang.', defense: def(0.25, 1.1, 0.13, 0.9), onHit: {},
    light: [L({ id: 'ck_l1', name: 'Ring Slash', style: 'slash', windup: .14, active: .10, recovery: .22, damage: 7, stamina: 6, reach: 1.0, poise: 8, lunge: 1.5 }),
            L({ id: 'ck_l2', name: 'Ring Cut', style: 'slash', windup: .14, active: .10, recovery: .22, damage: 7, stamina: 6, reach: 1.0, poise: 8, lunge: 1.5 })],
    heavy: H(shot({ id: 'ck_h', name: 'Ring Throw', windup: .36, active: .05, recovery: .42, damage: 14, stamina: 16, poise: 20, fx: { type: 'projectile', speed: 22, life: 2.4, radius: .4, boomerang: true, pierce: true, shape: 'chakram' } })),
    special: S(shot({ id: 'ck_s', name: 'Orbit', windup: .34, active: .05, recovery: .45, damage: 8, stamina: 22, poise: 12, cooldown: 9, fx: { type: 'projectile', speed: 20, count: 3, spread: .45, life: 2.4, radius: .35, boomerang: true, shape: 'chakram' } })) },

  { id: 'arcanegauntlets', name: 'Arcane Gauntlets', category: 'magical', grip: 'gauntlet', element: 'energy', damageType: 'energy', length: 0.6, moveMult: 1.12, weight: 3, color: 0xa070ff,
    blurb: 'Fast punches charged with arcane force; point-blank blast.', defense: def(0.45, 1.0, 0.15, 0.9, true), onHit: { poiseDmg: 4 },
    light: [L({ id: 'ag_l1', name: 'Jab', style: 'punch', windup: .12, active: .08, recovery: .20, damage: 6, stamina: 5, reach: .65, radius: .22, poise: 9, lunge: 1.5 }),
            L({ id: 'ag_l2', name: 'Cross', style: 'punch', windup: .13, active: .08, recovery: .20, damage: 6, stamina: 5, reach: .65, radius: .22, poise: 9, lunge: 1.5 }),
            L({ id: 'ag_l3', name: 'Arc Hook', style: 'slash', windup: .16, active: .09, recovery: .32, damage: 9, stamina: 7, reach: .7, radius: .24, arc: .8, poise: 14, lunge: 1.5 })],
    heavy: H({ id: 'ag_h', name: 'Force Strike', style: 'punch', windup: .30, active: .10, recovery: .44, damage: 17, stamina: 16, reach: .75, radius: .26, poise: 36, knock: 4, lunge: 3.5 }),
    special: S({ id: 'ag_s', name: 'Arcane Blast', style: 'punch', windup: .32, active: .10, recovery: .55, damage: 16, stamina: 24, reach: .7, poise: 44, knock: 6, cooldown: 9, fx: { type: 'burst', radius: 3.2 } }) },
];

/** Bare hands: what every battle-royale fighter starts with. Not selectable in the loadout screen. */
export const FISTS: WeaponDef = { id: 'fists', name: 'Fists', category: 'physical', grip: 'one', element: 'none', damageType: 'blunt', length: 0.3, moveMult: 1.1, weight: 0, color: 0xd8b090,
  blurb: 'Bare hands. Find a weapon.', defense: def(0.12, 1.4, 0.1, 0.7), onHit: {},
  light: [L({ id: 'fi_l1', name: 'Jab', style: 'thrust', windup: .14, active: .08, recovery: .22, damage: 4, stamina: 5, reach: .7, poise: 5, knock: .6, lunge: 1 }),
          L({ id: 'fi_l2', name: 'Cross', style: 'thrust', windup: .14, active: .08, recovery: .26, damage: 5, stamina: 5, reach: .7, poise: 6, knock: .8, lunge: 1 })],
  heavy: H({ id: 'fi_h', name: 'Haymaker', style: 'bash', windup: .34, active: .10, recovery: .42, damage: 11, stamina: 12, reach: .75, radius: .3, poise: 22, knock: 3, lunge: 2.5 }),
  special: S({ id: 'fi_s', name: 'Flurry', style: 'thrust', windup: .22, active: .36, recovery: .45, damage: 3, stamina: 20, reach: .75, multi: 4, poise: 6, lunge: 3, cooldown: 8, hitStop: .02 }) };
