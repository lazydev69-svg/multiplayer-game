// All balance numbers live here. Tuning the game should never need a change anywhere else.

export type UnitType = 'sainik' | 'dhanvi' | 'ashva' | 'tapasvi' | 'gaja';
export type BuildingType = 'barracks' | 'archery' | 'stable' | 'ashram' | 'gajshala' | 'mine';
export type SpellType = 'ulka' | 'amrit' | 'hima' | 'vega';

export interface UnitDef {
  name: string;
  role: string;
  value: number;       // gold worth, used for the kill bounty
  hp: number;
  armour: number;      // flat damage reduction per hit
  damage: number;
  interval: number;    // seconds between attacks
  range: number;       // road units
  speed: number;       // road units per second
  splash: number;      // radius around the target, 0 = single target
  gateMult: number;    // damage multiplier against the fort gate
  ranged: boolean;
  diver: boolean;      // true = runs past blockers to reach ranged units
}

export const UNITS: Record<UnitType, UnitDef> = {
  sainik:  { name: 'Sainik',  role: 'Foot soldier',  value: 20, hp: 90,  armour: 0, damage: 12, interval: 1.0, range: 26,  speed: 34, splash: 0,  gateMult: 1,   ranged: false, diver: false },
  dhanvi:  { name: 'Dhanvi',  role: 'Archer',        value: 28, hp: 55,  armour: 0, damage: 9,  interval: 1.0, range: 150, speed: 32, splash: 0,  gateMult: 0.6, ranged: true,  diver: false },
  ashva:   { name: 'Ashva',   role: 'Cavalry',       value: 45, hp: 175, armour: 2, damage: 24, interval: 0.9, range: 28,  speed: 62, splash: 0,  gateMult: 1,   ranged: false, diver: true  },
  tapasvi: { name: 'Tapasvi', role: 'Sage',          value: 60, hp: 60,  armour: 0, damage: 36, interval: 2.0, range: 130, speed: 28, splash: 40, gateMult: 0.6, ranged: true,  diver: false },
  gaja:    { name: 'Gaja',    role: 'War elephant',  value: 80, hp: 320, armour: 5, damage: 24, interval: 1.2, range: 30,  speed: 24, splash: 0,  gateMult: 2,   ranged: false, diver: false },
};

export interface BuildingDef {
  name: string;
  role: string;
  cost: number;
  buildTime: number;        // seconds before it starts working
  unit: UnitType | null;    // what it trains; null for the mine
  spawnEvery: number;       // seconds between soldiers at level 1
  income: number;           // gold per second at level 1 (mine only)
  upgradeCosts: number[];   // cost of level 2, level 3
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  barracks: { name: 'Sainya Shivir', role: 'Trains foot soldiers',  cost: 100, buildTime: 3, unit: 'sainik',  spawnEvery: 7,  income: 0, upgradeCosts: [90, 150] },
  archery:  { name: 'Dhanush Shala', role: 'Trains archers',        cost: 120, buildTime: 3, unit: 'dhanvi',  spawnEvery: 9,  income: 0, upgradeCosts: [100, 170] },
  stable:   { name: 'Ashva Shala',   role: 'Trains cavalry',        cost: 170, buildTime: 4, unit: 'ashva',   spawnEvery: 11, income: 0, upgradeCosts: [140, 220] },
  ashram:   { name: 'Ashram',        role: 'Trains sages (splash)', cost: 200, buildTime: 4, unit: 'tapasvi', spawnEvery: 15, income: 0, upgradeCosts: [160, 250] },
  gajshala: { name: 'Gaj Shala',     role: 'Trains war elephants',  cost: 240, buildTime: 5, unit: 'gaja',    spawnEvery: 12, income: 0, upgradeCosts: [190, 300] },
  mine:     { name: 'Khadan',        role: 'Gold mine: more income', cost: 150, buildTime: 4, unit: null,     spawnEvery: 0,  income: 3.5, upgradeCosts: [130, 210] },
};

export const BUILDING_ORDER: BuildingType[] = ['barracks', 'archery', 'stable', 'ashram', 'gajshala', 'mine'];

export interface SpellDef { name: string; role: string; cooldown: number; radius: number; damage: number; heal: number; slowFor: number; hasteFor: number }

export const SPELLS: Record<SpellType, SpellDef> = {
  ulka:  { name: 'Ulka',  role: 'Meteor: area damage',                 cooldown: 18, radius: 60,  damage: 130, heal: 0,   slowFor: 0, hasteFor: 0 },
  amrit: { name: 'Amrit', role: 'Heals your soldiers',                 cooldown: 22, radius: 80,  damage: 0,   heal: 110, slowFor: 0, hasteFor: 0 },
  hima:  { name: 'Hima',  role: 'Frost: slows enemies',                cooldown: 26, radius: 90,  damage: 0,   heal: 0,   slowFor: 6, hasteFor: 0 },
  vega:  { name: 'Vega',  role: 'Haste: your soldiers move and strike faster', cooldown: 24, radius: 110, damage: 0, heal: 0, slowFor: 0, hasteFor: 7 },
};

export const SPELL_ORDER: SpellType[] = ['ulka', 'amrit', 'hima', 'vega'];

export const RULES = {
  tickRate: 10,             // simulation steps per second
  roadLength: 1000,         // gate to gate
  plots: 8,                 // building plots per fort
  gateHp: 2200,
  startGold: 280,
  goldPerSec: 4,
  bounty: 0.2,              // share of a killed unit's value paid to the killer
  popCap: 36,               // soldiers alive per side; buildings wait when it is reached
  sellRefund: 0.5,          // share of everything spent on a building
  levelSpawnFactor: [1, 0.75, 0.55],   // spawn interval multiplier by building level
  levelStatFactor: [1, 1.15, 1.3],     // hp and damage multiplier of soldiers by building level
  levelIncomeFactor: [1, 1.8, 2.6],    // mine income multiplier by level
  gateArchers: { damage: 14, interval: 1.0, range: 120 },
  spellUpCosts: [150, 260],          // gold to take a spell to level 2, then level 3
  spellPower: [1, 1.4, 1.8],          // damage, heal and frost duration multiplier by spell level
  spellCdFactor: [1, 0.85, 0.7],      // cooldown multiplier by spell level
  suddenDeathRecharge: 2.5,           // spells recharge this much faster once sudden death starts
  spellFirstReady: 12,      // seconds into the match before any spell can be cast
  slowFactor: 0.5,
  hasteFactor: 1.6,         // move and attack speed multiplier while hasted
  rallyX: 80,               // while holding, new soldiers wait this far outside their own gate
  suddenDeathAt: 360,       // seconds; from here gates crumble and their archers stop shooting
  suddenDeathDrain: 0.01,   // share of max gate HP lost per second
};
