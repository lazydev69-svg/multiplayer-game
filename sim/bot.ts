// The computer opponent. It only produces the same Inputs a human can, so it cannot cheat,
// and it runs anywhere the sim runs (browser now, server later for filling empty rooms).

import { BUILDINGS, RULES, SPELLS, TOWERS, BuildingType, UnitType } from './data';
import { GameState, Input, PlayerId, distToGate, gateX, spellUpCost, towerUpgradeCost, upgradeCost, whyNot } from './sim';

export type Difficulty = 'easy' | 'normal' | 'hard';

interface BotConfig { thinkEvery: number; spells: boolean; counters: boolean; mines: number; upgrades: boolean; towers: number; mistakes: number }

const CONFIG: Record<Difficulty, BotConfig> = {
  easy:   { thinkEvery: 3.5, spells: false, counters: false, mines: 0, upgrades: false, towers: 0, mistakes: 0.4 },
  normal: { thinkEvery: 1.8, spells: true,  counters: true,  mines: 0, upgrades: true,  towers: 2, mistakes: 0.2 },
  hard:   { thinkEvery: 0.6, spells: true,  counters: true,  mines: 1, upgrades: true,  towers: 4, mistakes: 0 },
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
  /** How close the enemy's lead soldier is to my gate: 0 = at their gate, 1 = at mine. */
  function threat(s: GameState): number {
    let best = 0;
    for (const u of s.units) if (u.owner === enemy) best = Math.max(best, 1 - distToGate(s, u, me) / s.lanes[u.lane]);
    return best;
  }
  /** The lane that needs soldiers most: where the enemy outnumbers me by the widest margin. */
  function pickLane(s: GameState): number {
    let best = 0, bestNeed = -Infinity;
    for (let lane = 0; lane < s.lanes.length; lane++) {
      let need = rng() * 0.5;
      for (const u of s.units) if (u.lane === lane) need += u.owner === enemy ? 1 : -1;
      for (const b of s.players[me].plots) if (b && b.lane === lane && BUILDINGS[b.type].unit) need -= 1.5;
      for (const b of s.players[enemy].plots) if (b && b.lane === lane && BUILDINGS[b.type].unit) need += 1.5;
      if (need > bestNeed) { bestNeed = need; best = lane; }
    }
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
    const tryCast = (input: Input) => { if (!whyNot(s, me, input)) { out.push(input); return true; } return false; };
    for (let lane = 0; lane < s.lanes.length; lane++) {
      const foes = s.units.filter(u => u.owner === enemy && u.lane === lane);
      const friends = s.units.filter(u => u.owner === me && u.lane === lane);
      // Meteor: the spot that catches the most enemies.
      if (foes.length >= 3) {
        let bestX = 0, bestN = 0;
        for (const f of foes) {
          const n = foes.filter(o => Math.abs(o.x - f.x) <= SPELLS.ulka.radius).length;
          if (n > bestN) { bestN = n; bestX = f.x; }
        }
        if (bestN >= 3 && tryCast({ type: 'spell', spell: 'ulka', lane, x: bestX })) return;
      }
      // Heal: a group of mine that is actually hurt.
      let healX = 0, healNeed = 0;
      for (const f of friends) {
        let need = 0;
        for (const o of friends) if (Math.abs(o.x - f.x) <= SPELLS.amrit.radius) need += Math.min(SPELLS.amrit.heal, o.maxHp - o.hp);
        if (need > healNeed) { healNeed = need; healX = f.x; }
      }
      if (healNeed >= 170 && tryCast({ type: 'spell', spell: 'amrit', lane, x: healX })) return;
      // Haste: a real group of mine that is about to fight or is at the enemy gate.
      if (friends.length >= 4) {
        let bestX = 0, bestN = 0;
        for (const f of friends) {
          const n = friends.filter(o => Math.abs(o.x - f.x) <= SPELLS.vega.radius).length;
          if (n > bestN) { bestN = n; bestX = f.x; }
        }
        const fighting = foes.some(f => Math.abs(f.x - bestX) < 260) || Math.abs(bestX - gateX(s, enemy, lane)) < 200;
        if (bestN >= 4 && fighting && tryCast({ type: 'spell', spell: 'vega', lane, x: bestX })) return;
      }
      // Frost: enemies knocking on my gate.
      const near = foes.filter(f => distToGate(s, f, me) < 280);
      if (near.length >= 3 && tryCast({ type: 'spell', spell: 'hima', lane, x: near.reduce((a, f) => a + f.x, 0) / near.length })) return;
    }
  }

  return {
    think(s: GameState): Input[] {
      if (s.winner !== null || s.time < nextThink) return [];
      nextThink = s.time + cfg.thinkEvery * (0.75 + rng() * 0.5);
      const out: Input[] = [];
      const pl = s.players[me];
      const danger = threat(s);
      if (cfg.spells) castSpells(s, out);

      // Defence: a tower once the army has started, more when the enemy gets close. Inner slots first.
      const armyBuildings = pl.plots.filter(b => b && BUILDINGS[b.type].unit).length;
      const towerCount = pl.towers.filter(t => t).length;
      const wantTowers = Math.min(cfg.towers, armyBuildings >= 5 ? 3 : armyBuildings >= 3 ? 2 : armyBuildings >= 2 ? 1 : 0) + (danger > 0.75 && cfg.towers > 0 ? 1 : 0);
      if (towerCount < Math.min(RULES.towerSlots, wantTowers)) {
        const slot = [1, 2, 0, 3].find(i => !pl.towers[i])!;
        const type = towerCount % 2 === 1 ? 'agni' : 'watch';
        if (pl.gold >= TOWERS[type].cost) { out.push({ type: 'tower', slot, tower: type }); return out; }
        if (danger > 0.75) return out;   // under attack: save for the tower
      }

      const free = pl.plots.findIndex(b => b === null);
      if (free >= 0) {
        // Pick a building, then wait until it is affordable instead of settling for the cheapest.
        if (!want) want = chooseBuilding(s);
        if (danger > 0.8 && pl.gold < BUILDINGS[want].cost && pl.gold >= BUILDINGS.barracks.cost) want = 'barracks';
        if (pl.gold >= BUILDINGS[want].cost) {
          const empties = pl.plots.map((b, i) => (b ? -1 : i)).filter(i => i >= 0);
          out.push({ type: 'build', plot: empties[Math.floor(rng() * empties.length)], building: want, lane: pickLane(s) });
          want = null;
        }
        if (!cfg.upgrades || pl.gold < 320) return out;
      }
      if (cfg.upgrades) {
        // Cheapest available upgrade first, buildings and towers alike.
        let best: Input | null = null, bestCost = Infinity;
        pl.plots.forEach((b, i) => {
          if (!b || b.buildLeft > 0) return;
          const cost = upgradeCost(b);
          if (cost !== null && cost < bestCost) { bestCost = cost; best = { type: 'upgrade', plot: i }; }
        });
        pl.towers.forEach((t, i) => {
          if (!t || t.buildLeft > 0) return;
          const cost = towerUpgradeCost(t);
          if (cost !== null && cost < bestCost) { bestCost = cost; best = { type: 'towerUp', slot: i }; }
        });
        const reserve = free >= 0 ? 200 : 0;
        if (best && pl.gold >= bestCost + reserve) out.push(best);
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
