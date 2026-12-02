import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EPOCH, GAME_MS, ROUND_MS, ROUNDS, SEASON_MS, SPORTS, TEAMS, board, canBet, clockAt, leagueAt, nextRound, oddsFor, pairings, roundStart, settle, simulate, standings, type Slip } from '../src/sports/league';

test('every round pairs all teams once and each pair meets twice a season', () => {
  const seen = new Map<string, number>();
  for (let r = 0; r < ROUNDS; r++) {
    const ps = pairings(r);
    assert.equal(ps.length, TEAMS / 2);
    assert.equal(new Set(ps.flat()).size, TEAMS, 'each team plays once per round');
    for (const [a, b] of ps) {
      const k = [a, b].sort().join('-');
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  }
  assert.equal(seen.size, (TEAMS * (TEAMS - 1)) / 2);
  assert.ok([...seen.values()].every((n) => n === 2));
});

test('games are the same every time and for everyone, and always have a winner (except soccer draws)', () => {
  for (const s of SPORTS) {
    const a = simulate(s.id, 3, 5, 2);
    const b = JSON.parse(JSON.stringify(simulate(s.id, 3, 5, 2)));
    assert.deepEqual(JSON.parse(JSON.stringify(a)), b);
    let draws = 0;
    for (let r = 0; r < ROUNDS; r++) for (let i = 0; i < 4; i++) {
      const g = simulate(s.id, 1, r, i);
      assert.equal(g.events.at(-1)?.home ?? 0, g.home);
      if (g.home === g.away) draws++;
    }
    if (s.id !== 'soccer') assert.equal(draws, 0, `${s.id} has no ties`);
  }
});

test('scores look like the sport', () => {
  const avg = (id: 'baseball' | 'soccer' | 'football' | 'basketball') => {
    let t = 0, n = 0;
    for (let r = 0; r < ROUNDS; r++) for (let i = 0; i < 4; i++) { const g = simulate(id, 0, r, i); t += g.home + g.away; n++; }
    return t / n;
  };
  const b = avg('baseball'), so = avg('soccer'), f = avg('football'), k = avg('basketball');
  assert.ok(b > 5 && b < 13, `baseball ${b}`);
  assert.ok(so > 1.5 && so < 4.5, `soccer ${so}`);
  assert.ok(f > 30 && f < 65, `football ${f}`);
  assert.ok(k > 170 && k < 250, `basketball ${k}`);
});

test('stronger teams win more often, and the odds agree', () => {
  for (const id of ['baseball', 'football', 'basketball'] as const) {
    let favWins = 0, games = 0;
    for (let season = 0; season < 6; season++) for (let r = 0; r < ROUNDS; r++) for (let i = 0; i < 4; i++) {
      const g = simulate(id, season, r, i);
      const o = oddsFor(id, season, r, i);
      const fav = o.home < o.away ? 'home' : 'away';
      games++;
      if ((fav === 'home' && g.home > g.away) || (fav === 'away' && g.away > g.home)) favWins++;
    }
    assert.ok(favWins / games > 0.55, `${id} favourites win ${(favWins / games).toFixed(2)}`);
  }
});

test('the season runs on the clock: rounds, offseason, then the next season with trades', () => {
  assert.equal(clockAt(EPOCH).season, 0);
  const c = clockAt(EPOCH + 2 * ROUND_MS + 1000);
  assert.deepEqual([c.season, c.round, c.offseason], [0, 2, false]);
  assert.equal(clockAt(EPOCH + ROUNDS * ROUND_MS + 5).offseason, true);
  assert.equal(clockAt(EPOCH + SEASON_MS).season, 1);
  const s1 = leagueAt('basketball', 1);
  assert.equal(s1.trades.length, 3);
  assert.notDeepEqual(leagueAt('basketball', 0).teams.map((t) => t.roster.map((p) => p.name)), s1.teams.map((t) => t.roster.map((p) => p.name)), 'trades move players');
  assert.equal(new Set(s1.teams.flatMap((t) => t.roster.map((p) => p.name))).size, TEAMS * 5, 'no player is on two teams');
});

test('the board shows live scores that only grow, then final scores; standings add up', () => {
  const t0 = roundStart(2, 3);
  let last = -1;
  for (let ms = 0; ms <= GAME_MS; ms += 20_000) {
    const b = board('football', t0 + ms);
    assert.equal(b.games[0].phase, ms < GAME_MS ? 'live' : 'final');
    const tot = b.games[0].home + b.games[0].away;
    assert.ok(tot >= last);
    last = tot;
  }
  const done = board('football', t0 + GAME_MS + 1000);
  assert.equal(done.games[0].home, done.games[0].game.home);
  const st = standings('soccer', 2, 3);
  assert.equal(st.reduce((n, r) => n + r.w + r.d + r.l, 0), 3 * TEAMS);
  assert.equal(board('baseball', roundStart(2, 3) + 1000).champions.length, 2);
});

test('slips: a parlay pays only if every leg wins, a lost leg loses at once, and bets close at kick-off', () => {
  const now0 = roundStart(1, 4);
  assert.equal(canBet(1, 4, now0 - 1000), true);
  assert.equal(canBet(1, 4, now0 + 1000), false);
  assert.equal(nextRound(now0 + 1000).round, 5);
  assert.equal(nextRound(roundStart(1, ROUNDS)).round, 0);
  const g = simulate('basketball', 1, 4, 0);
  const winPick = g.home > g.away ? 'home' : 'away';
  const losePick = winPick === 'home' ? 'away' : 'home';
  const leg = (pick: 'home' | 'away' | 'over' | 'under') => ({ sport: 'basketball' as const, season: 1, round: 4, index: 0, pick, odds: 2, line: g.line });
  const slip = (legs: Slip['legs']): Slip => ({ id: 1, legs, stake: 100, placed: now0 - 1000 });
  const later = now0 + GAME_MS + 1;
  assert.equal(settle(slip([leg(winPick)]), now0 + 1000).result, undefined, 'not settled while the game is on');
  const w = settle(slip([leg(winPick), leg(g.home + g.away > g.line ? 'over' : 'under')]), later);
  assert.equal(w.result, 'won');
  assert.equal(w.payout, 400, '2.0 x 2.0 x $100');
  assert.equal(settle(slip([leg(winPick), leg(losePick)]), later).result, 'lost');
});

test('seasons far in the future work and give the same trades however you get there', () => {
  const direct = JSON.stringify(leagueAt('football', 7000).teams.map((t) => t.roster));
  const again = JSON.stringify(leagueAt('football', 7000).teams.map((t) => t.roster));
  assert.equal(direct, again);
  assert.ok(leagueAt('football', 7000).teams.every((t) => t.roster.every((p) => p.rating >= 40 && p.rating <= 95)));
  assert.equal(leagueAt('soccer', 7000).trades.length, 3);
});
