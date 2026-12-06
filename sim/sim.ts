// The game rules. Pure and deterministic: no graphics, no network, no randomness.
// The browser runs this for vs-computer matches; the online server will run the same file.
//
// Soldiers walk along routes (see maps.ts) but fight in real map positions: melee troops hit
// what is in front of them on their own level, ranged troops and towers hit anything inside
// their radius, including from a bridge onto the road below.

import { BUILDINGS, RESEARCH, RULES, SPELLS, TOWERS, UNITS, BuildingType, ResearchId, SpellType, TowerType, UnitType, FULL_KIT, Kit } from './data';
import { MAPS, MapDef, MapId, Pt, gatePos, onBridge, posOf, slotPos } from './maps';

export type PlayerId = 0 | 1;

export type Input =
  | { type: 'build'; plot: number; building: BuildingType; route?: number }
  | { type: 'upgrade'; plot: number }
  | { type: 'sell'; plot: number }
  | { type: 'route'; plot: number; route: number }          // send this building's soldiers down another road
  | { type: 'rush'; plot: number }                          // buy one extra soldier right now
  | { type: 'research'; plot: number; id: ResearchId }      // start a research in a research building
  | { type: 'tower'; slot: number; tower: TowerType }
  | { type: 'towerUp'; slot: number }
  | { type: 'towerSell'; slot: number }
  | { type: 'spell'; spell: SpellType; x: number; y: number }
  | { type: 'spellUp'; spell: SpellType }
  // Hold: soldiers stop at a hold point instead of marching on. No route = every road, at the gate.
  | { type: 'hold'; on: boolean; route?: number; point?: number };

export interface Building {
  type: BuildingType;
  level: number;        // 1..3
  spent: number;        // total gold put into it, for the sell refund
  buildLeft: number;    // seconds until construction finishes
  spawnLeft: number;    // seconds until the next soldier
  route: number;        // which road its soldiers march down
  rushCd: number;       // seconds until "buy extra unit" is available again
  research: { id: ResearchId; left: number } | null;   // what a research building is working on
}

export interface Tower { type: TowerType; level: number; spent: number; buildLeft: number; cooldown: number }

export interface Unit {
  id: number;
  owner: PlayerId;
  type: UnitType;
  level: number;
  route: number;
  s: number;            // distance walked along the route from its own gate
  x: number;            // map position, derived from route and s every tick
  y: number;
  up: boolean;          // on a bridge, above the ground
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
  hold: number[];       // per road: which hold point soldiers stop at (see holdPoints), or -1 to march
  research: Record<ResearchId, number>;    // finished level of each research, 0..3
  kit: Kit;             // what this player has unlocked and may use
}

// Things that happened this tick. The sim does not need them; the client uses them for effects.
export type GameEvent =
  | { type: 'post'; post: number; owner: PlayerId }
  | { type: 'attack'; from: number; to: number; ranged: boolean; owner: PlayerId }
  | { type: 'gateHit'; from: number; owner: PlayerId }
  | { type: 'gateShot'; owner: PlayerId; to: number }
  | { type: 'towerShot'; owner: PlayerId; slot: number; to: number; tower: TowerType }
  | { type: 'death'; id: number; route: number; s: number; owner: PlayerId; unit: UnitType }
  | { type: 'spawn'; id: number; owner: PlayerId; plot: number; rushed: boolean }
  | { type: 'built'; owner: PlayerId; plot: number }
  | { type: 'towerBuilt'; owner: PlayerId; slot: number }
  | { type: 'spell'; spell: SpellType; x: number; y: number; owner: PlayerId; level: number }
  | { type: 'hurt'; id: number; amount: number; bySpell: boolean }
  | { type: 'upgraded'; owner: PlayerId; plot: number }
  | { type: 'towerUpgraded'; owner: PlayerId; slot: number }
  | { type: 'spellUp'; owner: PlayerId; spell: SpellType }
  | { type: 'researched'; owner: PlayerId; plot: number; id: ResearchId }
  | { type: 'rejected'; owner: PlayerId; reason: string };

export interface GameState {
  map: MapId;
  tick: number;
  time: number;
  players: [Player, Player];
  units: Unit[];
  posts: (PlayerId | null)[];   // who holds each outpost (see outposts)
  nextId: number;
  winner: PlayerId | 'draw' | null;
}

const DT = 1 / RULES.tickRate;
// Distances are compared with a little slack, so the two mirrored sides get exactly the same
// results despite floating point.
const EPS = 1e-6;
const snap = (x: number) => Math.round(x * 1000) / 1000;
// Positions snap to a 0.001 grid, so a soldier can stop a hair short of gate range. Count that as arrived.
const GATE_SLACK = 0.01;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

function newPlayer(map: MapDef, kit: Kit): Player {
  const r = RULES.spellFirstReady;
  return {
    gold: RULES.startGold,
    gateHp: RULES.gateHp,
    plots: map.plots.map(() => null),
    towers: map.towerSlots.map(() => null),
    spellCd: { ulka: r, amrit: r, hima: r, vega: r },
    spellLevel: { ulka: 1, amrit: 1, hima: 1, vega: 1 },
    gateCd: 0,
    hold: map.routes.map(() => -1),
    kit,
    research: { blade: 0, arrow: 0, armour: 0, health: 0, spellPower: 0, spellHaste: 0, sagePower: 0, turrets: 0, tax: 0, muster: 0 },
  };
}

export function createGame(map: MapId = 'rajpath', kits: [Kit, Kit] = [FULL_KIT, FULL_KIT]): GameState {
  const def = MAPS[map];
  return { map, tick: 0, time: 0, players: [newPlayer(def, kits[0]), newPlayer(def, kits[1])], units: [], posts: outposts(def).map(() => null), nextId: 1, winner: null };
}

export const mapOf = (s: GameState): MapDef => MAPS[s.map];

const postCache = new Map<string, Pt[]>();
/**
 * Outposts: one at the middle of every road (roads that cross there share one). A side takes an
 * outpost by having soldiers next to it with no enemy there, keeps it until the enemy does the
 * same, and earns gold while it holds it. Winning the middle therefore pays for the next push.
 */
export function outposts(map: MapDef): Pt[] {
  let pts = postCache.get(map.name);
  if (!pts) {
    pts = [];
    map.routes.forEach((route, r) => {
      const at = posOf(map, 0, r, route.total / 2);
      if (!pts!.some(q => Math.hypot(q.x - at.x, q.y - at.y) < 30)) pts!.push({ x: Math.round(at.x), y: Math.round(at.y) });
    });
    postCache.set(map.name, pts);
  }
  return pts;
}
/** Gate damage multiplier right now. Long matches wear the gates down so a breakthrough late on is decisive. */
export function gateWear(s: GameState): number { return 1 + Math.max(0, s.time - RULES.wearFrom) / 60 * RULES.wearPerMin; }
export function suddenDeath(s: GameState): boolean { return s.time >= RULES.suddenDeathAt; }

export function popOf(s: GameState, p: PlayerId): number {
  let n = 0;
  for (const u of s.units) if (u.owner === p) n++;
  return n;
}

/** Total effect of a research for this player at its current level (0 if not researched). */
export function bonus(pl: Player, id: ResearchId): number {
  const level = pl.research[id];
  return level > 0 ? RESEARCH[id].bonus[level - 1] : 0;
}
export function researchCost(pl: Player, id: ResearchId): number | null {
  const level = pl.research[id];
  return level < 3 ? RESEARCH[id].costs[level] : null;
}
/** Seconds between soldiers from this building, after its level and the training research. */
export function spawnInterval(pl: Player, b: Building): number {
  return BUILDINGS[b.type].spawnEvery * RULES.levelSpawnFactor[b.level - 1] * (1 - bonus(pl, 'muster'));
}
export function towerReach(pl: Player, t: Tower): number {
  return TOWERS[t.type].range + pl.research.turrets * 12;
}

export function incomeOf(s: GameState, p: PlayerId): number {
  let income = RULES.goldPerSec + bonus(s.players[p], 'tax');
  for (const owner of s.posts) if (owner === p) income += RULES.postIncome / s.posts.length;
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
/** Price of one soldier right now from this building, or null if it does not train any. */
export function rushCost(b: Building): number | null {
  return BUILDINGS[b.type].unit ? Math.round(BUILDINGS[b.type].cost * RULES.rushCostFactor * (1 + (b.level - 1) * 0.25)) : null;
}
export function spellUpCost(s: GameState, p: PlayerId, spell: SpellType): number | null {
  const level = s.players[p].spellLevel[spell];
  return level - 1 < RULES.spellUpCosts.length ? RULES.spellUpCosts[level - 1] : null;
}
export function spellCooldown(s: GameState, p: PlayerId, spell: SpellType): number {
  return SPELLS[spell].cooldown * RULES.spellCdFactor[s.players[p].spellLevel[spell] - 1] * (1 - bonus(s.players[p], 'spellHaste'));
}
export function sellValue(b: { spent: number }): number { return Math.floor(b.spent * RULES.sellRefund); }

/** How far a player's lead soldier has pushed, as a share of its route (0..1000). */
export function territory(s: GameState, p: PlayerId): number {
  let best = 0;
  for (const u of s.units) if (u.owner === p) best = Math.max(best, (u.s / mapOf(s).routes[u.route].total) * 1000);
  return best;
}
/** How close the nearest enemy of `p` is to breaking through: 0 = at its own gate, 1 = at p's gate. */
export function threatTo(s: GameState, p: PlayerId): number {
  let best = 0;
  for (const u of s.units) if (u.owner !== p) best = Math.max(best, u.s / mapOf(s).routes[u.route].total);
  return best;
}

const routeOk = (s: GameState, r: unknown): r is number => Number.isInteger(r) && (r as number) >= 0 && (r as number) < mapOf(s).routes.length;

export interface HoldPoint { s: number; kind: 'gate' | 'bridge' | 'field' }
const holdCache = new Map<string, HoldPoint[]>();
/**
 * Places on a road where an army can be told to wait: just outside the gate, and one forward post.
 * The forward post is the near end of the bridge when the road has one (soldiers there stand above
 * the other road, so archers and sages can shoot down at it), otherwise a spot short of the middle.
 */
export function holdPoints(map: MapDef, r: number): HoldPoint[] {
  const key = map.name + ':' + r;
  let pts = holdCache.get(key);
  if (!pts) {
    const route = map.routes[r];
    const br = route.bridges[0];
    pts = [{ s: RULES.rallyX, kind: 'gate' }, br ? { s: Math.round(br[0] + (br[1] - br[0]) * 0.3), kind: 'bridge' } : { s: Math.round(route.total * 0.36), kind: 'field' }];
    holdCache.set(key, pts);
  }
  return pts;
}

function capturePosts(s: GameState, events: GameEvent[]): void {
  outposts(mapOf(s)).forEach((at, i) => {
    const near = [false, false];
    for (const u of s.units) if (u.hp > 0 && dist(u, at) <= RULES.postReach + EPS) near[u.owner] = true;
    const now = near[0] === near[1] ? s.posts[i] : near[0] ? 0 : 1;
    if (now !== s.posts[i]) { s.posts[i] = now; events.push({ type: 'post', post: i, owner: now as PlayerId }); }
  });
}

/** Why an input would be refused right now, or null if it is allowed. */
export function whyNot(s: GameState, p: PlayerId, input: Input): string | null {
  const pl = s.players[p];
  if (s.winner !== null) return 'match over';
  if (input.type === 'hold') {
    if (input.route === undefined) return null;
    const m = MAPS[s.map];
    if (!m.routes[input.route]) return 'no such road';
    if (input.on && !holdPoints(m, input.route)[input.point ?? 0]) return 'no such hold point';
    return null;
  }
  if (input.type === 'spell') {
    if (!SPELLS[input.spell]) return 'unknown spell';
    if (!pl.kit.spells.includes(input.spell)) return 'not unlocked';
    if (pl.spellCd[input.spell] > 0) return 'on cooldown';
    return Number.isFinite(input.x) && Number.isFinite(input.y) ? null : 'bad target';
  }
  if (input.type === 'spellUp') {
    if (!SPELLS[input.spell]) return 'unknown spell';
    if (!pl.kit.spells.includes(input.spell)) return 'not unlocked';
    const cost = spellUpCost(s, p, input.spell);
    if (cost === null) return 'max level';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (input.type === 'tower' || input.type === 'towerUp' || input.type === 'towerSell') {
    if (!Number.isInteger(input.slot) || input.slot < 0 || input.slot >= pl.towers.length) return 'bad slot';
    const t = pl.towers[input.slot];
    if (input.type === 'tower') {
      if (!TOWERS[input.tower]) return 'unknown tower';
      if (!pl.kit.towers.includes(input.tower)) return 'not unlocked';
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
  if (!Number.isInteger(input.plot) || input.plot < 0 || input.plot >= mapOf(s).plots.length) return 'bad plot';
  const b = pl.plots[input.plot];
  if (input.type === 'build') {
    const def = BUILDINGS[input.building];
    if (!def) return 'unknown building';
    if (b) return 'plot taken';
    if (!pl.kit.buildings.includes(input.building)) return 'not unlocked';
    if (def.support && mapOf(s).plots[input.plot].front) return 'front row is for troops';
    if (input.route !== undefined && !routeOk(s, input.route)) return 'bad route';
    return pl.gold < def.cost ? 'not enough gold' : null;
  }
  if (!b) return 'nothing there';
  if (input.type === 'route') return routeOk(s, input.route) ? null : 'bad route';
  if (input.type === 'research') {
    if (!BUILDINGS[b.type].researches.includes(input.id)) return 'not offered here';
    if (b.buildLeft > 0) return 'still building';
    if (b.research) return 'busy';
    // Two buildings of one kind must not research the same thing at once.
    if (pl.plots.some(o => o && o.research && o.research.id === input.id)) return 'busy';
    const cost = researchCost(pl, input.id);
    if (cost === null) return 'max level';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (input.type === 'rush') {
    const cost = rushCost(b);
    if (cost === null) return 'trains nothing';
    if (b.buildLeft > 0) return 'still building';
    if (b.rushCd > 0) return 'not ready';
    if (popOf(s, p) >= RULES.popCap) return 'army at limit';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (input.type === 'upgrade') {
    if (b.buildLeft > 0) return 'still building';
    const cost = upgradeCost(b);
    if (cost === null) return 'max level';
    return pl.gold < cost ? 'not enough gold' : null;
  }
  if (input.type === 'sell') return null;
  return 'unknown input';
}

function spawn(s: GameState, p: PlayerId, b: Building, plot: number, rushed: boolean, events: GameEvent[]): void {
  const type = BUILDINGS[b.type].unit!;
  const hp = Math.round(UNITS[type].hp * RULES.levelStatFactor[b.level - 1] * (1 + bonus(s.players[p], 'health')));
  const route = b.route < mapOf(s).routes.length ? b.route : 0;
  const at = posOf(mapOf(s), p, route, 0);
  const unit: Unit = { id: s.nextId++, owner: p, type, level: b.level, route, s: 0, x: at.x, y: at.y, up: false, hp, maxHp: hp, cooldown: 0, slowLeft: 0, hasteLeft: 0 };
  s.units.push(unit);
  events.push({ type: 'spawn', id: unit.id, owner: p, plot, rushed });
}

function applyInput(s: GameState, p: PlayerId, input: Input, events: GameEvent[]): void {
  const reason = whyNot(s, p, input);
  if (reason) { events.push({ type: 'rejected', owner: p, reason }); return; }
  const pl = s.players[p];
  switch (input.type) {
    case 'hold': {
      const point = input.on ? input.point ?? 0 : -1;
      if (input.route === undefined) pl.hold = pl.hold.map(() => point);
      else pl.hold[input.route] = point;
      return;
    }
    case 'build': {
      const def = BUILDINGS[input.building];
      pl.gold -= def.cost;
      pl.plots[input.plot] = { type: input.building, level: 1, spent: def.cost, buildLeft: def.buildTime, spawnLeft: def.spawnEvery * 0.4, route: input.route ?? mapOf(s).plots[input.plot].route, rushCd: 0, research: null };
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
    case 'route': pl.plots[input.plot]!.route = input.route; return;
    case 'research': {
      const b = pl.plots[input.plot]!;
      pl.gold -= researchCost(pl, input.id)!;
      b.research = { id: input.id, left: RESEARCH[input.id].time };
      return;
    }
    case 'rush': {
      const b = pl.plots[input.plot]!;
      pl.gold -= rushCost(b)!;
      b.rushCd = RULES.rushCooldown;
      spawn(s, p, b, input.plot, true, events);
      return;
    }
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
      const power = RULES.spellPower[level - 1] * (1 + bonus(pl, 'spellPower'));
      pl.spellCd[input.spell] = spellCooldown(s, p, input.spell);
      for (const u of s.units) {
        if (dist(u, input) > def.radius + EPS) continue;
        if (u.owner !== p) {
          if (def.damage > 0) damageUnit(s, u, def.damage * power, p, events, true);
          if (def.slowFor > 0) u.slowLeft = Math.max(u.slowLeft, def.slowFor * power);
        } else {
          if (def.heal > 0) u.hp = Math.min(u.maxHp, u.hp + def.heal * power);
          if (def.hasteFor > 0) u.hasteLeft = Math.max(u.hasteLeft, def.hasteFor * power);
        }
      }
      events.push({ type: 'spell', spell: input.spell, x: input.x, y: input.y, owner: p, level });
      return;
    }
  }
}

function damageUnit(s: GameState, target: Unit, raw: number, attacker: PlayerId, events: GameEvent[], bySpell = false): void {
  if (target.hp <= 0) return;
  const dealt = bySpell ? raw : Math.max(1, raw - UNITS[target.type].armour - bonus(s.players[target.owner], 'armour'));
  target.hp -= dealt;
  events.push({ type: 'hurt', id: target.id, amount: dealt, bySpell });
  if (target.hp <= 0) s.players[attacker].gold += UNITS[target.type].value * RULES.bounty;
}

/**
 * The enemy this soldier attacks now, or null if it should keep walking.
 * Ranged: the nearest enemy inside its radius, on any road or level.
 * Melee: the nearest enemy within reach on its own level (it cannot hit up or down a bridge).
 * Flyers: hit anything within reach on either level; only ranged troops and other flyers can hit them back.
 * Cavalry: rides past foot troops while an enemy archer or sage is on its road ahead.
 */
function pickTarget(s: GameState, u: Unit): Unit | null {
  const def = UNITS[u.type];
  let nearest: Unit | null = null, nearestD = Infinity;
  let prey = false;
  for (const e of s.units) {
    if (e.owner === u.owner || e.hp <= 0) continue;
    // Soldiers on the ground with no bow cannot reach a flyer.
    if (UNITS[e.type].flying && !def.ranged && !def.flying) continue;
    const d = dist(u, e);
    if (def.diver && UNITS[e.type].ranged && d < 260 && e.up === u.up) {
      if (d <= def.range + EPS) return e;
      // Is that enemy standing on my road ahead? Walk the same distance along my route and compare.
      const ahead = posOf(mapOf(s), u.owner, u.route, u.s + d);
      if (dist(ahead, e) < 46) prey = true;
    }
    if (d > def.range + EPS || (!def.ranged && !def.flying && e.up !== u.up)) continue;
    if (d < nearestD - EPS) { nearestD = d; nearest = e; }
  }
  if (def.diver && prey && nearest && !UNITS[nearest.type].ranged) return null;
  return nearest;
}

function nearestEnemy(s: GameState, p: PlayerId, from: Pt, range: number): Unit | null {
  let best: Unit | null = null, bestD = Infinity;
  for (const e of s.units) {
    if (e.owner === p || e.hp <= 0) continue;
    const d = dist(from, e);
    if (d <= range + EPS && d < bestD - EPS) { bestD = d; best = e; }
  }
  return best;
}

/** Advance the game by one tick. Mutates the state and returns what happened. */
export function step(s: GameState, inputs: [Input[], Input[]]): GameEvent[] {
  const events: GameEvent[] = [];
  if (s.winner !== null) return events;
  const map = mapOf(s);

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
    if (p === 0) capturePosts(s, events);
    const recharge = sd ? RULES.suddenDeathRecharge : 1;
    for (const k of Object.keys(pl.spellCd) as SpellType[]) pl.spellCd[k] = Math.max(0, pl.spellCd[k] - DT * recharge);
    let pop = popOf(s, p);
    pl.plots.forEach((b, plot) => {
      if (!b) return;
      b.rushCd = Math.max(0, b.rushCd - DT);
      if (b.buildLeft > 0) {
        b.buildLeft -= DT;
        if (b.buildLeft <= 1e-9) { b.buildLeft = 0; events.push({ type: 'built', owner: p, plot }); }
        return;
      }
      if (b.research) {
        b.research.left -= DT;
        if (b.research.left <= 1e-9) { pl.research[b.research.id]++; events.push({ type: 'researched', owner: p, plot, id: b.research.id }); b.research = null; }
      }
      const def = BUILDINGS[b.type];
      if (!def.unit) return;
      b.spawnLeft = Math.max(0, b.spawnLeft - DT);
      if (b.spawnLeft <= 1e-9 && pop < RULES.popCap) {
        b.spawnLeft = spawnInterval(pl, b);
        spawn(s, p, b, plot, false, events);
        pop++;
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
  const moves: { u: Unit; ds: number }[] = [];
  const hits: { target: Unit; raw: number; attacker: PlayerId }[] = [];
  const gateDamage: [number, number] = [0, 0];
  for (const u of s.units) {
    const def = UNITS[u.type];
    const enemy = (1 - u.owner) as PlayerId;
    const pace = (u.slowLeft > 0 ? RULES.slowFactor : 1) * (u.hasteLeft > 0 ? RULES.hasteFactor : 1);
    const mine = s.players[u.owner];
    const power = RULES.levelStatFactor[u.level - 1] * (1 + (u.type === 'tapasvi' ? bonus(mine, 'sagePower') : def.ranged ? bonus(mine, 'arrow') : bonus(mine, 'blade')));
    u.cooldown = Math.max(0, u.cooldown - DT * pace);
    u.slowLeft = Math.max(0, u.slowLeft - DT);
    u.hasteLeft = Math.max(0, u.hasteLeft - DT);

    const target = pickTarget(s, u);
    const gateD = map.routes[u.route].total - u.s;

    if (target) {
      if (u.cooldown <= 0) {
        u.cooldown = def.interval;
        events.push({ type: 'attack', from: u.id, to: target.id, ranged: def.ranged, owner: u.owner });
        if (def.splash > 0) {
          for (const e of s.units) {
            if (e.owner !== u.owner && dist(e, target) <= def.splash + EPS) hits.push({ target: e, raw: def.damage * power, attacker: u.owner });
          }
        } else {
          hits.push({ target, raw: def.damage * power, attacker: u.owner });
        }
      }
    } else if (gateD <= def.range + GATE_SLACK) {
      if (u.cooldown <= 0) {
        u.cooldown = def.interval;
        gateDamage[enemy] += def.damage * power * def.gateMult;
        events.push({ type: 'gateHit', from: u.id, owner: u.owner });
      }
    } else {
      let ds = Math.min(def.speed * pace * DT, Math.max(0, gateD - def.range));
      // Holding: soldiers who have not yet passed the hold point wait there instead of marching on.
      const hp = holdPoints(map, u.route)[s.players[u.owner].hold[u.route]];
      if (hp && u.s <= hp.s + EPS) ds = Math.min(ds, Math.max(0, hp.s - u.s));
      moves.push({ u, ds });
    }
  }
  for (const m of moves) {
    const u = m.u;
    u.s = snap(u.s + m.ds);
    const at = posOf(map, u.owner, u.route, u.s);
    u.x = at.x; u.y = at.y; u.up = onBridge(map, u.route, u.s);
  }
  for (const h of hits) damageUnit(s, h.target, h.raw, h.attacker, events);
  const wear = gateWear(s);
  s.players[0].gateHp -= gateDamage[0] * wear;
  s.players[1].gateHp -= gateDamage[1] * wear;

  // 4. Fort defences: each gate's own archers, then every finished tower. All of them stop in sudden death.
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    pl.gateCd = Math.max(0, pl.gateCd - DT);
    for (const t of pl.towers) if (t) t.cooldown = Math.max(0, t.cooldown - DT);
    if (sd) continue;
    if (pl.gateCd <= 0) {
      let best: Unit | null = null, bestD = Infinity;
      for (let g = 0; g < map.gates.length; g++) {
        const e = nearestEnemy(s, p, gatePos(map, p, g), RULES.gateArchers.range);
        if (e && dist(e, gatePos(map, p, g)) < bestD - EPS) { bestD = dist(e, gatePos(map, p, g)); best = e; }
      }
      if (best) {
        pl.gateCd = RULES.gateArchers.interval;
        damageUnit(s, best, RULES.gateArchers.damage, p, events);
        events.push({ type: 'gateShot', owner: p, to: best.id });
      }
    }
    pl.towers.forEach((t, slot) => {
      if (!t || t.buildLeft > 0 || t.cooldown > 0) return;
      const def = TOWERS[t.type];
      const best = nearestEnemy(s, p, slotPos(map, p, slot), towerReach(pl, t));
      if (!best) return;
      t.cooldown = def.interval;
      const dmg = def.damage * RULES.towerLevelFactor[t.level - 1] * (1 + bonus(pl, 'turrets')) * (t.type === 'agni' ? 1 + bonus(pl, 'sagePower') : 1);
      events.push({ type: 'towerShot', owner: p, slot, to: best.id, tower: t.type });
      if (def.splash > 0) {
        for (const e of s.units) if (e.owner !== p && e.hp > 0 && dist(e, best) <= def.splash + EPS) damageUnit(s, e, dmg, p, events);
      } else {
        damageUnit(s, best, dmg, p, events);
      }
    });
  }

  // 5. Clear the dead, check for a winner.
  for (const u of s.units) if (u.hp <= 0) events.push({ type: 'death', id: u.id, route: u.route, s: u.s, owner: u.owner, unit: u.type });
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
