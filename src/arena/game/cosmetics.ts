/** Coins, skins, emotes and the end-of-match MVP ranking. Pure data + rules (no DOM / three), so it is unit-tested. */
export interface Skin { id: string; name: string; price: number; skin: number; cloth: number; dark: number; glow?: number; metal?: number; alpha?: number; rainbow?: boolean }
export const SKINS: Skin[] = [
  { id: 'default', name: 'Wanderer', price: 0, skin: 0x8a6a55, cloth: 0x262a33, dark: 0x15171c },
  { id: 'ash', name: 'Ashen', price: 60, skin: 0xb9b2a8, cloth: 0x4a4a4e, dark: 0x222226 },
  { id: 'crimson', name: 'Crimson Guard', price: 100, skin: 0x8a6a55, cloth: 0x8a1c26, dark: 0x2a0a10 },
  { id: 'forest', name: 'Verdant Scout', price: 100, skin: 0x7a6048, cloth: 0x2f6a3a, dark: 0x13281a },
  { id: 'azure', name: 'Azure Knight', price: 120, skin: 0xd0b8a0, cloth: 0x2a5cb0, dark: 0x101c3a },
  { id: 'sand', name: 'Dune Nomad', price: 120, skin: 0x6a4a3a, cloth: 0xc8a560, dark: 0x4a3820 },
  { id: 'frost', name: 'Frostborn', price: 220, skin: 0xcfe8f5, cloth: 0x8ac4e0, dark: 0x2a4a60, glow: 0x0a2a3a },
  { id: 'ember', name: 'Emberforged', price: 260, skin: 0x5a3a30, cloth: 0xc2491a, dark: 0x2a0e06, glow: 0x3a1204 },
  { id: 'gold', name: 'Gilded', price: 400, skin: 0xe8c860, cloth: 0xd9a830, dark: 0x6a4a10, metal: 0.8 },
  { id: 'void', name: 'Voidwalker', price: 450, skin: 0x3a2a5a, cloth: 0x1a1030, dark: 0x08040e, glow: 0x2a0a4a },
  { id: 'ghost', name: 'Spectre', price: 500, skin: 0xe0f0ff, cloth: 0xa8c8e8, dark: 0x6a8aa8, alpha: 0.62 },
  { id: 'prism', name: 'Prismatic', price: 800, skin: 0xffffff, cloth: 0xffffff, dark: 0x303040, rainbow: true, glow: 0x101018 },
];
export interface Emote { id: string; name: string; price: number; dur: number }
export const EMOTES: Emote[] = [
  { id: 'wave', name: 'Wave', price: 0, dur: 2.4 }, { id: 'cheer', name: 'Cheer', price: 0, dur: 2.2 },
  { id: 'bow', name: 'Bow', price: 120, dur: 2.2 }, { id: 'salute', name: 'Salute', price: 150, dur: 2.2 },
  { id: 'flex', name: 'Flex', price: 250, dur: 2.6 }, { id: 'dance', name: 'Victory Dance', price: 300, dur: 3.2 },
  { id: 'spin', name: 'Spin', price: 400, dur: 1.5 }, { id: 'flip', name: 'Backflip', price: 500, dur: 1.2 },
];
export const getSkin = (id: string | undefined) => SKINS.find(s => s.id === id) ?? SKINS[0];
export const emoteIndex = (id: string) => EMOTES.findIndex(e => e.id === id) + 1;          // 0 = none
export const emoteByIndex = (i: number) => (i >= 1 && i <= EMOTES.length ? EMOTES[i - 1] : null);
export const REWARD = { chest: 5, kill: 5, win: 20, mvp: 20 } as const;
export const WHEEL_SIZE = 6;

export interface Wallet { coins: number; skins: string[]; emotes: string[]; skin: string; wheel: string[] }
export const defaultWallet = (): Wallet => ({ coins: 0, skins: ['default'], emotes: ['wave', 'cheer'], skin: 'default', wheel: ['wave', 'cheer'] });
export function sanitizeWallet(raw: any): Wallet {
  const w = defaultWallet(); if (!raw || typeof raw !== 'object') return w;
  if (typeof raw.coins === 'number' && Number.isFinite(raw.coins)) w.coins = Math.max(0, Math.min(1e9, Math.floor(raw.coins)));
  const uniq = (a: any, ok: (s: string) => boolean, base: string[]) => { const out = [...base]; if (Array.isArray(a)) for (const s of a) if (typeof s === 'string' && ok(s) && !out.includes(s)) out.push(s); return out; };
  w.skins = uniq(raw.skins, s => SKINS.some(k => k.id === s), ['default']); w.emotes = uniq(raw.emotes, s => EMOTES.some(k => k.id === s), ['wave', 'cheer']);
  w.skin = typeof raw.skin === 'string' && w.skins.includes(raw.skin) ? raw.skin : 'default';
  w.wheel = Array.isArray(raw.wheel) ? [...new Set<string>(raw.wheel.filter((s: any) => typeof s === 'string' && w.emotes.includes(s)))].slice(0, WHEEL_SIZE) : ['wave', 'cheer'];
  return w;
}
export function buySkin(w: Wallet, id: string): boolean { const s = SKINS.find(k => k.id === id); if (!s || w.skins.includes(id) || w.coins < s.price) return false; w.coins -= s.price; w.skins.push(id); return true; }
export function buyEmote(w: Wallet, id: string): boolean { const e = EMOTES.find(k => k.id === id); if (!e || w.emotes.includes(id) || w.coins < e.price) return false; w.coins -= e.price; w.emotes.push(id); if (w.wheel.length < WHEEL_SIZE) w.wheel.push(id); return true; }
export function equipSkin(w: Wallet, id: string): boolean { if (!w.skins.includes(id)) return false; w.skin = id; return true; }
/** Put an owned emote on / take it off the wheel (the wheel keeps at least one emote). */
export function toggleWheel(w: Wallet, id: string): boolean {
  if (!w.emotes.includes(id)) return false; const i = w.wheel.indexOf(id);
  if (i >= 0) { if (w.wheel.length <= 1) return false; w.wheel.splice(i, 1); return true; }
  if (w.wheel.length >= WHEEL_SIZE) return false; w.wheel.push(id); return true;
}

export interface PStat { id: number; name: string; team: number; kills: number; deaths: number; dmg: number; chests: number; won: boolean }
export const mvpScore = (s: PStat) => s.kills * 100 + s.dmg + s.chests * 15 - s.deaths * 25 + (s.won ? 40 : 0);
export interface LineSlot { stat: PStat; x: number; depth: number; rank: number }
/** Line-up shown after a match: the best player stands in the middle and closest to the camera, then alternating right/left outwards.
 *  Shows the local team; if that is a single player (FFA, solo), shows the top five overall. */
export function lineup(stats: PStat[], myTeam: number, max = 5): { slots: LineSlot[]; mvp: PStat | null } {
  let pool = stats.filter(s => s.team === myTeam); if (pool.length < 2) pool = stats.slice();
  pool = pool.sort((a, b) => mvpScore(b) - mvpScore(a) || a.id - b.id).slice(0, max);
  const slots = pool.map((stat, rank) => { const k = rank === 0 ? 0 : (rank % 2 === 1 ? 1 : -1) * Math.ceil(rank / 2); return { stat, x: k, depth: Math.abs(k), rank }; });
  return { slots, mvp: pool[0] ?? null };
}
export interface Payout { chests: number; kills: number; win: number; mvp: number; total: number }
export function payout(me: PStat | undefined, won: boolean, isMvp: boolean, br: boolean): Payout {
  const chests = br && me ? me.chests * REWARD.chest : 0, kills = br && me ? me.kills * REWARD.kill : 0, win = won ? REWARD.win : 0, mvp = isMvp ? REWARD.mvp : 0;
  return { chests, kills, win, mvp, total: chests + kills + win + mvp };
}
