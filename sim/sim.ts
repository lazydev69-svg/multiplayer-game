// The game rules. Pure and deterministic: no graphics, no network, no randomness.
// The browser runs this for vs-computer matches; the online server will run the same file.
//
// The battlefield is one road. A soldier's position is a single number: 0 is player 0's gate,
// RULES.roadLength is player 1's gate. How that road bends on screen is the client's business.

import { BUILDINGS, RULES, SPELLS, UNITS, BuildingType, SpellType, UnitType } from './data';

export type PlayerId = 0 | 1;

export type Input =
  | { type: 'build'; plot: number; building: BuildingType }
  | { type: 'upgrade'; plot: number }
  | { type: 'sell'; plot: number }
  | { type: 'spell'; spell: SpellType; x: number }
  | { type: 'spellUp'; spell: SpellType }
  | { type: 'hold'; on: boolean };

export interface Building {
  type: BuildingType;
  level: number;        // 1..3
  spent: number;        // total gold put into it, for the sell refund
  buildLeft: number;    // seconds until construction finishes
  spawnLeft: number;    // seconds until the next soldier
}

export interface Unit {
  id: number;
  owner: PlayerId;
  type: UnitType;
  level: number;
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
  | { type: 'death'; id: number; x: number; owner: PlayerId; unit: UnitType }
  | { type: 'spawn'; id: number; owner: PlayerId; plot: number }
  | { type: 'built'; owner: PlayerId; plot: number }
  | { type: 'spell'; spell: SpellType; x: number; owner: PlayerId; level: number }
  | { type: 'hurt'; id: number; amount: number; bySpell: boolean }
  | { type: 'upgraded'; owner: PlayerId; plot: number }
  | { type: 'spellUp'; owner: PlayerId; spell: SpellType }
  | { type: 'rejected'; owner: PlayerId; reason: string };

export interface GameState {
  tick: number;
  time: number;
  players: [Player, Player];
  units: Unit[];
  nextId: number;
  winner: PlayerId | 'draw' | null;
}

const DT = 1 / RULES.tickRate;
// Distances are compared with a little slack and positions are snapped to a fine grid, so the
// left-to-right and right-to-left sides get exactly the same results despite floating point.
const EPS = 1e-6;
const snap = (x: number) => Math.round(x * 1000) / 1000;

function newPlayer(): Player {
  return {
    gold: RULES.startGold,
    gateHp: RULES.gateHp,
    plots: Array.from({ length: RULES.plots }, () => null),
    spellCd: { ulka: RULES.spellFirstReady, amrit: RULES.spellFirstReady, hima: RULES.spellFirstReady, vega: RULES.spellFirstReady },
    spellLevel: { ulka: 1, amrit: 1, hima: 1, vega: 1 },
    gateCd: 0,
    hold: false,
  };
}

export function createGame(): GameState {
  return { tick: 0, time: 0, players: [newPlayer(), newPlayer()], units: [], nextId: 1, winner: null };
}

export function gateX(p: PlayerId): number { return p === 0 ? 0 : RULES.roadLength; }
export function dirOf(p: PlayerId): 1 | -1 { return p === 0 ? 1 : -1; }
export function suddenDeath(s: GameState): boolean { return s.time >= RULES.suddenDeathAt; }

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

export function spellUpCost(s: GameState, p: PlayerId, spell: SpellType): number | null {
  const level = s.players[p].spellLevel[spell];
  return level - 1 < RULES.spellUpCosts.length ? RULES.spellUpCosts[level - 1] : null;
}

export function spellCooldown(s: GameState, p: PlayerId, spell: SpellType): number {
  return SPELLS[spell].cooldown * RULES.spellCdFactor[s.players[p].spellLevel[spell] - 1];
}

export function sellValue(b: Building): number {
  return Math.floor(b.spent * RULES.sellRefund);
}

/** How far a player's lead soldier has pushed from their own gate, 0..roadLength. */
export function territory(s: GameState, p: PlayerId): number {
  let best = 0;
  for (const u of s.units) if (u.owner === p) best = Math.max(best, Math.abs(u.x - gateX(p)));
  return best;
}

/** Why an input would be refused right now, or null if it is allowed. */
export function whyNot(s: GameState, p: PlayerId, input: Input): string | null {
  const pl = s.players[p];
  if (s.winner !== null) return 'match over';
  if (input.type === 'hold') return null;
  if (input.type === 'spell') {
    if (!SPELLS[input.spell]) return 'unknown spell';
    if (pl.spellCd[input.spell] > 0) return 'on cooldown';
    if (!(input.x >= 0 && input.x <= RULES.roadLength)) return 'bad target';
    return null;
  }
  if (input.type === 'spellUp') {
    if (!SPELLS[input.spell]) return 'unknown spell';
    const cost = spellUpCost(s, p, input.spell);
    if (cost === null) return 'max level';
    if (pl.gold < cost) return 'not enough gold';
    return null;
  }
  if (!Number.isInteger(input.plot) || input.plot < 0 || input.plot >= RULES.plots) return 'bad plot';
  const b = pl.plots[input.plot];
  if (input.type === 'build') {
    const def = BUILDINGS[input.building];
    if (!def) return 'unknown building';
    if (b) return 'plot taken';
    if (pl.gold < def.cost) return 'not enough gold';
    return null;
  }
  if (!b) return 'nothing there';
  if (input.type === 'upgrade') {
    if (b.buildLeft > 0) return 'still building';
    const cost = upgradeCost(b);
    if (cost === null) return 'max level';
    if (pl.gold < cost) return 'not enough gold';
    return null;
  }
  if (input.type === 'sell') return null;
  return 'unknown input';
}

function applyInput(s: GameState, p: PlayerId, input: Input, events: GameEvent[]): void {
  const reason = whyNot(s, p, input);
  if (reason) { events.push({ type: 'rejected', owner: p, reason }); return; }
  const pl = s.players[p];
  if (input.type === 'hold') { pl.hold = !!input.on; return; }
  if (input.type === 'build') {
    const def = BUILDINGS[input.building];
    pl.gold -= def.cost;
    pl.plots[input.plot] = { type: input.building, level: 1, spent: def.cost, buildLeft: def.buildTime, spawnLeft: def.spawnEvery * 0.4 };
  } else if (input.type === 'upgrade') {
    const b = pl.plots[input.plot]!;
    const cost = upgradeCost(b)!;
    pl.gold -= cost;
    b.spent += cost;
    b.level++;
    events.push({ type: 'upgraded', owner: p, plot: input.plot });
  } else if (input.type === 'spellUp') {
    pl.gold -= spellUpCost(s, p, input.spell)!;
    pl.spellLevel[input.spell]++;
    events.push({ type: 'spellUp', owner: p, spell: input.spell });
  } else if (input.type === 'sell') {
    pl.gold += sellValue(pl.plots[input.plot]!);
    pl.plots[input.plot] = null;
  } else {
    const def = SPELLS[input.spell];
    const level = pl.spellLevel[input.spell];
    const power = RULES.spellPower[level - 1];
    pl.spellCd[input.spell] = spellCooldown(s, p, input.spell);
    const enemy = (1 - p) as PlayerId;
    for (const u of s.units) {
      if (Math.abs(u.x - input.x) > def.radius + EPS) continue;
      if (u.owner === enemy) {
        if (def.damage > 0) damageUnit(s, u, def.damage * power, p, events, true);
        if (def.slowFor > 0) u.slowLeft = Math.max(u.slowLeft, def.slowFor * power);
      } else {
        if (def.heal > 0) u.hp = Math.min(u.maxHp, u.hp + def.heal * power);
        if (def.hasteFor > 0) u.hasteLeft = Math.max(u.hasteLeft, def.hasteFor * power);
      }
    }
    events.push({ type: 'spell', spell: input.spell, x: input.x, owner: p, level });
  }
}

function damageUnit(s: GameState, target: Unit, raw: number, attacker: PlayerId, events: GameEvent[], bySpell = false): void {
  if (target.hp <= 0) return;
  const dealt = bySpell ? raw : Math.max(1, raw - UNITS[target.type].armour);
  target.hp -= dealt;
  events.push({ type: 'hurt', id: target.id, amount: dealt, bySpell });
  if (target.hp <= 0) s.players[attacker].gold += UNITS[target.type].value * RULES.bounty;
}

/** The enemy unit this unit wants to fight, or null. */
function pickTarget(s: GameState, u: Unit): Unit | null {
  const def = UNITS[u.type];
  const dir = dirOf(u.owner);
  let nearest: Unit | null = null, nearestD = Infinity;
  let prey: Unit | null = null, preyD = Infinity;   // for divers: nearest ranged enemy
  for (const e of s.units) {
    if (e.owner === u.owner || e.hp <= 0) continue;
    if ((e.x - u.x) * dir < -def.range - EPS) continue;   // ignore enemies well behind us
    const d = Math.abs(e.x - u.x);
    if (d < nearestD - EPS) { nearestD = d; nearest = e; }
    if (def.diver && UNITS[e.type].ranged && d < preyD - EPS) { preyD = d; prey = e; }
  }
  return def.diver && prey ? prey : nearest;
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
        const unit: Unit = { id: s.nextId++, owner: p, type: def.unit, level: b.level, x: gateX(p), hp, maxHp: hp, cooldown: 0, slowLeft: 0, hasteLeft: 0 };
        s.units.push(unit);
        pop++;
        events.push({ type: 'spawn', id: unit.id, owner: p, plot });
      }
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
    const slow = (u.slowLeft > 0 ? RULES.slowFactor : 1) * (u.hasteLeft > 0 ? RULES.hasteFactor : 1);
    const power = RULES.levelStatFactor[u.level - 1];
    u.cooldown = Math.max(0, u.cooldown - DT * slow);
    u.slowLeft = Math.max(0, u.slowLeft - DT);
    u.hasteLeft = Math.max(0, u.hasteLeft - DT);

    const target = pickTarget(s, u);
    const targetD = target ? Math.abs(target.x - u.x) : Infinity;
    const gateD = (gateX(enemy) - u.x) * dir;

    if (target && targetD <= def.range + EPS) {
      if (u.cooldown <= 0) {
        u.cooldown = def.interval;
        events.push({ type: 'attack', from: u.id, to: target.id, ranged: def.ranged, owner: u.owner });
        if (def.splash > 0) {
          for (const e of s.units) {
            if (e.owner !== u.owner && Math.abs(e.x - target.x) <= def.splash + EPS) hits.push({ target: e, raw: def.damage * power, attacker: u.owner });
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
      let dist = def.speed * slow * DT;
      dist = Math.min(dist, Math.max(0, gateD - def.range));
      if (target) dist = Math.min(dist, Math.max(0, targetD - def.range));
      // Holding: soldiers still inside the rally point wait there instead of marching on.
      if (s.players[u.owner].hold) {
        const out = (u.x - gateX(u.owner)) * dir;
        if (out <= RULES.rallyX + EPS) dist = Math.min(dist, Math.max(0, RULES.rallyX - out));
      }
      moves.push({ u, dx: dist * dir });
    }
  }
  for (const m of moves) m.u.x = snap(m.u.x + m.dx);
  for (const h of hits) damageUnit(s, h.target, h.raw, h.attacker, events);
  s.players[0].gateHp -= gateDamage[0];
  s.players[1].gateHp -= gateDamage[1];

  // 4. Archers on each gate shoot the closest attacker.
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    const ga = RULES.gateArchers;
    pl.gateCd = Math.max(0, pl.gateCd - DT);
    if (pl.gateCd > 0 || sd) continue;
    let best: Unit | null = null, bestD = Infinity;
    for (const e of s.units) {
      if (e.owner === p || e.hp <= 0) continue;
      const d = Math.abs(e.x - gateX(p));
      if (d <= ga.range + EPS && d < bestD - EPS) { bestD = d; best = e; }
    }
    if (best) {
      pl.gateCd = ga.interval;
      damageUnit(s, best, ga.damage, p, events);
      events.push({ type: 'gateShot', owner: p, to: best.id });
    }
  }

  // 5. Clear the dead, check for a winner.
  for (const u of s.units) if (u.hp <= 0) events.push({ type: 'death', id: u.id, x: u.x, owner: u.owner, unit: u.type });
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
