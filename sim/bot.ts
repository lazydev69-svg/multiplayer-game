// The computer opponent. It only produces the same Inputs a human can, so it cannot cheat,
// and it runs anywhere the sim runs (browser now, server later for filling empty rooms).

import { BUILDINGS, RULES, SPELLS, TOWERS, BuildingType, ResearchId, UnitType } from './data';
import { GameState, Input, PlayerId, Unit, mapOf, researchCost, rushCost, spellUpCost, threatTo, towerUpgradeCost, upgradeCost, whyNot } from './sim';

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
    const c: Record<BuildingType, number> = { barracks: 0, archery: 0, stable: 0, ashram: 0, gajshala: 0, yantrashala: 0, garudshala: 0, mine: 0, lohar: 0, yagya: 0, sabha: 0 };
    for (const b of s.players[p].plots) if (b) c[b.type]++;
    return c;
  }
  function countUnits(s: GameState, p: PlayerId): Record<UnitType, number> {
    const c: Record<UnitType, number> = { sainik: 0, dhanvi: 0, ashva: 0, tapasvi: 0, gaja: 0, yantra: 0, garuda: 0 };
    for (const u of s.units) if (u.owner === p) c[u.type]++;
    return c;
  }
  const threat = (s: GameState) => threatTo(s, me);
  /** The road that needs soldiers most: where the enemy has pushed furthest against the fewest of mine. */
  function pickRoute(s: GameState): number {
    const routes = mapOf(s).routes;
    let best = 0, bestNeed = -Infinity;
    for (let r = 0; r < routes.length; r++) {
      let need = rng() * 0.5;
      for (const b of s.players[me].plots) if (b && b.route === r && BUILDINGS[b.type].unit) need -= 1.5;
      // Enemy soldiers close to any point of this road are a reason to defend it.
      for (const e of s.units) {
        if (e.owner !== enemy) continue;
        const mineNear = s.units.some(u => u.owner === me && u.route === r && Math.hypot(u.x - e.x, u.y - e.y) < 200);
        need += mineNear ? 0.3 : 0.8 * (e.s / routes[e.route].total);
      }
      if (need > bestNeed) { bestNeed = need; best = r; }
    }
    return best;
  }
  /** The spot that catches the most of `group` inside `radius`. */
  function bestCluster(group: Unit[], radius: number): { x: number; y: number; n: number } {
    let best = { x: 0, y: 0, n: 0 };
    for (const f of group) {
      const n = group.filter(o => Math.hypot(o.x - f.x, o.y - f.y) <= radius).length;
      if (n > best.n) best = { x: f.x, y: f.y, n };
    }
    return best;
  }

  /** What to build next, limited to what this side has unlocked. */
  function chooseBuilding(s: GameState): BuildingType {
    const kit = s.players[me].kit.buildings;
    const pick = chooseAny(s);
    if (kit.includes(pick)) return pick;
    const troops = kit.filter(b => BUILDINGS[b].unit);
    return troops[Math.floor(rng() * troops.length)] ?? 'barracks';
  }

  function chooseAny(s: GameState): BuildingType {
    const mine = countBuildings(s, me);
    const theirs = countBuildings(s, enemy);
    const foes = countUnits(s, enemy);
    const total = mine.barracks + mine.archery + mine.stable + mine.ashram + mine.gajshala + mine.yantrashala + mine.garudshala;
    if (total === 0) return 'barracks';
    if (!cfg.counters || rng() < cfg.mistakes) {
      const pool: BuildingType[] = ['barracks', 'barracks', 'archery', 'archery', 'stable', 'ashram', 'gajshala', 'yantrashala', 'garudshala'];
      return pool[Math.floor(rng() * pool.length)];
    }
    if (total === 1) return 'archery';
    if (mine.mine < cfg.mines && threat(s) < 0.6 && total >= 3) return 'mine';
    // One blacksmith once the army is going: its researches lift every soldier.
    if (cfg.upgrades && mine.lohar === 0 && total >= 4 && threat(s) < 0.6) return 'lohar';
    // Answer what the enemy is fielding (their buildings tell us what is coming).
    // Flyers can only be shot down: make sure there are archers.
    if ((theirs.garudshala >= 1 || foes.garuda >= 1) && mine.archery < theirs.garudshala + 1) return 'archery';
    // Their siege engines outrange the walls: cavalry rides them down.
    if ((theirs.yantrashala >= 1 || foes.yantra >= 1) && mine.stable < 1) return 'stable';
    // No bows on their side: flyers go untouched. Walls full of towers: bring a siege engine.
    if (total >= 3 && theirs.archery + theirs.ashram === 0 && mine.garudshala < 1) return 'garudshala';
    if (total >= 4 && s.players[enemy].towers.filter(t => t).length >= 2 && mine.yantrashala < 1) return 'yantrashala';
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
    const foes = s.units.filter(u => u.owner === enemy);
    const friends = s.units.filter(u => u.owner === me);
    // Meteor: the spot that catches the most enemies.
    const hit = bestCluster(foes, SPELLS.ulka.radius);
    if (hit.n >= 3 && tryCast({ type: 'spell', spell: 'ulka', x: hit.x, y: hit.y })) return;
    // Heal: a group of mine that is actually hurt.
    let heal = { x: 0, y: 0, need: 0 };
    for (const f of friends) {
      let need = 0;
      for (const o of friends) if (Math.hypot(o.x - f.x, o.y - f.y) <= SPELLS.amrit.radius) need += Math.min(SPELLS.amrit.heal, o.maxHp - o.hp);
      if (need > heal.need) heal = { x: f.x, y: f.y, need };
    }
    if (heal.need >= 170 && tryCast({ type: 'spell', spell: 'amrit', x: heal.x, y: heal.y })) return;
    // Haste: a real group of mine that is about to fight or is at the enemy gate.
    const pack = bestCluster(friends, SPELLS.vega.radius);
    if (pack.n >= 4) {
      const fighting = foes.some(f => Math.hypot(f.x - pack.x, f.y - pack.y) < 260) || friends.some(f => Math.hypot(f.x - pack.x, f.y - pack.y) < 60 && f.s > mapOf(s).routes[f.route].total - 220);
      if (fighting && tryCast({ type: 'spell', spell: 'vega', x: pack.x, y: pack.y })) return;
    }
    // Frost: enemies knocking on my gate.
    const near = foes.filter(f => mapOf(s).routes[f.route].total - f.s < 280);
    const cold = bestCluster(near, SPELLS.hima.radius);
    if (cold.n >= 3) tryCast({ type: 'spell', spell: 'hima', x: cold.x, y: cold.y });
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
      if (towerCount < Math.min(pl.towers.length, wantTowers)) {
        const slot = pl.towers.findIndex(t => !t);
        const type = towerCount % 2 === 1 && pl.kit.towers.includes('agni') ? 'agni' : 'watch';
        if (pl.gold >= TOWERS[type].cost) { out.push({ type: 'tower', slot, tower: type }); return out; }
        if (danger > 0.75) return out;   // under attack: save for the tower
      }

      const free = pl.plots.findIndex(b => b === null);
      if (free >= 0) {
        // Pick a building, then wait until it is affordable instead of settling for the cheapest.
        if (!want) want = chooseBuilding(s);
        if (danger > 0.8 && pl.gold < BUILDINGS[want].cost && pl.gold >= BUILDINGS.barracks.cost) want = 'barracks';
        if (pl.gold >= BUILDINGS[want].cost) {
          // Support buildings only fit the back row; troops prefer the front row so the back stays free.
          const all = pl.plots.map((b, i) => (b ? -1 : i)).filter(i => i >= 0);
          const layout = mapOf(s).plots;
          const back = all.filter(i => !layout[i].front), front = all.filter(i => layout[i].front);
          const empties = BUILDINGS[want].support ? back : front.length ? front : back;
          if (empties.length) out.push({ type: 'build', plot: empties[Math.floor(rng() * empties.length)], building: want, route: pickRoute(s) });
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
        // Research: the cheapest one on offer in any idle research building.
        pl.plots.forEach((b, i) => {
          if (!b || b.buildLeft > 0 || b.research) return;
          for (const id of BUILDINGS[b.type].researches as ResearchId[]) {
            const cost = researchCost(pl, id);
            if (cost !== null && cost < bestCost && !whyNot(s, me, { type: 'research', plot: i, id })) { bestCost = cost; best = { type: 'research', plot: i, id }; }
          }
        });
        const reserve = free >= 0 ? 200 : 0;
        if (best && pl.gold >= bestCost + reserve) out.push(best);
        else if (danger > 0.7 && cfg.counters) {
          // Under pressure with gold to spare: buy a soldier outright from the cheapest building.
          let pick = -1, pickCost = Infinity;
          pl.plots.forEach((b, i) => { const c = b ? rushCost(b) : null; if (b && c !== null && b.buildLeft <= 0 && b.rushCd <= 0 && c < pickCost) { pickCost = c; pick = i; } });
          if (pick >= 0 && pl.gold >= pickCost) out.push({ type: 'rush', plot: pick });
        }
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
