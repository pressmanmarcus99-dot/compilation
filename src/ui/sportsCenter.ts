// Sports Center: live scores, standings, trades and betting for the four shared leagues. Used on the phone, on your TVs
// (with the Live TV Ticket) and in the sports bar in town (watching only).
import { GAME_MS, MAX_LEGS, ROUNDS, SPORTS, board, roundStart, canBet, leagueAt, nextRound, oddsFor, simulate, slipOdds, type Leg, type Pick, type SportId } from '../sports/league';
import { adAt, type Ad, type AdTarget } from './ads';
import type { Wallet } from '../watch/save';

const fmt = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

export const SPORTS_CSS = `
.sc{background:#10141c;color:#e8ecf4;font:13px system-ui,sans-serif;display:flex;flex-direction:column;height:100%;min-height:0}
.sc *{box-sizing:border-box}
.sc-head{display:flex;gap:8px;align-items:center;padding:8px 10px;background:#0a0d13;border-bottom:1px solid #263041}
.sc-head b{font-size:15px;flex:1}
.sc-tabs{display:flex;gap:4px;padding:6px 8px;flex-wrap:wrap}
.sc button{font:inherit;color:inherit;background:#222b3a;border:1px solid #33405a;border-radius:6px;padding:4px 8px;cursor:pointer}
.sc button.on{background:#2e6fe0;border-color:#5b95f5}
.sc button:disabled{opacity:.45;cursor:default}
.sc-body{flex:1;overflow:auto;padding:6px 10px;min-height:0}
.sc h4{margin:10px 0 4px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8fa3c4}
.sc-game{background:#171d29;border:1px solid #263041;border-radius:8px;padding:6px 8px;margin:5px 0}
.sc-line{display:flex;justify-content:space-between;gap:8px}
.sc-line .sc-s{font-weight:700;font-variant-numeric:tabular-nums}
.sc-live{color:#ff5a5a;font-weight:700;font-size:11px}
.sc-fin{color:#8fa3c4;font-size:11px}
.sc-ev{color:#aab6cc;font-size:11px;margin-top:2px}
.sc-bets{display:flex;gap:4px;flex-wrap:wrap;margin-top:4px}
.sc-bets button.pick{background:#1d3b2a;border-color:#2f7d4f}
.sc-bets button.pick.on{background:#2a9d57}
.sc table{width:100%;border-collapse:collapse}
.sc td,.sc th{padding:3px 5px;text-align:right;border-bottom:1px solid #1d2535}
.sc td:first-child,.sc th:first-child{text-align:left}
.sc-slip{border-top:1px solid #263041;background:#0a0d13;padding:6px 10px}
.sc-slip input{width:80px;background:#171d29;color:inherit;border:1px solid #33405a;border-radius:6px;padding:3px 6px}
.sc-ad{margin:6px 10px;padding:6px 8px;background:#2b2108;border:1px solid #6b5416;border-radius:8px;font-size:12px;display:flex;gap:8px;align-items:center;justify-content:space-between}
.sc-ad span{opacity:.6;font-size:10px;text-transform:uppercase}
.sc .m{color:#8fa3c4}
`;
let cssDone = false;
export function ensureSportsCss(): void {
  if (cssDone || typeof document === 'undefined') return;
  cssDone = true;
  const s = document.createElement('style');
  s.textContent = SPORTS_CSS;
  document.head.append(s);
}

export interface SportsOpts {
  wallet: Wallet;
  now: () => number;
  /** Bets and slips need the Live TV Ticket; the sports bar in town only shows scores. */
  canBet: () => boolean;
  onClose?: () => void;
  onAd: (target: AdTarget) => void;
  title?: string;
}

type View = 'games' | 'table' | 'news' | 'bets';

/** The Sports Center screen. `tick()` keeps it live; it only rebuilds what changed. */
export class SportsCenter {
  readonly root = el('div', 'sc');
  private sport: SportId = 'basketball';
  private view: View = 'games';
  private body = el('div', 'sc-body');
  private slipBox = el('div', 'sc-slip');
  private adBox = el('div', 'sc-ad');
  private money = el('span', 'm');
  private tabs = el('div', 'sc-tabs');
  private legs: Leg[] = [];
  private stake = el('input');
  private msg = el('div', 'm');
  private lastKey = '';
  private adNow: Ad | null = null;

  constructor(private readonly o: SportsOpts) {
    ensureSportsCss();
    const head = el('div', 'sc-head');
    head.append(el('b', '', o.title ?? '📺 Sports Center'), this.money);
    if (o.onClose) {
      const x = el('button', '', 'Close');
      x.id = 'sc-close';
      x.addEventListener('click', () => o.onClose!());
      head.append(x);
    }
    this.stake.type = 'number';
    this.stake.min = '1';
    this.stake.value = '25';
    this.stake.id = 'sc-stake';
    this.root.append(head, this.tabs, this.body, this.adBox, this.slipBox);
    this.adBox.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON' && this.adNow) o.onAd(this.adNow.target);
    });
    this.buildTabs();
    this.renderSlip();
    this.tick(true);
  }

  private buildTabs(): void {
    this.tabs.replaceChildren();
    for (const s of SPORTS) {
      const b = el('button', this.sport === s.id ? 'on' : '', `${s.icon} ${s.name}`);
      b.dataset.sport = s.id;
      b.addEventListener('click', () => {
        this.sport = s.id;
        this.buildTabs();
        this.tick(true);
      });
      this.tabs.append(b);
    }
    for (const [v, label] of [['games', 'Games'], ['table', 'Standings'], ['news', 'Trades'], ['bets', 'My bets']] as const) {
      const b = el('button', this.view === v ? 'on' : '', label);
      b.dataset.view = v;
      b.addEventListener('click', () => {
        this.view = v;
        this.buildTabs();
        this.tick(true);
      });
      this.tabs.append(b);
    }
  }

  private pickKey = (l: { sport: string; season: number; round: number; index: number }) => `${l.sport}:${l.season}:${l.round}:${l.index}`;

  private togglePick(sport: SportId, season: number, round: number, index: number, pick: Pick, odds: number, line: number): void {
    const k = this.pickKey({ sport, season, round, index });
    const at = this.legs.findIndex((l) => this.pickKey(l) === k);
    if (at >= 0 && this.legs[at].pick === pick) this.legs.splice(at, 1);
    else {
      if (at >= 0) this.legs.splice(at, 1);
      else if (this.legs.length >= MAX_LEGS) {
        this.msg.textContent = `A parlay can have at most ${MAX_LEGS} legs.`;
        return;
      }
      this.legs.push({ sport, season, round, index, pick, odds, line });
    }
    this.msg.textContent = '';
    this.renderSlip();
    this.tick(true);
  }

  private renderSlip(): void {
    const b = this.slipBox;
    b.replaceChildren();
    if (!this.o.canBet()) {
      b.append(el('div', 'm', 'Betting needs the Live TV Ticket (buy it in the phone Store app).'));
      return;
    }
    if (!this.legs.length) {
      b.append(el('div', 'm', 'Tap odds to build a bet. Tap several games for a parlay.'), this.msg);
      return;
    }
    const total = this.legs.reduce((n, l) => n * l.odds, 1);
    for (const l of this.legs) {
      const g = simulate(l.sport, l.season, l.round, l.index);
      const t = leagueAt(l.sport, l.season).teams;
      const what = l.pick === 'home' ? `${t[g.homeId].name} win` : l.pick === 'away' ? `${t[g.awayId].name} win` : l.pick === 'draw' ? 'Draw' : `${l.pick === 'over' ? 'Over' : 'Under'} ${l.line}`;
      const row = el('div', 'sc-line');
      const rm = el('button', '', '✕');
      rm.addEventListener('click', () => {
        this.legs.splice(this.legs.indexOf(l), 1);
        this.renderSlip();
        this.tick(true);
      });
      row.append(el('span', '', `${what} @ ${l.odds.toFixed(2)}`), rm);
      b.append(row);
    }
    const stakeN = Math.max(0, Math.floor(Number(this.stake.value) || 0));
    const place = el('button', 'on', this.legs.length > 1 ? `Place ${this.legs.length}-leg parlay` : 'Place bet');
    place.id = 'sc-place';
    const pay = el('span', 'm', `${this.legs.length > 1 ? 'Parlay' : 'Single'} odds ${total.toFixed(2)} · pays ${fmt(stakeN * total)}`);
    this.stake.oninput = () => {
      pay.textContent = `${this.legs.length > 1 ? 'Parlay' : 'Single'} odds ${total.toFixed(2)} · pays ${fmt(Math.max(0, Math.floor(Number(this.stake.value) || 0)) * total)}`;
    };
    place.addEventListener('click', () => {
      const err = this.o.wallet.placeSlip(this.legs, Number(this.stake.value), this.o.now());
      this.msg.textContent = err ?? 'Bet placed. Good luck!';
      if (!err) {
        this.legs = [];
        this.view = 'bets';
        this.buildTabs();
      }
      this.renderSlip();
      this.tick(true);
    });
    b.append(el('div', '', ''), this.stake, place, el('div', ''), pay, this.msg);
  }

  /** Re-draw if anything visible changed (called about once a second). */
  tick(force = false): void {
    const now = this.o.now();
    const w = this.o.wallet;
    this.money.textContent = this.o.canBet() ? fmt(w.money) : 'viewing only';
    const ad = adAt(now, { ticket: w.data.ticket });
    if (ad !== this.adNow) {
      this.adNow = ad;
      this.adBox.replaceChildren(el('div', '', ad.line), el('span', '', 'ad'));
      const b = el('button', '', ad.cta);
      b.dataset.ad = ad.id;
      this.adBox.insertBefore(b, this.adBox.lastChild);
    }
    const bd = board(this.sport, now);
    const next = nextRound(now);
    const key = `${this.sport}|${this.view}|${Math.floor(now / 1000)}|${w.data.slips.length}|${this.legs.length}`;
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    // Draw into a spare box, then swap in only the pieces that changed, so buttons you are about to click never vanish.
    const real = this.body;
    const spare = el('div', 'sc-body');
    this.body = spare;
    const teams = leagueAt(this.sport, bd.clock.season).teams;
    if (this.view === 'games') this.drawGames(bd, next, now);
    else if (this.view === 'table') {
      this.body.append(el('h4', '', `Season ${bd.clock.season + 1} standings · ${bd.clock.offseason ? 'offseason' : `round ${bd.clock.round + 1} of ${ROUNDS}`}`));
      const t = el('table');
      t.append(this.row(['Team', 'W', 'D', 'L', this.sport === 'soccer' ? 'GD' : 'Diff', 'Pts'], true));
      for (const r of bd.standings) t.append(this.row([r.team.name, r.w, r.d, r.l, r.pf - r.pa, r.pts]));
      this.body.append(t);
    } else if (this.view === 'news') {
      this.body.append(el('h4', '', `Season ${bd.clock.season + 1} trades`));
      if (!bd.trades.length) this.body.append(el('div', 'm', 'No trades yet: the first offseason is still ahead.'));
      for (const t of bd.trades) this.body.append(el('div', 'sc-ev', `🔁 ${t.text}`));
      this.body.append(el('h4', '', 'Champions'));
      if (!bd.champions.length) this.body.append(el('div', 'm', 'The first season is still being played.'));
      for (const c of bd.champions) this.body.append(el('div', 'sc-ev', `🏆 Season ${c.season + 1}: ${c.team}`));
      this.body.append(el('h4', '', 'Best players'));
      const best = teams.flatMap((t) => t.roster.map((p) => ({ p, t }))).sort((a, b) => b.p.rating - a.p.rating).slice(0, 5);
      for (const x of best) this.body.append(el('div', 'sc-ev', `${x.p.name} · ${x.p.rating} · ${x.t.name}`));
    } else this.drawBets(now);
    this.body = real;
    const old = [...real.children];
    const fresh = [...spare.children];
    for (let i = 0; i < fresh.length; i++) {
      if (!old[i]) real.append(fresh[i]);
      else if (old[i].outerHTML !== fresh[i].outerHTML || force) old[i].replaceWith(fresh[i]);
    }
    for (let i = old.length - 1; i >= fresh.length; i--) old[i].remove();
  }

  private row(cells: Array<string | number>, head = false): HTMLElement {
    const tr = el('tr');
    for (const c of cells) tr.append(el(head ? 'th' : 'td', '', String(c)));
    return tr;
  }

  private drawGames(bd: ReturnType<typeof board>, next: ReturnType<typeof nextRound>, now: number): void {
    const teams = leagueAt(this.sport, bd.clock.season).teams;
    const live = bd.games.some((g) => g.phase === 'live');
    this.body.append(el('h4', '', bd.clock.offseason ? 'Offseason: last round' : live ? `Round ${bd.clock.round + 1} · live now` : `Round ${bd.clock.round + 1} · final`));
    for (const g of bd.games) {
      const box = el('div', 'sc-game');
      const top = el('div', 'sc-line');
      top.append(el('span', '', teams[g.game.homeId].name), el('span', 'sc-s', String(g.home)));
      const bot = el('div', 'sc-line');
      bot.append(el('span', '', teams[g.game.awayId].name), el('span', 'sc-s', String(g.away)));
      const st = el('div', g.phase === 'live' ? 'sc-live' : 'sc-fin', g.phase === 'live' ? `● LIVE ${Math.round(g.frac * 100)}%` : 'FINAL');
      box.append(top, bot, st);
      if (g.phase === 'live') for (const e of g.recent.slice(0, 2)) box.append(el('div', 'sc-ev', e.text));
      this.body.append(box);
    }
    const nextTeams = leagueAt(this.sport, next.season).teams;
    this.body.append(el('h4', '', `Next round ${next.round + 1} · starts in ${mmss(next.startsIn)}`));
    if (!canBet(next.season, next.round, now)) return;
    const can = this.o.canBet();
    for (let i = 0; i < 4; i++) {
      const g = simulate(this.sport, next.season, next.round, i);
      const o = oddsFor(this.sport, next.season, next.round, i);
      const box = el('div', 'sc-game');
      box.append(el('div', 'sc-line', `${nextTeams[g.homeId].name}  vs  ${nextTeams[g.awayId].name}`));
      const btns = el('div', 'sc-bets');
      const add = (pick: Pick, label: string, odds: number) => {
        const k = this.pickKey({ sport: this.sport, season: next.season, round: next.round, index: i });
        const on = this.legs.some((l) => this.pickKey(l) === k && l.pick === pick);
        const b = el('button', `pick${on ? ' on' : ''}`, `${label} ${odds.toFixed(2)}`);
        b.dataset.pick = `${i}:${pick}`;
        b.disabled = !can;
        b.addEventListener('click', () => this.togglePick(this.sport, next.season, next.round, i, pick, odds, g.line));
        btns.append(b);
      };
      add('home', 'Home', o.home);
      if (o.draw) add('draw', 'Draw', o.draw);
      add('away', 'Away', o.away);
      add('over', `Over ${g.line}`, o.over);
      add('under', `Under ${g.line}`, o.under);
      box.append(btns);
      this.body.append(box);
    }
  }

  private drawBets(now: number): void {
    const slips = [...this.o.wallet.data.slips].reverse();
    this.body.append(el('h4', '', 'Your bets'));
    if (!slips.length) this.body.append(el('div', 'm', 'No bets yet.'));
    for (const s of slips) {
      const box = el('div', 'sc-game');
      const status = s.result === 'won' ? `WON ${fmt(s.payout ?? 0)}` : s.result === 'lost' ? 'LOST' : 'pending';
      box.append(el('div', 'sc-line', `${s.legs.length > 1 ? `${s.legs.length}-leg parlay` : 'Single'} · ${fmt(s.stake)} @ ${slipOdds(s).toFixed(2)} · ${status}`));
      for (const l of s.legs) {
        const t = leagueAt(l.sport, l.season).teams;
        const g = simulate(l.sport, l.season, l.round, l.index);
        const fin = now >= nextStart(l);
        const what = l.pick === 'home' ? t[g.homeId].name : l.pick === 'away' ? t[g.awayId].name : l.pick === 'draw' ? 'Draw' : `${l.pick} ${l.line}`;
        box.append(el('div', 'sc-ev', `${SPORTS.find((x) => x.id === l.sport)!.icon} ${t[g.homeId].name} v ${t[g.awayId].name}: ${what}${fin ? ` (final ${g.home}-${g.away})` : ''}`));
      }
      this.body.append(box);
    }
  }
}

const nextStart = (l: Leg) => roundStart(l.season, l.round) + GAME_MS;
