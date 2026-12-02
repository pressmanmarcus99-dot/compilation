// The client side of the arena: reads the keys, sends controls to the server's fight room, and draws the snapshots it gets back.
// The fight itself runs on the server (src/arena/room.ts), so everyone in a room sees the same fight.
import type { Game } from '../game/game';
import type { GpuMesh } from '../engine/renderer';
import { mat4Identity, mat4Multiply, mat4RotationX, mat4RotationY, mat4RotationZ, mat4Translation } from '../engine/mat4';
import type { WorldClient, ArenaSnap, ArenaFighter } from '../net/worldClient';
import { avatarColor, emoteDef, emoteMotion, projectPoint, EMOTE_EMOJI, type Pose } from './avatars';
import { SnapBuffer, bladeMatrix, buildArenaMesh, buildBlade } from '../arena/view';

export interface ArenaCtx {
  game: Game;
  world: WorldClient;
  avatarMesh(color: number, pose: Pose, id: number): GpuMesh;
  hud: HTMLElement;
  setTags(tags: ReadonlyArray<{ x: number; y: number; text: string }>): void;
}

const SEND_EVERY = 1 / 30;

export class ArenaClient {
  active = false;
  readonly buf = new SnapBuffer<ArenaSnap>();
  private arena: GpuMesh | null = null;
  private blades = new Map<number, GpuMesh>();
  private sendT = 0;
  private flags = { light: false, heavy: false, special: false, dodge: false, jump: false, blockPress: false, emote: 0, sw: 0 };
  private hudKey = '';
  private clock = 0;
  /** Set when the server tells us the fight is decided (so the screen can show the result). */
  result: { won: boolean; prize: number } | null = null;
  private yawView = 0;

  constructor(private readonly ctx: ArenaCtx) {}

  enter(): void {
    this.active = true;
    this.result = null;
    this.buf.clear();
    this.flags = { light: false, heavy: false, special: false, dodge: false, jump: false, blockPress: false, emote: 0, sw: 0 };
    this.ctx.hud.classList.remove('hidden');
    this.hudKey = '';
  }

  leave(): void {
    this.active = false;
    this.ctx.hud.classList.add('hidden');
    this.ctx.setTags([]);
    this.buf.clear();
  }

  /** The person (or null) this client controls in a snapshot. */
  me(s: ArenaSnap | null): ArenaFighter | null {
    return s?.fighters.find((f) => f.pid === this.ctx.world.you.id) ?? null;
  }

  /** A key went down (not a repeat). */
  onKey(code: string): void {
    switch (code) {
      case 'KeyJ':
        this.flags.light = true;
        break;
      case 'KeyK':
        this.flags.heavy = true;
        break;
      case 'KeyL':
        this.flags.special = true;
        break;
      case 'Space':
        this.flags.dodge = true;
        break;
      case 'KeyV':
        this.flags.jump = true;
        break;
      case 'ShiftLeft':
      case 'ShiftRight':
        this.flags.blockPress = true;
        break;
      case 'Digit1':
        this.flags.sw = 1;
        break;
      case 'Digit2':
        this.flags.sw = 2;
        break;
      case 'Digit3':
        this.flags.sw = 3;
        break;
    }
  }

  emote(idx: number): void {
    this.flags.emote = idx;
  }

  private nearestFoe(s: ArenaSnap, me: ArenaFighter): ArenaFighter | null {
    let best: ArenaFighter | null = null;
    let bd = Infinity;
    for (const f of s.fighters) {
      if (f.id === me.id || f.act === 'dead' || f.left) continue;
      const d = Math.hypot(f.x - me.x, f.y - me.y);
      if (d < bd) {
        bd = d;
        best = f;
      }
    }
    return best;
  }

  /** Per frame: take snapshots, send controls at 30 Hz. */
  update(dt: number, keys: ReadonlySet<string>): void {
    this.clock += dt;
    const w = this.ctx.world;
    if (w.arenaSnap) this.buf.push(w.arenaSnap, this.clock);
    this.sendT += dt;
    if (this.sendT < SEND_EVERY) return;
    this.sendT = 0;
    const s = this.buf.latest;
    const me = this.me(s);
    if (!s || !me) return;
    // Lock-on: you always face the nearest opponent; W goes towards them, A/D circle them.
    const foe = this.nearestFoe(s, me);
    const yaw = foe ? Math.atan2(foe.x - me.x, foe.y - me.y) : me.yaw;
    const fx = Math.sin(yaw);
    const fy = Math.cos(yaw);
    const rx = Math.cos(yaw); // the right-hand side as it looks on screen
    const ry = -Math.sin(yaw);
    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const fl = this.flags;
    w.arenaInput({
      mx: fx * f + rx * r,
      mz: fy * f + ry * r,
      yaw,
      sprint: false,
      block: keys.has('ShiftLeft') || keys.has('ShiftRight'),
      crouch: keys.has('KeyC'),
      light: fl.light,
      heavy: fl.heavy,
      special: fl.special,
      dodge: fl.dodge,
      jump: fl.jump,
      blockPress: fl.blockPress,
      emote: fl.emote,
      sw: fl.sw,
    });
    this.flags = { light: false, heavy: false, special: false, dodge: false, jump: false, blockPress: false, emote: 0, sw: 0 };
  }

  render(): void {
    const g = this.ctx.game;
    const r = g.renderer;
    const s = this.buf.sample(this.clock);
    const me = this.me(s);
    // Camera: behind you, looking over your shoulder at the nearest opponent; orbiting when you are out.
    let eye: [number, number, number];
    let target: [number, number, number];
    if (s && me && me.act !== 'dead') {
      const foe = this.nearestFoe(s, me);
      const yaw = foe ? Math.atan2(foe.x - me.x, foe.y - me.y) : me.yaw;
      this.yawView += Math.atan2(Math.sin(yaw - this.yawView), Math.cos(yaw - this.yawView)) * 0.15;
      const dx = Math.sin(this.yawView);
      const dy = Math.cos(this.yawView);
      eye = [me.x - dx * 5.2, me.y - dy * 5.2, 3.3];
      target = [me.x + dx * 3, me.y + dy * 3, 1.2];
    } else {
      const a = this.clock * 0.25;
      eye = [Math.sin(a) * 16, Math.cos(a) * 16, 9];
      target = [0, 0, 1];
    }
    g.beginView(eye, target, 62, 0.2);
    g.drawSky(eye);
    if (!this.arena) this.arena = r.createMesh(buildArenaMesh());
    r.draw(this.arena, mat4Identity(), { doubleSided: true });
    const tags: Array<{ x: number; y: number; text: string }> = [];
    const lv = g.lastView;
    const cv = r.canvas;
    if (s) {
      for (const f of s.fighters) {
        const dead = f.act === 'dead';
        const color = avatarColor(f.team * 3 + 1);
        const yaw = Math.PI / 2 - f.yaw;
        const em = emoteMotion(f.em, f.emt);
        let m = mat4Multiply(mat4Translation(f.x, f.y, f.z + (dead ? 0.15 : em.z)), mat4RotationZ(yaw + em.yaw));
        if (em.pitch) m = mat4Multiply(m, mat4RotationY(em.pitch));
        if (em.roll) m = mat4Multiply(m, mat4RotationX(em.roll));
        r.draw(this.ctx.avatarMesh(color, dead ? 'lie' : 'stand', f.team), m, { spec: 0.1 });
        if (!dead && f.bl.length === 6) {
          let b = this.blades.get(f.col);
          if (!b) {
            b = r.createMesh(buildBlade(f.col));
            this.blades.set(f.col, b);
          }
          r.draw(b, bladeMatrix(f.bl.slice(0, 3), f.bl.slice(3, 6)), { spec: 0.6 });
        }
        if (lv && cv && !dead) {
          const pt = projectPoint(lv.view, lv.proj, [f.x, f.y, f.z + 2.3], cv.clientWidth, cv.clientHeight);
          if (pt && pt.depth < 40) {
            const ed = emoteDef(f.em);
            tags.push({ x: pt.x, y: pt.y, text: `${ed ? (EMOTE_EMOJI[ed.id] ?? '') + ' ' : ''}${f.name}${s.phase === 'fight' ? ` · ${f.hp}` : ''}` });
          }
        }
      }
    }
    this.ctx.setTags(tags);
    this.drawHud(s, me);
  }

  private drawHud(s: ArenaSnap | null, me: ArenaFighter | null): void {
    let html = '';
    if (!s) html = '<div class="ah-banner">Joining…</div>';
    else {
      const bar = (v: number, max: number, col: string) => `<div class="ah-bar"><i style="width:${Math.max(0, Math.min(100, (v / max) * 100))}%;background:${col}"></i></div>`;
      if (me) html += `<div class="ah-me"><b>${me.name}</b> · ${me.wn}${bar(me.hp, me.mhp, '#e0463a')}${bar(me.st, 100, '#e0b93a')}</div>`;
      html += '<div class="ah-foes">' + s.fighters.filter((f) => f !== me).map((f) => `<div>${f.name}${f.pid === 0 ? ' (bot)' : ''}${bar(f.hp, f.mhp, f.act === 'dead' ? '#555' : '#c06a3a')}</div>`).join('') + '</div>';
      if (s.phase === 'lobby') html += `<div class="ah-banner">LOBBY · ${s.fighters.filter((f) => f.pid > 0).length} fighter(s) · starts in ${Math.ceil(s.lobby)}s<small>J light · K heavy · L special · Shift block · Space dodge · 1-3 weapon · G emotes · Esc leave</small></div>`;
      else if (s.phase === 'over') {
        const won = s.winner !== null && s.winner === this.ctx.world.you.id;
        html += `<div class="ah-banner">${this.result ? (this.result.won ? `VICTORY · +$${this.result.prize}` : 'DEFEATED') : won ? 'VICTORY' : s.winner === null ? 'DRAW' : 'DEFEATED'}</div>`;
      } else if (me && me.act === 'dead') html += '<div class="ah-banner">You are out. Watching the rest of the fight…</div>';
    }
    if (html !== this.hudKey) {
      this.hudKey = html;
      this.ctx.hud.innerHTML = html;
    }
  }
}

export const ARENA_CSS = `
#w-arena{position:absolute;inset:0;pointer-events:none;font:600 13px/1.3 system-ui,sans-serif;color:#fff}
#w-arena.hidden{display:none}
#w-arena .ah-me{position:absolute;left:14px;top:96px;width:260px;background:#000a;border-radius:10px;padding:8px 10px}
#w-arena .ah-foes{position:absolute;right:14px;top:14px;width:200px;background:#000a;border-radius:10px;padding:8px 10px}
#w-arena .ah-foes div{margin:4px 0}
#w-arena .ah-bar{height:8px;background:#0008;border-radius:4px;margin-top:3px;overflow:hidden}
#w-arena .ah-bar i{display:block;height:100%}
#w-arena .ah-banner{position:absolute;left:50%;top:26%;transform:translateX(-50%);background:#000b;border-radius:14px;padding:14px 26px;font-size:24px;text-align:center}
#w-arena .ah-banner small{display:block;font-size:12px;font-weight:500;margin-top:8px;opacity:.85}
`;
