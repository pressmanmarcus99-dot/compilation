// Four simulated leagues (baseball, soccer, football, basketball) that are a pure function of the clock.
// Everything - schedule, every score, standings, trades, seasons - is derived from fixed seeds and the time, so any two
// players (and the server) compute exactly the same thing without storing or syncing anything.

export type SportId = 'baseball' | 'soccer' | 'football' | 'basketball';
export const SPORTS: ReadonlyArray<{ id: SportId; name: string; icon: string }> = [
  { id: 'baseball', name: 'Baseball', icon: '⚾' },
  { id: 'soccer', name: 'Soccer', icon: '⚽' },
  { id: 'football', name: 'Football', icon: '🏈' },
  { id: 'basketball', name: 'Basketball', icon: '🏀' },
];

/** Time layout (real time): a round of games every ROUND_MS; a game plays for GAME_MS at the start of its round. */
export const EPOCH = Date.UTC(2026, 0, 1);
export const GAME_MS = 3 * 60_000;
export const ROUND_MS = 5 * 60_000;
export const TEAMS = 8;
export const ROUNDS = 14; // everyone plays everyone twice
export const OFFSEASON_ROUNDS = 1;
export const SEASON_ROUNDS = ROUNDS + OFFSEASON_ROUNDS;
export const SEASON_MS = SEASON_ROUNDS * ROUND_MS;
/** Bets close when a game kicks off. */
export const VIG = 0.93;

const CITIES = ['Aurora', 'Bayside', 'Cedar Falls', 'Dunmore', 'Eastport', 'Fairhaven', 'Glenwood', 'Harbor City', 'Ironbridge', 'Juniper', 'Kingsley', 'Lakeshore', 'Marlow', 'Northgate', 'Oakridge', 'Pinecrest'];
const MASCOTS: Record<SportId, string[]> = {
  baseball: ['Comets', 'Herons', 'Lumberjacks', 'Pilots', 'Sluggers', 'Foxes', 'Anchors', 'Miners'],
  soccer: ['United', 'Rovers', 'Athletic', 'Wanderers', 'City', 'Rangers', 'Albion', 'Town'],
  football: ['Bears', 'Stallions', 'Titans', 'Vipers', 'Rams', 'Wolves', 'Hawks', 'Outlaws'],
  basketball: ['Flyers', 'Kings', 'Rockets', 'Waves', 'Storm', 'Dragons', 'Knights', 'Sharks'],
};
const FIRST = ['Alex', 'Ben', 'Carlos', 'Dante', 'Eli', 'Felix', 'Gus', 'Hiro', 'Ivan', 'Jamal', 'Kofi', 'Luca', 'Marco', 'Nico', 'Omar', 'Pablo', 'Quinn', 'Ravi', 'Sam', 'Tomas', 'Uri', 'Vic', 'Wes', 'Yuri', 'Zane'];
const LAST = ['Adams', 'Brooks', 'Cruz', 'Diaz', 'Evans', 'Ford', 'Grant', 'Hayes', 'Ito', 'Jones', 'Kane', 'Lopez', 'Mills', 'Novak', 'Ortiz', 'Park', 'Reed', 'Silva', 'Tran', 'Voss', 'Wong', 'Young'];

export interface Player {
  name: string;
  rating: number;
}
export interface Team {
  id: number;
  name: string;
  roster: Player[];
  /** Mean of the roster, 40-95. */
  strength: number;
}
export interface Trade {
  season: number;
  sport: SportId;
  text: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mix = (...n: number[]): number => {
  let h = 0x9e3779b9;
  for (const v of n) {
    h = Math.imul(h ^ (v | 0), 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
  }
  return h >>> 0;
};
const sportIdx = (s: SportId) => SPORTS.findIndex((x) => x.id === s);
const PLAYERS_PER_TEAM = 5;

const strength = (r: Player[]) => Math.round((r.reduce((n, p) => n + p.rating, 0) / r.length) * 10) / 10;

function baseTeams(sport: SportId): Team[] {
  const rnd = mulberry32(mix(1, sportIdx(sport)));
  const cities = [...CITIES].sort(() => rnd() - 0.5).slice(0, TEAMS);
  const used = new Set<string>();
  return cities.map((c, id) => {
    const roster: Player[] = [];
    for (let i = 0; i < PLAYERS_PER_TEAM; i++) {
      let name = '';
      do name = `${FIRST[Math.floor(rnd() * FIRST.length)]} ${LAST[Math.floor(rnd() * LAST.length)]}`;
      while (used.has(name));
      used.add(name);
      roster.push({ name, rating: Math.round(45 + rnd() * 45) });
    }
    return { id, name: `${c} ${MASCOTS[sport][id]}`, roster, strength: strength(roster) };
  });
}

const rosterCache = new Map<string, { teams: Team[]; trades: Trade[] }>();

/** One offseason: players develop a little and three trades happen. Pure in (previous league, sport, season). */
function advance(prev: { teams: Team[] }, sport: SportId, season: number): { teams: Team[]; trades: Trade[] } {
  const rnd = mulberry32(mix(2, sportIdx(sport), season));
  const teams: Team[] = prev.teams.map((t) => ({ ...t, roster: t.roster.map((p) => ({ ...p })) }));
  for (const t of teams) for (const p of t.roster) p.rating = Math.max(40, Math.min(95, p.rating + Math.round((rnd() - 0.5) * 8)));
  const trades: Trade[] = [];
  for (let n = 0; n < 3; n++) {
    const a = Math.floor(rnd() * TEAMS);
    let b = Math.floor(rnd() * TEAMS);
    if (b === a) b = (b + 1) % TEAMS;
    const ia = Math.floor(rnd() * PLAYERS_PER_TEAM);
    const ib = Math.floor(rnd() * PLAYERS_PER_TEAM);
    const pa = teams[a].roster[ia];
    const pb = teams[b].roster[ib];
    teams[a].roster[ia] = pb;
    teams[b].roster[ib] = pa;
    trades.push({ season, sport, text: `${teams[a].name} trade ${pa.name} (${pa.rating}) to ${teams[b].name} for ${pb.name} (${pb.rating})` });
  }
  for (const t of teams) t.strength = strength(t.roster);
  return { teams, trades };
}

/** The teams as they stand in `season` (after every earlier season's trades and player development). */
export function leagueAt(sport: SportId, season: number): { teams: Team[]; trades: Trade[] } {
  const key = `${sport}:${season}`;
  const hit = rosterCache.get(key);
  if (hit) return hit;
  // walk forward from the nearest season we already know (never recursive: seasons run into the thousands)
  let from = Math.max(0, season);
  while (from > 0 && !rosterCache.has(`${sport}:${from}`)) from--;
  let cur = rosterCache.get(`${sport}:${from}`);
  if (!cur) {
    cur = { teams: baseTeams(sport), trades: [] };
    rosterCache.set(`${sport}:0`, cur);
  }
  for (let s = from + 1; s <= season; s++) {
    cur = advance(cur, sport, s);
    rosterCache.set(`${sport}:${s}`, cur);
  }
  return cur;
}

// ------------------------------------------------------------------ schedule
/** Round robin: in round r, who plays whom (circle method). Returns [home, away] pairs. */
export function pairings(round: number): Array<[number, number]> {
  const r = ((round % (TEAMS - 1)) + (TEAMS - 1)) % (TEAMS - 1);
  const ring = Array.from({ length: TEAMS - 1 }, (_, i) => i);
  const rot = ring.map((_, i) => ring[(i + r) % ring.length]);
  const order = [TEAMS - 1, ...rot];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < TEAMS / 2; i++) {
    const a = order[i];
    const b = order[TEAMS - 1 - i];
    // second half of the season swaps home and away
    out.push(round >= TEAMS - 1 === (i % 2 === 0) ? [a, b] : [b, a]);
  }
  return out;
}

export interface Clock {
  season: number;
  /** 0..ROUNDS-1 during the season; ROUNDS = the offseason round. */
  round: number;
  /** Milliseconds since this round began. */
  into: number;
  offseason: boolean;
}
export function clockAt(now: number): Clock {
  const t = Math.max(0, now - EPOCH);
  const season = Math.floor(t / SEASON_MS);
  const inSeason = t - season * SEASON_MS;
  const round = Math.floor(inSeason / ROUND_MS);
  return { season, round, into: inSeason - round * ROUND_MS, offseason: round >= ROUNDS };
}
export const roundStart = (season: number, round: number) => EPOCH + season * SEASON_MS + round * ROUND_MS;

// ------------------------------------------------------------------ simulating one game
export interface GameEvent {
  /** 0..1 of the way through the game. */
  at: number;
  side: 'home' | 'away';
  pts: number;
  text: string;
  home: number;
  away: number;
}
export interface Game {
  sport: SportId;
  season: number;
  round: number;
  index: number;
  homeId: number;
  awayId: number;
  events: GameEvent[];
  home: number;
  away: number;
  /** Over/under line for the total (a .5 so it never pushes). */
  line: number;
}

const CFG: Record<SportId, { mean: number; label: string }> = {
  baseball: { mean: 4.4, label: 'run' },
  soccer: { mean: 1.35, label: 'goal' },
  football: { mean: 23, label: 'point' },
  basketball: { mean: 104, label: 'point' },
};

/** Expected score for a team against another: stronger teams score more, weaker defences concede more. */
function expected(sport: SportId, atk: number, def: number): number {
  const edge = (atk - def) / 100; // roughly -0.5 .. 0.5
  const k = sport === 'soccer' ? 1.9 : sport === 'baseball' ? 1.6 : sport === 'football' ? 1.4 : 0.55;
  return CFG[sport].mean * Math.exp(edge * k);
}

function poisson(rnd: () => number, mean: number): number {
  const L = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rnd();
  } while (p > L && k < 40);
  return k - 1;
}

const FIRST_NAMES = (t: Team, rnd: () => number) => t.roster[Math.floor(rnd() * t.roster.length)].name.split(' ')[1];

const gameCache = new Map<string, Game>();
export function simulate(sport: SportId, season: number, round: number, index: number): Game {
  const key = `${sport}:${season}:${round}:${index}`;
  let g = gameCache.get(key);
  if (!g) {
    g = simulateGame(sport, season, round, index);
    if (gameCache.size > 4000) gameCache.clear();
    gameCache.set(key, g);
  }
  return g;
}

function simulateGame(sport: SportId, season: number, round: number, index: number): Game {
  const pair = pairings(round)[index];
  const lg = leagueAt(sport, season).teams;
  const H = lg[pair[0]];
  const A = lg[pair[1]];
  const rnd = mulberry32(mix(3, sportIdx(sport), season, round, index));
  const events: GameEvent[] = [];
  let home = 0;
  let away = 0;
  const push = (at: number, side: 'home' | 'away', pts: number, text: string) => {
    if (side === 'home') home += pts;
    else away += pts;
    events.push({ at, side, pts, text, home, away });
  };
  const eh = expected(sport, H.strength + 2, A.strength); // small home edge
  const ea = expected(sport, A.strength, H.strength + 2);
  const who = (t: Team) => FIRST_NAMES(t, rnd);
  if (sport === 'soccer') {
    for (const [side, mean, t] of [['home', eh, H], ['away', ea, A]] as const) {
      const n = poisson(rnd, mean);
      for (let i = 0; i < n; i++) push(Math.min(0.99, 0.02 + rnd() * 0.96), side, 1, `GOAL! ${who(t)} scores for ${t.name}`);
    }
  } else if (sport === 'baseball') {
    const inning = (side: 'home' | 'away', mean: number, t: Team, inn: number, half: number) => {
      const runs = poisson(rnd, mean / 9);
      if (runs > 0) push((inn + half * 0.5 + 0.25) / 9, side, runs, `${who(t)} drives in ${runs} ${runs > 1 ? 'runs' : 'run'} for ${t.name} (${half ? 'bottom' : 'top'} ${inn + 1})`);
    };
    for (let inn = 0; inn < 9; inn++) {
      inningSafe: {
        inning('away', ea, A, inn, 0);
        if (inn === 8 && home > away) break inningSafe; // home team does not bat when already ahead
        inning('home', eh, H, inn, 1);
      }
    }
    // extra innings until someone leads (capped)
    for (let x = 0; x < 3 && home === away; x++) push(1, rnd() < eh / (eh + ea) ? 'home' : 'away', 1, 'Walk-off run in extra innings');
    if (home === away) push(1, 'home', 1, 'Walk-off run in extra innings');
  } else if (sport === 'football') {
    for (const [side, mean, t] of [['home', eh, H], ['away', ea, A]] as const) {
      let pts = Math.max(0, Math.round(mean + (rnd() - 0.5) * 14));
      while (pts > 0) {
        const p = pts >= 7 && rnd() < 0.65 ? 7 : pts >= 3 ? 3 : pts;
        pts -= p;
        push(Math.min(0.99, 0.03 + rnd() * 0.95), side, p, p >= 6 ? `TOUCHDOWN ${t.name}! ${who(t)} punches it in` : `${who(t)} kicks a field goal for ${t.name}`);
      }
    }
    if (home === away) push(0.995, 'home', 3, `${H.name} win it with an overtime field goal`);
  } else {
    for (const [side, mean, t] of [['home', eh, H], ['away', ea, A]] as const) {
      let pts = Math.max(60, Math.round(mean + (rnd() - 0.5) * 18));
      while (pts > 0) {
        const p = pts >= 3 && rnd() < 0.3 ? 3 : pts >= 2 ? 2 : 1;
        pts -= p;
        push(Math.min(0.995, 0.01 + rnd() * 0.98), side, p, `${who(t)} scores ${p} for ${t.name}`);
      }
    }
    if (home === away) push(0.998, 'home', 2, `${H.name} take overtime`);
  }
  events.sort((a, b) => a.at - b.at);
  let h = 0;
  let a = 0;
  for (const e of events) {
    if (e.side === 'home') h += e.pts;
    else a += e.pts;
    e.home = h;
    e.away = a;
  }
  const line = Math.floor(eh + ea) + 0.5;
  return { sport, season, round, index, homeId: pair[0], awayId: pair[1], events, home: h, away: a, line };
}

/** The score at a moment: where a game is up to, given the time since its round began. */
export function progress(into: number): number {
  return Math.max(0, Math.min(1, into / GAME_MS));
}
export function scoreAt(g: Game, frac: number): { home: number; away: number; recent: GameEvent[] } {
  let home = 0;
  let away = 0;
  const seen: GameEvent[] = [];
  for (const e of g.events) {
    if (e.at > frac) break;
    home = e.home;
    away = e.away;
    seen.push(e);
  }
  return { home, away, recent: seen.slice(-4).reverse() };
}

// ------------------------------------------------------------------ standings
export interface Row {
  team: Team;
  w: number;
  d: number;
  l: number;
  pf: number;
  pa: number;
  pts: number;
}
/** Standings over every finished game of a season up to `rounds` rounds (finished games only). */
export function standings(sport: SportId, season: number, rounds: number): Row[] {
  const teams = leagueAt(sport, season).teams;
  const rows: Row[] = teams.map((team) => ({ team, w: 0, d: 0, l: 0, pf: 0, pa: 0, pts: 0 }));
  for (let r = 0; r < Math.min(rounds, ROUNDS); r++) {
    for (let i = 0; i < TEAMS / 2; i++) {
      const g = simulate(sport, season, r, i);
      const H = rows[g.homeId];
      const A = rows[g.awayId];
      H.pf += g.home;
      H.pa += g.away;
      A.pf += g.away;
      A.pa += g.home;
      if (g.home > g.away) {
        H.w++;
        A.l++;
        H.pts += sport === 'soccer' ? 3 : 2;
      } else if (g.home < g.away) {
        A.w++;
        H.l++;
        A.pts += sport === 'soccer' ? 3 : 2;
      } else {
        H.d++;
        A.d++;
        H.pts++;
        A.pts++;
      }
    }
  }
  return rows.sort((a, b) => b.pts - a.pts || b.pf - b.pa - (a.pf - a.pa) || a.team.id - b.team.id);
}

/** The state of one sport right now. */
export interface Board {
  clock: Clock;
  games: Array<{ game: Game; phase: 'upcoming' | 'live' | 'final'; frac: number; home: number; away: number; recent: GameEvent[] }>;
  standings: Row[];
  /** Champions of recent finished seasons, newest first. */
  champions: Array<{ season: number; team: string }>;
  trades: Trade[];
}

export function board(sport: SportId, now: number): Board {
  const clock = clockAt(now);
  const round = Math.min(clock.round, ROUNDS - 1);
  const games = Array.from({ length: TEAMS / 2 }, (_, i) => {
    const g = simulate(sport, clock.season, round, i);
    let phase: 'upcoming' | 'live' | 'final' = 'final';
    let frac = 1;
    if (clock.offseason) frac = 1;
    else if (clock.into < GAME_MS) {
      phase = 'live';
      frac = progress(clock.into);
    } else frac = 1;
    const s = scoreAt(g, frac);
    return { game: g, phase, frac, home: s.home, away: s.away, recent: s.recent };
  });
  // Between games (after the 3 minute game, before the next round) the finished round is shown; the next round is "upcoming".
  const finished = clock.offseason ? ROUNDS : clock.round + (clock.into >= GAME_MS ? 1 : 0);
  const champions: Array<{ season: number; team: string }> = [];
  for (let s = clock.season - 1; s >= Math.max(0, clock.season - 3); s--) champions.push({ season: s, team: standings(sport, s, ROUNDS)[0].team.name });
  const trades = clock.season > 0 ? leagueAt(sport, clock.season).trades : [];
  return { clock, games, standings: standings(sport, clock.season, finished), champions, trades };
}

/** The next round with games (the one people can still bet on). */
export function nextRound(now: number): { season: number; round: number; startsIn: number } {
  const c = clockAt(now);
  let season = c.season;
  let round = c.round + 1;
  if (round >= ROUNDS) {
    season++;
    round = 0;
  }
  return { season, round, startsIn: roundStart(season, round) - now };
}

// ------------------------------------------------------------------ odds
export interface Odds {
  home: number;
  draw: number | null;
  away: number;
  over: number;
  under: number;
}
const dec = (p: number) => Math.max(1.05, Math.round((VIG / Math.max(0.03, p)) * 100) / 100);

/** Decimal odds for a game, from the team ratings (before it starts). */
export function oddsFor(sport: SportId, season: number, round: number, index: number): Odds {
  const pair = pairings(round)[index];
  const lg = leagueAt(sport, season).teams;
  const H = lg[pair[0]];
  const A = lg[pair[1]];
  const diff = H.strength + 2 - A.strength;
  const scale = sport === 'basketball' ? 10 : sport === 'football' ? 14 : sport === 'baseball' ? 22 : 16;
  const pHomeRaw = 1 / (1 + Math.exp(-diff / scale));
  if (sport === 'soccer') {
    const draw = 0.26;
    const ph = (1 - draw) * pHomeRaw;
    return { home: dec(ph), draw: dec(draw), away: dec((1 - draw) * (1 - pHomeRaw)), over: dec(0.5), under: dec(0.5) };
  }
  return { home: dec(pHomeRaw), draw: null, away: dec(1 - pHomeRaw), over: dec(0.5), under: dec(0.5) };
}

// ------------------------------------------------------------------ bets (slips)
export type Pick = 'home' | 'away' | 'draw' | 'over' | 'under';
export interface Leg {
  sport: SportId;
  season: number;
  round: number;
  index: number;
  pick: Pick;
  odds: number;
  /** The total line at the time the bet was placed (for over/under). */
  line: number;
}
export interface Slip {
  id: number;
  legs: Leg[];
  stake: number;
  placed: number;
  /** Set once every leg is settled: 'won' | 'lost'. */
  result?: 'won' | 'lost';
  payout?: number;
}

export const MAX_LEGS = 6;

export function legStart(l: Leg): number {
  return roundStart(l.season, l.round);
}
export function legFinal(l: Leg): number {
  return legStart(l) + GAME_MS;
}
/** Has the leg's game finished, and did the leg win? */
export function legResult(l: Leg, now: number): 'pending' | 'won' | 'lost' {
  if (now < legFinal(l)) return 'pending';
  const g = simulate(l.sport, l.season, l.round, l.index);
  const total = g.home + g.away;
  const win =
    l.pick === 'home' ? g.home > g.away :
    l.pick === 'away' ? g.away > g.home :
    l.pick === 'draw' ? g.home === g.away :
    l.pick === 'over' ? total > l.line : total < l.line;
  return win ? 'won' : 'lost';
}
export const slipOdds = (s: Slip) => Math.round(s.legs.reduce((n, l) => n * l.odds, 1) * 100) / 100;
/** Settle a slip: a parlay pays only if every leg wins; one lost leg loses it at once. */
export function settle(s: Slip, now: number): Slip {
  if (s.result) return s;
  let pending = false;
  for (const l of s.legs) {
    const r = legResult(l, now);
    if (r === 'lost') return { ...s, result: 'lost', payout: 0 };
    if (r === 'pending') pending = true;
  }
  if (pending) return s;
  return { ...s, result: 'won', payout: Math.floor(s.stake * slipOdds(s)) };
}
/** Can a leg still be bet on (its game has not started)? */
export const canBet = (season: number, round: number, now: number) => now < roundStart(season, round);
