import { emoteByIndex } from '../game/cosmetics';
import { updateMode, interactChest, useItem, ModeState } from './modes';
import { groundHeight, type Platform } from '../arenas/surface';
import { ctfLayout, ctfSide } from '../arenas/spec';
import { V3, clamp, dist2D, fwd, makeRng, segSegDistSq, v3, wrapAngle, yawTo } from '../core/math';
import { ARMOR_SLOTS, ArmorSlot, pieceResist } from '../armor/armor';
import type { ArenaSpec } from '../arenas/spec';
import type { MoveDef } from '../weapons/types';
import { Fighter, Loadout } from './fighter';
import { swingPose } from './swing';
import { CombatEvent, HitSpec, Intent, emptyIntent } from './types';
import { stepMovement } from '../movement/controller';
import { EVADE, EvadeKind, classifyEvade } from './evade';

export interface Projectile {
  id: number; owner: number; team: number; pos: V3; prev: V3; vel: V3; radius: number; life: number; gravity: number;
  wave: boolean; spec: HitSpec; hit: Set<number>; dead: boolean; kind: 'arrow' | 'bolt' | 'wave' | 'knife' | 'boomerang' | 'chakram' | 'bullet' | 'orb' | 'heal';
  heal?: number; pierce?: boolean; ret?: number; homing?: number; age?: number;
}
type HitResult = 'hit' | 'block' | 'parry' | 'dodge' | 'guardbreak' | 'none';

const BODY_H = 1.75, BODY_R = 0.42;
const hurtTop = (f: Fighter) => (f.crouching ? 0.55 : BODY_H) * f.scale;   // crouching drops the hurtbox below arrow height
const PERFECT_MULT = 2.5;

/**
 * Authoritative combat simulation. No rendering, no DOM, no wall-clock: feed it intents + dt, read
 * events. Deterministic given the seed, which is what makes rollback/lockstep multiplayer feasible later.
 */
export class CombatWorld {
  fighters: Fighter[] = [];
  projectiles: Projectile[] = [];
  events: CombatEvent[] = [];
  hitStop = 0; time = 0;
  private rng: () => number; private nextProj = 1;
  constructor(public arena: ArenaSpec, seed = 1) {
    this.rng = makeRng(seed);
    this.arena = { ...arena, colliders: [...arena.colliders] }; this.baseColliders = this.arena.colliders.length;     // private copy: built pieces never leak into the shared arena spec
  }
  // ------------------------------------------------------------------ terrain: base ground, static platforms, built pieces
  pieces: Piece[] = []; private nextPiece = 1; private baseColliders = 0; private piecePlats: Platform[] = [];
  buildOn = false; aim = false; pieceLife = 60;
  /** Mode state (battle royale / giant hunt / lucky pillars) and global tuning. */
  mx: ModeState | null = null; dmgMult = 1; knockMult = 1;
  groundAt = (x: number, z: number, y: number) => groundHeight([this.arena.platforms ?? [], this.piecePlats], this.arena.void ? -Infinity : 0, x, z, y);
  private rebuildPieces() {
    this.arena.colliders.length = this.baseColliders; this.piecePlats = [];
    for (const p of this.pieces) {
      if (p.kind === 'floor') this.piecePlats.push({ k: 'box', x: p.x, z: p.z, hx: GRID / 2, hz: GRID / 2, y: p.y });
      else if (p.kind === 'ramp') this.piecePlats.push({ k: 'ramp', x: p.x, z: p.z, hx: GRID / 2, hz: GRID / 2, y: p.y, y1: p.y + LEVEL, dir: p.dir });
      else { const ax = p.dir % 2 === 0 ? 1 : 0; for (const k of [-1.3, 0, 1.3]) this.arena.colliders.push({ x: p.x + ax * k, z: p.z + (1 - ax) * k, r: 0.9, y0: p.y, h: p.y + LEVEL }); }
    }
  }
  /**
   * Fortnite-style building on an invisible 4 m grid (3 m levels). The target cell is whatever the look ray points at (snapped to the grid).
   * Rules: at your own level you can build walls, floors and ramps; at any other level only ramps that start a ramp from where you stand
   * (going down) or extend an existing ramp up/down. Shared by the preview (client) and the actual placement (host) so they always agree.
   */
  previewBuild(f: Fighter, kind: PieceKind, lookYaw: number, lookPitch: number): BuildTarget {
    const eyeY = f.pos.y + 1.5 * f.scale, cp = Math.cos(lookPitch), dx = Math.sin(lookYaw) * cp, dy = Math.sin(lookPitch), dz = Math.cos(lookYaw) * cp;
    let t = 0.8, hit = false;
    for (; t <= 8; t += 0.2) {
      const x = f.pos.x + dx * t, y = eyeY + dy * t, z = f.pos.z + dz * t, g = this.groundAt(x, z, y + 0.3);
      if ((g > -1e8 && y < g) || this.arena.colliders.some(c => Math.hypot(x - c.x, z - c.z) < c.r && y < c.h && y >= (c.y0 ?? 0) - 0.3)) { hit = true; break; }
    }
    const d = hit ? Math.max(0.8, t - 0.2) : 5.5, px = f.pos.x + dx * d, py = eyeY + dy * d, pz = f.pos.z + dz * d;
    const ix = Math.round(px / GRID), iz = Math.round(pz / GRID), dir = (Math.round(wrapAngle(lookYaw) / (Math.PI / 2)) + 4) % 4 as 0 | 1 | 2 | 3;
    const my = Math.round(f.pos.y / LEVEL), cands = [...new Set([Math.max(0, Math.round(py / LEVEL)), my])];
    let L = my, ok = false;
    for (const c of cands) if (this.canBuild(f, kind, ix, iz, c, dir)) { L = c; ok = true; break; }
    if (!ok) L = cands[0];
    const y = L * LEVEL;
    if (kind === 'wall') {                                           // snap to the cell edge nearest to the aimed point
      const ox = px - ix * GRID, oz = pz - iz * GRID, alongZ = Math.abs(oz) >= Math.abs(ox), sgn = (alongZ ? oz : ox) >= 0 ? 1 : -1;
      return { kind, x: alongZ ? ix * GRID : ix * GRID + sgn * GRID / 2, z: alongZ ? iz * GRID + sgn * GRID / 2 : iz * GRID, y, dir: alongZ ? 0 : 1, ok: ok && this.inBounds(ix * GRID, iz * GRID) };
    }
    return { kind, x: ix * GRID, z: iz * GRID, y, dir, ok: ok && this.inBounds(ix * GRID, iz * GRID) };
  }
  private inBounds(x: number, z: number) { return Math.hypot(x, z) <= this.arena.radius + (this.arena.void ? 40 : -1.5); }
  private canBuild(f: Fighter, kind: PieceKind, ix: number, iz: number, L: number, dir: number): boolean {
    if (L < 0 || L > 5 || Math.hypot(ix * GRID - f.pos.x, iz * GRID - f.pos.z) > 13) return false;
    const my = Math.round(f.pos.y / LEVEL);
    if (L === my) return true;                                       // anything at your own level
    if (kind !== 'ramp') return false;                               // nothing else above or below you
    const ux = dir === 1 ? 1 : dir === 3 ? -1 : 0, uz = dir === 0 ? 1 : dir === 2 ? -1 : 0, mx = Math.round(f.pos.x / GRID), mz = Math.round(f.pos.z / GRID);
    if (L === my - 1 && mx === ix - ux && mz === iz - uz) return true;   // start a downward ramp from the tile you stand on
    return this.pieces.some(r => r.kind === 'ramp' && r.dir === dir && (
      (Math.round(r.x / GRID) === ix + ux && Math.round(r.z / GRID) === iz + uz && r.y === (L + 1) * LEVEL) ||      // extend an existing ramp further down
      (Math.round(r.x / GRID) === ix - ux && Math.round(r.z / GRID) === iz - uz && r.y + LEVEL === L * LEVEL)));    // extend an existing ramp further up
  }
  buildPiece(f: Fighter, kind: PieceKind, lookYaw = f.yaw, lookPitch = 0): boolean {
    if (!this.buildOn || f.dead || f.jailed || f.freed || (f.action !== 'idle' && f.action !== 'block')) return false;
    const cost = this.ctf ? 1 : kind === 'wall' ? 0.5 : kind === 'floor' ? 0.35 : 0.45;
    if (f.stamina < f.maxStamina * Math.min(0.9, cost)) return false;
    const tg = this.previewBuild(f, kind, lookYaw, lookPitch); if (!tg.ok) return false;
    const { x, z, y: level, dir } = tg;
    if (this.pieces.some(p => p.kind === kind && p.x === x && p.z === z && p.y === level && (kind !== 'ramp' || p.dir === dir))) return false;
    if (kind !== 'floor' && this.fighters.some(o => o !== f && !o.dead && Math.hypot(o.pos.x - x, o.pos.z - z) < 1.5 && Math.abs(o.pos.y - level) < 2)) return false;
    f.stamina = Math.max(0, f.stamina - f.maxStamina * cost); f.staminaDelay = 2.5;
    const mine = this.pieces.filter(p => p.owner === f.id); if (mine.length >= 30) this.pieces.splice(this.pieces.indexOf(mine[0]), 1);
    this.pieces.push({ id: this.nextPiece++, kind, x, z, y: level, dir, t: this.ctf ? 22 : this.pieceLife, owner: f.id, team: f.team });
    this.rebuildPieces(); this.emit({ type: 'clang', pos: { x, y: level + 1, z }, weaponId: 'build' }); return true;
  }
  /** Place a piece without cost or mode checks (items such as the Sky Bridge). */
  addPiece(kind: PieceKind, x: number, z: number, y: number, dir: 0 | 1 | 2 | 3, life: number, owner: number, team: number) {
    if (this.pieces.some(p => p.kind === kind && p.x === x && p.z === z && p.y === y && (kind === 'floor' || p.dir === dir))) return;
    this.pieces.push({ id: this.nextPiece++, kind, x, z, y, dir, t: life, owner, team }); this.rebuildPieces();
  }
  /** Guests: replace the piece list from a host snapshot. */
  setPieces(list: { id: number; kind: PieceKind; x: number; z: number; y: number; dir: 0 | 1 | 2 | 3 }[]) { this.pieces = list.map(p => ({ ...p, t: 99, owner: -1, team: -1 })); this.rebuildPieces(); }
  private expirePieces(dt: number) {
    let ch = false; for (const p of this.pieces) { p.t -= dt; if (p.t <= 0) ch = true; }
    if (ch) { this.pieces = this.pieces.filter(p => p.t > 0); this.rebuildPieces(); }
  }

  add(name: string, team: number, loadout: Loadout, spawnIdx: number, spawn?: { x: number; z: number; yaw: number }): Fighter {
    const f = new Fighter(name, team, loadout, spawn ?? this.arena.spawns[spawnIdx % this.arena.spawns.length]);
    this.fighters.push(f); return f;
  }
  // ------------------------------------------------------------------ capture the flag
  ctf: CtfState | null = null; private hpSeen = new Map<number, number>();
  enableCtf(build = false) {
    this.buildOn = build;
    const L = ctfLayout(this.arena);
    this.ctf = { flags: [0, 1].map(t => ({ team: t, hx: L.flags[t].x, hz: L.flags[t].z, x: L.flags[t].x, z: L.flags[t].z, carrier: -1, dropT: 0 })), jails: L.jails, captureZ: L.captureZ, won: -1 };
  }
  /** Safe = standing on your own half in CTF: enemies cannot hurt you there. */
  isSafe(f: Fighter) { return !!this.ctf && f.pos.z * ctfSide(f.team) > 0.3; }
  private ctfEvent(sub: string, f: Fighter | null, pos: { x: number; z: number }) { this.emit({ type: 'ctf', pos: { x: pos.x, y: 0, z: pos.z }, attacker: f ? f.id : -1, weaponId: sub }); }
  private dropFlag(f: Fighter) {
    if (!this.ctf) return;
    for (const fl of this.ctf.flags) if (fl.carrier === f.id) { fl.carrier = -1; fl.x = f.pos.x; fl.z = f.pos.z; fl.dropT = 14; this.ctfEvent('drop', f, f.pos); }
  }
  private jail(f: Fighter, by: number) {
    const c = this.ctf!; this.dropFlag(f);
    const mates = this.fighters.filter(o => o.team === f.team && o.jailed).length, a = mates * 2.1;
    f.jailed = true; f.freed = false; f.health = f.maxHealth; f.stamina = f.maxStamina; f.action = 'idle'; f.attack = null; f.vel.x = f.vel.z = 0; f.lastHitBy = by;
    const j = c.jails[f.team]; f.jailX = j.x + Math.cos(a) * Math.min(1.4, 0.5 + mates * 0.25); f.jailZ = j.z + Math.sin(a) * Math.min(1.4, 0.5 + mates * 0.25); f.pos.x = f.jailX; f.pos.z = f.jailZ;
    this.ctfEvent('jail', f, f.pos);
  }
  private updateCtf(dt: number) {
    const c = this.ctf!; if (c.won >= 0) return;
    for (const f of this.fighters) {                                   // one tap: any damage at all sends a fighter to jail
      const prev = this.hpSeen.get(f.id) ?? f.health;
      if (!f.jailed && !f.freed && !f.dead && f.health < prev - 0.01) this.kill(f, f.lastHitBy);
      this.hpSeen.set(f.id, f.jailed ? f.maxHealth : f.health);
    }
    for (const fl of c.flags) {
      const car = fl.carrier >= 0 ? this.fighters.find(o => o.id === fl.carrier) : null;
      if (fl.carrier >= 0 && (!car || car.jailed || car.dead)) { fl.carrier = -1; fl.dropT = 14; }
      if (car && fl.carrier >= 0) { fl.x = car.pos.x; fl.z = car.pos.z; }
      else if (fl.x !== fl.hx || fl.z !== fl.hz) { fl.dropT -= dt; if (fl.dropT <= 0) { fl.x = fl.hx; fl.z = fl.hz; this.ctfEvent('return', null, { x: fl.hx, z: fl.hz }); } }
    }
    for (const f of this.fighters) {
      if (f.dead || f.jailed) continue;
      if (f.freed && f.pos.z * ctfSide(f.team) > 0.3) f.freed = false;
      for (const fl of c.flags) {
        const d = Math.hypot(f.pos.x - fl.x, f.pos.z - fl.z);
        if (fl.team !== f.team && fl.carrier < 0 && !f.freed && d < 1.5) { fl.carrier = f.id; this.ctfEvent('take', f, f.pos); }
        else if (fl.team === f.team && fl.carrier < 0 && (fl.x !== fl.hx || fl.z !== fl.hz) && d < 1.5) { fl.x = fl.hx; fl.z = fl.hz; this.ctfEvent('return', f, f.pos); }
      }
      const mine = c.flags[1 - f.team];
      if (mine.carrier === f.id && f.pos.z * ctfSide(f.team) >= c.captureZ) { c.won = f.team; this.ctfEvent('capture', f, f.pos); return; }
      // rescue: walk up to your team's jail on the enemy half
      const j = c.jails[f.team];
      if (!f.freed && Math.hypot(f.pos.x - j.x, f.pos.z - j.z) < 1.9) {
        let n = 0; for (const o of this.fighters) if (o.team === f.team && o.jailed) { o.jailed = false; o.freed = true; n++; }
        if (n) this.ctfEvent('free', f, j);
      }
    }
  }

  enemiesOf(f: Fighter) { return this.fighters.filter(o => o.team !== f.team && !o.dead); }
  nearestEnemy(f: Fighter): Fighter | null {
    let best: Fighter | null = null, bd = Infinity;
    for (const o of this.enemiesOf(f)) { const d = dist2D(f.pos, o.pos); if (d < bd) { bd = d; best = o; } }
    return best;
  }
  /** Line of sight: tall obstacles (walls, pillars, trees) block it; low cover does not. */
  los(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1e-6;
    for (const c of this.arena.colliders) {
      if (c.h < 1.3) continue;
      const t = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / l2)), px = ax + dx * t - c.x, pz = az + dz * t - c.z;
      if (px * px + pz * pz < c.r * c.r) return false;
    }
    return true;
  }
  emit(e: CombatEvent) { this.events.push(e); }

  // ------------------------------------------------------------------ main step
  step(rawDt: number, intents: Map<number, Intent>) {
    this.events.length = 0;
    let dt = Math.min(rawDt, 1 / 20);
    if (this.hitStop > 0) { this.hitStop -= rawDt; dt *= 0.03; }   // hit-stop: near-freeze, not a hard stop
    this.time += dt;
    for (const f of this.fighters) this.updateFighter(f, intents.get(f.id) ?? emptyIntent(), dt);
    this.updateProjectiles(dt);
    this.expirePieces(dt);
    if (this.ctf) this.updateCtf(dt);
    if (this.mx) updateMode(this, dt);
  }

  private updateFighter(f: Fighter, intent: Intent, dt: number) {
    f.aimPitch = intent.aimPitch || 0;
    if (f.jailed) { f.pos.x = f.jailX; f.pos.z = f.jailZ; f.vel.x = f.vel.z = 0; f.action = 'idle'; f.yaw = f.jailX < 0 ? 1.57 : -1.57; return; }
    if (this.mx && !f.dead) { if (intent.interact) interactChest(this, f); if (intent.useItem) useItem(this, f); }
    if (intent.build) this.buildPiece(f, intent.build === 1 ? 'wall' : intent.build === 2 ? 'floor' : 'ramp', intent.lookYaw, intent.lookPitch);
    if (f.freed) { intent = { ...intent, lightPressed: false, heavyPressed: false, specialPressed: false }; }
    if (f.emote) { f.emoteT += dt; const ed = emoteByIndex(f.emote); if (f.dead || f.action !== 'idle' || !f.onGround || Math.hypot(intent.move.x, intent.move.z) > 0.2 || intent.jumpPressed || intent.dodgePressed || intent.lightPressed || intent.heavyPressed || intent.specialPressed || intent.blockHeld || (!f.emoteLoop && (!ed || f.emoteT > ed.dur))) { f.emote = 0; f.emoteT = 0; } }
    else if (intent.emote && !f.dead && f.action === 'idle' && f.onGround && emoteByIndex(intent.emote)) { f.emote = intent.emote; f.emoteT = 0; }
    if (f.dead) { stepMovement(f, intent, dt, this.arena, this.fighters, this.groundAt); return; }
    f.perfectT -= dt; f.actT += dt; f.staminaDelay -= dt; f.parryT -= dt; f.riposteT -= dt; f.specialCd -= dt; f.blockCd -= dt; f.comboT -= dt; f.poiseDelay -= dt;
    const s = f.st;
    s.chillT -= dt; s.shockT -= dt; s.hasteT -= dt; s.wardT -= dt; s.burnT -= dt;
    if (s.wardT <= 0) s.wardHp = 0;
    if (s.burnT > 0) { f.health -= s.burn * dt; if (f.health <= 0) { this.kill(f, f.lastHitBy); return; } }
    if (f.buffer) { f.buffer.t -= dt; if (f.buffer.t <= 0) f.buffer = null; }
    if (f.comboT <= 0 && f.action === 'idle') f.comboIdx = 0;
    if (f.poiseDelay <= 0) f.poise = Math.min(f.maxPoise, f.poise + 22 * dt);
    if (f.staminaDelay <= 0 && !f.sprinting) {
      const regen = f.staminaRegen * (f.action === 'block' ? 0.4 : f.action === 'attack' ? 0.3 : 1);
      f.stamina = Math.min(f.maxStamina, f.stamina + regen * dt);
    }

    if (f.action !== 'idle' && f.action !== 'block') f.crouching = false;
    switch (f.action) {
      case 'idle': case 'block': this.updateFree(f, intent); break;
      case 'attack': this.updateAttack(f, intent, dt); break;
      case 'dodge': f.dodgeT -= dt; if (f.dodgeT <= 0) { f.action = 'idle'; f.actT = 0; } break;
      case 'stagger': f.staggerT -= dt; if (f.staggerT <= 0) { f.action = 'idle'; f.actT = 0; } break;
      case 'switch': f.switchT -= dt; if (f.switchT <= 0) { f.action = 'idle'; f.actT = 0; } break;
    }
    if (f.dead) return;
    const mv = stepMovement(f, intent, dt, this.arena, this.fighters, this.groundAt);
    if (f.pos.y < -22 && !f.dead) { this.kill(f, f.lastHitBy); return; }                         // fell into the void
    if (mv.jumped) this.emit({ type: 'jump', pos: { ...f.pos }, attacker: f.id });
    if (mv.landed) this.emit({ type: 'land', pos: { ...f.pos }, attacker: f.id });
    if (f.onGround && f.action !== 'dodge') {
      f.stepAcc += Math.hypot(f.vel.x, f.vel.z) * dt;
      if (f.stepAcc > (f.sprinting ? 2.3 : 1.6)) { f.stepAcc = 0; this.emit({ type: 'step', pos: { ...f.pos }, attacker: f.id }); }
    }
  }

  // ------------------------------------------------------------------ idle / block decisions
  private updateFree(f: Fighter, intent: Intent) {
    f.crouching = intent.crouch && f.onGround && !intent.sprint;
    if (intent.switchTo) { if (this.startSwitch(f, intent.switchTo)) return; }
    if (intent.dodgePressed && this.startDodge(f, intent)) return;
    if (intent.heavyPressed && this.startAttack(f, 'heavy', intent)) return;
    if (intent.specialPressed && this.startAttack(f, 'special', intent)) return;
    if (intent.lightPressed && this.startAttack(f, 'light', intent)) return;
    if (intent.blockHeld && f.weapon.grip !== 'bow' || (intent.blockHeld && f.weapon.grip === 'bow')) {
      if (f.action !== 'block') {
        f.action = 'block'; f.actT = 0;
        if (intent.blockPressed && f.blockCd <= 0) { f.parryT = f.defense.parryWindow; f.blockCd = 0.45; }   // anti-spam: parry window can't be re-armed instantly
      }
    } else if (f.action === 'block') { f.action = 'idle'; f.actT = 0; }
  }

  private startSwitch(f: Fighter, to: 1 | 2 | 3 | 4): boolean {
    const order = ['main', 'secondary', 'tertiary'] as const;
    const target = to === 4 ? order[(order.indexOf(f.slot) + 1) % 3] : order[to - 1];
    if (target === f.slot) return false;
    f.slot = target; f.action = 'switch'; f.switchT = 0.35; f.actT = 0; f.comboIdx = 0; f.comboT = 0; f.attack = null; f.buffer = null; f.parryT = 0;
    this.emit({ type: 'switch', pos: { ...f.pos }, attacker: f.id, weaponId: f.weapon.id });
    return true;
  }

  private startDodge(f: Fighter, intent: Intent): boolean {
    const mag = Math.hypot(intent.move.x, intent.move.z);
    const along = mag > 0.2 ? (intent.move.x * f.forward.x + intent.move.z * f.forward.z) / mag : 0;
    const lateral = mag > 0.2 ? (intent.move.x * f.right.x + intent.move.z * f.right.z) / mag : 0;
    const kind: EvadeKind = mag < 0.2 ? 'backstep' : classifyEvade(along, lateral), E = EVADE[kind];
    if (f.stamina < E.cost || !f.onGround) return false;
    f.spendStamina(E.cost, 0.7);
    f.dodgeKind = kind; f.dodgeBack = kind === 'backstep' || kind === 'backflip' || kind === 'sideflip';
    if (kind === 'backstep') { f.dodgeDirX = -f.forward.x; f.dodgeDirZ = -f.forward.z; } else { f.dodgeDirX = intent.move.x / mag; f.dodgeDirZ = intent.move.z / mag; }
    f.dodgeDur = E.dur; f.dodgeT = E.dur; f.dodgeI0 = E.i0; f.dodgeI1 = E.i1; f.dodgePE = E.perfectEnd; f.dodgeSpeed = E.speed;
    f.action = 'dodge'; f.actT = 0; f.crouching = false;
    f.attack = null; f.comboIdx = 0; f.comboT = 0; f.parryT = 0; f.buffer = null;
    this.emit({ type: 'dodge', pos: { ...f.pos }, attacker: f.id, dir: v3(f.dodgeDirX, 0, f.dodgeDirZ), weaponId: kind });
    return true;
  }

  // ------------------------------------------------------------------ attacks
  private startAttack(f: Fighter, kind: 'light' | 'heavy' | 'special', intent: Intent): boolean {
    const w = f.weapon;
    let move: MoveDef; let idx = 0;
    if (kind === 'light') { idx = (f.comboT > 0 ? f.comboIdx : 0) % w.light.length; move = w.light[idx]; }
    else move = kind === 'heavy' ? w.heavy : w.special;
    if (kind === 'special') {
      if (f.specialCd > 0) return false;
      if (move.fx?.type === 'pulse' && f.counterCharge < 1) return false;
    }
    if (f.stamina < move.stamina * 0.6) return false;

    // directional variants (W/A/S/D + attack): forward = lunging thrust, back = retreating sweep, sideways = side-stepping wide slash
    const mag = Math.hypot(intent.move.x, intent.move.z);
    const along = mag > 0.3 ? (intent.move.x * f.forward.x + intent.move.z * f.forward.z) / mag : 0;
    const lateral = mag > 0.3 ? (intent.move.x * f.right.x + intent.move.z * f.right.z) / mag : 0;
    const bladed = move.melee && (move.style === 'slash' || move.style === 'diag');
    let shift: { x: number; z: number } | undefined;
    if (move.melee && kind !== 'special' && mag > 0.3) {
      if (Math.abs(along) >= Math.abs(lateral)) {
        if (along > 0) move = { ...move, lunge: Math.max(move.lunge, kind === 'heavy' ? 4.5 : 3.5), damage: move.damage * 1.08, ...(bladed && w.grip !== 'dual' && kind === 'light' ? { style: 'thrust' as const, radius: Math.min(move.radius, 0.15) } : {}) };
        else { move = { ...move, style: bladed ? 'sweep' : move.style, arc: move.arc * 1.25, knock: move.knock * 1.3, damage: move.damage * 0.95 }; shift = { x: -f.forward.x * 2.6, z: -f.forward.z * 2.6 }; }
      } else {
        const sg = lateral > 0 ? 1 : -1;
        move = { ...move, arc: move.arc * 1.35, reach: move.reach * 1.05, damage: move.damage * 1.05, poise: move.poise * 1.1 };
        shift = { x: f.right.x * sg * 3, z: f.right.z * sg * 3 };
      }
    }
    const sign = lateral > 0.45 ? -1 : lateral < -0.45 ? 1 : (idx % 2 === 0 ? 1 : -1);
    const handSide = w.grip === 'shield' ? -1 : (w.grip === 'dual' || w.grip === 'gauntlet') ? (idx % 2 === 0 ? 1 : -1) : 1;

    const perfect = f.perfectT > 0; if (perfect) { f.perfectT = 0; f.riposteT = 0; }
    const riposte = !perfect && f.riposteT > 0 && move.melee; if (riposte) f.riposteT = 0;
    const dur = (move.windup * (perfect ? 0.7 : riposte ? 0.75 : 1)) / f.attackSpeed;
    let spec = this.specFor(f, move, riposte);
    if (perfect) spec = { ...spec, damage: spec.damage * PERFECT_MULT, poise: spec.poise * 2 + 30, knock: spec.knock * 1.6, armorPierce: Math.min(1, spec.armorPierce + 0.45), armorBreak: spec.armorBreak * 2, unparryable: true, hitStop: spec.hitStop + 0.08, heavy: true, perfect: true };
    f.spendStamina(move.stamina, 0.9);
    f.action = 'attack'; f.actT = 0; f.parryT = 0; f.buffer = null;
    f.attack = { move, weapon: w, phase: 'windup', t: 0, dur, sign, handSide, hit: new Set(), spec, riposte, lastP: 0, group: 0, lunged: false, clanged: false, shift, perfect };
    f.comboIdx = kind === 'light' ? idx + 1 : 0; f.comboT = 99;
    if (kind === 'special') { f.specialCd = move.cooldown; this.emit({ type: 'special', pos: { ...f.pos }, attacker: f.id, weaponId: w.id, element: w.element }); }
    if (riposte) this.emit({ type: 'riposte', pos: { ...f.pos }, attacker: f.id });
    return true;
  }

  private specFor(f: Fighter, m: MoveDef, riposte: boolean): HitSpec {
    const w = f.weapon;
    const pw = f.power * this.dmgMult;
    return { damage: m.damage * (riposte ? 1.5 : 1) * pw, type: w.damageType, poise: m.poise * f.power, knock: m.knock * this.knockMult * f.knockPow, armorPierce: m.armorPierce, armorBreak: m.armorBreak,
      unparryable: m.unparryable, hitStop: m.hitStop, heavy: m.kind !== 'light', element: w.element, onHit: w.onHit, weaponId: w.id, ranged: !m.melee, riposte, perfect: false, lifesteal: m.lifesteal, pull: m.pull };
  }

  private updateAttack(f: Fighter, intent: Intent, dt: number) {
    const a = f.attack; if (!a) { f.action = 'idle'; return; }
    // buffer next input; allow dodge / block cancels late in recovery
    if (intent.lightPressed) f.buffer = { kind: 'light', t: 0.28 };
    else if (intent.heavyPressed) f.buffer = { kind: 'heavy', t: 0.28 };
    else if (intent.specialPressed) f.buffer = { kind: 'special', t: 0.28 };
    const prog = a.t / a.dur;
    if (a.phase === 'recovery') {
      if (intent.dodgePressed && prog > 0.35 && this.startDodge(f, intent)) return;
      if (intent.blockPressed && prog > 0.5) { f.attack = null; f.action = 'idle'; f.comboT = 0; this.updateFree(f, intent); return; }
      if (f.buffer && prog >= 0.55) { const b = f.buffer; f.attack = null; f.action = 'idle'; if (this.startAttack(f, b.kind, intent)) return; }
    }
    a.t += dt;
    if (a.phase === 'windup' && a.t >= a.dur) {
      a.phase = 'active'; a.t = 0; a.dur = a.move.active / f.attackSpeed; a.lastP = 0; a.group = 0;
      this.onActiveStart(f, a.move);
    } else if (a.phase === 'active') {
      const p1 = clamp(a.t / a.dur, 0, 1);
      if (a.move.melee) this.sweepTest(f, a.lastP, p1);
      a.lastP = p1;
      if (a.t >= a.dur || a.clanged) { a.phase = 'recovery'; a.t = 0; a.dur = (a.move.recovery + (a.clanged ? 0.25 : 0)) / f.attackSpeed; }
    } else if (a.phase === 'recovery' && a.t >= a.dur) {
      f.attack = null; f.action = 'idle'; f.actT = 0; f.comboT = 0.3;
    }
  }

  private onActiveStart(f: Fighter, m: MoveDef) {
    const a = f.attack!;
    if (m.lunge > 0 && !a.lunged) { f.vel.x += f.forward.x * m.lunge; f.vel.z += f.forward.z * m.lunge; a.lunged = true; if (m.lunge >= 6) this.emit({ type: 'dash', pos: { ...f.pos }, attacker: f.id, element: f.weapon.element }); }
    if (a.shift) { f.vel.x += a.shift.x; f.vel.z += a.shift.z; }
    this.emit({ type: 'swing', pos: { ...f.pos }, attacker: f.id, weaponId: f.weapon.id, element: f.weapon.element, heavy: m.kind !== 'light' });
    const fx = m.fx; if (!fx) return;
    const spec = a.spec;
    switch (fx.type) {
      case 'projectile': {
        const n = fx.count ?? 1;
        for (let i = 0; i < n; i++) { const p = this.spawnProjectile(f, spec, fx.speed ?? 30, (i - (n - 1) / 2) * (fx.spread ?? 0), fx.radius ?? 0.12, fx.gravity ?? 0, fx.life ?? 2, false, (fx.shape ?? (spec.ranged ? 'arrow' : 'bolt')) as Projectile['kind']); p.pierce = fx.pierce; p.homing = fx.homing; if (fx.boomerang) p.ret = (fx.life ?? 2) * 0.5; }
        break;
      }
      case 'heal': this.healArea(f, fx.amount ?? 20, fx.radius ?? 4, fx.ward, fx.dur); break;
      case 'healbolt': {
        const allies = this.alliesOf(f);
        if (!allies.length) { this.healFighter(f, f, (fx.amount ?? 15)); break; }
        const p = this.spawnProjectile(f, { ...spec, damage: 0, poise: 0 }, fx.speed ?? 16, 0, fx.radius ?? 0.5, 0, fx.life ?? 2, false, 'heal', true); p.heal = fx.amount ?? 15; p.pierce = false; break;
      }
      case 'wave': this.spawnProjectile(f, spec, fx.speed ?? 12, 0, fx.radius ?? 0.9, 0, fx.life ?? 1.2, true, 'wave'); this.emit({ type: 'wave', pos: { ...f.pos }, attacker: f.id, element: f.weapon.element }); break;
      case 'burst': this.aoe(f, { ...spec, ranged: false }, fx.radius ?? 3, false); break;
      case 'pulse': {
        const charge = f.counterCharge; f.counterCharge = 0;
        this.aoe(f, { ...spec, damage: spec.damage + 8 * charge, poise: spec.poise + 15 * charge }, fx.radius ?? 3, true); break;
      }
      case 'ward':
        if (fx.ward) { f.st.wardHp = fx.ward; f.st.wardT = fx.dur ?? 4; }
        if (fx.haste) { f.st.haste = fx.haste; f.st.hasteT = fx.dur ?? 3; }
        this.emit({ type: 'ward', pos: { ...f.pos }, attacker: f.id, element: f.weapon.element }); break;
    }
  }

  /** World-space weapon segment (grip -> tip) for a given swing progress. Shared basis with the animator. */
  weaponSegment(f: Fighter, p: number): { a: V3; b: V3 } | null {
    const at = f.attack; if (!at) return null;
    const pose = swingPose(at.move, 'active', p, at.sign);
    const spin = at.move.style === 'spin';
    const sc = f.scale, lx = (spin ? 0 : 0.32 * at.handSide) * sc, ly = 1.25 * (1 + (sc - 1) * 0.3), lz = (spin ? 0.1 : 0.3) * sc;
    const len = at.move.reach * pose.extend * sc;
    const fw = f.forward, rt = f.right;
    const toWorld = (x: number, y: number, z: number): V3 => ({ x: f.pos.x + rt.x * x + fw.x * z, y: f.pos.y + y, z: f.pos.z + rt.z * x + fw.z * z });
    return { a: toWorld(lx, ly, lz), b: toWorld(lx + pose.dx * len, ly + pose.dy * len, lz + pose.dz * len) };
  }

  /** Swept hit test across the swing interval [p0,p1] (4 sub-samples so fast swings cannot tunnel). */
  private sweepTest(f: Fighter, p0: number, p1: number) {
    const a = f.attack!, m = a.move, foes = this.enemiesOf(f);
    const N = 4;
    for (let i = 1; i <= N; i++) {
      const p = p0 + (p1 - p0) * (i / N);
      if (m.multi > 1) { const g = Math.min(m.multi - 1, Math.floor(p * m.multi)); if (g !== a.group) { a.group = g; a.hit.clear(); } }
      const seg = this.weaponSegment(f, p); if (!seg) return;
      // environment: weapon strikes a pillar/brazier => clang and a punished recovery
      if (m.style !== 'bash') for (const c of this.arena.colliders) {
        if (seg.b.y < c.h && Math.hypot(seg.b.x - c.x, seg.b.z - c.z) < c.r) {
          a.clanged = true; this.emit({ type: 'clang', pos: { ...seg.b }, attacker: f.id, weaponId: a.weapon.id }); return;
        }
      }
      for (const t of foes) {
        if (a.hit.has(t.id)) continue;
        const base = { x: t.pos.x, y: t.pos.y, z: t.pos.z }, top = { x: t.pos.x, y: t.pos.y + hurtTop(t), z: t.pos.z };
        const rad = m.radius * (1 + (f.scale - 1) * 1.2) + BODY_R * t.scale;
        if (segSegDistSq(seg.a, seg.b, base, top) <= rad * rad) {
          a.hit.add(t.id);
          const hp = { x: (seg.b.x + t.pos.x) / 2, y: clamp(seg.b.y, t.pos.y + 0.2, t.pos.y + BODY_H * t.scale), z: (seg.b.z + t.pos.z) / 2 };
          this.resolveHit(f, t, a.spec, hp, f.pos);
        }
      }
    }
  }

  // ------------------------------------------------------------------ projectiles / area
  private spawnProjectile(f: Fighter, spec: HitSpec, speed: number, yawOff: number, radius: number, gravity: number, life: number, wave: boolean, kind: Projectile['kind'], allyAim = false): Projectile {
    let yaw = f.yaw, vy = 0;
    const foe = allyAim ? (this.alliesOf(f).sort((a, b) => dist2D(a.pos, f.pos) - dist2D(b.pos, f.pos))[0] ?? null) : this.nearestEnemy(f);
    if (foe && !wave && !this.aim) {            // aim assist (off in manual-aim matches: you shoot where the crosshair points): snap to a target inside ~35 degrees
      const dx = foe.pos.x - f.pos.x, dz = foe.pos.z - f.pos.z, d = Math.hypot(dx, dz);
      if (Math.abs(wrapAngle(yawTo(dx, dz) - f.yaw)) < 0.6 && d > 0.1) { yaw = yawTo(dx, dz); vy = ((foe.pos.y + 1.2) - (f.pos.y + 1.35)) / (d / speed) + 0.5 * gravity * (d / speed); }
    }
    yaw += yawOff; const d = fwd(yaw);
    let hs = speed; if (this.aim && !wave) { const pc = f.aimPitch; vy = Math.sin(pc) * speed; hs = Math.cos(pc) * speed; }
    const pos = wave ? v3(f.pos.x + d.x * 1.2, f.pos.y + 0.3, f.pos.z + d.z * 1.2) : v3(f.pos.x + d.x * 0.6 * f.scale, f.pos.y + 1.35 * f.scale, f.pos.z + d.z * 0.6 * f.scale);
    const pr: Projectile = { id: this.nextProj++, owner: f.id, team: f.team, pos, prev: { ...pos }, vel: v3(d.x * hs, wave ? 0 : vy, d.z * hs), radius: radius * (1 + (f.scale - 1) * 0.6), life, gravity, wave, spec: { ...spec }, hit: new Set(), dead: false, kind, age: 0 };
    this.projectiles.push(pr);
    this.emit({ type: 'projectile', pos: { ...pos }, attacker: f.id, element: spec.element, dir: v3(d.x, 0, d.z), weaponId: spec.weaponId });
    return pr;
  }

  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      p.prev = { ...p.pos }; p.age = (p.age ?? 0) + dt;
      const own = this.fighters.find(q => q.id === p.owner);
      if (p.ret !== undefined && own && !own.dead) {                      // boomerang / chakram: fly out, turn, come home
        if (p.ret > 0) p.ret -= dt; else {
          if (p.ret > -1) { p.ret = -2; p.hit.clear(); }
          const dx = own.pos.x - p.pos.x, dz = own.pos.z - p.pos.z, dl = Math.hypot(dx, dz) || 1, sp = Math.hypot(p.vel.x, p.vel.z) || 14;
          p.vel.x = dx / dl * sp; p.vel.z = dz / dl * sp; p.vel.y = (own.pos.y + 1.3 - p.pos.y) * 3;
          if (dl < 0.9) { p.dead = true; continue; }
        }
      } else if (p.homing && !p.heal) {
        const foe = own ? this.nearestEnemy(own) : null;
        if (foe) { const dx = foe.pos.x - p.pos.x, dz = foe.pos.z - p.pos.z, sp = Math.hypot(p.vel.x, p.vel.z), a = wrapAngle(Math.atan2(dx, dz) - Math.atan2(p.vel.x, p.vel.z)), na = Math.atan2(p.vel.x, p.vel.z) + clamp(a, -p.homing * dt, p.homing * dt); p.vel.x = Math.sin(na) * sp; p.vel.z = Math.cos(na) * sp; }
      }
      p.vel.y -= p.gravity * dt; p.pos.x += p.vel.x * dt; p.pos.y += p.vel.y * dt; p.pos.z += p.vel.z * dt; p.life -= dt;
      if (p.life <= 0 || Math.hypot(p.pos.x, p.pos.z) > this.arena.radius + 2 || (!p.wave && p.pos.y < this.groundAt(p.pos.x, p.pos.z, p.pos.y + 0.7))) { p.dead = true; continue; }
      for (const c of this.arena.colliders) if (p.pos.y < c.h && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < c.r + p.radius) { p.dead = true; this.emit({ type: 'clang', pos: { ...p.pos } }); break; }
      if (p.dead) continue;
      const owner = this.fighters.find(f => f.id === p.owner);
      if (p.heal) {                                                          // healing bolt: only ever helps teammates
        for (const t of this.fighters) if (t.team === p.team && t.id !== p.owner && !t.dead && segSegDistSq(p.prev, p.pos, t.pos, v3(t.pos.x, t.pos.y + 1.6, t.pos.z)) <= (p.radius + BODY_R * t.scale) ** 2) { this.healFighter(owner ?? t, t, p.heal); p.dead = true; break; }
        continue;
      }
      for (const t of this.fighters) {
        if (t.team === p.team || t.dead || p.hit.has(t.id)) continue;
        let touch: boolean;
        if (p.wave) touch = t.pos.y < 0.8 && dist2D(p.pos, t.pos) < p.radius + BODY_R * t.scale;            // ground wave: jump it
        else touch = segSegDistSq(p.prev, p.pos, t.pos, v3(t.pos.x, t.pos.y + hurtTop(t), t.pos.z)) <= (p.radius + BODY_R * t.scale) ** 2;
        if (!touch) continue;
        p.hit.add(t.id);
        const r = this.resolveHit(owner ?? null, t, p.spec, { ...p.pos }, owner ? owner.pos : p.prev, true);
        if (r !== 'dodge' && !p.pierce && p.ret === undefined) { p.dead = true; break; }
      }
    }
    this.projectiles = this.projectiles.filter(p => !p.dead);
  }

  alliesOf(f: Fighter): Fighter[] { return this.fighters.filter(o => o !== f && !o.dead && o.team === f.team); }
  /** Healing never touches opponents and never exceeds max health. */
  healFighter(src: Fighter, t: Fighter, amt: number) {
    if (t.dead || t.team !== src.team) return 0;
    const g = Math.min(amt, t.maxHealth - t.health); if (g <= 0) return 0;
    t.health += g; this.emit({ type: 'heal', pos: { ...t.pos }, attacker: src.id, target: t.id, dmg: g }); return g;
  }
  healArea(f: Fighter, amt: number, radius: number, ward?: number, dur?: number) {
    this.emit({ type: 'burst', pos: { ...f.pos }, attacker: f.id, element: 'light', radius });
    const al = this.alliesOf(f);
    this.healFighter(f, f, al.length ? amt * 0.5 : amt);                 // FFA / no allies: self only
    for (const a of al) if (dist2D(a.pos, f.pos) <= radius) this.healFighter(f, a, amt);
    if (ward) for (const a of [f, ...al]) if (a === f || dist2D(a.pos, f.pos) <= radius) { a.st.wardHp = Math.max(a.st.wardHp, ward); a.st.wardT = Math.max(a.st.wardT, dur ?? 4); }
  }

  private aoe(f: Fighter, spec: HitSpec, radius: number, shove: boolean) {
    this.emit({ type: shove ? 'pulse' : 'burst', pos: { ...f.pos }, attacker: f.id, element: spec.element, radius });
    for (const t of this.enemiesOf(f)) {
      if (dist2D(f.pos, t.pos) > radius + BODY_R * t.scale || Math.abs(t.pos.y - f.pos.y) > 1.6) continue;
      this.resolveHit(f, t, spec, { x: t.pos.x, y: t.pos.y + 1.1, z: t.pos.z }, f.pos);
    }
  }

  // ------------------------------------------------------------------ hit resolution
  private resolveHit(attacker: Fighter | null, t: Fighter, spec: HitSpec, hp: V3, from: V3, projectile = false): HitResult {
    if (t.dead) return 'none';
    if (this.ctf && (t.jailed || t.freed || (attacker && attacker.team !== t.team && this.isSafe(t)))) return 'none';
    const toSrcX = from.x - t.pos.x, toSrcZ = from.z - t.pos.z, dl = Math.hypot(toSrcX, toSrcZ) || 1;
    const ux = toSrcX / dl, uz = toSrcZ / dl;                           // unit vector target -> source
    const aid = attacker?.id;

    // ---- evasive move: only hits that land inside its short i-frame window are avoided; inside the first part it is PERFECT
    if (t.action === 'dodge') {
      const e = t.dodgeDur - t.dodgeT;
      if (e >= t.dodgeI0 && e <= t.dodgeI1) {
        const perfect = e <= t.dodgePE;
        this.emit({ type: 'dodge', pos: hp, attacker: aid, target: t.id, blocked: true });
        if (perfect) { t.perfectT = 2.2; t.stamina = Math.min(t.maxStamina, t.stamina + 12); this.hitStop = Math.max(this.hitStop, 0.1); this.emit({ type: 'perfect', pos: { ...t.pos }, target: t.id, weaponId: 'dodge' }); }
        return 'dodge';
      }
    }
    const def = t.defense;
    const front = t.forward.x * ux + t.forward.z * uz > Math.cos(def.blockArc);
    // ---- parry / block (directional)
    if (t.action === 'block' && front) {
      if (t.parryT > 0 && !spec.unparryable) {
        const perfect = def.parryWindow - t.parryT <= def.parryWindow * 0.5;   // pressed just in time => perfect parry
        t.parryT = 0; t.action = 'idle';
        if (perfect) { t.perfectT = 2.4; t.stamina = Math.min(t.maxStamina, t.stamina + 22); if (attacker && !projectile) this.stagger(attacker, 1.4, 'parried'); this.hitStop = Math.max(this.hitStop, 0.24); this.emit({ type: 'perfect', pos: { ...t.pos }, target: t.id, weaponId: 'parry' }); }
        else { t.riposteT = 1.4; t.stamina = Math.min(t.maxStamina, t.stamina + 8); if (attacker && !projectile) this.stagger(attacker, 0.9, 'parried'); this.hitStop = Math.max(this.hitStop, 0.12); }
        this.emit({ type: 'parry', pos: hp, attacker: aid, target: t.id, element: spec.element, heavy: spec.heavy });
        return 'parry';
      }
      const cost = spec.damage * def.blockStamina * (spec.heavy ? 1.3 : 1) + spec.poise * 0.1;
      if (t.stamina >= cost) {
        t.spendStamina(cost, 1.1);
        const chip = spec.damage * (1 - def.blockReduction);
        t.health -= chip; t.lastHitBy = aid ?? -1;
        t.vel.x -= ux * spec.knock * 0.4; t.vel.z -= uz * spec.knock * 0.4;
        if (def.counterPulse) t.counterCharge = Math.min(3, t.counterCharge + 1);
        this.hitStop = Math.max(this.hitStop, spec.hitStop * 0.6);
        this.emit({ type: 'block', pos: hp, attacker: aid, target: t.id, element: spec.element, heavy: spec.heavy, dmg: chip });
        if (t.health <= 0) this.kill(t, aid ?? -1);
        return 'block';
      }
      t.stamina = 0; t.staminaDelay = 2;                               // guard break
      this.stagger(t, 0.9, 'guardbreak');
      const dmg = spec.damage * 0.6; t.health -= dmg; t.lastHitBy = aid ?? -1;
      this.hitStop = Math.max(this.hitStop, 0.1);
      this.emit({ type: 'guardbreak', pos: hp, attacker: aid, target: t.id, dmg });
      if (t.health <= 0) this.kill(t, aid ?? -1);
      return 'guardbreak';
    }
    // ---- clean hit: zone -> armor -> ward -> health
    const h = hp.y - t.pos.y;
    const zone: ArmorSlot = h > 1.5 ? 'head' : h < 0.8 ? 'legs' : (this.rng() < 0.18 ? 'arms' : 'chest');
    const piece = t.armor[zone];
    const red = clamp(pieceResist(piece, spec.type) * (1 - spec.armorPierce), 0, 0.85);
    let dmg = spec.damage * (1 - red);
    if (!piece.broken) {
      piece.dur -= spec.damage * 0.55 * spec.armorBreak * (spec.type === 'blunt' ? 1.4 : 1);
      if (piece.dur <= 0) { piece.broken = true; piece.dur = 0; this.emit({ type: 'armorbreak', pos: hp, target: t.id, zone }); }
    }
    if (t.st.wardHp > 0) { const ab = Math.min(t.st.wardHp, dmg); t.st.wardHp -= ab; dmg -= ab; this.emit({ type: 'ward', pos: hp, target: t.id, blocked: true }); }
    t.health -= dmg; t.lastHitBy = aid ?? -1;
    const kk = (t.anchorT > 0 ? 0 : 1) / t.scale; t.vel.x -= ux * spec.knock * kk; t.vel.z -= uz * spec.knock * kk;
    // status effects
    const oh = spec.onHit;
    if (oh.burn) { t.st.burn = oh.burn; t.st.burnT = 4; }
    if (oh.chill) t.st.chillT = oh.chill + 1.5;
    if (oh.shock) t.st.shockT = oh.shock;
    if (oh.staminaDmg) t.spendStamina(oh.staminaDmg + (oh.shock ? 6 : 0), 1.2);
    // poise: a light hit does not necessarily interrupt; heavy pressure does
    t.poise -= spec.poise + (oh.poiseDmg ?? 0) + (oh.shock ? 10 : 0); t.poiseDelay = 1.5;
    if (t.poise <= 0 && t.health > 0) { t.poise = t.maxPoise * 0.6; this.stagger(t, clamp(0.28 + spec.poise * 0.011 - t.staggerResist * 0.008, 0.22, 0.95), 'hit'); }
    if (attacker && !attacker.dead) {
      if (spec.lifesteal) this.healFighter(attacker, attacker, dmg * spec.lifesteal);
      if (spec.pull) { const pl = Math.min(spec.pull, Math.max(0, dl - 1.1)); t.pos.x += ux * pl; t.pos.z += uz * pl; }
    }
    this.hitStop = Math.max(this.hitStop, spec.hitStop);
    this.emit({ type: 'hit', pos: hp, attacker: aid, target: t.id, element: spec.element, heavy: spec.heavy, perfect: spec.perfect, dmg, zone, weaponId: spec.weaponId, dir: v3(-ux, 0, -uz) });
    if (t.health <= 0) this.kill(t, aid ?? -1);
    return 'hit';
  }

  private stagger(f: Fighter, dur: number, kind: 'hit' | 'parried' | 'guardbreak') {
    if (f.dead) return;
    f.action = 'stagger'; f.staggerT = dur; f.staggerKind = kind; f.actT = 0;
    f.attack = null; f.buffer = null; f.comboIdx = 0; f.comboT = 0; f.parryT = 0;
  }

  kill(f: Fighter, by: number) {
    if (f.dead) return;
    if (this.ctf) { if (!f.jailed) this.jail(f, by); return; }
    f.health = 0; f.action = 'dead'; f.actT = 0; f.attack = null; f.lastHitBy = by;
    this.emit({ type: 'death', pos: { ...f.pos }, target: f.id, attacker: by });
  }

  /** Lightweight snapshot used by the AI and HUD. */
  winner(): number | null {
    if (this.ctf) return this.ctf.won >= 0 ? this.ctf.won : null;
    const alive = this.fighters.filter(f => !f.dead);
    const teams = new Set(alive.map(f => f.team));
    return teams.size === 1 ? [...teams][0] : teams.size === 0 ? -1 : null;
  }
}
export type PieceKind = 'wall' | 'floor' | 'ramp';
export interface BuildTarget { kind: PieceKind; x: number; z: number; y: number; dir: 0 | 1 | 2 | 3; ok: boolean }
export interface Piece { id: number; kind: PieceKind; x: number; z: number; y: number; dir: 0 | 1 | 2 | 3; t: number; owner: number; team: number }
export const GRID = 4, LEVEL = 3;
export interface CtfFlag { team: number; hx: number; hz: number; x: number; z: number; carrier: number; dropT: number }
export interface CtfState { flags: CtfFlag[]; jails: { x: number; z: number }[]; captureZ: number; won: number }
export { ARMOR_SLOTS };
