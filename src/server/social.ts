import type { Send } from './world';
import { sanitizePlan, type HomeSnapshot as PlanHomeSnapshot, type PlanSnapshotItem } from '../watch/plan';


/** Where accounts are kept between server restarts (the server passes a file; tests and the in-page world pass nothing). */
export interface AccountStorage {
  load(): string | null;
  save(text: string): void;
}

export type HomeItem = PlanSnapshotItem;
export type HomeSnapshot = PlanHomeSnapshot;
export interface Sms {
  from: string;
  to: string;
  body: string;
  t: number;
}
export interface OwnedHome {
  pid: number;
  address: string;
  home: HomeSnapshot;
  /** Earth B&B: nightly price while listed for rent (absent = not listed). */
  price?: number;
}
/** Password hashing, supplied by the server (node:crypto). Without it (the offline fallback in the browser) sign-in is unavailable. */
export interface Hasher {
  hash(password: string): string;
  verify(password: string, stored: string): boolean;
}
export const MAX_SAVE_BYTES = 200_000;
export const USER_RE = /^[a-z0-9_]{3,16}$/;

export interface Account {
  /** Sign-in name (lower case) and password hash, once the person has created an account. */
  user?: string;
  pass?: string;
  /** The person's saved game (their wallet as JSON), kept so it follows them to any device. */
  save?: string;
  cid: string;
  name: string;
  phone: string;
  /** Address of the home you live in ('' until you own one). */
  address: string;
  /** Every property you own; each has its own address. */
  homes: OwnedHome[];
  inbox: Sms[];
  /** Rent paid to this person's Earth B&B listings that their game has not collected yet. */
  earnings?: number;
}

interface Conn {
  id: number;
  cid: string;
  name: string;
  account: Account | null;
  place: string;
  pos: { x: number; y: number; z: number; yaw: number; pose: string; em: number } | null;
}

const STREETS = ['Apex Road', 'Pit Lane', 'Chicane Close', 'Paddock Way', 'Hairpin Court', 'Podium Street', 'Slipstream Avenue', 'Grid Row', 'Kerb Lane', 'Checkered Terrace', 'Marshal Mews', 'Boxbox Boulevard', 'Parc Ferme Place', 'Safety Car Square', 'Turn One Terrace', 'Downforce Drive', 'Overtake Alley', 'Pole Position Park'];
export const BOT_PHONE = '555-0100';
const MAX_ITEMS = 80;
const MAX_INBOX = 200;
const MAX_HOMES = 12;
export const MIN_NIGHT = 10;
export const MAX_NIGHT = 5000;
const validPrice = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= MIN_NIGHT && n <= MAX_NIGHT;
const HOME_KINDS = new Set(['bed', 'sofa', 'armchair', 'table', 'chair', 'shelf', 'plant', 'lamp', 'rug', 'desk', 'fridge', 'tv_tube', 'tv_hd', 'tv_4k', 'toilet', 'bath', 'sink', 'stove', 'wardrobe', 'pingpong', 'pool']);

/**
 * People in the world: identity (phone number, home address), text messages, who is where (stands of a race, someone's home),
 * home layouts that others can visit, and the shared TV in each home (watch parties).
 */
const validJson = (t: string): boolean => {
  try {
    return typeof JSON.parse(t) === 'object';
  } catch {
    return false;
  }
};

export class Social {
  private readonly conns = new Map<number, Conn>();
  private readonly accounts = new Map<string, Account>(); // by cid
  private readonly byPhone = new Map<string, Account>();
  private readonly byUser = new Map<string, Account>();
  private readonly failures = new Map<number, number>();
  private readonly byAddress = new Map<string, { a: Account; pid: number }>();
  private readonly tv = new Map<string, { ch: string; watchers: Set<number> }>(); // by place
  private crowdClock = 0;
  private dirty = false;
  private saveClock = 0;

  constructor(
    private readonly send: Send,
    private readonly storage?: AccountStorage,
    private readonly now: () => number = () => Date.now(),
    private readonly rng: () => number = Math.random,
    private readonly hasher?: Hasher,
  ) {
    this.load();
  }

  // ---------------------------------------------------------------- persistence
  private load(): void {
    try {
      const text = this.storage?.load();
      if (!text) return;
      const raw = JSON.parse(text) as { accounts?: Account[] };
      for (const a of raw.accounts ?? []) {
        if (typeof a.cid !== 'string' || typeof a.phone !== 'string') continue;
        a.inbox = Array.isArray(a.inbox) ? a.inbox.slice(-MAX_INBOX) : [];
        // Older files had one address and one home per person; everyone now buys their homes, so those start empty.
        const homes: OwnedHome[] = [];
        for (const h of Array.isArray(a.homes) ? a.homes : []) {
          const home = this.cleanHome(h?.home);
          if (home && Number.isInteger(h.pid) && typeof h.address === 'string' && !this.byAddress.has(h.address)) homes.push({ pid: h.pid, address: h.address, home, ...(validPrice(h.price) ? { price: h.price } : {}) });
        }
        if (!(a.earnings! > 0)) delete a.earnings;
        a.homes = homes;
        a.address = homes.some((h) => h.address === a.address) ? a.address : '';
        this.accounts.set(a.cid, a);
        this.byPhone.set(a.phone, a);
        if (typeof a.user === 'string' && typeof a.pass === 'string' && !this.byUser.has(a.user)) this.byUser.set(a.user, a);
        else {
          delete a.user;
          delete a.pass;
        }
        if (typeof a.save !== 'string') delete a.save;
        for (const h of homes) this.byAddress.set(h.address, { a, pid: h.pid });
      }
    } catch {
      /* a corrupt data file just starts fresh */
    }
  }

  save(): void {
    if (!this.storage || !this.dirty) return;
    this.dirty = false;
    try {
      this.storage.save(JSON.stringify({ accounts: [...this.accounts.values()] }));
    } catch {
      /* best effort */
    }
  }

  // ---------------------------------------------------------------- identity
  private account(cid: string, name: string): Account {
    let a = this.accounts.get(cid);
    if (!a) {
      // Random, unique per person (not handed out in a fixed order, so every server and every offline world differs).
      let phone = '';
      for (let k = 0; !phone && k < 20000; k++) {
        const p = `555-${String(100 + Math.floor(this.rng() * 9900)).padStart(4, '0')}`;
        if (!this.byPhone.has(p) && p !== BOT_PHONE) phone = p;
      }
      if (!phone) phone = `555-${this.accounts.size + 10000}`;
      a = { cid, name, phone, address: '', homes: [], inbox: [] };
      this.accounts.set(cid, a);
      this.byPhone.set(phone, a);
      this.dirty = true;
      this.save(); // a new person's number is kept at once
    }
    return a;
  }

  connect(id: number, name: string): void {
    this.conns.set(id, { id, cid: '', name, account: null, place: '', pos: null });
  }

  hello(id: number, name: string, cid: unknown): { user: string; phone: string; address: string; homes: Record<number, string>; inbox: Sms[]; name: string } {
    const c = this.conns.get(id)!;
    const key = typeof cid === 'string' && /^[\w-]{6,64}$/.test(cid) ? cid : `anon-${id}-${this.now()}`;
    if (!c.account || c.cid !== key) {
      c.cid = key;
      c.account = this.account(key, name);
    }
    // Everyone who has not picked a name is "Guest" plus the end of their number, so two people never look the same.
    if (c.account.user) name = c.account.user;
    else if (!name || name === 'Driver' || name === 'Guest') name = `Guest ${c.account.phone.slice(-4)}`;
    if (c.account.name !== name) {
      c.account.name = name;
      this.dirty = true;
    }
    c.name = name;
    return { user: c.account.user ?? '', phone: c.account.phone, address: c.account.address, homes: this.homeMap(c.account), inbox: c.account.inbox.slice(-100), name };
  }

  // ---------------------------------------------------------------- sign in and cloud save
  private auth(id: number, m: Record<string, unknown>): void {
    this.send(id, { type: 'auth', ...m });
  }

  /** Turn this person's account into a named one (user name + password) and keep their progress. */
  signup(id: number, user: unknown, pass: unknown, save: unknown): void {
    const c = this.conns.get(id);
    if (!c?.account) return;
    if (!this.hasher) return this.auth(id, { ok: false, op: 'signup', error: 'Accounts need the online server. You are playing offline.' });
    const u = typeof user === 'string' ? user.trim().toLowerCase() : '';
    if (!USER_RE.test(u)) return this.auth(id, { ok: false, op: 'signup', error: 'User names are 3 to 16 letters, numbers or underscores.' });
    if (typeof pass !== 'string' || pass.length < 6 || pass.length > 100) return this.auth(id, { ok: false, op: 'signup', error: 'Passwords need at least 6 characters.' });
    if (c.account.user) return this.auth(id, { ok: false, op: 'signup', error: `You are already signed in as ${c.account.user}.` });
    if (this.byUser.has(u)) return this.auth(id, { ok: false, op: 'signup', error: 'That user name is taken.' });
    c.account.user = u;
    c.account.pass = this.hasher.hash(pass);
    if (typeof save === 'string' && save.length <= MAX_SAVE_BYTES && validJson(save)) c.account.save = save;
    c.account.name = u;
    c.name = u;
    this.byUser.set(u, c.account);
    this.dirty = true;
    this.save();
    this.auth(id, { ok: true, op: 'signup', user: u, cid: c.account.cid, save: c.account.save ?? '' });
  }

  /** Sign in: this connection becomes that account (their phone number, homes and saved game). */
  login(id: number, user: unknown, pass: unknown): void {
    const c = this.conns.get(id);
    if (!c) return;
    if (!this.hasher) return this.auth(id, { ok: false, op: 'login', error: 'Accounts need the online server. You are playing offline.' });
    if ((this.failures.get(id) ?? 0) >= 8) return this.auth(id, { ok: false, op: 'login', error: 'Too many wrong tries. Reload the page to try again.' });
    const a = typeof user === 'string' ? this.byUser.get(user.trim().toLowerCase()) : undefined;
    if (!a || typeof pass !== 'string' || !a.pass || !this.hasher.verify(pass, a.pass)) {
      this.failures.set(id, (this.failures.get(id) ?? 0) + 1);
      return this.auth(id, { ok: false, op: 'login', error: 'Wrong user name or password.' });
    }
    this.failures.delete(id);
    if (c.place) this.leavePlace(c);
    c.account = a;
    c.cid = a.cid;
    c.name = a.user!;
    this.auth(id, { ok: true, op: 'login', user: a.user, cid: a.cid, save: a.save ?? '' });
  }

  /** Store the signed-in person's game. Guests are ignored: their game stays in their own browser. */
  saveData(id: number, data: unknown): void {
    const c = this.conns.get(id);
    if (!c?.account?.user || typeof data !== 'string' || data.length > MAX_SAVE_BYTES || !validJson(data)) return;
    c.account.save = data;
    this.dirty = true;
  }

  disconnect(id: number): void {
    this.failures.delete(id);
    const c = this.conns.get(id);
    this.conns.delete(id);
    if (c) this.leavePlace(c);
    this.save();
  }

  // ---------------------------------------------------------------- places and avatars
  private leavePlace(c: Conn): void {
    const t = this.tv.get(c.place);
    if (t?.watchers.delete(c.id)) this.pushTv(c.place);
    c.pos = null;
  }

  setPlace(id: number, place: unknown): void {
    const c = this.conns.get(id);
    if (!c || typeof place !== 'string' || place.length > 80) return;
    if (c.place === place) return;
    this.leavePlace(c);
    c.place = place;
    const t = this.tv.get(place);
    if (t) this.send(id, { type: 'tv', place, ch: t.ch, watchers: t.watchers.size });
  }

  setPos(id: number, m: Record<string, unknown>): void {
    const c = this.conns.get(id);
    if (!c || !c.place) return;
    const n = (k: string) => (typeof m[k] === 'number' && Number.isFinite(m[k] as number) ? Math.round((m[k] as number) * 100) / 100 : null);
    const x = n('x'), y = n('y'), z = n('z'), yaw = n('yaw');
    if (x === null || y === null || z === null || yaw === null || Math.abs(x) > 5000 || Math.abs(y) > 5000) return;
    c.pos = { x, y, z, yaw, pose: m.pose === 'sit' || m.pose === 'lie' ? m.pose : 'stand', em: typeof m.em === 'number' && m.em >= 0 && m.em <= 20 ? Math.floor(m.em) : 0 };
  }

  /** Who is in a place (for tests and the directory). */
  members(place: string): Conn[] {
    return [...this.conns.values()].filter((c) => c.place === place);
  }

  tick(dt: number): void {
    this.crowdClock += dt;
    this.saveClock += dt;
    if (this.saveClock > 30) {
      this.saveClock = 0;
      this.save();
    }
    if (this.crowdClock < 0.12) return;
    this.crowdClock = 0;
    const places = new Map<string, Conn[]>();
    for (const c of this.conns.values()) if (c.place && c.pos) (places.get(c.place) ?? places.set(c.place, []).get(c.place)!).push(c);
    for (const [place, list] of places) {
      for (const c of this.members(place)) {
        const people = list.filter((o) => o.id !== c.id).map((o) => ({ id: o.id, name: o.name, ...o.pos! }));
        this.send(c.id, { type: 'crowd', place, people });
      }
    }
    // Someone who is alone still needs to learn that everybody left.
    for (const c of this.conns.values()) if (c.place && !places.has(c.place)) this.send(c.id, { type: 'crowd', place: c.place, people: [] });
  }

  // ---------------------------------------------------------------- homes
  private cleanHome(h: unknown): HomeSnapshot | null {
    const o = h as { typeId?: unknown; name?: unknown; plan?: unknown; items?: unknown } | null;
    if (!o || !Array.isArray(o.items)) return null;
    const plan = sanitizePlan(o.plan);
    if (!plan) return null;
    const items: HomeItem[] = [];
    for (const it of o.items.slice(0, MAX_ITEMS) as Array<Record<string, unknown>>) {
      if (typeof it?.kind !== 'string' || !HOME_KINDS.has(it.kind)) continue;
      const { x, y, rot } = it as { x: unknown; y: unknown; rot: unknown };
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(rot) || (rot as number) < 0 || (rot as number) > 3) continue;
      items.push({ kind: it.kind, x: x as number, y: y as number, rot: rot as number });
    }
    const name = typeof o.name === 'string' ? o.name.replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 30) || 'Home' : 'Home';
    return { typeId: typeof o.typeId === 'string' ? o.typeId.slice(0, 20) : 'studio', name, plan, items };
  }

  private homeMap(a: Account): Record<number, string> {
    const m: Record<number, string> = {};
    for (const h of a.homes) m[h.pid] = h.address;
    return m;
  }

  private newAddress(): string {
    for (let k = 0; k < 20000; k++) {
      const ad = `${1 + Math.floor(this.rng() * 998)} ${STREETS[Math.floor(this.rng() * STREETS.length)]}`;
      if (!this.byAddress.has(ad)) return ad;
    }
    return `${this.byAddress.size + 1000} ${STREETS[0]}`;
  }

  /**
   * Publish every property you own: `list` is [{pid, residence, home}]. A new property gets its own unique address, a sold one
   * loses it. The reply carries the address of each property.
   */
  publishHomes(id: number, list: unknown): void {
    const c = this.conns.get(id);
    if (!c?.account || !Array.isArray(list)) return;
    const a = c.account;
    const keep = new Set<number>();
    let residence = '';
    for (const e of list.slice(0, MAX_HOMES) as Array<Record<string, unknown>>) {
      const home = this.cleanHome(e?.home);
      if (!home || !Number.isInteger(e.pid) || keep.has(e.pid as number)) continue;
      const pid = e.pid as number;
      keep.add(pid);
      let h = a.homes.find((x) => x.pid === pid);
      if (!h) {
        h = { pid, address: this.newAddress(), home };
        a.homes.push(h);
        this.byAddress.set(h.address, { a, pid });
      }
      h.home = home;
      if (e.price === null || e.price === undefined) delete h.price;
      else if (validPrice(e.price)) h.price = e.price as number;
      if (e.residence === true) residence = h.address;
    }
    for (const h of [...a.homes]) {
      if (keep.has(h.pid)) continue;
      a.homes.splice(a.homes.indexOf(h), 1);
      this.byAddress.delete(h.address);
    }
    a.address = residence || a.homes[0]?.address || '';
    this.dirty = true;
    this.save();
    this.send(id, { type: 'homes', homes: this.homeMap(a), address: a.address });
  }

  visit(id: number, address: unknown): void {
    const c = this.conns.get(id);
    if (!c) return;
    const e = typeof address === 'string' ? this.byAddress.get(address.trim()) : undefined;
    const h = e?.a.homes.find((x) => x.pid === e.pid);
    if (!e || !h) return void this.send(id, { type: 'visitErr', error: 'No home at that address' });
    this.send(id, { type: 'homeInfo', address: h.address, owner: e.a.name, home: h.home, own: e.a === c.account, pid: h.pid });
  }

  /** Earth B&B: every home that is listed for rent, other people's only. */
  listings(id: number): void {
    const c = this.conns.get(id);
    if (!c) return;
    const out: Array<{ address: string; owner: string; name: string; price: number; rooms: number; guests: number }> = [];
    for (const a of this.accounts.values()) {
      if (a === c.account) continue;
      for (const h of a.homes) if (h.price) out.push({ address: h.address, owner: a.name, name: h.home.name, price: h.price, rooms: h.home.plan.rooms.length, guests: this.members(`home:${h.address}`).length });
    }
    out.sort((x, y) => x.price - y.price);
    this.send(id, { type: 'bnb', listings: out.slice(0, 40) });
  }

  /** Book a night: the renter's game pays `price`, which is kept for the owner until their game collects it. */
  rent(id: number, address: unknown): void {
    const c = this.conns.get(id);
    if (!c?.account) return;
    const e = typeof address === 'string' ? this.byAddress.get(address.trim()) : undefined;
    const h = e?.a.homes.find((x) => x.pid === e.pid);
    if (!e || !h || !h.price) return void this.send(id, { type: 'rentErr', error: 'That place is no longer listed.' });
    if (e.a === c.account) return void this.send(id, { type: 'rentErr', error: 'That is your own place. Use Sleep here.' });
    e.a.earnings = (e.a.earnings ?? 0) + h.price;
    this.dirty = true;
    this.save();
    this.send(id, { type: 'rented', address: h.address, price: h.price, owner: e.a.name });
    for (const o of this.conns.values()) if (o.account === e.a) this.sendPayout(o.id, `${c.name} stayed at ${h.home.name}`);
  }

  /** Tell a person's game about rent waiting for them. */
  sendPayout(id: number, note = 'Earth B&B rent'): void {
    const c = this.conns.get(id);
    const n = c?.account?.earnings ?? 0;
    if (n > 0) this.send(id, { type: 'payout', amount: n, note });
  }

  /** The game banked `amount` into the wallet. */
  payoutAck(id: number, amount: unknown): void {
    const a = this.conns.get(id)?.account;
    if (!a?.earnings || typeof amount !== 'number' || !(amount > 0)) return;
    a.earnings = Math.max(0, a.earnings - Math.floor(amount));
    if (a.earnings <= 0) delete a.earnings;
    this.dirty = true;
    this.save();
  }

  directory(id: number): void {
    const homes: Array<{ address: string; owner: string; homeName: string; rooms: number; visitors: number; online: boolean }> = [];
    for (const a of this.accounts.values()) {
      const online = [...this.conns.values()].some((c) => c.account === a);
      for (const h of a.homes) homes.push({ address: h.address, owner: a.name, homeName: h.home.name, rooms: h.home.plan.rooms.length, visitors: this.members(`home:${h.address}`).length, online });
    }
    homes.sort((x, y) => Number(y.online) - Number(x.online) || y.visitors - x.visitors);
    this.send(id, { type: 'dir', homes: homes.slice(0, 30) });
  }

  // ---------------------------------------------------------------- watch-party TV
  tvMessage(id: number, m: Record<string, unknown>): void {
    const c = this.conns.get(id);
    if (!c || !c.place.startsWith('home:')) return;
    const t = this.tv.get(c.place) ?? { ch: typeof m.ch === 'string' ? m.ch.slice(0, 40) : '', watchers: new Set<number>() };
    if (typeof m.ch === 'string') t.ch = m.ch.slice(0, 40);
    if (m.watching === true) t.watchers.add(id);
    if (m.watching === false) t.watchers.delete(id);
    this.tv.set(c.place, t);
    this.pushTv(c.place);
  }

  private pushTv(place: string): void {
    const t = this.tv.get(place);
    if (!t) return;
    for (const c of this.members(place)) this.send(c.id, { type: 'tv', place, ch: t.ch, watchers: t.watchers.size });
    if (t.watchers.size === 0) this.tv.delete(place);
  }

  // ---------------------------------------------------------------- texting
  text(id: number, m: Record<string, unknown>): void {
    const c = this.conns.get(id);
    if (!c?.account) return;
    const body = typeof m.body === 'string' ? m.body.trim().slice(0, 300) : '';
    const to = typeof m.to === 'string' ? m.to.trim() : '';
    if (!body) return;
    if (to === BOT_PHONE) {
      const msg: Sms = { from: c.account.phone, to, body, t: this.now() };
      this.deliver(c.account, msg);
      this.deliver(c.account, { from: BOT_PHONE, to: c.account.phone, body: this.botReply(body), t: this.now() });
      return;
    }
    const target = this.byPhone.get(to);
    if (!target) return void this.send(id, { type: 'smsErr', to, error: 'That number is not in service' });
    const msg: Sms = { from: c.account.phone, to: target.phone, body, t: this.now() };
    this.deliver(c.account, msg);
    if (target !== c.account) this.deliver(target, msg);
  }

  private deliver(a: Account, msg: Sms): void {
    a.inbox.push(msg);
    if (a.inbox.length > MAX_INBOX) a.inbox.shift();
    this.dirty = true;
    for (const c of this.conns.values()) if (c.account === a) this.send(c.id, { type: 'sms', msg });
  }

  /** "Race Control" answers any text so a lone player can try the phone. */
  protected botReply(body: string): string {
    const b = body.toLowerCase();
    if (b.includes('help')) return 'Race Control: text me anything. Your own number is in Settings. Visit friends with their address in Maps.';
    if (b.includes('odds') || b.includes('bet')) return 'Race Control: open the Bets app on your phone for live odds on every channel.';
    return 'Race Control: message received. Tune the BROADCAST channel on a 4K TV for the best view of the action.';
  }
}
