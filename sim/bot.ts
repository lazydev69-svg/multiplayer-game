// The computer opponent. It only produces the same Inputs a human can, so it cannot cheat,
// and it runs anywhere the sim runs (browser now, server later for filling empty rooms).

import { BUILDINGS, RULES, SPELLS, BuildingType, UnitType } from './data';
import { GameState, Input, PlayerId, dirOf, gateX, spellUpCost, upgradeCost, whyNot } from './sim';

export type Difficulty = 'easy' | 'normal' | 'hard';

interface BotConfig { thinkEvery: number; spells: boolean; counters: boolean; mines: number; upgrades: boolean; mistakes: number }

const CONFIG: Record<Difficulty, BotConfig> = {
  easy:   { thinkEvery: 4,   spells: false, counters: false, mines: 0, upgrades: false, mistakes: 0.4 },
  normal: { thinkEvery: 1.8, spells: true,  counters: true,  mines: 0, upgrades: true,  mistakes: 0.2 },
  hard:   { thinkEvery: 0.6, spells: true,  counters: true,  mines: 1, upgrades: true,  mistakes: 0 },
};

/** Small seeded random generator so bot matches can be replayed exactly. */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Bot { think(s: GameState): Input[] }

export function createBot(me: PlayerId, difficulty: Difficulty, seed = 1): Bot {
  const cfg = CONFIG[difficulty];
  const rng = makeRng(seed);
  const enemy = (1 - me) as PlayerId;
  let nextThink = 0.5;
  let want: BuildingType | null = null;

  function countBuildings(s: GameState, p: PlayerId): Record<BuildingType, number> {
    const c: Record<BuildingType, number> = { barracks: 0, archery: 0, stable: 0, ashram: 0, gajshala: 0, mine: 0 };
    for (const b of s.players[p].plots) if (b) c[b.type]++;
    return c;
  }
  function countUnits(s: GameState, p: PlayerId): Record<UnitType, number> {
    const c: Record<UnitType, number> = { sainik: 0, dhanvi: 0, ashva: 0, tapasvi: 0, gaja: 0 };
    for (const u of s.units) if (u.owner === p) c[u.type]++;
    return c;
  }
  /** How far the enemy's lead soldier has come toward my gate: 0 = their gate, 1 = mine. */
  function threat(s: GameState): number {
    let best = 0;
    for (const u of s.units) if (u.owner === enemy) best = Math.max(best, Math.abs(u.x - gateX(enemy)) / RULES.roadLength);
    return best;
  }

  function chooseBuilding(s: GameState): BuildingType {
    const mine = countBuildings(s, me);
    const theirs = countBuildings(s, enemy);
    const foes = countUnits(s, enemy);
    const total = mine.barracks + mine.archery + mine.stable + mine.ashram + mine.gajshala;
    if (total === 0) return 'barracks';
    if (!cfg.counters || rng() < cfg.mistakes) {
      const pool: BuildingType[] = ['barracks', 'barracks', 'archery', 'archery', 'stable', 'ashram', 'gajshala'];
      return pool[Math.floor(rng() * pool.length)];
    }
    if (total === 1) return 'archery';
    if (mine.mine < cfg.mines && threat(s) < 0.6 && total >= 3) return 'mine';
    // Answer what the enemy is fielding (their buildings tell us what is coming).
    const ranged = theirs.archery + theirs.ashram, foesRanged = foes.dhanvi + foes.tapasvi;
    if ((ranged >= 2 || foesRanged >= 4) && mine.stable < Math.ceil(ranged / 2)) return 'stable';
    if ((theirs.gajshala >= 1 || foes.gaja >= 2) && mine.ashram < theirs.gajshala + 1) return 'ashram';
    if ((theirs.barracks >= 3 || foes.sainik >= 6) && mine.ashram < 1) return 'ashram';
    if ((theirs.stable >= 1 || foes.ashva >= 2) && mine.gajshala < 1) return 'gajshala';
    // Otherwise keep a front line with ranged soldiers behind it.
    const front = mine.barracks + mine.gajshala * 2, back = mine.archery + mine.ashram;
    if (back < front) return rng() < 0.65 ? 'archery' : 'ashram';
    return rng() < 0.6 ? 'barracks' : 'gajshala';
  }

  function castSpells(s: GameState, out: Input[]): void {
    const dir = dirOf(me);
    const foes = s.units.filter(u => u.owner === enemy);
    const friends = s.units.filter(u => u.owner === me);
    const tryCast = (input: Input) => { if (!whyNot(s, me, input)) { out.push(input); return true; } return false; };

    if (foes.length >= 3) {
      let bestX = 0, bestN = 0;
      for (const f of foes) {
        const n = foes.filter(o => Math.abs(o.x - f.x) <= SPELLS.ulka.radius).length;
        if (n > bestN) { bestN = n; bestX = f.x; }
      }
      if (bestN >= 3 && tryCast({ type: 'spell', spell: 'ulka', x: bestX })) return;
    }
    let healX = 0, healNeed = 0;
    for (const f of friends) {
      let need = 0;
      for (const o of friends) if (Math.abs(o.x - f.x) <= SPELLS.amrit.radius) need += Math.min(SPELLS.amrit.heal, o.maxHp - o.hp);
      if (need > healNeed) { healNeed = need; healX = f.x; }
    }
    if (healNeed >= 170 && tryCast({ type: 'spell', spell: 'amrit', x: healX })) return;
    // Haste: a real group of mine that is about to fight or is at the enemy gate.
    if (friends.length >= 4) {
      let bestX = 0, bestN = 0;
      for (const f of friends) {
        const n = friends.filter(o => Math.abs(o.x - f.x) <= SPELLS.vega.radius).length;
        if (n > bestN) { bestN = n; bestX = f.x; }
      }
      const fighting = foes.some(f => Math.abs(f.x - bestX) < 260) || Math.abs(bestX - gateX(enemy)) < 200;
      if (bestN >= 4 && fighting && tryCast({ type: 'spell', spell: 'vega', x: bestX })) return;
    }
    const near = foes.filter(f => (f.x - gateX(me)) * dir < 280);
    if (near.length >= 3) tryCast({ type: 'spell', spell: 'hima', x: near.reduce((a, f) => a + f.x, 0) / near.length });
  }

  return {
    think(s: GameState): Input[] {
      if (s.winner !== null || s.time < nextThink) return [];
      nextThink = s.time + cfg.thinkEvery * (0.75 + rng() * 0.5);
      const out: Input[] = [];
      const pl = s.players[me];
      if (cfg.spells) castSpells(s, out);

      const free = pl.plots.findIndex(b => b === null);
      if (free >= 0) {
        // Pick a building, then wait until it is affordable instead of settling for the cheapest.
        if (!want) want = chooseBuilding(s);
        if (threat(s) > 0.8 && pl.gold < BUILDINGS[want].cost && pl.gold >= BUILDINGS.barracks.cost) want = 'barracks';
        if (pl.gold >= BUILDINGS[want].cost) {
          // Scatter around the courtyard rather than filling plots in order.
          const empties = pl.plots.map((b, i) => (b ? -1 : i)).filter(i => i >= 0);
          out.push({ type: 'build', plot: empties[Math.floor(rng() * empties.length)], building: want });
          want = null;
        }
        if (!cfg.upgrades || pl.gold < 320) return out;
      }
      if (cfg.upgrades) {
        // Cheapest available upgrade first.
        let bestPlot = -1, bestCost = Infinity;
        pl.plots.forEach((b, i) => {
          if (!b || b.buildLeft > 0) return;
          const cost = upgradeCost(b);
          if (cost !== null && cost < bestCost) { bestCost = cost; bestPlot = i; }
        });
        const reserve = free >= 0 ? 200 : 0;
        if (bestPlot >= 0 && pl.gold >= bestCost + reserve) out.push({ type: 'upgrade', plot: bestPlot });
        else if (free < 0 && cfg.spells) {
          // Nothing left to build: put spare gold into spells, meteor first.
          for (const spell of ['ulka', 'vega', 'amrit', 'hima'] as const) {
            const cost = spellUpCost(s, me, spell);
            if (cost !== null && pl.gold >= cost + 120) { out.push({ type: 'spellUp', spell }); break; }
          }
        }
      }
      return out;
    },
  };
}
