import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Social } from '../src/server/social';
import { newPlan } from '../src/watch/catalog';

type Out = Array<{ id: number; m: Record<string, any> }>;
const mk = () => {
  const out: Out = [];
  return { out, s: new Social((id, m) => out.push({ id, m: m as Record<string, any> })) };
};
const home = (name: string) => ({ typeId: 'studio', name, plan: newPlan('studio'), items: [] });

test('Earth B&B: a listed home can be rented by someone else; the rent waits for the owner and is paid once', () => {
  const { s, out } = mk();
  s.connect(1, 'Owner');
  s.connect(2, 'Guest');
  s.hello(1, 'Owner', 'cid-owner1');
  s.hello(2, 'Guest', 'cid-guest1');
  s.publishHomes(1, [{ pid: 1, residence: true, home: home('Main') }, { pid: 2, residence: false, home: home('Cabin'), price: 80 }, { pid: 3, residence: false, home: home('Hidden'), price: 5 }]);
  s.listings(2);
  const l = out.filter((o) => o.id === 2 && o.m.type === 'bnb').at(-1)!.m.listings;
  assert.deepEqual(l.map((x: { name: string }) => x.name), ['Cabin'], 'only valid listed prices show; not-listed homes stay hidden');
  s.listings(1);
  assert.equal(out.filter((o) => o.id === 1 && o.m.type === 'bnb').at(-1)!.m.listings.length, 0, 'you never see your own listings');
  s.rent(2, l[0].address);
  assert.equal(out.filter((o) => o.id === 2 && o.m.type === 'rented').at(-1)!.m.price, 80);
  assert.equal(out.filter((o) => o.id === 1 && o.m.type === 'payout').at(-1)!.m.amount, 80, 'the owner is told right away');
  s.rent(1, l[0].address);
  assert.ok(out.filter((o) => o.id === 1 && o.m.type === 'rentErr').length, 'cannot rent your own place');
  s.payoutAck(1, 80);
  s.sendPayout(1);
  assert.equal(out.filter((o) => o.id === 1 && o.m.type === 'payout').length, 1, 'nothing is paid twice once collected');
});

test('Earth B&B: rent earned while the owner is offline is delivered when they come back', () => {
  const { s, out } = mk();
  s.connect(1, 'Owner');
  s.hello(1, 'Owner', 'cid-owner1');
  s.publishHomes(1, [{ pid: 1, residence: true, home: home('Main') }, { pid: 2, residence: false, home: home('Cabin'), price: 50 }]);
  const addr = (out.filter((o) => o.m.type === 'homes').at(-1)!.m.homes as Record<number, string>)[2];
  s.disconnect?.(1);
  s.connect(2, 'Guest');
  s.hello(2, 'Guest', 'cid-guest1');
  s.rent(2, addr);
  s.rent(2, addr);
  s.connect(3, 'Owner');
  s.hello(3, 'Owner', 'cid-owner1');
  s.sendPayout(3);
  assert.equal(out.filter((o) => o.id === 3 && o.m.type === 'payout').at(-1)!.m.amount, 100);
  s.rent(2, 'nowhere 1');
  assert.ok(out.some((o) => o.m.type === 'rentErr'));
});
