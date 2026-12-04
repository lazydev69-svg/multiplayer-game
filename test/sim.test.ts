import { describe, expect, it } from 'vitest';
import { BUILDINGS, RULES } from '../sim/data';
import { createBot } from '../sim/bot';
import { createGame, incomeOf, step, whyNot, GameState, Input } from '../sim/sim';

function run(s: GameState, seconds: number, inputs: [Input[], Input[]] = [[], []]) {
  step(s, inputs);
  for (let i = 1; i < seconds * RULES.tickRate; i++) step(s, [[], []]);
}

describe('economy', () => {
  it('pays base income', () => {
    const s = createGame();
    run(s, 10);
    expect(s.players[0].gold).toBeCloseTo(RULES.startGold + 10 * RULES.goldPerSec, 5);
  });
  it('refuses what you cannot afford and plots that are taken', () => {
    const s = createGame();
    s.players[0].gold = 50;
    expect(whyNot(s, 0, { type: 'build', plot: 0, building: 'barracks' })).toBe('not enough gold');
    s.players[0].gold = 500;
    run(s, 1, [[{ type: 'build', plot: 0, building: 'barracks' }], []]);
    expect(whyNot(s, 0, { type: 'build', plot: 0, building: 'archery' })).toBe('plot taken');
    expect(whyNot(s, 0, { type: 'build', plot: 99, building: 'archery' })).toBe('bad plot');
  });
  it('a finished mine raises income, and selling refunds half', () => {
    const s = createGame();
    run(s, BUILDINGS.mine.buildTime + 1, [[{ type: 'build', plot: 3, building: 'mine' }], []]);
    expect(incomeOf(s, 0)).toBeCloseTo(RULES.goldPerSec + BUILDINGS.mine.income, 5);
    const before = s.players[0].gold;
    step(s, [[{ type: 'sell', plot: 3 }], []]);
    expect(s.players[0].gold).toBeGreaterThan(before + BUILDINGS.mine.cost * RULES.sellRefund - 1);
    expect(s.players[0].plots[3]).toBeNull();
  });
});

describe('buildings and soldiers', () => {
  it('a barracks keeps sending soldiers down the road', () => {
    const s = createGame();
    run(s, 30, [[{ type: 'build', plot: 0, building: 'barracks' }], []]);
    const mine = s.units.filter(u => u.owner === 0);
    expect(mine.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...mine.map(u => u.x))).toBeGreaterThan(100);
  });
  it('an unopposed army breaks the gate', () => {
    const s = createGame();
    s.players[0].gold = 5000;
    step(s, [[{ type: 'build', plot: 0, building: 'gajshala' }, { type: 'build', plot: 1, building: 'gajshala' }, { type: 'build', plot: 2, building: 'barracks' }], []]);
    for (let i = 0; i < 4000 && s.winner === null; i++) step(s, [[], []]);
    expect(s.winner).toBe(0);
  });
  it('upgraded buildings train tougher soldiers', () => {
    const s = createGame();
    s.players[0].gold = 5000;
    run(s, 5, [[{ type: 'build', plot: 0, building: 'barracks' }], []]);
    run(s, 30, [[{ type: 'upgrade', plot: 0 }], []]);
    expect(s.units.some(u => u.owner === 0 && u.level === 2 && u.maxHp > 90)).toBe(true);
  });
  it('mirror play is fair: identical commands end in a draw', () => {
    const s = createGame();
    const cmd: Input[] = [{ type: 'build', plot: 0, building: 'barracks' }, { type: 'build', plot: 1, building: 'archery' }];
    step(s, [cmd, cmd]);
    while (s.winner === null && s.time < 900) step(s, [[], []]);
    expect(s.winner).toBe('draw');
  });
});

describe('spells', () => {
  it('can be upgraded, and a higher level hits harder and recharges sooner', () => {
    const hit = (level: number) => {
      const s = createGame();
      s.players[0].gold = 5000;
      s.players[0].spellCd.ulka = 0;
      for (let i = 1; i < level; i++) step(s, [[{ type: 'spellUp', spell: 'ulka' }], []]);
      s.units.push({ id: 99, owner: 1, type: 'gaja', level: 1, lane: 0, x: 500, hp: 320, maxHp: 320, cooldown: 0, slowLeft: 0, hasteLeft: 0 });
      step(s, [[{ type: 'spell', spell: 'ulka', lane: 0, x: 500 }], []]);
      return { hp: s.units.find(u => u.id === 99)!.hp, cd: s.players[0].spellCd.ulka };
    };
    const one = hit(1), three = hit(3);
    expect(three.hp).toBeLessThan(one.hp);
    expect(three.cd).toBeLessThan(one.cd);
  });
});

describe('commands', () => {
  it('hold keeps soldiers at the rally point, releasing sends them on', () => {
    const s = createGame();
    step(s, [[{ type: 'build', plot: 0, building: 'barracks' }, { type: 'hold', on: true }], []]);
    for (let i = 0; i < 400; i++) step(s, [[], []]);
    const mine = () => s.units.filter(u => u.owner === 0);
    expect(mine().length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...mine().map(u => u.x))).toBeLessThanOrEqual(RULES.rallyX + 0.001);
    step(s, [[{ type: 'hold', on: false }], []]);
    for (let i = 0; i < 100; i++) step(s, [[], []]);
    expect(Math.max(...mine().map(u => u.x))).toBeGreaterThan(RULES.rallyX + 50);
  });
  it('haste makes soldiers cover more ground', () => {
    const walk = (haste: boolean) => {
      const s = createGame();
      s.players[0].spellCd.vega = 0;
      s.units.push({ id: 1, owner: 0, type: 'sainik', level: 1, lane: 0, x: 100, hp: 90, maxHp: 90, cooldown: 0, slowLeft: 0, hasteLeft: 0 });
      s.nextId = 2;
      step(s, [haste ? [{ type: 'spell', spell: 'vega', lane: 0, x: 100 }] : [], []]);
      for (let i = 0; i < 40; i++) step(s, [[], []]);
      return s.units[0].x;
    };
    expect(walk(true)).toBeGreaterThan(walk(false) + 30);
  });
});

describe('lanes and towers', () => {
  it('soldiers on different lanes never fight each other', () => {
    const s = createGame('doraha');
    s.players[0].gold = s.players[1].gold = 5000;
    step(s, [[{ type: 'build', plot: 0, building: 'barracks', lane: 0 }], [{ type: 'build', plot: 0, building: 'barracks', lane: 1 }]]);
    for (let i = 0; i < 300; i++) step(s, [[], []]);
    expect(s.units.filter(u => u.owner === 0).every(u => u.lane === 0)).toBe(true);
    expect(s.units.filter(u => u.owner === 1).every(u => u.lane === 1)).toBe(true);
    expect(s.units.every(u => u.hp === u.maxHp || Math.min(u.x, s.lanes[u.lane] - u.x) < 200)).toBe(true);
  });
  it('a building can be switched to another lane', () => {
    const s = createGame('setu');
    s.players[0].gold = 5000;
    step(s, [[{ type: 'build', plot: 0, building: 'barracks', lane: 0 }], []]);
    for (let i = 0; i < 100; i++) step(s, [[], []]);
    step(s, [[{ type: 'lane', plot: 0, lane: 1 }], []]);
    for (let i = 0; i < 150; i++) step(s, [[], []]);
    expect(new Set(s.units.map(u => u.lane)).size).toBe(2);
    expect(whyNot(s, 0, { type: 'lane', plot: 0, lane: 5 })).toBe('bad lane');
  });
  it('a tower kills attackers that the bare gate would not', () => {
    const survivors = (withTower: boolean) => {
      const s = createGame();
      s.players[0].gold = s.players[1].gold = 5000;
      step(s, [[{ type: 'build', plot: 0, building: 'barracks' }], withTower ? [{ type: 'tower', slot: 1, tower: 'watch' }, { type: 'tower', slot: 2, tower: 'agni' }] : []]);
      for (let i = 0; i < 900; i++) step(s, [[], []]);
      return RULES.gateHp - s.players[1].gateHp;
    };
    expect(survivors(true)).toBeLessThan(survivors(false) * 0.5);
  });
});

describe('full match', () => {
  it('two bots always finish, and the same seeds replay identically', () => {
    const play = (seed: number) => {
      const s = createGame('setu');
      const a = createBot(0, 'hard', seed), b = createBot(1, 'hard', seed + 99);
      while (s.winner === null && s.time < 900) step(s, [a.think(s), b.think(s)]);
      return s;
    };
    const one = play(7), two = play(7);
    expect(one.winner).not.toBeNull();
    expect(one.time).toBe(two.time);
    expect(one.winner).toBe(two.winner);
  });
});
