// The game rules. Pure and deterministic: no graphics, no network, no randomness.
// The browser runs this for vs-computer matches; the online server will run the same file.
//
// A map has one or more lanes. A soldier's position is (lane, x): x = 0 is player 0's gate and
// x = the lane's length is player 1's gate. How lanes bend or cross on screen is the client's business.

import { BUILDINGS, MAPS, RULES, SPELLS, TOWERS, UNITS, BuildingType, MapId, SpellType, TowerType, UnitType } from './data';

export type PlayerId = 0 | 1;

export type Input =
  | { type: 'build'; plot: number; building: BuildingType; lane?: number }
  | { type: 'upgrade'; plot: number }
  | { type: 'sell'; plot: number }
  | { type: 'lane'; plot: number; lane: number }           // send this building's soldiers down another lane
  | { type: 'tower'; slot: number; tower: TowerType }
  | { type: 'towerUp'; slot: number }
  | { type: 'towerSell'; slot: number }
  | { type: 'spell'; spell: SpellType; lane: number; x: number }
  | { type: 'spellUp'; spell: SpellType }
  | { type: 'hold'; on: boolean };

export interface Building {
  type: BuildingType;
  level: number;        // 1..3
  spent: number;        // total gold put into it, for the sell refund
  buildLeft: number;    // seconds until construction finishes
  spawnLeft: number;    // seconds until the next soldier
  lane: number;         // which lane its soldiers march down
}

export interface Tower { type: TowerType; level: number; spent: number; buildLeft: number; cooldown: number }

export interface Unit {
  id: number;
  owner: PlayerId;
  type: UnitType;
  level: number;
  lane: number;
  x: number;
  hp: number;
  maxHp: number;
  cooldown: number;
  slowLeft: number;
  hasteLeft: number;
}

export interface Player {
  gold: number;
  gateHp: number;
  plots: (Building | null)[];
  towers: (Tower | null)[];
  spellCd: Record<SpellType, number>;
  spellLevel: Record<SpellType, number>;   // 1..3
  gateCd: number;
  hold: boolean;        // true = soldiers gather outside the gate instead of marching
}

// Things that happened this tick. The sim does not need them; the client uses them for effects.
export type GameEvent =
  | { type: 'attack'; from: number; to: number; ranged: boolean; owner: PlayerId }
  | { type: 'gateHit'; from: number; owner: PlayerId }
  | { type: 'gateShot'; owner: PlayerId; to: number }
  | { type: 'towerShot'; owner: PlayerId; slot: number; to: number; tower: TowerType }
  | { type: 'death'; id: number; lane: number; x: number; owner: PlayerId; unit: UnitType }
  | { type: 'spawn'; id: number; owner: PlayerId; plot: number }
  | { type: 'built'; owner: PlayerId; plot: number }
  | { type: 'towerBuilt'; owner: PlayerId; slot: number }
  | { type: 'spell'; spell: SpellType; lane: number; x: number; owner: PlayerId; level: number }
  | { type: 'hurt'; id: number; amount: number; bySpell: boolean }
  | { type: 'upgraded'; owner: PlayerId; plot: number }
  | { type: 'towerUpgraded'; owner: PlayerId; slot: number }
  | { type: 'spellUp'; owner: PlayerId; spell: SpellType }
  | { type: 'rejected'; owner: PlayerId; reason: string };

export interface GameState {
  map: MapId;
  lanes: number[];      // length of each lane
  tick: number;
  time: number;
  players: [Player, Player];
  units: Unit[];
  nextId: number;
  winner: PlayerId | 'draw' | null;
}

const DT = 1 / RULES.tickRate;
// Distances are compared with a little slack and positions are snapped to a fine grid, so the
// two sides get exactly the same results despite floating point.
const EPS = 1e-6;
const snap = (x: number) => Math.round(x * 1000) / 1000;

function newPlayer(): Player {
  const r = RULES.spellFirstReady;
  return {
    gold: RULES.startGold,
    gateHp: RULES.gateHp,
    plots: Array.from({ length: RULES.plots }, () => null),
    towers: Array.from({ length: RULES.towerSlots }, () => null),
    spellCd: { ulka: r, amrit: r, hima: r, vega: r },
    spellLevel: { ulka: 1, amrit: 1, hima: 1, vega: 1 },
    gateCd: 0,
    hold: false,
  };
}

export function createGame(map: MapId = 'rajpath'): GameState {
  return { map, lanes: [...MAPS[map].lanes], tick: 0, time: 0, players: [newPlayer(), newPlayer()], units: [], nextId: 1, winner: null };
}

export function gateX(s: GameState, p: PlayerId, lane: number): number { return p === 0 ? 0 : s.lanes[lane]; }
export function dirOf(p: PlayerId): 1 | -1 { return p === 0 ? 1 : -1; }
export function suddenDeath(s: GameState): boolean { return s.time >= RULES.suddenDeathAt; }
/** How far a soldier is from a player's gate, along its lane. */
export function distToGate(s: GameState, u: Unit, p: PlayerId): number { return Math.abs(u.x - gateX(s, p, u.lane)); }

export function popOf(s: GameState, p: PlayerId): number {
  let n = 0;
  for (const u of s.units) if (u.owner === p) n++;
  return n;
}

export function incomeOf(s: GameState, p: PlayerId): number {
  let income = RULES.goldPerSec;
  for (const b of s.players[p].plots) {
    if (b && b.buildLeft <= 0) income += BUILDINGS[b.type].income * RULES.levelIncomeFactor[b.level - 1];
  }
  return income;
}

export function upgradeCost(b: Building): number | null {
  const costs = BUILDINGS[b.type].upgradeCosts;
  return b.level - 1 < costs.length ? costs[b.level - 1] : null;
}
export function towerUpgradeCost(t: Tower): number | null {
  const costs = TOWERS[t.type].upgradeCosts;
  return t.level - 1 < costs.length ? costs[t.level - 1] : null;
}
export function towerRange(t: Tower, slot: number): number { return TOWERS[t.type].range + RULES.towerSlotReach[slot]; }

export function spellUpCost(s: GameState, p: PlayerId, spell: SpellType): number | null {
  const level = s.players[p].spellLevel[spell];
  return level - 1 < RULES.spellUpCosts.length ? RULES.spellUpCosts[level - 1] : null;
}
export function spellCooldown(s: GameState, p: PlayerId, spell: SpellType): number {
  return SPELLS[spell].cooldown * RULES.spellCdFactor[s.players[p].spellLevel[spell] - 1];
}
export function sellValue(b: { spent: number }): number { return Math.floor(b.spent * RULES.sellRefund); }

/** How far a player's lead soldier has pushed, as a share of its lane (0..1000). */
export function territory(s: GameState, p: PlayerId): number {
  let best = 0;
  for (const u of s.units) if (u.owner === p) best = Math.max(best, (distToGate(s, u, p) / s.lanes[u.lane]) * 1000);
  return best;
}

const laneOk = (s: GameState, lane: unknown): lane is number => Number.isInteger(lane) && (lane as number) >= 0 && (lane as number) < s.lanes.length;

/** Why an input would be refused right now, or null if it is allowed. */
export function whyNot(s: GameState, p: PlayerId, input: Input): string | null {
  const pl = s.players[p];
  if (s.winner !== null) return 'match over';
  if (input.type === 'hold') return null;
  if (input.type === 'spell') {
    if (!SPELLS[input.spell]) return 'unknown spell';
    if (pl.spellCd[input.spell] > 0) return 'on cooldown';
    if (!laneOk(s, input.lane)) return 'bad lane';
    if (!(input.x >= 0 && input.x <= s.lanes[input.lane])) return 'bad target';
    return null;
  }
  if (input.type === 'spellUp') {
    if (!SPELLS[input.spell]) return 'unknown spell';
    const cost = spellUpCost(s, p, input.spell);
    if (cost === null) return 'max level';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (input.type === 'tower' || input.type === 'towerUp' || input.type === 'towerSell') {
    if (!Number.isInteger(input.slot) || input.slot < 0 || input.slot >= RULES.towerSlots) return 'bad slot';
    const t = pl.towers[input.slot];
    if (input.type === 'tower') {
      if (!TOWERS[input.tower]) return 'unknown tower';
      if (t) return 'slot taken';
      return pl.gold < TOWERS[input.tower].cost ? 'not enough gold' : null;
    }
    if (!t) return 'nothing there';
    if (input.type === 'towerSell') return null;
    if (t.buildLeft > 0) return 'still building';
    const cost = towerUpgradeCost(t);
    if (cost === null) return 'max level';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (!Number.isInteger(input.plot) || input.plot < 0 || input.plot >= RULES.plots) return 'bad plot';
  const b = pl.plots[input.plot];
  if (input.type === 'build') {
    const def = BUILDINGS[input.building];
    if (!def) return 'unknown building';
    if (b) return 'plot taken';
    if (input.lane !== undefined && !laneOk(s, input.lane)) return 'bad lane';
    return pl.gold < def.cost ? 'not enough gold' : null;
  }
  if (!b) return 'nothing there';
  if (input.type === 'lane') return laneOk(s, input.lane) ? null : 'bad lane';
  if (input.type === 'upgrade') {
    if (b.buildLeft > 0) return 'still building';
    const cost = upgradeCost(b);
    if (cost === null) return 'max level';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (input.type === 'sell') return null;
  return 'unknown input';
}

function applyInput(s: GameState, p: PlayerId, input: Input, events: GameEvent[]): void {
  const reason = whyNot(s, p, input);
  if (reason) { events.push({ type: 'rejected', owner: p, reason }); return; }
  const pl = s.players[p];
  switch (input.type) {
    case 'hold': pl.hold = !!input.on; return;
    case 'build': {
      const def = BUILDINGS[input.building];
      pl.gold -= def.cost;
      pl.plots[input.plot] = { type: input.building, level: 1, spent: def.cost, buildLeft: def.buildTime, spawnLeft: def.spawnEvery * 0.4, lane: input.lane ?? 0 };
      return;
    }
    case 'upgrade': {
      const b = pl.plots[input.plot]!;
      const cost = upgradeCost(b)!;
      pl.gold -= cost; b.spent += cost; b.level++;
      events.push({ type: 'upgraded', owner: p, plot: input.plot });
      return;
    }
    case 'sell': pl.gold += sellValue(pl.plots[input.plot]!); pl.plots[input.plot] = null; return;
    case 'lane': pl.plots[input.plot]!.lane = input.lane; return;
    case 'tower': {
      const def = TOWERS[input.tower];
      pl.gold -= def.cost;
      pl.towers[input.slot] = { type: input.tower, level: 1, spent: def.cost, buildLeft: 3, cooldown: 0 };
      return;
    }
    case 'towerUp': {
      const t = pl.towers[input.slot]!;
      const cost = towerUpgradeCost(t)!;
      pl.gold -= cost; t.spent += cost; t.level++;
      events.push({ type: 'towerUpgraded', owner: p, slot: input.slot });
      return;
    }
    case 'towerSell': pl.gold += sellValue(pl.towers[input.slot]!); pl.towers[input.slot] = null; return;
    case 'spellUp':
      pl.gold -= spellUpCost(s, p, input.spell)!;
      pl.spellLevel[input.spell]++;
      events.push({ type: 'spellUp', owner: p, spell: input.spell });
      return;
    case 'spell': {
      const def = SPELLS[input.spell];
      const level = pl.spellLevel[input.spell];
      const power = RULES.spellPower[level - 1];
      pl.spellCd[input.spell] = spellCooldown(s, p, input.spell);
      for (const u of s.units) {
        if (u.lane !== input.lane || Math.abs(u.x - input.x) > def.radius + EPS) continue;
        if (u.owner !== p) {
          if (def.damage > 0) damageUnit(s, u, def.damage * power, p, events, true);
          if (def.slowFor > 0) u.slowLeft = Math.max(u.slowLeft, def.slowFor * power);
        } else {
          if (def.heal > 0) u.hp = Math.min(u.maxHp, u.hp + def.heal * power);
          if (def.hasteFor > 0) u.hasteLeft = Math.max(u.hasteLeft, def.hasteFor * power);
        }
      }
      events.push({ type: 'spell', spell: input.spell, lane: input.lane, x: input.x, owner: p, level });
      return;
    }
  }
}

function damageUnit(s: GameState, target: Unit, raw: number, attacker: PlayerId, events: GameEvent[], bySpell = false): void {
  if (target.hp <= 0) return;
  const dealt = bySpell ? raw : Math.max(1, raw - UNITS[target.type].armour);
  target.hp -= dealt;
  events.push({ type: 'hurt', id: target.id, amount: dealt, bySpell });
  if (target.hp <= 0) s.players[attacker].gold += UNITS[target.type].value * RULES.bounty;
}

/** The enemy soldier this soldier wants to fight (same lane only), or null. */
function pickTarget(s: GameState, u: Unit): Unit | null {
  const def = UNITS[u.type];
  const dir = dirOf(u.owner);
  let nearest: Unit | null = null, nearestD = Infinity;
  let prey: Unit | null = null, preyD = Infinity;   // for divers: nearest ranged enemy
  for (const e of s.units) {
    if (e.owner === u.owner || e.lane !== u.lane || e.hp <= 0) continue;
    if ((e.x - u.x) * dir < -def.range - EPS) continue;   // ignore enemies well behind us
    const d = Math.abs(e.x - u.x);
    if (d < nearestD - EPS) { nearestD = d; nearest = e; }
    if (def.diver && UNITS[e.type].ranged && d < preyD - EPS) { preyD = d; prey = e; }
  }
  return def.diver && prey ? prey : nearest;
}

/** The enemy closest to a player's gate within `range`, on any lane. */
function nearestToGate(s: GameState, p: PlayerId, range: number): Unit | null {
  let best: Unit | null = null, bestD = Infinity;
  for (const e of s.units) {
    if (e.owner === p || e.hp <= 0) continue;
    const d = distToGate(s, e, p);
    if (d <= range + EPS && d < bestD - EPS) { bestD = d; best = e; }
  }
  return best;
}

/** Advance the game by one tick. Mutates the state and returns what happened. */
export function step(s: GameState, inputs: [Input[], Input[]]): GameEvent[] {
  const events: GameEvent[] = [];
  if (s.winner !== null) return events;

  // 1. Player commands, alternating who goes first so neither side has a standing edge.
  const first = (s.tick % 2) as PlayerId;
  for (const p of [first, (1 - first) as PlayerId]) {
    for (const input of inputs[p]) applyInput(s, p, input, events);
  }

  const sd = suddenDeath(s);

  // 2. Income, cooldowns, buildings.
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    pl.gold += incomeOf(s, p) * DT;
    const recharge = sd ? RULES.suddenDeathRecharge : 1;
    for (const k of Object.keys(pl.spellCd) as SpellType[]) pl.spellCd[k] = Math.max(0, pl.spellCd[k] - DT * recharge);
    let pop = popOf(s, p);
    pl.plots.forEach((b, plot) => {
      if (!b) return;
      if (b.buildLeft > 0) {
        b.buildLeft -= DT;
        if (b.buildLeft <= 1e-9) { b.buildLeft = 0; events.push({ type: 'built', owner: p, plot }); }
        return;
      }
      const def = BUILDINGS[b.type];
      if (!def.unit) return;
      b.spawnLeft = Math.max(0, b.spawnLeft - DT);
      if (b.spawnLeft <= 1e-9 && pop < RULES.popCap) {
        b.spawnLeft = def.spawnEvery * RULES.levelSpawnFactor[b.level - 1];
        const hp = Math.round(UNITS[def.unit].hp * RULES.levelStatFactor[b.level - 1]);
        const lane = b.lane < s.lanes.length ? b.lane : 0;
        const unit: Unit = { id: s.nextId++, owner: p, type: def.unit, level: b.level, lane, x: gateX(s, p, lane), hp, maxHp: hp, cooldown: 0, slowLeft: 0, hasteLeft: 0 };
        s.units.push(unit);
        pop++;
        events.push({ type: 'spawn', id: unit.id, owner: p, plot });
      }
    });
    pl.towers.forEach((t, slot) => {
      if (t && t.buildLeft > 0) { t.buildLeft -= DT; if (t.buildLeft <= 1e-9) { t.buildLeft = 0; events.push({ type: 'towerBuilt', owner: p, slot }); } }
    });
    if (sd) pl.gateHp -= RULES.gateHp * RULES.suddenDeathDrain * DT;
  }

  // 3. Soldiers act. Everyone decides from the same snapshot, and all damage and movement lands
  //    together afterwards, so two soldiers that kill each other on the same tick both get their
  //    hit. Otherwise whoever sits earlier in the list strikes first and one side is favoured.
  const moves: { u: Unit; dx: number }[] = [];
  const hits: { target: Unit; raw: number; attacker: PlayerId }[] = [];
  const gateDamage: [number, number] = [0, 0];
  for (const u of s.units) {
    const def = UNITS[u.type];
    const dir = dirOf(u.owner);
    const enemy = (1 - u.owner) as PlayerId;
    const pace = (u.slowLeft > 0 ? RULES.slowFactor : 1) * (u.hasteLeft > 0 ? RULES.hasteFactor : 1);
    const power = RULES.levelStatFactor[u.level - 1];
    u.cooldown = Math.max(0, u.cooldown - DT * pace);
    u.slowLeft = Math.max(0, u.slowLeft - DT);
    u.hasteLeft = Math.max(0, u.hasteLeft - DT);

    const target = pickTarget(s, u);
    const targetD = target ? Math.abs(target.x - u.x) : Infinity;
    const gateD = (gateX(s, enemy, u.lane) - u.x) * dir;

    if (target && targetD <= def.range + EPS) {
      if (u.cooldown <= 0) {
        u.cooldown = def.interval;
        events.push({ type: 'attack', from: u.id, to: target.id, ranged: def.ranged, owner: u.owner });
        if (def.splash > 0) {
          for (const e of s.units) {
            if (e.owner !== u.owner && e.lane === u.lane && Math.abs(e.x - target.x) <= def.splash + EPS) hits.push({ target: e, raw: def.damage * power, attacker: u.owner });
          }
        } else {
          hits.push({ target, raw: def.damage * power, attacker: u.owner });
        }
      }
    } else if (gateD <= def.range + EPS) {
      if (u.cooldown <= 0) {
        u.cooldown = def.interval;
        gateDamage[enemy] += def.damage * power * def.gateMult;
        events.push({ type: 'gateHit', from: u.id, owner: u.owner });
      }
    } else {
      // Walk, but never past the point where we would start fighting.
      let dist = def.speed * pace * DT;
      dist = Math.min(dist, Math.max(0, gateD - def.range));
      if (target) dist = Math.min(dist, Math.max(0, targetD - def.range));
      // Holding: soldiers still inside the rally point wait there instead of marching on.
      if (s.players[u.owner].hold) {
        const out = (u.x - gateX(s, u.owner, u.lane)) * dir;
        if (out <= RULES.rallyX + EPS) dist = Math.min(dist, Math.max(0, RULES.rallyX - out));
      }
      moves.push({ u, dx: dist * dir });
    }
  }
  for (const m of moves) m.u.x = snap(m.u.x + m.dx);
  for (const h of hits) damageUnit(s, h.target, h.raw, h.attacker, events);
  s.players[0].gateHp -= gateDamage[0];
  s.players[1].gateHp -= gateDamage[1];

  // 4. Fort defences: the gate's own archers, then every finished tower. All of them stop in sudden death.
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    pl.gateCd = Math.max(0, pl.gateCd - DT);
    for (const t of pl.towers) if (t) t.cooldown = Math.max(0, t.cooldown - DT);
    if (sd) continue;
    if (pl.gateCd <= 0) {
      const best = nearestToGate(s, p, RULES.gateArchers.range);
      if (best) {
        pl.gateCd = RULES.gateArchers.interval;
        damageUnit(s, best, RULES.gateArchers.damage, p, events);
        events.push({ type: 'gateShot', owner: p, to: best.id });
      }
    }
    pl.towers.forEach((t, slot) => {
      if (!t || t.buildLeft > 0 || t.cooldown > 0) return;
      const def = TOWERS[t.type];
      const best = nearestToGate(s, p, towerRange(t, slot));
      if (!best) return;
      t.cooldown = def.interval;
      const dmg = def.damage * RULES.towerLevelFactor[t.level - 1];
      events.push({ type: 'towerShot', owner: p, slot, to: best.id, tower: t.type });
      if (def.splash > 0) {
        for (const e of s.units) if (e.owner !== p && e.lane === best.lane && e.hp > 0 && Math.abs(e.x - best.x) <= def.splash + EPS) damageUnit(s, e, dmg, p, events);
      } else {
        damageUnit(s, best, dmg, p, events);
      }
    });
  }

  // 5. Clear the dead, check for a winner.
  for (const u of s.units) if (u.hp <= 0) events.push({ type: 'death', id: u.id, lane: u.lane, x: u.x, owner: u.owner, unit: u.type });
  s.units = s.units.filter(u => u.hp > 0);

  const dead0 = s.players[0].gateHp <= 0, dead1 = s.players[1].gateHp <= 0;
  if (dead0 || dead1) {
    s.players[0].gateHp = Math.max(0, s.players[0].gateHp);
    s.players[1].gateHp = Math.max(0, s.players[1].gateHp);
    if (dead0 && dead1) {
      // Both gates fell together (usually sudden death with neither gate touched).
      // The army holding more of the road takes it; a true tie stays a draw.
      const t0 = Math.round(territory(s, 0)), t1 = Math.round(territory(s, 1));
      s.winner = t0 > t1 ? 0 : t1 > t0 ? 1 : 'draw';
    } else {
      s.winner = dead0 ? 1 : 0;
    }
  }

  s.tick++;
  s.time = s.tick * DT;
  return events;
}
