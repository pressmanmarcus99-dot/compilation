import type { Race } from '../game/race';
import type { ChannelMeta, SettleResult } from '../server/channel';
import { World, type BroadcastState } from '../server/world';
import type { Track } from '../tracks/track';
import { ActionDirector } from '../watch/director';
import type { CommentaryLine } from '../watch/commentary';
import { applyCars, makeMirror, setPhase, type CarWire } from '../watch/feed';
import type { Racer } from '../game/race';
import { NetClient } from './client';

export interface BetView {
  id: number;
  runnerId: number;
  runnerName: string;
  stake: number;
  odds: number;
}

type Msg = Record<string, any>;

/** What this client knows about one race channel: the mirrored race plus odds, commentary and the player's own bets. */
export class ChannelView {
  mirror: Race | null = null;
  private mirrorKey = '';
  ph = 0;
  rt = 0;
  gridLeft = 0;
  open = false;
  odds: number[] = [];
  lastSnapAt = 0;
  snapDt = 1 / 15;
  hasSnap = false;
  lines: CommentaryLine[] = [];
  myBets: BetView[] = [];
  settled: SettleResult | null = null;
  readonly director = new ActionDirector();
  /** Recent snapshots with their arrival times: the picture is drawn a little in the past and interpolated between two of them. */
  private buf: Array<{ t: number; cars: CarWire[] }> = [];
  private ideal = 0;
  private nominal = 1000 / 15;
  private lastArrive = 0;
  private hasBuf = false;

  constructor(public meta: ChannelMeta) {}

  /** Build (or rebuild for a new race) the mirror race. */
  ensureMirror(trackOf: (id: string) => Track): Race {
    const key = `${this.meta.rn}:${this.meta.circuit}`;
    if (!this.mirror || key !== this.mirrorKey) {
      this.mirrorKey = key;
      this.mirror = makeMirror(trackOf(this.meta.circuit), this.meta.circuit, this.meta.laps, this.meta.names);
      this.hasSnap = false;
      this.buf = [];
      this.hasBuf = false;
      this.myBets = [];
      this.settled = null;
      this.lines = [];
    }
    return this.mirror;
  }

  applySnap(m: Msg, now: number, trackOf: (id: string) => Track): void {
    if (m.rn !== this.meta.rn) return;
    const race = this.ensureMirror(trackOf);
    const dt = this.hasSnap ? Math.min(0.5, Math.max(0.02, (now - this.lastSnapAt) / 1000)) : 1 / 15;
    this.snapDt = this.hasSnap ? this.snapDt * 0.8 + dt * 0.2 : dt;
    this.lastSnapAt = now;
    this.hasSnap = true;
    applyCars(race, m.cars as CarWire[], dt);
    // Timestamp snapshots on an even timeline that follows the arrivals gently, so network jitter does not become jitter in motion.
    if (this.hasBuf) this.nominal += (Math.min(250, Math.max(20, now - this.lastArrive)) - this.nominal) * 0.03;
    this.lastArrive = now;
    const step = this.nominal;
    let ideal = this.ideal + step;
    if (!this.hasBuf || Math.abs(now - ideal) > step * 5) ideal = now;
    else ideal += (now - ideal) * 0.08;
    this.ideal = ideal;
    this.hasBuf = true;
    this.buf.push({ t: ideal, cars: m.cars as CarWire[] });
    if (this.buf.length > 8) this.buf.shift();
    setPhase(race, m.ph, m.rt);
    this.ph = m.ph;
    this.rt = m.rt;
    this.gridLeft = m.gl;
    this.open = !!m.open;
    this.odds = m.o;
  }

  /** 0..1 progress between the previous and the latest snapshot (the view runs one snapshot behind). */
  alpha(now: number): number {
    return Math.min(1, Math.max(0, (now - this.lastSnapAt) / 1000 / this.snapDt));
  }

  /**
   * Set every car's previous/current pose from the two buffered snapshots that surround "now minus a short delay", and return the
   * interpolation fraction between them. Drawing slightly in the past hides network jitter, so motion stays smooth.
   */
  prepare(now: number): number {
    const b = this.buf;
    const race = this.mirror;
    if (!race || b.length < 2) return this.alpha(now);
    const delay = Math.min(300, Math.max(110, this.nominal * 2.2));
    const rt = now - delay;
    let i = b.length - 2;
    while (i > 0 && b[i].t > rt) i--;
    const a = b[i];
    const c = b[i + 1];
    const f = Math.min(1, Math.max(0, (rt - a.t) / Math.max(1, c.t - a.t)));
    const pose = (r: Racer, w: CarWire) => ({ x: w[0], y: w[1], z: w[2], heading: w[3], pitch: w[4], roll: w[5], steer: w[6], wheelAngle: r.curr.wheelAngle, suspension: r.curr.suspension });
    for (let k = 0; k < race.racers.length; k++) {
      const r = race.racers[k];
      const wa = a.cars[k];
      const wc = c.cars[k];
      if (!wa || !wc || wa.length < 7 || wc.length < 7 || !r.curr) continue;
      r.prev = pose(r, wa);
      r.curr = pose(r, wc);
    }
    return f;
  }

  oddsFor(id: number): number {
    return this.odds[id] ?? 0;
  }

  /** Commentary visible at a TV tier: tier 0 hears the lead voice only, tier 1 adds colour, tier 2 the pit reporter. */
  linesFor(tier: number): CommentaryLine[] {
    return this.lines.filter((l) => l.role === 'lead' || (l.role === 'color' && tier >= 1) || (l.role === 'pit' && tier >= 2));
  }
}

export interface SmsMsg {
  from: string;
  to: string;
  body: string;
  t: number;
}

/** A stable id for this browser, so the server recognises you (your phone number and address) next time. */
function clientId(): string {
  try {
    let id = localStorage.getItem('f1game.cid');
    if (!id) {
      id = `c${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem('f1game.cid', id);
    }
    return id;
  } catch {
    return `c${Math.random().toString(36).slice(2, 14)}`;
  }
}

export interface ArenaFighter {
  id: number;
  pid: number;
  name: string;
  team: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  mhp: number;
  st: number;
  act: string;
  slot: string;
  w: string;
  wn: string;
  col: number;
  em: number;
  emt: number;
  left: boolean;
  bl: number[];
}
export interface ArenaSnap {
  room: string;
  tier: string;
  phase: 'lobby' | 'fight' | 'over';
  t: number;
  lobby: number;
  fighters: ArenaFighter[];
  events: Array<{ t: string; x: number; y: number; z: number; a?: number; d?: number }>;
  winner: number | null;
}
export interface Person {
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: 'stand' | 'sit' | 'lie';
  /** Emote being performed (index into the emote list, 0 = none). */
  em?: number;
}
export interface HomeInfoMsg {
  address: string;
  owner: string;
  own: boolean;
  pid?: number;
  home: { typeId: string; name: string; plan: unknown; items: Array<{ kind: string; x: number; y: number; rot: number }> };
}
export interface TvShare {
  place: string;
  ch: string;
  watchers: number;
}

export type WorldStatus = 'idle' | 'connecting' | 'online' | 'local' | 'offline';

/**
 * Client side of the shared world. Online it talks to the server's /world socket; when no server is reachable it runs
 * the same World code in-process (so Watch mode still works, alone).
 */
export class WorldClient {
  status: WorldStatus = 'idle';
  readonly channels = new Map<string, ChannelView>();
  bc: BroadcastState | null = null;
  you = { id: 0, name: 'Guest' };
  phone = '';
  address = '';
  /** The address of each of your properties, by property id (assigned by the server when you publish them). */
  homeAddrs: Record<number, string> = {};
  onHomes: () => void = () => {};
  inbox: SmsMsg[] = [];
  /** Other people in the place you are in (home or stands), refreshed ~8 times a second. */
  /** The latest snapshot of the fight you are in, and the events to react to. */
  arenaSnap: ArenaSnap | null = null;
  arenaCensus: Record<string, { waiting: number; fighting: number }> = {};
  onArenaJoined: (m: { room: string; tier: string; entry: number; prize: number }) => void = () => {};
  onArenaResult: (m: { won: boolean; prize: number; tier: string }) => void = () => {};
  onArenaEvents: (ev: ArenaSnap['events']) => void = () => {};
  crowd: Person[] = [];
  crowdPlace = '';
  tvShare: TvShare = { place: '', ch: '', watchers: 0 };
  onHomeInfo: (h: HomeInfoMsg) => void = () => {};
  onVisitErr: (e: string) => void = () => {};
  /** Server time minus this device's clock, so every player shares one sports season. */
  clockOffset = 0;
  onBnb: (listings: Array<{ address: string; owner: string; name: string; price: number; rooms: number; guests: number }>) => void = () => {};
  onRented: (m: { address: string; price: number; owner: string }) => void = () => {};
  onRentErr: (e: string) => void = () => {};
  onPayout: (amount: number, note: string) => void = () => {};
  onDir: (homes: Array<{ address: string; owner: string; homeName: string; rooms: number; visitors: number; online: boolean }>) => void = () => {};
  onTv: (t: TvShare) => void = () => {};
  cid = clientId();
  /** Your sign-in name ('' for a guest). */
  user = '';
  onAuth: (m: { ok: boolean; op: string; error?: string; user?: string; save?: string }) => void = () => {};
  private net: NetClient<Msg> | null = null;
  private local: World | null = null;
  private subs = new Set<string>();
  private pendingStakes: number[] = [];
  private connecting: Promise<void> | null = null;
  name = 'Guest';
  onSettled: (r: SettleResult) => void = () => {};
  onBetOk: (stake: number) => void = () => {};
  onBetErr: (stake: number, error: string) => void = () => {};
  onChange: () => void = () => {};
  onWelcome: () => void = () => {};
  onSms: (m: SmsMsg) => void = () => {};
  onSmsErr: (error: string) => void = () => {};
  onMessage: (m: Msg) => void = () => {};

  constructor(private readonly trackOf: (id: string) => Track) {}

  get live(): boolean {
    return this.status === 'online' || this.status === 'local';
  }

  /** Connect to the server (once). Resolves when online, or after the fallback decision. */
  connect(name = this.name): Promise<void> {
    this.name = name;
    if (this.connecting) return this.connecting;
    this.status = 'connecting';
    if (new URLSearchParams(window.location.search).has('localworld')) {
      this.useLocal(); // tests: run the world in this page so it can be fast-forwarded
      return (this.connecting = Promise.resolve());
    }
    this.connecting = new Promise<void>((resolve) => {
      const net = new NetClient<Msg>();
      net.onMessage = (m) => this.handle(m);
      net.onClose = () => {
        if (this.status === 'online') this.status = 'offline';
        this.connecting = null;
        this.net = null;
        this.onChange();
      };
      const timer = window.setTimeout(() => resolve(), 3000);
      net
        .connect(NetClient.defaultUrl(window.location, '/world'))
        .then(() => {
          if (this.local) {
            net.close();
            window.clearTimeout(timer);
            return resolve();
          }
          this.net = net;
          this.status = 'online';
          net.send({ type: 'hello', name: this.name, cid: this.cid });
          for (const ch of this.subs) net.send({ type: 'sub', ch });
          window.clearTimeout(timer);
          resolve();
        })
        .catch(() => {
          this.status = 'offline';
          window.clearTimeout(timer);
          resolve();
        });
    });
    return this.connecting;
  }

  /** Run the world in this page (no server reachable). */
  useLocal(): void {
    if (this.status === 'online' || this.local) return;
    this.net?.close();
    const storage = {
      load: () => {
        try {
          return localStorage.getItem('f1game.accounts.local');
        } catch {
          return null;
        }
      },
      save: (text: string) => {
        try {
          localStorage.setItem('f1game.accounts.local', text);
        } catch {
          /* private mode: the number lasts for this visit only */
        }
      },
    };
    this.local = new World((_id, m) => this.handle(m as Msg), { storage });
    this.status = 'local';
    this.local.connect(1);
    this.local.message(1, { type: 'hello', name: this.name, cid: this.cid });
    for (const ch of this.subs) this.local.message(1, { type: 'sub', ch });
    this.onChange();
  }

  /** In-process world: advance it by real time. */
  tick(dt: number): void {
    if (!this.local) return;
    let left = dt;
    while (left > 1e-6) {
      const h = Math.min(1 / 30, left);
      this.local.tick(h);
      left -= h;
    }
  }

  send(m: Msg): void {
    if (this.status === 'online') this.net?.send(m);
    else if (this.local) this.local.message(1, JSON.parse(JSON.stringify(m)) as Msg);
  }

  setName(name: string): void {
    if (name === this.name) return;
    this.name = name;
    this.send({ type: 'hello', name, cid: this.cid });
  }

  setSubs(want: Set<string>): void {
    for (const ch of this.subs) if (!want.has(ch)) this.send({ type: 'unsub', ch });
    for (const ch of want) if (!this.subs.has(ch)) this.send({ type: 'sub', ch });
    this.subs = new Set(want);
  }

  /** Channels in display order: people's races first, then the server's programme. */
  list(): ChannelView[] {
    return [...this.channels.values()].sort((a, b) => (a.meta.kind === b.meta.kind ? a.meta.id.localeCompare(b.meta.id) : a.meta.kind === 'live' ? -1 : 1));
  }

  bet(ch: string, runner: number, stake: number, balance: number): void {
    this.pendingStakes.push(Math.floor(stake));
    this.send({ type: 'bet', ch, runner, stake, balance });
  }

  feedStart(circuit: string, laps: number, names: string[], humans: number[]): void {
    if (this.live) this.send({ type: 'feedStart', circuit, laps, names, humans });
  }
  feed(ph: number, rt: number, cars: CarWire[]): void {
    if (this.live) this.send({ type: 'feed', ph, rt, cars });
  }
  feedEnd(): void {
    if (this.live) this.send({ type: 'feedEnd' });
  }

  private upsert(meta: ChannelMeta): void {
    const v = this.channels.get(meta.id);
    if (v) {
      v.meta = meta;
    } else this.channels.set(meta.id, new ChannelView(meta));
  }

  private handle(m: Msg): void {
    const now = performance.now();
    switch (m.type) {
      case 'welcome':
        if (typeof m.t === 'number') this.clockOffset = m.t - Date.now();
        this.you = { id: m.you, name: m.name };
        this.channels.clear();
        for (const meta of m.channels as ChannelMeta[]) this.upsert(meta);
        this.bc = m.broadcast ?? null;
        this.phone = String(m.phone ?? '');
        this.user = String(m.user ?? '');
        this.address = String(m.address ?? '');
        this.homeAddrs = (m.homes as Record<number, string>) ?? {};
        this.inbox = Array.isArray(m.inbox) ? (m.inbox as SmsMsg[]) : [];
        this.onWelcome();
        break;
      case 'homes':
        this.homeAddrs = (m.homes as Record<number, string>) ?? {};
        this.address = String(m.address ?? '');
        this.onHomes();
        break;
      case 'auth': {
        const a = m as unknown as { ok: boolean; op: string; error?: string; user?: string; cid?: string; save?: string };
        if (a.ok && a.cid) {
          this.cid = a.cid;
          this.user = a.user ?? '';
          try {
            localStorage.setItem('f1game.cid', a.cid);
          } catch {
            /* private mode: you stay signed in until the page closes */
          }
          this.send({ type: 'hello', name: this.user, cid: this.cid }); // refresh phone number, homes and inbox for this account
        }
        this.onAuth(a);
        break;
      }
      case 'arena':
        this.arenaSnap = m as unknown as ArenaSnap;
        if (this.arenaSnap.events.length) this.onArenaEvents(this.arenaSnap.events);
        break;
      case 'arenaJoined':
        this.onArenaJoined(m as never);
        break;
      case 'arenaResult':
        this.onArenaResult(m as never);
        break;
      case 'arenaCensus':
        this.arenaCensus = (m.census as typeof this.arenaCensus) ?? {};
        break;
      case 'sms':
        this.inbox.push(m.msg as SmsMsg);
        this.onSms(m.msg as SmsMsg);
        break;
      case 'crowd':
        if (m.place === this.place) {
          this.crowd = (m.people as Person[]) ?? [];
          this.crowdPlace = String(m.place);
        }
        break;
      case 'tv':
        this.tvShare = { place: String(m.place), ch: String(m.ch ?? ''), watchers: Number(m.watchers ?? 0) };
        this.onTv(this.tvShare);
        break;
      case 'homeInfo':
        this.onHomeInfo(m as unknown as HomeInfoMsg);
        break;
      case 'visitErr':
        this.onVisitErr(String(m.error));
        break;
      case 'bnb':
        this.onBnb(m.listings as never);
        break;
      case 'rented':
        this.onRented({ address: String(m.address), price: Number(m.price), owner: String(m.owner) });
        break;
      case 'rentErr':
        this.onRentErr(String(m.error));
        break;
      case 'payout':
        this.onPayout(Number(m.amount) || 0, String(m.note ?? ''));
        break;
      case 'dir':
        this.onDir(m.homes as never);
        break;
      case 'smsErr':
        this.onSmsErr(String(m.error));
        break;
      case 'meta':
        this.upsert(m.channel);
        break;
      case 'gone':
        this.channels.delete(m.ch);
        this.subs.delete(m.ch);
        break;
      case 'snap': {
        const v = this.channels.get(m.ch);
        if (v) v.applySnap(m, now, this.trackOf);
        break;
      }
      case 'line': {
        const v = this.channels.get(m.ch);
        if (v) {
          v.lines.push(m.line);
          if (v.lines.length > 40) v.lines.shift();
        }
        break;
      }
      case 'bc':
        this.bc = m.ch ? { ch: m.ch, cam: m.cam, focus: m.focus } : null;
        break;
      case 'betOk': {
        const stake = this.pendingStakes.shift() ?? m.bet.stake;
        const v = this.channels.get(m.ch);
        if (v && m.rn === v.meta.rn) v.myBets.push({ id: m.bet.id, runnerId: m.bet.runnerId, runnerName: m.bet.runnerName, stake: m.bet.stake, odds: m.bet.odds });
        this.onBetOk(stake);
        break;
      }
      case 'betErr':
        this.onBetErr(this.pendingStakes.shift() ?? 0, String(m.error));
        break;
      case 'settled': {
        const v = this.channels.get(m.ch);
        if (v && m.rn === v.meta.rn) v.settled = m as unknown as SettleResult;
        this.onSettled(m as unknown as SettleResult);
        break;
      }
    }
    this.onMessage(m);
    this.onChange();
  }

  place = '';
  /** Tell the server where you are (a home or the stands of a race): you see, and are seen by, the others there. */
  setPlace(place: string): void {
    if (place === this.place) return;
    this.place = place;
    this.crowd = [];
    this.tvShare = { place: '', ch: '', watchers: 0 };
    this.send({ type: 'place', place });
  }
  signup(user: string, pass: string, save: string): void {
    this.send({ type: 'signup', user, pass, save });
  }
  login(user: string, pass: string): void {
    this.send({ type: 'login', user, pass });
  }
  /** Sign out of this browser: you become a fresh guest here (your account and its saved game stay on the server). */
  logout(): void {
    try {
      localStorage.removeItem('f1game.cid');
    } catch {
      /* ignore */
    }
    this.cid = clientId();
    this.user = '';
    this.send({ type: 'hello', name: 'Guest', cid: this.cid });
  }
  pushSave(data: string): void {
    if (this.user) this.send({ type: 'saveData', data });
  }

  arenaJoin(tier: string, weapon: string): void {
    this.arenaSnap = null;
    this.send({ type: 'arenaJoin', tier, weapon });
  }
  arenaLeave(): void {
    this.arenaSnap = null;
    this.send({ type: 'arenaLeave' });
  }
  arenaInput(i: Record<string, unknown>): void {
    this.send({ type: 'arenaIn', ...i });
  }
  arenaAsk(): void {
    this.send({ type: 'arenaCensus' });
  }

  sendPos(p: { x: number; y: number; z: number; yaw: number; pose: string; em?: number }): void {
    if (this.place) this.send({ type: 'pos', ...p });
  }
  /** Publish all your properties so each gets (and keeps) its own address and can be visited. */
  publishHomes(homes: Array<{ pid: number; residence: boolean; home: unknown; price?: number | null }>): void {
    this.send({ type: 'homes', homes });
  }
  bnbListings(): void {
    this.send({ type: 'bnb' });
  }
  rent(address: string): void {
    this.send({ type: 'rent', address });
  }
  payoutAck(amount: number): void {
    this.send({ type: 'payoutAck', amount });
  }
  visit(address: string): void {
    this.send({ type: 'visit', address });
  }
  directory(): void {
    this.send({ type: 'dir' });
  }
  tvSay(m: { ch?: string; watching?: boolean }): void {
    this.send({ type: 'tv', ...m });
  }

  sendText(to: string, body: string): void {
    this.send({ type: 'text', to, body });
  }
}
