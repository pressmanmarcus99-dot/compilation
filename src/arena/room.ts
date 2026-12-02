// Server-side fight rooms for the Aetherfall arena. Pure (no DOM, no wall clock): the World feeds it messages and ticks, and the
// same code runs in the offline fallback world. Up to four people fight in one room, each on their own team; bots fill empty slots
// so a fight can always start. The server owns the simulation: clients only send inputs and draw snapshots.
import { AIController, type Difficulty } from './ai/ai';
import { CombatWorld } from './combat/world';
import { defaultLoadout, type Fighter } from './combat/fighter';
import { emptyIntent, type Intent } from './combat/types';
import { COLOSSEUM } from './arenas/spec';
import { WEAPONS, getWeapon } from './weapons/definitions';
import { NEUTRAL_POSE, swingPose } from './combat/swing';
import { emoteByIndex } from './game/cosmetics';

export interface Tier {
  id: string;
  name: string;
  difficulty: Difficulty;
  /** Entry fee paid when you join. */
  entry: number;
  /** Prize for winning the fight. */
  prize: number;
  blurb: string;
}

export const TIERS: ReadonlyArray<Tier> = [
  { id: 'rookie', name: 'Rookie Pit', difficulty: 'beginner', entry: 0, prize: 80, blurb: 'Free to enter. Slow, forgiving opponents.' },
  { id: 'fighter', name: 'Fighters’ Ring', difficulty: 'normal', entry: 25, prize: 220, blurb: 'Solid opponents who block and dodge.' },
  { id: 'veteran', name: 'Veterans’ Cage', difficulty: 'hard', entry: 75, prize: 600, blurb: 'Fast, punishing opponents.' },
  { id: 'champion', name: 'Champions’ Sands', difficulty: 'master', entry: 150, prize: 1500, blurb: 'The best fighters in the arena.' },
];
export const tierById = (id: unknown): Tier | undefined => TIERS.find((t) => t.id === id);

export const MAX_FIGHTERS = 4;
export const LOBBY_SECONDS = 10;
export const FULL_LOBBY_SECONDS = 3;
export const OVER_SECONDS = 7;
export const MAX_FIGHT_SECONDS = 150;
/** The extra share of the prize for every real person you beat. */
export const PVP_BONUS = 0.5;

export type Phase = 'lobby' | 'fight' | 'over';

export interface Entrant {
  /** Connection id of the person, or 0 for a bot. */
  pid: number;
  name: string;
  fighter: Fighter;
  ai: AIController | null;
  intent: Intent;
  /** One-shot button presses latched until the next simulation step. */
  latch: { light: boolean; heavy: boolean; special: boolean; dodge: boolean; jump: boolean; block: boolean; emote: number; switchTo: 0 | 1 | 2 | 3 | 4 };
  left: boolean;
}

export interface Outcome {
  pid: number;
  won: boolean;
  /** Prize money (0 if you lost or left). */
  prize: number;
  tier: string;
}

const clampNum = (v: unknown, lo: number, hi: number, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

/** Weapons anyone can pick from (not the shield-only entries and sub-moves, which are not in WEAPONS under their own ids). */
export const PICKABLE: string[] = Object.keys(WEAPONS).filter((id) => {
  const g = WEAPONS[id].grip;
  return g !== 'shield' && !/_[hs]$/.test(id);
});

export class ArenaRoom {
  phase: Phase = 'lobby';
  clock = 0;
  readonly world: CombatWorld;
  readonly entrants: Entrant[] = [];
  winnerPid: number | null = null;
  private lobbyLeft = LOBBY_SECONDS;
  private overLeft = OVER_SECONDS;
  private seed: number;
  /** Everything that happened since the last snapshot (for sound and effects on the clients). */
  events: Array<{ t: string; x: number; y: number; z: number; a?: number; d?: number }> = [];

  constructor(
    readonly id: string,
    readonly tier: Tier,
    seed = 1,
  ) {
    this.seed = seed;
    this.world = new CombatWorld(COLOSSEUM, seed);
  }

  get humans(): Entrant[] {
    return this.entrants.filter((e) => e.pid > 0 && !e.left);
  }

  canJoin(): boolean {
    return this.phase === 'lobby' && this.humans.length < MAX_FIGHTERS;
  }

  /** Add a person. Returns false if the room cannot take them. */
  join(pid: number, name: string, weapon: unknown): boolean {
    if (!this.canJoin() || this.entrants.some((e) => e.pid === pid && !e.left)) return false;
    this.add(pid, name, weapon);
    if (this.humans.length >= MAX_FIGHTERS) this.lobbyLeft = Math.min(this.lobbyLeft, FULL_LOBBY_SECONDS);
    return true;
  }

  private add(pid: number, name: string, weapon: unknown): Entrant {
    const w = typeof weapon === 'string' && PICKABLE.includes(weapon) ? weapon : 'longsword';
    const lo = { ...defaultLoadout(), main: w, secondary: w === 'greatsword' ? 'longsword' : 'greatsword' };
    const team = this.entrants.length;
    const f = this.world.add(name, team, lo, team % 2);
    const ai = pid === 0 ? new AIController(f, this.tier.difficulty, this.seed + team * 13) : null;
    const e: Entrant = { pid, name, fighter: f, ai, intent: emptyIntent(), latch: { light: false, heavy: false, special: false, dodge: false, jump: false, block: false, emote: 0, switchTo: 0 }, left: false };
    this.entrants.push(e);
    return e;
  }

  /** The latest controls from a person (called up to ~30 times a second). Button presses are latched until the next step. */
  input(pid: number, m: Record<string, unknown>): void {
    const e = this.entrants.find((x) => x.pid === pid && !x.left);
    if (!e) return;
    const i = e.intent;
    i.move = { x: clampNum(m.mx, -1, 1), z: clampNum(m.mz, -1, 1) };
    const len = Math.hypot(i.move.x, i.move.z);
    if (len > 1) {
      i.move.x /= len;
      i.move.z /= len;
    }
    i.faceYaw = clampNum(m.yaw, -10, 10);
    i.sprint = m.sprint === true;
    i.blockHeld = m.block === true;
    i.crouch = m.crouch === true;
    i.aimPitch = clampNum(m.pitch, -1.2, 1.2);
    e.latch.light ||= m.light === true;
    e.latch.heavy ||= m.heavy === true;
    e.latch.special ||= m.special === true;
    e.latch.dodge ||= m.dodge === true;
    e.latch.jump ||= m.jump === true;
    e.latch.block ||= m.blockPress === true;
    const em = Math.floor(clampNum(m.emote, 0, 20));
    if (em && emoteByIndex(em)) e.latch.emote = em;
    const sw = Math.floor(clampNum(m.sw, 0, 4));
    if (sw) e.latch.switchTo = sw as 1 | 2 | 3 | 4;
  }

  /** A person left (or disconnected): in a fight they are out, in the lobby they simply go. */
  leave(pid: number): void {
    const e = this.entrants.find((x) => x.pid === pid && !x.left);
    if (!e) return;
    e.left = true;
    if (this.phase === 'lobby') {
      this.entrants.splice(this.entrants.indexOf(e), 1);
      this.world.fighters.splice(this.world.fighters.indexOf(e.fighter), 1);
    } else if (this.phase === 'fight' && !e.fighter.dead) this.world.kill(e.fighter, -1);
  }

  /** Called when someone dies by their own hand or leaves: true if the room is finished. */
  get finished(): boolean {
    return this.phase === 'over' && this.overLeft <= 0;
  }

  get empty(): boolean {
    return this.humans.length === 0;
  }

  /** Advance by `dt` seconds. Returns the outcomes (once) when the fight ends. */
  step(dt: number): Outcome[] | null {
    this.clock += dt;
    if (this.phase === 'lobby') {
      this.lobbyLeft -= dt;
      if (this.lobbyLeft <= 0 && this.humans.length > 0) this.start();
      return null;
    }
    if (this.phase === 'over') {
      this.overLeft -= dt;
      return null;
    }
    // fight: sub-steps of at most 1/60 s so the simulation is stable at any tick rate
    const n = Math.max(1, Math.ceil(dt * 60 - 1e-6));
    const h = dt / n;
    for (let s = 0; s < n; s++) {
      const intents = new Map<number, Intent>();
      for (const e of this.entrants) {
        if (e.fighter.dead) continue;
        if (e.ai) {
          intents.set(e.fighter.id, e.ai.think(this.world, h));
          continue;
        }
        const it = { ...e.intent, move: { ...e.intent.move } };
        if (s === 0) {
          it.lightPressed = e.latch.light;
          it.heavyPressed = e.latch.heavy;
          it.specialPressed = e.latch.special;
          it.dodgePressed = e.latch.dodge;
          it.jumpPressed = e.latch.jump;
          it.blockPressed = e.latch.block;
          it.emote = e.latch.emote;
          it.switchTo = e.latch.switchTo;
          e.latch = { light: false, heavy: false, special: false, dodge: false, jump: false, block: false, emote: 0, switchTo: 0 };
        }
        intents.set(e.fighter.id, it);
      }
      this.world.step(h, intents);
      for (const ev of this.world.events) {
        if (['hit', 'block', 'parry', 'dodge', 'guardbreak', 'clang', 'swing', 'death', 'special', 'projectile', 'riposte'].includes(ev.type) && this.events.length < 60)
          this.events.push({ t: ev.type, x: ev.pos.x, y: ev.pos.z, z: ev.pos.y, a: ev.attacker, d: ev.dmg });
      }
    }
    const win = this.world.winner();
    if (win !== null || this.clock > MAX_FIGHT_SECONDS) return this.finish(win);
    return null;
  }

  private start(): void {
    // Bots fill the room so there are always at least two sides; a lone person fights one bot, a pair fights one, and so on.
    const want = Math.max(2, Math.min(MAX_FIGHTERS, this.humans.length + (this.humans.length >= MAX_FIGHTERS ? 0 : 1)));
    let b = 1;
    while (this.entrants.length < want) this.add(0, `Bot ${b++}`, PICKABLE[(this.seed + b * 7) % PICKABLE.length]);
    this.phase = 'fight';
    this.clock = 0;
  }

  private finish(win: number | null): Outcome[] {
    this.phase = 'over';
    const alive = this.entrants.filter((e) => !e.fighter.dead);
    const champ = win !== null && win >= 0 ? alive[0] : undefined;
    this.winnerPid = champ ? champ.pid : null;
    const beaten = this.entrants.filter((e) => e !== champ && e.pid > 0).length;
    return this.humans.concat(this.entrants.filter((e) => e.pid > 0 && e.left)).map((e) => ({
      pid: e.pid,
      won: e === champ && !e.left,
      prize: e === champ && !e.left ? Math.round(this.tier.prize * (1 + PVP_BONUS * beaten)) : 0,
      tier: this.tier.id,
    }));
  }

  /** The blade of a fighter: from the hand to the tip, in the arena frame (x, y = ground, z = up). */
  blade(f: Fighter): [number, number, number, number, number, number] {
    const a = f.attack;
    const pose = a ? swingPose(a.move, a.phase, Math.min(1, a.dur > 0 ? a.t / a.dur : 1), a.sign) : NEUTRAL_POSE;
    const sc = f.scale;
    const spin = a?.move.style === 'spin';
    const lx = (spin ? 0 : 0.32 * (a?.handSide ?? 1)) * sc;
    const ly = 1.25;
    const lz = (spin ? 0.1 : 0.3) * sc;
    const len = (a ? a.move.reach * pose.extend : f.weapon.length) * sc;
    const fw = f.forward;
    const rt = f.right;
    const w = (x: number, y: number, z: number): [number, number, number] => [f.pos.x + rt.x * x + fw.x * z, f.pos.z + rt.z * x + fw.z * z, f.pos.y + y];
    const p = w(lx, ly, lz);
    const q = w(lx + pose.dx * len, ly + pose.dy * len, lz + pose.dz * len);
    return [p[0], p[1], p[2], q[0], q[1], q[2]];
  }

  /** What every client needs to draw the fight. */
  snapshot(): Record<string, unknown> {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const fighters = this.entrants.map((e) => {
      const f = e.fighter;
      return {
        id: f.id,
        pid: e.pid,
        name: e.name,
        team: f.team,
        x: r2(f.pos.x),
        y: r2(f.pos.z),
        z: r2(f.pos.y),
        yaw: r2(f.yaw),
        hp: Math.round(f.health),
        mhp: f.maxHealth,
        st: Math.round(f.stamina),
        act: f.action,
        slot: f.slot,
        w: f.weapon.id,
        wn: f.weapon.name,
        col: f.weapon.color,
        em: f.emote,
        emt: r2(f.emoteT),
        left: e.left,
        bl: this.blade(f).map(r2),
      };
    });
    const out = {
      type: 'arena',
      room: this.id,
      tier: this.tier.id,
      phase: this.phase,
      t: r2(this.clock),
      lobby: r2(Math.max(0, this.lobbyLeft)),
      fighters,
      events: this.events,
      winner: this.winnerPid,
    };
    this.events = [];
    return out;
  }
}

/** All rooms. Finds a lobby for someone joining, runs every room, and tells the caller who won what. */
export class ArenaHub {
  private readonly rooms = new Map<string, ArenaRoom>();
  private readonly where = new Map<number, string>();
  private next = 1;

  constructor(
    private readonly send: (pid: number, m: Record<string, unknown>) => void,
    private readonly outcome: (o: Outcome) => void = () => {},
  ) {}

  roomOf(pid: number): ArenaRoom | undefined {
    const id = this.where.get(pid);
    return id ? this.rooms.get(id) : undefined;
  }

  /** How many people are in lobbies or fights per tier (for the arena panel). */
  census(): Record<string, { waiting: number; fighting: number }> {
    const out: Record<string, { waiting: number; fighting: number }> = {};
    for (const t of TIERS) out[t.id] = { waiting: 0, fighting: 0 };
    for (const r of this.rooms.values()) out[r.tier.id][r.phase === 'lobby' ? 'waiting' : 'fighting'] += r.humans.length;
    return out;
  }

  join(pid: number, name: string, tierId: unknown, weapon: unknown): boolean {
    const tier = tierById(tierId);
    if (!tier) return false;
    this.leave(pid);
    let room = [...this.rooms.values()].find((r) => r.tier === tier && r.canJoin());
    if (!room) {
      const id = `a${this.next++}`;
      room = new ArenaRoom(id, tier, 1000 + this.next * 7);
      this.rooms.set(id, room);
    }
    if (!room.join(pid, name, weapon)) return false;
    this.where.set(pid, room.id);
    this.send(pid, { type: 'arenaJoined', room: room.id, tier: tier.id, entry: tier.entry, prize: tier.prize });
    return true;
  }

  leave(pid: number): void {
    const room = this.roomOf(pid);
    this.where.delete(pid);
    room?.leave(pid);
  }

  input(pid: number, m: Record<string, unknown>): void {
    this.roomOf(pid)?.input(pid, m);
  }

  tick(dt: number): void {
    for (const [id, room] of this.rooms) {
      const res = room.step(dt);
      if (res) for (const o of res) this.outcome(o);
      const snap = room.snapshot();
      for (const e of room.entrants) if (e.pid > 0 && !e.left) this.send(e.pid, snap);
      if (room.finished || room.empty) {
        for (const e of room.entrants) if (e.pid > 0) this.where.delete(e.pid);
        this.rooms.delete(id);
      }
    }
  }

  get roomCount(): number {
    return this.rooms.size;
  }
}

export { getWeapon };
