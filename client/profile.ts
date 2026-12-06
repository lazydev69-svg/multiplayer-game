// The player's progress between matches: coins, what they have bought, and which maps they have
// beaten. Kept in the browser for now; when accounts arrive this moves to the server unchanged.

import { REWARDS, UNLOCKS, Kit, UnlockId, kitFor } from '../sim/data';
import { MAP_ORDER, MapId } from '../sim/maps';
import { Difficulty } from '../sim/bot';

export interface Profile {
  coins: number;
  owned: UnlockId[];
  best: Partial<Record<MapId, number>>;   // hardest difficulty beaten on each map: 1 easy, 2 normal, 3 hard
}

const KEY = 'durg-yuddh-profile-v1';
const RANK: Record<Difficulty, number> = { easy: 1, normal: 2, hard: 3 };

function load(): Profile {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw.coins === 'number' && Array.isArray(raw.owned)) {
      return { coins: Math.max(0, Math.floor(raw.coins)), owned: raw.owned.filter((id: string) => UNLOCKS.some(u => u.id === id)), best: raw.best ?? {} };
    }
  } catch { /* storage blocked or corrupt: start fresh, in memory only */ }
  return { coins: 0, owned: [], best: {} };
}

export const profile: Profile = load();

function save(): void {
  try { localStorage.setItem(KEY, JSON.stringify(profile)); } catch { /* keep playing without saving */ }
}

export const kit = (): Kit => kitFor(profile.owned);
export const owns = (id: UnlockId): boolean => profile.owned.includes(id);
/** A map opens once the one before it has been beaten on any difficulty. */
export function mapOpen(id: MapId): boolean {
  const i = MAP_ORDER.indexOf(id);
  return i === 0 || (profile.best[MAP_ORDER[i - 1]] ?? 0) >= 1;
}

export function buy(id: UnlockId): boolean {
  const u = UNLOCKS.find(o => o.id === id);
  if (!u || owns(id) || profile.coins < u.cost) return false;
  profile.coins -= u.cost;
  profile.owned.push(id);
  save();
  return true;
}

export interface Payout { coins: number; firstClear: boolean; opened: MapId | null }
/** Pay out a finished match against the computer and record the win. */
export function settle(map: MapId, difficulty: Difficulty, outcome: 'win' | 'loss' | 'draw', stars: number): Payout {
  let coins = outcome === 'win' ? REWARDS.win[difficulty] + stars * REWARDS.perStar : outcome === 'draw' ? REWARDS.draw : REWARDS.loss;
  let firstClear = false, opened: MapId | null = null;
  if (outcome === 'win' && RANK[difficulty] > (profile.best[map] ?? 0)) {
    firstClear = true;
    coins += REWARDS.firstClear;
    const next = MAP_ORDER[MAP_ORDER.indexOf(map) + 1];
    if (next && !mapOpen(next)) opened = next;
    profile.best[map] = RANK[difficulty];
  }
  profile.coins += coins;
  save();
  return { coins, firstClear, opened };
}

export function resetProfile(): void {
  profile.coins = 0; profile.owned = []; profile.best = {};
  save();
}
