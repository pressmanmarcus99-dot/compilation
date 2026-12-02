import { ARENAS, ArenaSpec, getArena } from '../arenas/spec';
import type { Difficulty } from '../ai/ai';

/** Pure match-setup rules: sizes, validation, slot assignment. Shared by menus, host and tests. */
export type MatchMode = 'team' | 'ffa' | 'ctf' | 'practice' | 'br' | 'giant' | 'lucky';
export const MODE_LABEL: Record<MatchMode, string> = { team: 'Team Battle', ffa: 'Free-for-all', ctf: 'Capture the Flag', practice: 'Practice (training dummy)', br: 'Battle Royale', giant: 'Giant Hunt', lucky: 'Lucky Pillars' };
export const SPECIAL_MODES: MatchMode[] = ['br', 'giant', 'lucky'];
/** Mixed free-for-all style modes use ffaPlayers as the total head count. */
export const isFfaLike = (m: MatchMode) => m === 'ffa' || m === 'br' || m === 'giant' || m === 'lucky';
export interface MatchConfig { mode: MatchMode; arena: string; teamSize: number; ffaPlayers: number; fillBots: boolean; difficulty: Difficulty; build: boolean; aim: boolean }
export const defaultMatch = (): MatchConfig => ({ mode: 'team', arena: 'colosseum', teamSize: 1, ffaPlayers: 4, fillBots: true, difficulty: 'normal', build: false, aim: false });

export const ctfAllowed = (a: ArenaSpec) => a.size !== 'small' && !a.only && !a.custom;
/** Which arenas a mode can be played on: giant hunt = huge maps only, lucky pillars = its pillar arena only, battle royale = large and up. */
export const arenaAllowed = (a: ArenaSpec, mode: MatchMode) => mode === 'lucky' ? a.only === 'lucky' : a.only ? false : mode === 'giant' ? a.size === 'huge' : mode === 'br' ? a.size === 'large' || a.size === 'xlarge' || a.size === 'huge' : mode === 'ctf' ? ctfAllowed(a) : true;
export const arenasFor = (mode: MatchMode) => ARENAS.filter(a => arenaAllowed(a, mode));
/** Team sizes an arena supports. Capture the flag is 3v3 to 5v5 on medium (up to 4v4) and large arenas. */
export const teamSizesFor = (a: ArenaSpec, mode: MatchMode = 'team'): number[] => { if (mode === 'practice') return [1]; if (mode === 'br') return [1, 2, 3, 4]; const mx = Math.min(5, Math.floor(a.maxPlayers / 2)); return Array.from({ length: mode === 'ctf' ? Math.max(0, mx - 2) : mx }, (_, i) => i + (mode === 'ctf' ? 3 : 1)); };
export const ffaSizesFor = (a: ArenaSpec, mode: MatchMode = 'ffa'): number[] => { const lo = mode === 'br' ? 4 : mode === 'giant' ? 4 : 2; return Array.from({ length: Math.max(0, a.maxPlayers - lo + 1) }, (_, i) => i + lo); };
export const totalFor = (c: MatchConfig) => (isFfaLike(c.mode) ? c.ffaPlayers : c.teamSize * 2);

/** Clamp a config to the arena's supported sizes (used when the arena changes). */
export function normalize(c: MatchConfig): MatchConfig {
  const a = getArena(c.arena), o = { ...c, arena: a.id, build: !!c.build, aim: !!c.aim };
  o.teamSize = Math.max(1, Math.min(Math.floor(a.maxPlayers / 2), Math.floor(o.teamSize) || 1));
  o.ffaPlayers = Math.max(2, Math.min(a.maxPlayers, Math.floor(o.ffaPlayers) || 2));
  if (o.mode !== 'team' && o.mode !== 'ffa' && o.mode !== 'ctf' && o.mode !== 'practice' && !SPECIAL_MODES.includes(o.mode)) o.mode = 'team';
  if (o.mode === 'br') { o.teamSize = Math.max(1, Math.min(4, o.teamSize)); o.ffaPlayers = Math.max(Math.max(4, o.teamSize * 2), Math.min(a.maxPlayers, o.ffaPlayers)); }
  if (o.mode === 'giant') o.ffaPlayers = Math.max(4, Math.min(a.maxPlayers, o.ffaPlayers));
  if (!arenaAllowed(a, o.mode) && o.mode !== 'ctf') { const alt = arenasFor(o.mode)[0]; if (alt) { o.arena = alt.id; return normalize(o); } }
  if (o.mode === 'ctf') { if (!ctfAllowed(a)) o.mode = 'team'; else o.teamSize = Math.max(3, Math.min(o.teamSize, Math.min(5, Math.floor(a.maxPlayers / 2)))); }
  return o;
}
export function validate(c: MatchConfig, humans: number): { ok: boolean; error?: string } {
  if (!ARENAS.some(a => a.id === c.arena)) return { ok: false, error: 'Unknown arena' };
  const a = getArena(c.arena), n = normalize(c);
  if (n.mode !== c.mode) return { ok: false, error: `${a.name} cannot host this mode` };
  if (n.teamSize !== c.teamSize || n.ffaPlayers !== c.ffaPlayers) return { ok: false, error: `${a.name} supports at most ${a.maxPlayers} combatants` };
  const cap = totalFor(c);
  if (humans > cap) return { ok: false, error: `Too many players (${humans}) for a ${cap}-fighter match` };
  if (!c.fillBots && humans < 2) return { ok: false, error: 'Need at least 2 players when bot filling is off' };
  if (!c.fillBots && c.mode === 'team' && humans < 2) return { ok: false, error: 'Need players on both teams' };
  return { ok: true };
}

export interface Slot { team: number; human: number | null }
/** Assign humans to slots (index 0 = host). Team mode alternates teams; bots fill the rest only when enabled. */
export function buildSlots(c: MatchConfig, humans: number): Slot[] {
  const slots: Slot[] = [];
  if (c.mode === 'br') {
    const sq = Math.max(1, c.teamSize); for (let h = 0; h < humans; h++) slots.push({ team: Math.floor(h / sq), human: h });
    if (c.fillBots) for (let i = humans; i < c.ffaPlayers; i++) slots.push({ team: Math.floor(i / sq), human: null });
  } else if (c.mode !== 'ffa' && c.mode !== 'giant' && c.mode !== 'lucky') {
    const per: number[] = [0, 0];
    for (let h = 0; h < humans; h++) { const t = h % 2; slots.push({ team: t, human: h }); per[t]++; }
    if (c.fillBots) for (const t of [0, 1]) while (per[t] < c.teamSize) { slots.push({ team: t, human: null }); per[t]++; }
  } else {
    for (let h = 0; h < humans; h++) slots.push({ team: h, human: h });
    if (c.fillBots) for (let i = humans; i < c.ffaPlayers; i++) slots.push({ team: i, human: null });
  }
  return slots.sort((a, b) => a.team - b.team || (a.human ?? 99) - (b.human ?? 99));
}

/** Spectating: S = next living fighter, A = previous. Only meaningful while dead. */
export function cycleSpectate(alive: number[], cur: number, dir: 1 | -1): number {
  if (!alive.length) return -1;
  const i = alive.indexOf(cur);
  if (i < 0) return alive[0];
  return alive[(i + dir + alive.length) % alive.length];
}
