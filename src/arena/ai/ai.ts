import { ARMOR_SLOTS } from '../armor/armor';
import { dropUseful } from '../combat/modes';
import { getWeapon } from '../weapons/definitions';
import { clamp, dist2D, fwd, makeRng, rightOf, wrapAngle, yawTo } from '../core/math';
import type { Fighter } from '../combat/fighter';
import type { CombatWorld } from '../combat/world';
import { Intent, emptyIntent } from '../combat/types';
import { EVADE, EvadeKind, perfectLead } from '../combat/evade';

export type Difficulty = 'beginner' | 'easy' | 'normal' | 'hard' | 'expert' | 'master';
export const DIFFICULTIES: Difficulty[] = ['beginner', 'easy', 'normal', 'hard', 'expert', 'master'];
export const LEGACY_DIFFICULTY: Record<string, Difficulty> = { novice: 'beginner', warrior: 'normal', veteran: 'hard' };

/** Difficulty changes behaviour (perception, reactions, discipline), not HP or damage. */
interface Profile {
  reaction: number;      // seconds before it notices a telegraphed attack
  aggression: number;    // 0..1 how often it commits
  block: number;         // chance to defend a read attack by blocking
  parry: number;         // chance (given block) to time a parry
  dodge: number;         // chance to dodge a read attack
  staminaFloor: number;  // won't attack below this
  tactic: number;        // seconds between tactic changes
  mistake: number;       // chance per decision to do something dumb
  timing: number;        // std-dev (s) of its timing error on parries/evades; small = hits PERFECT windows
  punish: number;        // chance to punish a whiffed/recovering opponent
}
const PROFILES: Record<Difficulty, Profile> = {
  beginner: { reaction: 0.70, aggression: 0.28, block: 0.25, parry: 0.0,  dodge: 0.08, staminaFloor: 4,  tactic: 5.5, mistake: 0.32, timing: 0.20,  punish: 0.1 },
  easy:     { reaction: 0.52, aggression: 0.42, block: 0.40, parry: 0.04, dodge: 0.18, staminaFloor: 12, tactic: 4.5, mistake: 0.2,  timing: 0.14,  punish: 0.3 },
  normal:   { reaction: 0.36, aggression: 0.55, block: 0.55, parry: 0.15, dodge: 0.35, staminaFloor: 20, tactic: 4,   mistake: 0.12, timing: 0.09,  punish: 0.45 },
  hard:     { reaction: 0.25, aggression: 0.66, block: 0.66, parry: 0.32, dodge: 0.48, staminaFloor: 26, tactic: 3.2, mistake: 0.07, timing: 0.06,  punish: 0.62 },
  expert:   { reaction: 0.18, aggression: 0.75, block: 0.74, parry: 0.5,  dodge: 0.6,  staminaFloor: 30, tactic: 2.7, mistake: 0.035, timing: 0.03, punish: 0.8 },
  master:   { reaction: 0.12, aggression: 0.84, block: 0.82, parry: 0.7,  dodge: 0.72, staminaFloor: 34, tactic: 2.2, mistake: 0.012, timing: 0.01, punish: 0.92 },
};
type Tactic = 'pressure' | 'circle' | 'poke' | 'retreat' | 'bait';

/** AI produces the same Intent as a human; it never touches fighter internals except to read state. */
export class AIController {
  private p: Profile; private rng: () => number;
  private tactic: Tactic = 'circle'; private tacticT = 0; private strafe = 1; private strafeT = 0;
  private reactT = -1; private reaction: 'block' | 'dodge' | 'parry' | 'none' = 'none';
  private thinkT = 0;
  private lastPhase = ''; private err = 0; private evadeKind: EvadeKind = 'sidestep'; private crouchT = 0; private seen = new Set<number>();

  constructor(public me: Fighter, public difficulty: Difficulty, seed = 7) {
    this.p = PROFILES[difficulty]; this.rng = makeRng(seed + me.id * 131);
  }

  private world: CombatWorld | null = null;
  pressure: 'normal' | 'hunt' | 'allout' = 'normal'; private foeRef: Fighter | null = null;
  private vis = true; private coverCd = 0; private coverT = 0; private coverPos: { x: number; z: number } | null = null; private coverRolled = false;
  private static COVER: Record<string, number> = { beginner: 0.1, easy: 0.25, normal: 0.4, hard: 0.55, expert: 0.65, master: 0.7 };
  private healNeeded(me: Fighter) {
    const al = this.world ? this.world.alliesOf(me) : [];
    return me.health < me.maxHealth * 0.6 || al.some(a => a.health < a.maxHealth * 0.65 && Math.hypot(a.pos.x - me.pos.x, a.pos.z - me.pos.z) < 5.5);
  }
  think(w: CombatWorld, dt: number): Intent {
    this.world = w;
    const me = this.me, it = emptyIntent();
    this.coverCd -= dt; this.coverT -= dt;
    let foe = w.nearestEnemy(me);
    if (me.jailed) return it;
    if (w.mx) { const r = this.modeBehavior(w, me, foe, it); if (r) return r; }
    if (w.ctf) {                                                  // CTF: bots only react to enemies they can actually see, and ignore enemies sitting safe on their own half
      foe = w.enemiesOf(me).filter(o => !w.isSafe(o) && !o.jailed && !o.freed && (dist2D(o.pos, me.pos) < 3 || w.los(me.pos.x, me.pos.z, o.pos.x, o.pos.z))).sort((p, q) => dist2D(p.pos, me.pos) - dist2D(q.pos, me.pos))[0] ?? null;
      const carrying = w.ctf.flags[1 - me.team].carrier === me.id;
      if (w.buildOn && foe && (carrying || this.isGuard(w, me)) && me.stamina >= me.maxStamina * 0.9 && (me.action === 'idle') && dist2D(foe.pos, me.pos) > 2.5 && dist2D(foe.pos, me.pos) < 9 && this.rng() < 0.06) {
        it.faceYaw = yawTo(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z); it.lookYaw = it.faceYaw; it.build = 1; return this.finish(it, 5);      // wall off the chaser
      }
      const g = this.ctfGoal(w, me, foe);
      if (g && (!foe || g.run || me.freed)) {
        const gx = g.x - me.pos.x, gz = g.z - me.pos.z, gd = Math.hypot(gx, gz) || 1;
        it.faceYaw = yawTo(gx, gz); this.moveBy(it, gx / gd, gz / gd); it.sprint = gd > 5 && me.stamina > 20;
        if (foe && g.run && dist2D(foe.pos, me.pos) < 2.2 && me.action === 'idle' && this.rng() < 0.05) it.dodgePressed = true;
        return this.finish(it, gd);
      }
    }
    if (me.dead || !foe) return it;
    if (this.pressure === 'normal') { const seen = w.enemiesOf(me).filter(o => dist2D(o.pos, me.pos) < 3 || w.los(me.pos.x, me.pos.z, o.pos.x, o.pos.z)).sort((p, q) => dist2D(p.pos, me.pos) - dist2D(q.pos, me.pos))[0]; if (seen) foe = seen; }
    this.vis = w.los(me.pos.x, me.pos.z, foe.pos.x, foe.pos.z); this.foeRef = foe;
    const dx = foe.pos.x - me.pos.x, dz = foe.pos.z - me.pos.z, d = Math.hypot(dx, dz) || 0.001;
    const toFoe = yawTo(dx, dz);
    it.faceYaw = toFoe;
    const nx = dx / d, nz = dz / d;
    const wep = me.weapon;
    const reach = this.bestReach(me);
    const ranged = wep.grip === 'bow' || !wep.light[0].melee;

    this.tacticT -= dt; this.strafeT -= dt; this.thinkT -= dt;
    if (this.tacticT <= 0) {
      this.tacticT = this.p.tactic * (0.7 + this.rng() * 0.6);
      const r = this.rng();
      const low = (me.stamina < this.p.staminaFloor + 10 || me.health < 30) && this.pressure === 'normal';
      this.tactic = this.pressure !== 'normal' ? (ranged && d < 4 ? 'poke' : 'pressure') : ranged ? (d < 5 ? 'retreat' : 'poke')
        : low ? (r < 0.6 ? 'retreat' : 'circle')
        : r < this.p.aggression * 0.55 ? 'pressure' : r < 0.7 ? 'circle' : r < 0.85 ? 'bait' : 'poke';
    }
    if (!this.vis && d > 2.5 && this.pressure === 'normal' && this.coverT <= 0) this.tactic = 'pressure';          // walk round the wall instead of shooting into it
    if (this.strafeT <= 0) { this.strafeT = 1 + this.rng() * 2; this.strafe = this.rng() < 0.5 ? -1 : 1; }

    // ---- reactive defence: notice the attack after a reaction delay, choose parry / evade / block, then TIME it
    const foeAtk = foe.action === 'attack' && foe.attack ? foe.attack : null;
    const phaseKey = foeAtk ? foe.id + ':' + foe.comboIdx + ':' + foeAtk.move.id : '';
    const free = me.action === 'idle' || me.action === 'block';
    if (foeAtk && foeAtk.phase === 'windup' && phaseKey !== this.lastPhase && d < reach + foeAtk.move.reach + 1.8) {
      this.lastPhase = phaseKey; this.reactT = this.p.reaction * (0.8 + this.rng() * 0.5); this.err = this.gauss() * this.p.timing;
      const r = this.rng(), unp = foeAtk.move.unparryable;
      if (!foeAtk.move.melee) this.reaction = this.rng() < this.p.dodge ? 'dodge' : 'block';
      else if (!unp && me.defense.parryWindow > 0 && r < this.p.parry) this.reaction = 'parry';
      else if (r < this.p.parry + this.p.dodge * 0.8 || unp) this.reaction = this.rng() < this.p.dodge + 0.2 ? 'dodge' : 'none';
      else this.reaction = this.rng() < this.p.block ? 'block' : 'none';
      this.evadeKind = this.pickEvade(foeAtk.move.style, d, me);
    }
    if (!foeAtk) { this.lastPhase = ''; if (this.reaction === 'block') this.reaction = 'none'; }
    this.reactT -= dt;
    const left = foeAtk ? (foeAtk.phase === 'windup' ? foeAtk.dur - foeAtk.t : 0) + 0.03 : 99;   // seconds until the strike lands
    if (foeAtk && this.reactT <= 0 && free) {
      if (this.reaction === 'dodge') {
        if (left <= perfectLead(this.evadeKind) + this.err || foeAtk.phase !== 'windup') { it.dodgePressed = true; this.evadeMove(it, this.evadeKind, nx, nz); this.reaction = 'none'; }
      } else if (this.reaction === 'parry') {
        const win = me.defense.parryWindow;
        if (me.action !== 'block' && (left <= win * 0.3 + this.err || foeAtk.phase !== 'windup')) { it.blockHeld = true; it.blockPressed = true; this.reaction = 'block'; }
        else if (me.action === 'block') it.blockHeld = true;
      } else if (this.reaction === 'block' && left < 0.45) it.blockHeld = true;
    }
    if (me.action === 'block' && foeAtk && this.reaction === 'block') it.blockHeld = true;
    // duck under incoming arrows
    this.crouchT -= dt;
    for (const pr of w.projectiles) {
      if (pr.wave || pr.team === me.team || this.seen.has(pr.id)) continue;
      const rx = me.pos.x - pr.pos.x, rz = me.pos.z - pr.pos.z, dd = Math.hypot(rx, rz);
      if (dd < 14 && pr.vel.x * rx + pr.vel.z * rz > 0) { this.seen.add(pr.id); if (this.rng() < this.p.dodge + 0.15) this.crouchT = 0.2 + dd / 28; }
    }
    if (this.crouchT > 0 && free) { it.crouch = true; it.move.x = 0; it.move.z = 0; }
    if (this.seen.size > 64) this.seen.clear();
    if (it.blockHeld || it.dodgePressed) { if (!it.dodgePressed) this.moveBy(it, 0, 0); return this.finish(it, d); }
    if (it.crouch) return this.finish(it, d);
    // perfect window: land the empowered strike now
    if (me.perfectT > 0 && free) {
      if (d < reach + 0.6) { this.attackNow(it, me, foe, d, true); return this.finish(it, d); }
      this.moveBy(it, nx, nz, true); return this.finish(it, d);
    }

    // ---- punish: opponent recovering, staggered, or parried
    const foeVuln = foe.action === 'stagger' || (foeAtk?.phase === 'recovery') || foe.action === 'switch';
    const inRange = d < reach;
    if (foeVuln && free && this.rng() < this.p.punish * dt * 8) {
      if (inRange) { this.attackNow(it, me, foe, d); return this.finish(it, d); }
      this.moveBy(it, nx, nz, true);
      return this.finish(it, d);
    }
    // riposte after successful parry
    if (me.riposteT > 0 && free && d < reach + 0.5) { it.lightPressed = true; return this.finish(it, d); }

    // ---- low health: sometimes break line of sight behind cover and wait it out
    if (me.health > me.maxHealth * 0.45) this.coverRolled = false;
    if (this.pressure === 'normal' && free && me.health < me.maxHealth * 0.3 && !this.coverRolled && this.coverCd <= 0) {
      this.coverRolled = true;
      if (this.rng() < AIController.COVER[this.difficulty]) {
        let best: { x: number; z: number } | null = null, bd = 1e9;
        for (const c of w.arena.colliders) {
          if (c.h < 1.3) continue;
          const ux = c.x - foe.pos.x, uz = c.z - foe.pos.z, ul = Math.hypot(ux, uz) || 1, sx = c.x + ux / ul * (c.r + 1.0), sz = c.z + uz / ul * (c.r + 1.0);
          if (Math.hypot(sx, sz) > w.arena.radius - 1.5 || w.arena.colliders.some(o => o !== c && Math.hypot(sx - o.x, sz - o.z) < o.r + 0.7)) continue;
          const dd = Math.hypot(sx - me.pos.x, sz - me.pos.z); if (dd < bd && dd < 16) { bd = dd; best = { x: sx, z: sz }; }
        }
        if (best) { this.coverPos = best; this.coverT = 3.5 + this.rng() * 2; }
      }
    }
    if (this.coverT > 0 && this.coverPos && this.pressure === 'normal') {
      const cx = this.coverPos.x - me.pos.x, cz = this.coverPos.z - me.pos.z, cd = Math.hypot(cx, cz);
      if (cd > 0.8 && free) { this.moveBy(it, cx / cd, cz / cd, true); it.sprint = me.stamina > 15; return this.finish(it, d); }
      if (cd <= 0.8) { this.moveBy(it, 0, 0); if (d < 3.5 && foe.action === 'attack') it.blockHeld = true; if (this.healWeaponReady(me)) it.specialPressed = true; return this.finish(it, d); }
    } else if (this.coverPos) { this.coverPos = null; this.coverCd = 10; }

    // ---- tactic movement + attack decisions
    const ideal = ranged ? 8 : Math.max(1.6, reach * 0.85);
    switch (this.tactic) {
      case 'pressure': this.moveBy(it, nx, nz); if (d > ideal + 0.4) it.sprint = d > ideal + 3 && me.stamina > this.p.staminaFloor; break;
      case 'circle': { const s = rightOf(toFoe); const k = this.strafe; const push = d > ideal + 1 ? 0.7 : d < ideal - 0.6 ? -0.5 : 0; this.moveBy(it, s.x * k + nx * push, s.z * k + nz * push); break; }
      case 'bait': { const push = d > ideal + 1.6 ? 0.8 : d < ideal + 0.8 ? -0.6 : 0; this.moveBy(it, nx * push, nz * push); break; }
      case 'poke': { const push = d > ideal ? 0.8 : d < ideal - 0.5 ? -0.8 : 0; this.moveBy(it, nx * push, nz * push); break; }
      case 'retreat': { const s = rightOf(toFoe); this.moveBy(it, -nx * 0.8 + s.x * this.strafe * 0.4, -nz * 0.8 + s.z * this.strafe * 0.4); break; }
    }
    // keep off the wall
    const rr = Math.hypot(me.pos.x, me.pos.z);
    if (rr > 12.5) this.moveBy(it, -me.pos.x / rr, -me.pos.z / rr);

    // opportunistic jump (aerial dodge of ground waves)
    const wave = w.projectiles.find(pr => pr.wave && pr.team !== me.team && dist2D(pr.pos, me.pos) < 4);
    if (wave && free && this.rng() < 0.12 + this.p.dodge * 0.3) it.jumpPressed = true;

    // attack decision
    if (free && this.thinkT <= 0) {
      this.thinkT = (0.25 + this.rng() * 0.5) * (1.6 - this.p.aggression);
      const canAtk = me.stamina > this.p.staminaFloor && me.action !== 'block';
      const mistake = this.rng() < this.p.mistake;
      if (mistake && d < reach + 1) { this.moveBy(it, 0, 0); }
      else if (canAtk && (inRange || (this.vis && ranged && d > 3 && d < 14)) && this.rng() < this.p.aggression && this.tactic !== 'retreat') {
        this.attackNow(it, me, foe, d);
      }
    }
    // mid-combo continuation
    if (me.action === 'attack' && me.attack?.phase === 'recovery' && inRange && me.stamina > this.p.staminaFloor && this.rng() < this.p.aggression * dt * 3 && me.comboIdx < wep.light.length) it.lightPressed = true;
    // weapon switching when out of reach or bow at point blank
    if (free && me.action === 'idle' && this.rng() < dt * 0.15) {
      const slots = (['main', 'secondary', 'tertiary'] as const).map((k, i) => ({ id: me.loadout[k], n: (i + 1) as 1 | 2 | 3, k })).filter(o => o.k !== me.slot && o.id !== wep.id);
      const isR = (id: string) => !getWeapon(id).light[0].melee;
      const pick = slots.find(o => (ranged && d < 3 && !isR(o.id)) || (!ranged && d > 8 && isR(o.id)));
      if (pick) it.switchTo = pick.n;
    }
    return this.finish(it, d);
  }

  /** Roughly one bot in three on each team hangs back as a guard near its own flag. */
  private isGuard(w: CombatWorld, me: Fighter) { const ids = w.fighters.filter(o => o.team === me.team && !o.dead).map(o => o.id).sort((x, y) => x - y); return ids.length >= 3 && ids.indexOf(me.id) % 3 === 2; }
  /** Capture-the-flag objectives. Returns where to go and whether to ignore nearby enemies while doing it. */
  private ctfGoal(w: CombatWorld, me: Fighter, foe: Fighter | null): { x: number; z: number; run: boolean } | null {
    const c = w.ctf!; const side = me.team === 0 ? -1 : 1;
    const enemyFlag = c.flags[1 - me.team], myFlag = c.flags[me.team];
    if (me.freed) return { x: 0, z: side * 4, run: true };
    if (enemyFlag.carrier === me.id) return { x: myFlag.hx, z: side * (c.captureZ + 1), run: !foe || dist2D(foe.pos, me.pos) > 2.4 };
    const mates = w.fighters.filter(o => o.team === me.team && !o.jailed && !o.dead);
    const rank = (x: number, z: number) => mates.filter(o => Math.hypot(o.pos.x - x, o.pos.z - z) < Math.hypot(me.pos.x - x, me.pos.z - z)).length;
    const j = c.jails[me.team];
    if (w.fighters.some(o => o.team === me.team && o.jailed) && rank(j.x, j.z) === 0 && !this.isGuard(w, me)) return { x: j.x, z: j.z, run: !foe || dist2D(foe.pos, me.pos) > 4 };
    if (myFlag.carrier >= 0) { const car = w.fighters.find(o => o.id === myFlag.carrier); if (car && rank(car.pos.x, car.pos.z) < 2) return { x: car.pos.x, z: car.pos.z, run: false }; }
    if (myFlag.carrier < 0 && (myFlag.x !== myFlag.hx || myFlag.z !== myFlag.hz) && rank(myFlag.x, myFlag.z) === 0) return { x: myFlag.x, z: myFlag.z, run: !foe || dist2D(foe.pos, me.pos) > 4 };
    const attacker = !this.isGuard(w, me);
    if (enemyFlag.carrier >= 0) { const car = w.fighters.find(o => o.id === enemyFlag.carrier); if (car && car.team === me.team) return { x: car.pos.x - 0, z: car.pos.z + side * 0, run: false }; }
    if (attacker) return { x: enemyFlag.x, z: enemyFlag.z, run: !foe || dist2D(foe.pos, me.pos) > 6 };
    return { x: myFlag.hx + Math.sin(w.time * 0.3 + me.id) * 5, z: myFlag.hz - side * 4, run: false };      // defenders patrol in front of their own flag
  }
  private healWeaponReady(me: Fighter) { const sp = me.weapon.special; return me.specialCd <= 0 && me.stamina >= sp.stamina && sp.fx?.type === 'heal'; }
  private gauss() { return (this.rng() + this.rng() + this.rng() - 1.5) * 1.6; }
  private pickEvade(style: string, d: number, me: Fighter): EvadeKind {
    const skilled = this.p.timing < 0.1, r = this.rng();
    if (!skilled) return r < 0.5 ? 'backstep' : 'roll';
    if (style === 'thrust' || style === 'punch') return r < 0.7 ? 'sidestep' : 'cartwheel';
    if (style === 'sweep' || style === 'spin') return me.stamina > 30 && r < 0.6 ? 'backflip' : 'roll';
    if (d < 2) return r < 0.5 ? 'roll' : 'sideflip';
    return (['sidestep', 'cartwheel', 'backflip', 'sideflip'] as EvadeKind[])[Math.floor(r * 4)];
  }
  /** Convert an evade kind into a move direction in world space (relative to facing the foe), as RMB+WASD does for a human. */
  private evadeMove(it: Intent, kind: EvadeKind, nx: number, nz: number) {
    const rx = -nz, rz = nx, s = this.strafe; let x = 0, z = 0;
    switch (kind) {
      case 'roll': x = nx; z = nz; break; case 'backflip': case 'backstep': x = -nx; z = -nz; break; case 'sidestep': x = rx * s; z = rz * s; break;
      case 'cartwheel': x = nx * 0.7 + rx * s * 0.7; z = nz * 0.7 + rz * s * 0.7; break; case 'sideflip': x = -nx * 0.7 + rx * s * 0.7; z = -nz * 0.7 + rz * s * 0.7; break;
    }
    it.move.x = x; it.move.z = z; void EVADE;
  }
  private attackNow(it: Intent, me: Fighter, foe: Fighter, d: number, perfect = false) {
    const w = me.weapon, r = this.rng();
    // directional attack choice (W/A/S/D + attack for a human): better bots mix lunges, side-steps and retreating sweeps
    if (this.p.timing < 0.1 || perfect) {
      const nx = (foe.pos.x - me.pos.x) / (d || 1), nz = (foe.pos.z - me.pos.z) / (d || 1), rr = this.rng(), s = this.strafe;
      if (d > this.bestReach(me) * 0.75 || perfect) { it.move.x = nx; it.move.z = nz; }
      else if (foe.action === 'block' || rr < 0.35) { it.move.x = -nz * s; it.move.z = nx * s; }
      else if (rr < 0.5) { it.move.x = -nx; it.move.z = -nz; }
    }
    const isHeal = (m: { fx?: { type: string } }) => m.fx?.type === 'heal' || m.fx?.type === 'healbolt';
    if (perfect) { if (me.stamina > w.heavy.stamina * 0.6 && !isHeal(w.heavy)) it.heavyPressed = true; else it.lightPressed = true; return; }
    const sp = w.special;
    const specialReady = me.specialCd <= 0 && me.stamina >= sp.stamina && (sp.fx?.type !== 'pulse' || me.counterCharge >= 1);
    const needHeal = this.healNeeded(me);
    if (specialReady && (
      (sp.fx?.type === 'heal' && needHeal) ||
      (sp.fx?.type === 'ward' && (me.health < 70 || d < 4) && r < 0.5) ||
      (sp.fx?.type === 'burst' && d < (sp.fx.radius ?? 3) && r < 0.5) ||
      (sp.fx?.type === 'pulse' && d < (sp.fx.radius ?? 3)) ||
      ((sp.fx?.type === 'projectile' || sp.fx?.type === 'wave') && d > 3.5 && r < 0.45) ||
      (!sp.fx && d < w.light[0].reach + 1 && r < 0.3) ||
      (sp.lunge > 0 && d > 3 && r < 0.4))) { it.specialPressed = true; return; }
    const heavyOk = me.stamina > w.heavy.stamina + this.p.staminaFloor && (!isHeal(w.heavy) || needHeal);
    const foeBlocking = foe.action === 'block';
    if (heavyOk && ((foeBlocking && r < 0.55) || r < 0.2 + (1 - this.p.aggression) * 0.1)) it.heavyPressed = true;
    else it.lightPressed = true;
    // slightly bias toward the foe so thrusts lunge
  }

  private bestReach(me: Fighter) { const w = me.weapon; return w.light[0].reach + 0.7 + (w.light[0].lunge > 0 ? 0.6 : 0); }
  private moveBy(it: Intent, x: number, z: number, sprint = false) {
    const m = Math.hypot(x, z);
    if (m < 1e-4) { it.move.x = 0; it.move.z = 0; return; }
    const k = Math.min(1, m); it.move.x = (x / m) * k; it.move.z = (z / m) * k; if (sprint) it.sprint = true;
  }
  // @ts-expect-error kept from the original source; currently unused
  private sideStep(it: Intent, me: Fighter, nx: number, nz: number) {
    const s = this.strafe;
    it.move.x = -nz * s + nx * -0.2; it.move.z = nx * s + nz * -0.2;     // perpendicular to the foe, slightly back
    const m = Math.hypot(it.move.x, it.move.z) || 1; it.move.x /= m; it.move.z /= m;
  }
  private avoidSide = 0; private avoidT = 0; private stuckT = 0; private lastX = 0; private lastZ = 0; private unstick = 0;
  /** Steer around static obstacles that block the way (walls, pillars, trees) so large arenas never stall. */
  private avoid(it: Intent) {
    const w = this.world, me = this.me; if (!w) return;
    const mag = Math.hypot(it.move.x, it.move.z); if (mag < 0.1) { this.avoidT = 0; return; }
    const dx = it.move.x / mag, dz = it.move.z / mag;
    const ahead = (ux: number, uz: number, range: number) => {            // distance to the first obstacle along (ux,uz)
      let best = range;
      for (const c of w.arena.colliders) {
        const rx = c.x - me.pos.x, rz = c.z - me.pos.z, along = rx * ux + rz * uz; if (along < 0 || along > best) continue;
        if (Math.abs(rx * -uz + rz * ux) < c.r + 0.75) best = along;
      }
      return best;
    };
    // stuck detection: wanting to move but going nowhere (corner / long wall) -> slide sideways along the clearer side for a moment
    this.stuckT += 1 / 60;
    if (this.stuckT >= 1) {
      if (Math.hypot(me.pos.x - this.lastX, me.pos.z - this.lastZ) < 0.5 && mag > 0.5 && me.action === 'idle') {
        const pr = (a: number) => ahead(dx * Math.cos(a) - dz * Math.sin(a), dx * Math.sin(a) + dz * Math.cos(a), 9);
        this.avoidSide = pr(-1.57) >= pr(1.57) ? -1 : 1; this.unstick = 1.4;
      }
      this.stuckT = 0; this.lastX = me.pos.x; this.lastZ = me.pos.z;
    }
    if (this.unstick > 0) { this.unstick -= 1 / 60; const a = this.avoidSide * 1.75, cs = Math.cos(a), sn = Math.sin(a); it.move.x = (dx * cs - dz * sn) * mag; it.move.z = (dx * sn + dz * cs) * mag; it.sprint = false; return; }
    let hit = 0;
    if (ahead(dx, dz, 3.2) < 3.2) {
      const probe = (a: number) => ahead(dx * Math.cos(a) - dz * Math.sin(a), dx * Math.sin(a) + dz * Math.cos(a), 9);
      const l = probe(-1.0), r = probe(1.0); hit = l === r ? (this.rng() < 0.5 ? -1 : 1) : (l > r ? -1 : 1);
    }
    if (hit && this.avoidT <= 0) { this.avoidSide = hit; this.avoidT = 1.6; }
    if (this.avoidT > 0 && this.avoidSide) {
      const a = this.avoidSide * 1.15, cs = Math.cos(a), sn = Math.sin(a);
      it.move.x = (dx * cs - dz * sn) * mag; it.move.z = (dx * sn + dz * cs) * mag;
    }
  }
  /** Battle royale: loot and flee the storm. Lucky pillars: use items, cross the gap, grab the prize. Returns null to fall through to normal combat. */
  private itemCd = 2;
  private modeBehavior(w: CombatWorld, me: Fighter, foe: Fighter | null, it: Intent): Intent | null {
    const m = w.mx!, dFoe = foe ? dist2D(foe.pos, me.pos) : 999;
    const goTo = (x: number, z: number, run: boolean) => { const dx = x - me.pos.x, dz = z - me.pos.z, d = Math.hypot(dx, dz) || 1; it.faceYaw = yawTo(dx, dz); this.moveBy(it, dx / d, dz / d); it.sprint = run && me.stamina > 20; return this.finish(it, d); };
    if (me.chan && dFoe > 3) return this.finish(it, 5); // stand still while opening / picking up
    if (m.kind === 'br' && m.storm) {
      const s = m.storm, pre = s.t > 25, tx = pre ? s.nx : s.cx, tz = pre ? s.nz : s.cz, tr = pre ? s.nr : s.r;
      if (Math.hypot(me.pos.x - tx, me.pos.z - tz) > tr - 3 && dFoe > 3.5) return goTo(tx, tz, true);
      const gear = ['main', 'secondary', 'tertiary'].filter(k => (me.loadout as any)[k] !== 'fists').length + ARMOR_SLOTS.filter(k => me.armor[k].def.id.indexOf('_none') < 0).length;
      if (gear < 5 && dFoe > 7) {
        let best: { x: number; z: number } | null = null, bd = 60;
        for (const c of m.chests) if (!c.open) { const d = Math.hypot(c.x - me.pos.x, c.z - me.pos.z); if (d < bd) { bd = d; best = c; } }
        for (const dr of m.drops) if (dropUseful(me, dr)) { const d = Math.hypot(dr.x - me.pos.x, dr.z - me.pos.z); if (d < bd) { bd = d; best = dr; } }
        if (best) { if (bd < 2.0) { it.interact = true; return this.finish(it, bd); } return goTo(best.x, best.z, bd > 6); }
      }
    }
    if (m.kind === 'lucky') {
      this.itemCd -= 1 / 60;
      const first = me.items[0], c = m.chests[0];
      if (!c.open && Math.hypot(me.pos.x, me.pos.z) < 6) { if (Math.hypot(me.pos.x - c.x, me.pos.z - c.z) < 2.2) { it.interact = true; return this.finish(it, 1); } return goTo(c.x, c.z, false); }
      if (me.items.includes('titan') && this.itemCd <= 0 && dFoe < 9) { it.useItem = true; me.items = ['titan']; this.itemCd = 1; return this.finish(it, dFoe); }
      if (first && this.itemCd <= 0) {
        const cross = ['blink', 'leap', 'grapple', 'rocket', 'surge', 'skybridge'].includes(first), onEdge = this.edgeAhead(w, me, 3.2);
        const centerDir = yawTo(-me.pos.x, -me.pos.z), far = Math.hypot(me.pos.x, me.pos.z) > 9;
        if (cross && !c.open && far) {
          if (!onEdge) return goTo(me.pos.x * 0.8, me.pos.z * 0.8, false);       // walk toward the pillar edge facing the centre
          it.faceYaw = centerDir; it.useItem = true; this.itemCd = 3; return this.finish(it, 1);
        }
        const fight = ['galeburst', 'thunderclap', 'anchor', 'ward', 'windrun'].includes(first) && dFoe < 7, heal = first === 'heal' && me.health < me.maxHealth * 0.7;
        if (fight || heal || (!cross && this.itemCd < -4)) { it.useItem = true; this.itemCd = 2; return this.finish(it, dFoe); }
      }
    }
    return null;
  }
  /** True when the ground a few metres ahead (along our facing) is void. */
  private edgeAhead(w: CombatWorld, me: Fighter, dist: number) { return w.groundAt(me.pos.x + Math.sin(me.yaw) * dist, me.pos.z + Math.cos(me.yaw) * dist, me.pos.y + 0.5) < -1e8; }
  private aimErrT = 0; private aimErrYaw = 0; private aimErrPitch = 0;
  private static AIM_ERR: Record<string, number> = { beginner: 0.16, easy: 0.11, normal: 0.07, hard: 0.04, expert: 0.02, master: 0.008 };
  private finish(it: Intent, _d: number): Intent {
    if (this.world?.aim && this.foeRef) {                                            // manual-aim matches: bots aim with difficulty-scaled error, like a player would
      this.aimErrT -= 1 / 60; if (this.aimErrT <= 0) { const e = AIController.AIM_ERR[this.difficulty]; this.aimErrT = 0.35; this.aimErrYaw = this.gauss() * e; this.aimErrPitch = this.gauss() * e * 0.7; }
      const f = this.foeRef, dx = f.pos.x - this.me.pos.x, dz = f.pos.z - this.me.pos.z, d = Math.hypot(dx, dz) || 1;
      if (this.me.action === 'idle' || this.me.action === 'block' || this.me.attack?.phase === 'windup') it.faceYaw = yawTo(dx, dz) + this.aimErrYaw;
      it.aimPitch = Math.atan2(f.pos.y + 1.2 - (this.me.pos.y + 1.35), d) + this.aimErrPitch;
    }
    if (this.world?.arena.void && (it.move.x || it.move.z) && this.me.onGround) { const w = this.world, m = this.me, l = Math.hypot(it.move.x, it.move.z) || 1; if (w.groundAt(m.pos.x + it.move.x / l * 1.4, m.pos.z + it.move.z / l * 1.4, m.pos.y + 0.5) < -1e8) { it.move.x = 0; it.move.z = 0; it.sprint = false; } }   // bots never walk off a void edge
    this.avoidT -= 1 / 60;
    if (this.me.action === 'idle' || this.me.action === 'block') this.avoid(it);
    it.move.x = clamp(it.move.x, -1, 1); it.move.z = clamp(it.move.z, -1, 1);
    return it;
  }
}
export { fwd, wrapAngle };
