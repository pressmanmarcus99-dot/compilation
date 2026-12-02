import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Wallet, TICKET_PRICE } from '../src/watch/save';
import { GAME_MS, ROUNDS, nextRound, oddsFor, roundStart, simulate, type Leg } from '../src/sports/league';
import type { StorageLike } from '../src/watch/save';
const memoryStorage = (): StorageLike => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

const wallet = () => new Wallet(memoryStorage());
const leg = (sport: Leg['sport'], season: number, round: number, index: number, pick: Leg['pick'], odds: number): Leg => ({ sport, season, round, index, pick, odds, line: simulate(sport, season, round, index).line });

test('the Live TV Ticket costs money once and is needed to bet', () => {
  const w = wallet();
  const now = roundStart(1, 2) - 1000;
  assert.match(w.placeSlip([leg('soccer', 1, 2, 0, 'home', 2)], 10, now) ?? '', /Ticket/);
  w.data.money = 1000;
  assert.equal(w.buyTicket(), true);
  assert.equal(w.money, 1000 - TICKET_PRICE);
  assert.equal(w.buyTicket(), false, 'you only buy it once');
  assert.equal(w.data.ticket, true);
});

test('single bets and parlays: stake leaves the wallet, winnings arrive when the games finish', () => {
  const w = wallet();
  w.data.money = 1000;
  w.data.ticket = true;
  const n = nextRound(roundStart(2, 3) + 1000);
  const g0 = simulate('basketball', n.season, n.round, 0);
  const g1 = simulate('football', n.season, n.round, 1);
  const win = (g: { home: number; away: number }) => (g.home > g.away ? 'home' : 'away');
  const o0 = oddsFor('basketball', n.season, n.round, 0);
  const o1 = oddsFor('football', n.season, n.round, 1);
  const legs = [leg('basketball', n.season, n.round, 0, win(g0), win(g0) === 'home' ? o0.home : o0.away), leg('football', n.season, n.round, 1, win(g1), win(g1) === 'home' ? o1.home : o1.away)];
  assert.equal(w.placeSlip(legs, 100, roundStart(2, 3) + 1000), null);
  assert.equal(w.money, 1000 - TICKET_PRICE * 0 - 100);
  assert.equal(w.settleSlips(roundStart(n.season, n.round) + 10).paid, 0, 'nothing settles before the games end');
  const r = w.settleSlips(roundStart(n.season, n.round) + GAME_MS + 1);
  assert.equal(r.won, 1);
  assert.equal(r.paid, Math.floor(100 * legs[0].odds * legs[1].odds));
  assert.equal(w.money, 900 + r.paid);
  assert.equal(w.settleSlips(roundStart(n.season, n.round) + GAME_MS * 5).paid, 0, 'a slip pays once');
  assert.equal(w.placeSlip([legs[0], legs[0]], 10, 0), 'A parlay cannot use the same game twice.');
  assert.ok(w.placeSlip(legs, 5000, 0)?.includes('afford'));
});

test('bets survive saving and loading', () => {
  const store = memoryStorage();
  const a = new Wallet(store);
  a.data.money = 500;
  a.data.ticket = true;
  a.placeSlip([leg('baseball', 1, 3, 0, 'over', 1.9)], 20, 0);
  const b = new Wallet(store);
  assert.equal(b.data.ticket, true);
  assert.equal(b.data.slips.length, 1);
  assert.equal(b.data.slips[0].legs[0].pick, 'over');
  assert.ok(ROUNDS > 0);
});
