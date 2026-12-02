// In-game adverts: they sell the game's own things (the betting app, shops, Earth B&B, the Live TV Ticket, the arena).
export type AdTarget = 'bets' | 'bnb' | 'food' | 'store' | 'sports' | 'arena' | 'realty';
export interface Ad {
  id: string;
  line: string;
  cta: string;
  target: AdTarget;
  /** Hidden once you already have it. */
  hideIf?: 'ticket';
}
export const ADS: ReadonlyArray<Ad> = [
  { id: 'bets', line: '🎲 Bets app: live odds on every race channel, right on your phone.', cta: 'Open Bets', target: 'bets' },
  { id: 'bnb', line: '🏡 Earth B&B: rent out your spare homes, or book a stay and sleep anywhere on Earth.', cta: 'Open Earth B&B', target: 'bnb' },
  { id: 'ticket', line: '📺 Live TV Ticket: Sports Center on every TV you own. Baseball, soccer, football, basketball. Bet and build parlays.', cta: 'Get the ticket', target: 'store', hideIf: 'ticket' },
  { id: 'sports', line: '🏟️ Sports Center: one real season for everybody. Scores, standings and trades are the same for every player.', cta: 'Open Sports Center', target: 'sports' },
  { id: 'burger', line: '🍔 Burger Shack on Main Street is hiring. Work a shift, get paid, eat for free energy.', cta: 'Order takeout', target: 'food' },
  { id: 'arena', line: '⚔️ Aetherfall Arena: win fights, earn prize money, unlock emotes.', cta: 'Find the arena', target: 'arena' },
  { id: 'realty', line: '🔑 Realty Office: every home gets its own address. Buy your first one today.', cta: 'Find the realty office', target: 'realty' },
];

/** The ad for a given moment: a new one every 15 seconds, in the same order for everybody. */
export function adAt(now: number, have: { ticket: boolean }, offset = 0): Ad {
  const list = ADS.filter((a) => !(a.hideIf === 'ticket' && have.ticket));
  return list[(Math.floor(now / 15_000) + offset) % list.length];
}
