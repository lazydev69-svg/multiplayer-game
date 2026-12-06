// All balance numbers live here. Tuning the game should never need a change anywhere else.

export type UnitType = 'sainik' | 'dhanvi' | 'ashva' | 'tapasvi' | 'gaja' | 'yantra' | 'garuda';
export type BuildingType = 'barracks' | 'archery' | 'stable' | 'ashram' | 'gajshala' | 'yantrashala' | 'garudshala' | 'mine' | 'lohar' | 'yagya' | 'sabha';
export type ResearchId = 'blade' | 'arrow' | 'armour' | 'health' | 'spellPower' | 'spellHaste' | 'sagePower' | 'turrets' | 'tax' | 'muster';
export type TowerType = 'watch' | 'agni';
export type SpellType = 'ulka' | 'amrit' | 'hima' | 'vega';

export interface UnitDef {
  name: string;
  tiers: [string, string, string];   // what this soldier is called from a level 1, 2 and 3 building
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
  flying: boolean;     // true = in the air: ground melee cannot reach it; archers, sages, towers and spells can
}

export const UNITS: Record<UnitType, UnitDef> = {
  sainik:  { name: 'Sainik',  tiers: ['Sainik', 'Yoddha', 'Maharathi'], role: 'Foot soldier',  value: 20, hp: 90,  armour: 0, damage: 12, interval: 1.0, range: 26,  speed: 34, splash: 0,  gateMult: 1,   ranged: false, diver: false, flying: false },
  dhanvi:  { name: 'Dhanvi',  tiers: ['Dhanvi', 'Dhanurdhar', 'Divyastri'], role: 'Archer',        value: 28, hp: 55,  armour: 0, damage: 9,  interval: 1.0, range: 150, speed: 32, splash: 0,  gateMult: 0.6, ranged: true,  diver: false, flying: false },
  ashva:   { name: 'Ashva',   tiers: ['Ashva', 'Ashvarohi', 'Ashvapati'], role: 'Cavalry',       value: 45, hp: 175, armour: 2, damage: 24, interval: 0.9, range: 28,  speed: 62, splash: 0,  gateMult: 1,   ranged: false, diver: true,  flying: false },
  tapasvi: { name: 'Tapasvi', tiers: ['Tapasvi', 'Rishi', 'Maharishi'], role: 'Sage',          value: 60, hp: 60,  armour: 0, damage: 36, interval: 2.0, range: 130, speed: 28, splash: 40, gateMult: 0.6, ranged: true,  diver: false, flying: false },
  gaja:    { name: 'Gaja',    tiers: ['Gaja', 'Gajendra', 'Airavat'], role: 'War elephant',  value: 80, hp: 400, armour: 5, damage: 26, interval: 1.2, range: 30,  speed: 26, splash: 0,  gateMult: 2,   ranged: false, diver: false, flying: false },
  // Siege engine: outranges the gate archers and wall towers, slow and fragile. Kill it with troops.
  yantra:  { name: 'Yantra',  tiers: ['Yantra', 'Shataghni', 'Mahayantra'], role: 'Siege engine', value: 70, hp: 85,  armour: 0, damage: 40, interval: 3.2, range: 215, speed: 20, splash: 0,  gateMult: 2,   ranged: true,  diver: false, flying: false },
  // Flyer: swoops over the front line. Only ranged troops, towers, spells and other flyers can hit it.
  garuda:  { name: 'Garuda',  tiers: ['Garuda', 'Garudarohi', 'Vainateya'], role: 'Flying rider', value: 55, hp: 105, armour: 0, damage: 15, interval: 1.0, range: 30,  speed: 46, splash: 0,  gateMult: 0.7, ranged: false, diver: false, flying: true  },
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
  support: boolean;         // support buildings (mine, research) only fit the back row of plots
  researches: ResearchId[]; // what can be researched here
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  barracks: { name: 'Sainya Shivir', role: 'Trains foot soldiers',  cost: 100, buildTime: 3, unit: 'sainik',  spawnEvery: 7,  income: 0, upgradeCosts: [90, 150], support: false, researches: [] },
  archery:  { name: 'Dhanush Shala', role: 'Trains archers',        cost: 120, buildTime: 3, unit: 'dhanvi',  spawnEvery: 9,  income: 0, upgradeCosts: [100, 170], support: false, researches: [] },
  stable:   { name: 'Ashva Shala',   role: 'Trains cavalry',        cost: 170, buildTime: 4, unit: 'ashva',   spawnEvery: 11, income: 0, upgradeCosts: [140, 220], support: false, researches: [] },
  ashram:   { name: 'Ashram',        role: 'Trains sages (splash)', cost: 200, buildTime: 4, unit: 'tapasvi', spawnEvery: 15, income: 0, upgradeCosts: [160, 250], support: false, researches: [] },
  gajshala: { name: 'Gaj Shala',     role: 'Trains war elephants',  cost: 240, buildTime: 5, unit: 'gaja',    spawnEvery: 12, income: 0, upgradeCosts: [190, 300], support: false, researches: [] },
  yantrashala: { name: 'Yantra Shala', role: 'Builds siege engines', cost: 230, buildTime: 5, unit: 'yantra', spawnEvery: 16, income: 0, upgradeCosts: [180, 280], support: false, researches: [] },
  garudshala:  { name: 'Garud Nid',    role: 'Trains flying riders', cost: 220, buildTime: 5, unit: 'garuda', spawnEvery: 13, income: 0, upgradeCosts: [170, 270], support: false, researches: [] },
  mine:     { name: 'Khadan',        role: 'Gold mine: more income', cost: 150, buildTime: 4, unit: null,     spawnEvery: 0,  income: 3.5, upgradeCosts: [130, 210], support: true, researches: [] },
  // Research buildings train nothing. Each sells permanent improvements for the rest of the match.
  lohar: { name: 'Lohar Shala', role: 'Blacksmith: weapons and armour', cost: 160, buildTime: 4, unit: null, spawnEvery: 0, income: 0, upgradeCosts: [], support: true, researches: ['blade', 'arrow', 'armour', 'health'] },
  yagya: { name: 'Yagya Shala', role: 'Magic: spells and sages',        cost: 160, buildTime: 4, unit: null, spawnEvery: 0, income: 0, upgradeCosts: [], support: true, researches: ['spellPower', 'spellHaste', 'sagePower'] },
  sabha: { name: 'Sabha',       role: 'Council: towers, taxes, drills', cost: 160, buildTime: 4, unit: null, spawnEvery: 0, income: 0, upgradeCosts: [], support: true, researches: ['turrets', 'tax', 'muster'] },
};

export interface TowerDef { name: string; role: string; cost: number; damage: number; interval: number; range: number; splash: number; upgradeCosts: number[] }

// Defence towers stand on the wall or out in the field. `range` is a circle around the tower:
// anything inside it gets shot, whichever road it is on.
export const TOWERS: Record<TowerType, TowerDef> = {
  watch: { name: 'Prahari Burj', role: 'Archer tower: fast, long range', cost: 110, damage: 10, interval: 0.75, range: 200, splash: 0,  upgradeCosts: [90, 150] },
  agni:  { name: 'Agni Burj',    role: 'Fire tower: splash damage',      cost: 180, damage: 22, interval: 1.7, range: 165, splash: 38, upgradeCosts: [140, 220] },
};
export const TOWER_ORDER: TowerType[] = ['watch', 'agni'];

export const BUILDING_ORDER: BuildingType[] = ['barracks', 'archery', 'stable', 'ashram', 'gajshala', 'yantrashala', 'garudshala', 'mine', 'lohar', 'yagya', 'sabha'];

export interface ResearchDef { name: string; role: string; steps: [string, string, string]; costs: [number, number, number]; time: number; bonus: [number, number, number] }

// Every research has three levels. `bonus` is the total effect at each level; what the number
// means depends on the research (a share for most, flat points for armour, gold per second for tax).
export const RESEARCH: Record<ResearchId, ResearchDef> = {
  blade:      { name: 'Khadga',    role: 'Melee soldiers hit harder',        steps: ['+12% melee', '+24% melee', '+36% melee'],        costs: [110, 180, 270], time: 6, bonus: [0.12, 0.24, 0.36] },
  arrow:      { name: 'Baan',      role: 'Archers hit harder',               steps: ['+12% archers', '+24% archers', '+36% archers'],       costs: [110, 180, 270], time: 6, bonus: [0.12, 0.24, 0.36] },
  armour:     { name: 'Kavach',    role: 'All soldiers shrug off damage',    steps: ['-1 dmg taken', '-2 dmg taken', '-3 dmg taken'],            costs: [120, 200, 300], time: 6, bonus: [1, 2, 3] },
  health:     { name: 'Bal',       role: 'New soldiers have more health',    steps: ['+12% health', '+24% health', '+36% health'],              costs: [120, 200, 300], time: 6, bonus: [0.12, 0.24, 0.36] },
  spellPower: { name: 'Mantra',    role: 'Spells are stronger',              steps: ['+15% spells', '+30% spells', '+45% spells'],        costs: [120, 200, 300], time: 6, bonus: [0.15, 0.3, 0.45] },
  spellHaste: { name: 'Dhyana',    role: 'Spells recharge sooner',           steps: ['-10% cooldown', '-20% cooldown', '-30% cooldown'],      costs: [110, 180, 270], time: 6, bonus: [0.1, 0.2, 0.3] },
  sagePower:  { name: 'Tapas',     role: 'Sages and fire towers hit harder', steps: ['+15% sage, fire', '+30% sage, fire', '+45% sage, fire'], costs: [120, 200, 300], time: 6, bonus: [0.15, 0.3, 0.45] },
  turrets:    { name: 'Durg Niti', role: 'Towers hit harder and reach further', steps: ['+15% towers', '+30% towers', '+45% towers'], costs: [120, 200, 300], time: 6, bonus: [0.15, 0.3, 0.45] },
  tax:        { name: 'Kar',       role: 'More gold every second',           steps: ['+1.5 gold/s', '+3 gold/s', '+4.5 gold/s'],       costs: [130, 210, 320], time: 6, bonus: [1.5, 3, 4.5] },
  muster:     { name: 'Abhyas',    role: 'Troop buildings train faster',     steps: ['10% faster', '20% faster', '30% faster'],        costs: [130, 210, 320], time: 6, bonus: [0.1, 0.2, 0.3] },
};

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
  gateHp: 2200,
  startGold: 280,
  goldPerSec: 4,
  bounty: 0.2,              // share of a killed unit's value paid to the killer
  popCap: 36,               // soldiers alive per side; buildings wait when it is reached
  sellRefund: 0.5,          // share of everything spent on a building
  levelSpawnFactor: [1, 0.75, 0.55],   // spawn interval multiplier by building level
  levelStatFactor: [1, 1.3, 1.65],     // hp and damage multiplier of soldiers by building level (their tier)
  levelIncomeFactor: [1, 1.8, 2.6],    // mine income multiplier by level
  gateArchers: { damage: 9, interval: 1.1, range: 130 },   // weak on purpose: real defence comes from towers
  towerLevelFactor: [1, 1.35, 1.7],   // tower damage multiplier by level
  spellUpCosts: [150, 260],          // gold to take a spell to level 2, then level 3
  spellPower: [1, 1.4, 1.8],          // damage, heal and frost duration multiplier by spell level
  spellCdFactor: [1, 0.85, 0.7],      // cooldown multiplier by spell level
  suddenDeathRecharge: 2.5,           // spells recharge this much faster once sudden death starts
  spellFirstReady: 12,      // seconds into the match before any spell can be cast
  slowFactor: 0.5,
  hasteFactor: 1.6,         // move and attack speed multiplier while hasted
  rushCostFactor: 0.55,     // "buy extra unit": share of the building's price for one soldier right now
  rushCooldown: 4,          // seconds before the same building can sell another
  rallyX: 80,               // while holding, new soldiers wait this far outside their own gate
  postIncome: 8,            // gold per second shared out between the outposts on the map; the side holding one earns its share
  postReach: 45,            // how close a soldier must stand to take an outpost
  wearFrom: 120,            // seconds; from here gates wear out: every hit on a gate does more as the match drags on
  wearPerMin: 0.5,          // extra gate damage per minute past wearFrom (0.5 = +50% each minute)
  suddenDeathAt: 360,       // seconds; from here gates crumble and their archers stop shooting
  suddenDeathDrain: 0.01,   // share of max gate HP lost per second
};

// ---- kits and unlocks
// A kit is what one player may use in a match. Progress only ever widens the kit (more kinds of
// troops, towers and spells); it never makes anything stronger, so two players with different
// progress still fight on equal numbers.
export interface Kit { buildings: BuildingType[]; towers: TowerType[]; spells: SpellType[] }
export const FULL_KIT: Kit = { buildings: [...BUILDING_ORDER], towers: [...TOWER_ORDER], spells: [...SPELL_ORDER] };
export const STARTER_KIT: Kit = { buildings: ['barracks', 'archery', 'mine'], towers: ['watch'], spells: ['ulka'] };

export type UnlockId = BuildingType | TowerType | SpellType;
export interface UnlockDef { id: UnlockId; kind: 'building' | 'tower' | 'spell'; tab: 'units' | 'castle' | 'magic'; cost: number }
/** Everything outside the starter kit, with its price in coins. Tabs follow the original game's shop. */
export const UNLOCKS: UnlockDef[] = [
  { id: 'stable',      kind: 'building', tab: 'units',  cost: 60 },
  { id: 'ashram',      kind: 'building', tab: 'units',  cost: 90 },
  { id: 'gajshala',    kind: 'building', tab: 'units',  cost: 120 },
  { id: 'yantrashala', kind: 'building', tab: 'units',  cost: 140 },
  { id: 'garudshala',  kind: 'building', tab: 'units',  cost: 140 },
  { id: 'lohar',       kind: 'building', tab: 'castle', cost: 60 },
  { id: 'agni',        kind: 'tower',    tab: 'castle', cost: 70 },
  { id: 'sabha',       kind: 'building', tab: 'castle', cost: 80 },
  { id: 'amrit',       kind: 'spell',    tab: 'magic',  cost: 40 },
  { id: 'vega',        kind: 'spell',    tab: 'magic',  cost: 60 },
  { id: 'hima',        kind: 'spell',    tab: 'magic',  cost: 60 },
  { id: 'yagya',       kind: 'building', tab: 'magic',  cost: 80 },
];
/** The kit of a player who owns these unlocks. */
export function kitFor(owned: readonly string[]): Kit {
  const kit: Kit = { buildings: [...STARTER_KIT.buildings], towers: [...STARTER_KIT.towers], spells: [...STARTER_KIT.spells] };
  for (const u of UNLOCKS) if (owned.includes(u.id)) (u.kind === 'building' ? kit.buildings : u.kind === 'tower' ? kit.towers : kit.spells as string[]).push(u.id as never);
  return kit;
}
/** Coins paid after a match against the computer. */
export const REWARDS = { win: { easy: 30, normal: 50, hard: 80 }, perStar: 10, loss: 10, draw: 15, firstClear: 50 };
