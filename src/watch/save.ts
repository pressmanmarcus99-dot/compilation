import { CELL, FURNITURE, PROPERTY_TYPES, furnitureDef, newPlan, propertyType, SELL_BACK, type FurnitureKind } from './catalog';
import { fitToPlan, type Placed } from './layout';
import { EMOTES, WHEEL_SIZE } from '../arena/game/cosmetics';
import { PICKABLE } from '../arena/room';
import { NEEDS_START, drain, eatFood, sleep as sleepStep, type Needs } from './needs';
import { sanitizePlan, type Plan } from './plan';
import { MAX_LEGS, SPORTS, TEAMS, ROUNDS, settle, type Leg, type Slip } from '../sports/league';

export const TICKET_PRICE = 250;

/** Earth B&B listing state of a property (see bnb.ts). */
export interface BnbState {
  listed: boolean;
  /** Price per night. */
  rate: number;
  /** Money earned and not yet collected. */
  earned: number;
  /** Epoch ms of the last simulation step. */
  last: number;
  stays: number;
  /** Average guest rating 0..5 (0 = none yet). */
  rating: number;
  /** A stay in progress: epoch ms it ends, and its price. */
  guestUntil: number;
  guestPays: number;
  /** Epoch ms the next guest arrives (0 = not decided yet). */
  nextAt: number;
}

export interface Property {
  pid: number;
  typeId: string;
  name: string;
  plan: Plan;
  items: Placed[];
  /** Money put into building work (for the resale value). */
  spent: number;
  bnb: BnbState;
}

export interface SaveData {
  version: 2;
  money: number;
  props: Property[];
  /** Where you live (the home others visit, and where Home mode starts). */
  residence: number;
  /** The property you are in or editing right now. */
  here: number;
  /** Furniture owned but not placed (shared between all properties). */
  stash: Partial<Record<FurnitureKind, number>>;
  nextId: number;
  nextPid: number;
  mood: number;
  /** Needs (see needs.ts). */
  hunger: number;
  energy: number;
  /** Arena: the weapon you take into a fight, the emotes you own and the ones on your wheel. */
  weapon: string;
  /** Live TV Ticket: Sports Center on every TV you own and on your phone. */
  ticket: boolean;
  /** Sports Center bets (single bets and parlays), settled by the shared league clock. */
  slips: Slip[];
  nextSlip: number;
  emotes: string[];
  wheel: string[];
  stats: { raceWins: number; raceEarnings: number; betWon: number; betLost: number; vendorEarned: number; shifts: number; bnbEarned: number; arenaFights: number; arenaWins: number; arenaEarned: number };
}

export const START_MONEY = 300;
const KEY = 'f1game.watch.save.v2';
const KEY_V1 = 'f1game.watch.save.v1';

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** Stand-in returned by `here`/`residence` while you own nothing (never saved, never entered). */
const NO_HOME: Property = { pid: 0, typeId: 'studio', name: 'No home yet', plan: newPlan('studio'), items: [], spent: 0, bnb: { listed: false, rate: 0, earned: 0, last: 0, stays: 0, rating: 0, guestUntil: 0, guestPays: 0, nextAt: 0 } };

export function newBnb(): BnbState {
  return { listed: false, rate: 0, earned: 0, last: 0, stays: 0, rating: 0, guestUntil: 0, guestPays: 0, nextAt: 0 };
}

export function makeProperty(pid: number, typeId: string): Property {
  const t = propertyType(typeId);
  return { pid, typeId: t.id, name: t.name, plan: newPlan(t.id), items: [], spent: 0, bnb: newBnb() };
}

export function newSave(): SaveData {
  return {
    version: 2,
    money: START_MONEY,
    props: [], // nobody starts with a home: buy the first one at the realty office
    residence: 0,
    here: 0,
    stash: {},
    nextId: 1,
    nextPid: 1,
    mood: 50,
    hunger: NEEDS_START.hunger,
    energy: NEEDS_START.energy,
    weapon: 'longsword',
    ticket: false,
    slips: [],
    nextSlip: 1,
    emotes: ['wave', 'cheer'],
    wheel: ['wave', 'cheer'],
    stats: { raceWins: 0, raceEarnings: 0, betWon: 0, betLost: 0, vendorEarned: 0, shifts: 0, bnbEarned: 0, arenaFights: 0, arenaWins: 0, arenaEarned: 0 },
  };
}

function saneItems(items: unknown, plan: Plan): Placed[] {
  if (!Array.isArray(items)) return [];
  const clean = (items as Placed[]).filter((i) => i && furnitureDef(i.kind) && Number.isInteger(i.x) && Number.isInteger(i.y) && [0, 1, 2, 3].includes(i.rot) && Number.isInteger(i.id));
  return fitToPlan(plan, clean).kept;
}

function saneBnb(b: Partial<BnbState> | undefined): BnbState {
  const base = newBnb();
  if (!b) return base;
  const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return { listed: !!b.listed, rate: n(b.rate, 0), earned: Math.floor(n(b.earned, 0)), last: n(b.last, 0), stays: Math.floor(n(b.stays, 0)), rating: Math.min(5, n(b.rating, 0)), guestUntil: n(b.guestUntil, 0), guestPays: n(b.guestPays, 0), nextAt: n(b.nextAt, 0) };
}

function sane(d: unknown): SaveData | null {
  if (!d || typeof d !== 'object') return null;
  const s = d as SaveData;
  if (s.version !== 2 || !Number.isFinite(s.money) || !Array.isArray(s.props)) return null;
  const base = newSave();
  const props: Property[] = [];
  for (const p of s.props) {
    const plan = sanitizePlan(p?.plan);
    if (!plan || !Number.isInteger(p.pid)) continue;
    props.push({ pid: p.pid, typeId: propertyType(p.typeId).id, name: typeof p.name === 'string' ? p.name.slice(0, 30) : 'Home', plan, items: saneItems(p.items, plan), spent: Math.max(0, Math.floor(Number(p.spent) || 0)), bnb: saneBnb(p.bnb) });
  }
  const has = (pid: number) => props.some((p) => p.pid === pid);
  return {
    ...base,
    ...s,
    money: Math.max(0, Math.floor(s.money)),
    props,
    residence: has(s.residence) ? s.residence : (props[0]?.pid ?? 0),
    here: has(s.here) ? s.here : has(s.residence) ? s.residence : (props[0]?.pid ?? 0),
    stash: { ...(s.stash ?? {}) },
    nextPid: Math.max(s.nextPid || 1, ...props.map((p) => p.pid + 1)),
    hunger: Number.isFinite(s.hunger) ? Math.max(0, Math.min(100, s.hunger)) : base.hunger,
    energy: Number.isFinite(s.energy) ? Math.max(0, Math.min(100, s.energy)) : base.energy,
    weapon: typeof s.weapon === 'string' && PICKABLE.includes(s.weapon) ? s.weapon : base.weapon,
    ticket: s.ticket === true,
    slips: cleanSlips(s.slips),
    nextSlip: Math.max(1, Math.floor(Number(s.nextSlip) || 1)),
    emotes: cleanIds(s.emotes, base.emotes),
    wheel: cleanIds(s.wheel, base.wheel).slice(0, WHEEL_SIZE),
    stats: { ...base.stats, ...(s.stats ?? {}) },
  };
}

/** Keep only well-formed bet slips. */
function cleanSlips(v: unknown): Slip[] {
  const out: Slip[] = [];
  if (!Array.isArray(v)) return out;
  for (const x of v.slice(-60)) {
    const sl = x as Slip;
    if (!sl || !Number.isFinite(sl.stake) || sl.stake < 1 || !Array.isArray(sl.legs) || !sl.legs.length || sl.legs.length > MAX_LEGS) continue;
    const legs: Leg[] = [];
    for (const l of sl.legs) {
      if (!SPORTS.some((q) => q.id === l?.sport) || !['home', 'away', 'draw', 'over', 'under'].includes(l.pick)) continue;
      if (![l.season, l.round, l.index].every(Number.isInteger) || l.round < 0 || l.round >= ROUNDS || l.index < 0 || l.index >= TEAMS / 2 || !(l.odds >= 1)) continue;
      legs.push({ sport: l.sport, season: l.season, round: l.round, index: l.index, pick: l.pick, odds: l.odds, line: Number(l.line) || 0 });
    }
    if (legs.length !== sl.legs.length) continue;
    out.push({ id: Math.floor(Number(sl.id) || 0), legs, stake: Math.floor(sl.stake), placed: Number(sl.placed) || 0, ...(sl.result ? { result: sl.result === 'won' ? 'won' : 'lost', payout: Math.max(0, Math.floor(Number(sl.payout) || 0)) } : {}) } as Slip);
  }
  return out;
}

/** Keep only known emote ids (always including the free ones), without repeats. */
function cleanIds(v: unknown, free: string[]): string[] {
  const out = [...free];
  if (Array.isArray(v)) for (const id of v) if (typeof id === 'string' && EMOTES.some((e) => e.id === id) && !out.includes(id)) out.push(id);
  return out;
}

/** Read a version-1 save (one home, a flat list of furniture) and turn it into properties. */
function migrateV1(raw: string): SaveData | null {
  try {
    const o = JSON.parse(raw) as { money?: number; homeId?: string; homes?: string[]; items?: Placed[]; stash?: SaveData['stash']; nextId?: number; mood?: number; stats?: Partial<SaveData['stats']> };
    if (!Number.isFinite(o.money)) return null;
    const save = newSave();
    save.money = Math.max(0, Math.floor(o.money!));
    save.stash = { ...(o.stash ?? {}) };
    save.nextId = o.nextId ?? 1;
    save.mood = o.mood ?? 50;
    save.stats = { ...save.stats, ...(o.stats ?? {}) };
    const known = (id: unknown) => (typeof id === 'string' && PROPERTY_TYPES.some((t) => t.id === id) ? id : 'studio');
    const current = known(o.homeId);
    const owned = new Set([...(o.homes ?? ['studio']).map(known), current]);
    save.props = [];
    let pid = 1;
    for (const id of PROPERTY_TYPES.map((t) => t.id)) {
      if (!owned.has(id)) continue;
      const p = makeProperty(pid++, id);
      if (id === current) {
        // old furniture coordinates were in the old room's corner; they are kept (clipped to what fits)
        p.items = saneItems(o.items, p.plan);
        const dropped = (o.items ?? []).filter((i) => !p.items.some((k) => k.id === i.id));
        for (const d of dropped) if (furnitureDef(d.kind)) save.stash[d.kind] = (save.stash[d.kind] ?? 0) + 1;
        save.residence = save.here = p.pid;
      }
      save.props.push(p);
    }
    if (!save.props.length) return null;
    save.nextPid = pid;
    return save;
  } catch {
    return null;
  }
}

/** The player's wallet, properties and furniture. Persists to localStorage (any failure just means no saving). */
export class Wallet {
  data: SaveData;

  constructor(private readonly storage: StorageLike | null = defaultStorage()) {
    let loaded: SaveData | null = null;
    try {
      const raw = storage?.getItem(KEY);
      if (raw) loaded = sane(JSON.parse(raw));
      else {
        const old = storage?.getItem(KEY_V1);
        if (old) loaded = migrateV1(old);
      }
    } catch {
      /* unreadable save: start fresh */
    }
    this.data = loaded ?? newSave();
  }

  /** Called after every save (the game uses it to push the save to the server for signed-in people). */
  onSaved: () => void = () => {};

  /** The whole game as JSON, for the server copy. */
  exportJson(): string {
    return JSON.stringify(this.data);
  }

  /** Replace this game with a saved one (after signing in). Returns false, changing nothing, if the text is not a valid save. */
  importJson(text: string): boolean {
    try {
      const d = sane(JSON.parse(text));
      if (!d) return false;
      this.data = d;
      this.save();
      return true;
    } catch {
      return false;
    }
  }

  save(): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage full or blocked */
    }
    this.onSaved();
  }

  get money(): number {
    return this.data.money;
  }

  /** The property you are in right now. */
  get here(): Property {
    return this.data.props.find((p) => p.pid === this.data.here) ?? this.data.props[0] ?? NO_HOME;
  }
  get residence(): Property {
    return this.data.props.find((p) => p.pid === this.data.residence) ?? this.data.props[0] ?? NO_HOME;
  }
  /** Do you own at least one property? (Nobody starts with one.) */
  get hasHome(): boolean {
    return this.data.props.length > 0;
  }
  get plan(): Plan {
    return this.here.plan;
  }
  get items(): Placed[] {
    return this.here.items;
  }

  canAfford(n: number): boolean {
    return this.data.money >= n;
  }

  /** Add (or take, with a negative number) money. Returns false and changes nothing if it would go below zero. */
  add(n: number): boolean {
    const m = Math.round((this.data.money + n) * 100) / 100;
    if (m < 0) return false;
    this.data.money = m;
    this.save();
    return true;
  }

  // ---------------------------------------------------------------- furniture
  buyFurniture(kind: FurnitureKind): boolean {
    const def = furnitureDef(kind);
    if (!def || !this.canAfford(def.price)) return false;
    this.data.money -= def.price;
    this.data.stash[kind] = (this.data.stash[kind] ?? 0) + 1;
    this.save();
    return true;
  }

  /** Put an owned item from the stash into the current property. The caller has already validated the position. */
  place(kind: FurnitureKind, x: number, y: number, rot: 0 | 1 | 2 | 3): Placed | null {
    const n = this.data.stash[kind] ?? 0;
    if (n <= 0) return null;
    this.data.stash[kind] = n - 1;
    const p: Placed = { id: this.data.nextId++, kind, x, y, rot };
    this.items.push(p);
    this.save();
    return p;
  }

  /** Take a placed item back into the stash. */
  store(id: number): boolean {
    const items = this.items;
    const i = items.findIndex((p) => p.id === id);
    if (i < 0) return false;
    const [p] = items.splice(i, 1);
    this.data.stash[p.kind] = (this.data.stash[p.kind] ?? 0) + 1;
    this.save();
    return true;
  }

  /** Sell a placed item for a share of its price. */
  sell(id: number): number {
    const items = this.items;
    const i = items.findIndex((p) => p.id === id);
    if (i < 0) return 0;
    const [p] = items.splice(i, 1);
    const refund = Math.floor((furnitureDef(p.kind)?.price ?? 0) * SELL_BACK);
    this.data.money += refund;
    this.save();
    return refund;
  }

  // ---------------------------------------------------------------- properties
  /** Buy a property (you can own many). Returns its id, or null if you cannot afford it. */
  buyProperty(typeId: string): number | null {
    const t = PROPERTY_TYPES.find((x) => x.id === typeId);
    if (!t || !this.canAfford(t.price)) return null;
    this.data.money -= t.price;
    const p = makeProperty(this.data.nextPid++, t.id);
    const first = this.data.props.length === 0;
    this.data.props.push(p);
    if (first) this.data.residence = this.data.here = p.pid;
    this.save();
    return p.pid;
  }

  /** Go to (edit / walk around) one of your properties. */
  goTo(pid: number): boolean {
    if (!this.data.props.some((p) => p.pid === pid)) return false;
    this.data.here = pid;
    this.save();
    return true;
  }

  /** Make a property your residence (the home others visit). */
  moveIn(pid: number): boolean {
    const p = this.data.props.find((q) => q.pid === pid);
    if (!p) return false;
    this.data.residence = pid;
    this.data.here = pid;
    p.bnb.listed = false; // you cannot rent out the place you live in
    this.save();
    return true;
  }

  /** What selling a property would pay: 60 % of what you put into it (price plus building work). */
  resaleValue(pid: number): number {
    const p = this.data.props.find((q) => q.pid === pid);
    if (!p) return 0;
    const itemValue = p.items.reduce((n, i) => n + Math.floor((furnitureDef(i.kind)?.price ?? 0) * SELL_BACK), 0);
    return Math.floor((propertyType(p.typeId).price + p.spent) * SELL_BACK) + itemValue;
  }

  sellProperty(pid: number): number {
    if (this.data.props.length <= 1 || pid === this.data.residence) return 0;
    const i = this.data.props.findIndex((q) => q.pid === pid);
    if (i < 0) return 0;
    const value = this.resaleValue(pid);
    this.data.props.splice(i, 1);
    if (this.data.here === pid) this.data.here = this.data.residence;
    this.data.money += value;
    this.save();
    return value;
  }

  /**
   * Apply a building change to the current property for `cost` (or `refund`). Furniture that no longer fits goes to the stash.
   * Returns the number of items moved to the stash, or a message if you cannot afford it.
   */
  rebuild(plan: Plan, cost: number, refund = 0): number | string {
    if (cost > this.data.money) return `You need $${Math.ceil(cost).toLocaleString('en-US')}.`;
    const p = this.here;
    this.data.money += refund - cost;
    p.spent += Math.max(0, cost - refund);
    p.plan = plan;
    const { kept, dropped } = fitToPlan(plan, p.items);
    p.items = kept;
    for (const d of dropped) this.data.stash[d.kind] = (this.data.stash[d.kind] ?? 0) + 1;
    this.save();
    return dropped.length;
  }

  /** The best TV placed in the property you are in: its tier, or -1 if there is none. */
  get tvTier(): number {
    return tvTierOf(this.items);
  }

  /** Buy the Live TV Ticket (once). */
  buyTicket(): boolean {
    if (this.data.ticket || !this.canAfford(TICKET_PRICE)) return false;
    this.data.money -= TICKET_PRICE;
    this.data.ticket = true;
    this.save();
    return true;
  }

  /** Place a bet: one leg is a single, several make a parlay. Returns an error message or null. */
  placeSlip(legs: Leg[], stake: number, now: number): string | null {
    if (!this.data.ticket) return 'You need the Live TV Ticket to bet on Sports Center.';
    if (!legs.length) return 'Pick something to bet on first.';
    if (legs.length > MAX_LEGS) return `A parlay can have at most ${MAX_LEGS} legs.`;
    stake = Math.floor(stake);
    if (!(stake >= 1)) return 'Enter a stake of at least $1.';
    if (!this.canAfford(stake)) return 'You cannot afford that stake.';
    const seen = new Set<string>();
    for (const l of legs) {
      const k = `${l.sport}:${l.season}:${l.round}:${l.index}`;
      if (seen.has(k)) return 'A parlay cannot use the same game twice.';
      seen.add(k);
    }
    this.data.money -= stake;
    this.data.slips.push({ id: this.data.nextSlip++, legs: legs.map((l) => ({ ...l })), stake, placed: now });
    if (this.data.slips.length > 60) this.data.slips.splice(0, this.data.slips.length - 60);
    this.save();
    return null;
  }

  /** Pay out or close every slip whose games have finished. Returns the money won and how many slips were settled. */
  settleSlips(now: number): { paid: number; won: number; lost: number } {
    let paid = 0;
    let won = 0;
    let lost = 0;
    this.data.slips = this.data.slips.map((sl) => {
      if (sl.result) return sl;
      const r = settle(sl, now);
      if (r.result === 'won') {
        paid += r.payout ?? 0;
        won++;
      } else if (r.result === 'lost') lost++;
      return r;
    });
    if (paid > 0) this.data.money += paid;
    if (won || lost) {
      this.data.stats.betWon += paid;
      this.save();
    }
    return { paid, won, lost };
  }

  eat(mood: number, fill = 0): void {
    this.data.mood = Math.min(100, this.data.mood + mood);
    if (fill) this.data.hunger = eatFood(this.needs, fill).hunger;
    this.save();
  }

  /** Buy an emote (for its price in dollars); it goes on the wheel if there is room. */
  buyEmote(id: string): boolean {
    const e = EMOTES.find((x) => x.id === id);
    if (!e || this.data.emotes.includes(id) || this.data.money < e.price) return false;
    this.data.money -= e.price;
    this.data.emotes.push(id);
    if (this.data.wheel.length < WHEEL_SIZE) this.data.wheel.push(id);
    this.save();
    return true;
  }

  /** Put an owned emote on, or take it off, your wheel (it keeps at least one). */
  toggleWheel(id: string): boolean {
    if (!this.data.emotes.includes(id)) return false;
    const i = this.data.wheel.indexOf(id);
    if (i >= 0) {
      if (this.data.wheel.length <= 1) return false;
      this.data.wheel.splice(i, 1);
    } else {
      if (this.data.wheel.length >= WHEEL_SIZE) return false;
      this.data.wheel.push(id);
    }
    this.save();
    return true;
  }

  setWeapon(id: string): void {
    if (PICKABLE.includes(id)) {
      this.data.weapon = id;
      this.save();
    }
  }

  get needs(): Needs {
    return { hunger: this.data.hunger, energy: this.data.energy };
  }

  /** Time passes awake (not saved on every call: the caller saves now and then). */
  tickNeeds(dt: number): void {
    const n = drain(this.needs, dt);
    this.data.hunger = n.hunger;
    this.data.energy = n.energy;
  }

  /** Time passes asleep in a bed. */
  tickSleep(dt: number, comfort = 1): void {
    const n = sleepStep(this.needs, dt, comfort);
    this.data.hunger = n.hunger;
    this.data.energy = n.energy;
  }
}

export function tvTierOf(items: ReadonlyArray<{ kind: string }>): number {
  let best = -1;
  for (const p of items) {
    const t = furnitureDef(p.kind)?.tv;
    if (t !== undefined && t > best) best = t;
  }
  return best;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export { CELL, FURNITURE };
