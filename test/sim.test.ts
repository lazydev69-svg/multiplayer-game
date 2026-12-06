import { describe, expect, it } from 'vitest';
import { BUILDINGS, RULES, STARTER_KIT, UNITS, kitFor } from '../sim/data';
import { MAPS, MAP_ORDER, mirror, onBridge, posOf } from '../sim/maps';
import { createBot } from '../sim/bot';
import { createGame, holdPoints, incomeOf, mapOf, outposts, rushCost, step, whyNot, GameState, Input, Unit } from '../sim/sim';

function run(s: GameState, seconds: number, inputs: [Input[], Input[]] = [[], []]) {
  step(s, inputs);
  for (let i = 1; i < seconds * RULES.tickRate; i++) step(s, [[], []]);
}
function place(s: GameState, owner: 0 | 1, type: Unit['type'], route: number, at: number, hp = 300): Unit {
  const p = posOf(MAPS[s.map], owner, route, at);
  const u: Unit = { id: s.nextId++, owner, type, level: 1, route, s: at, x: p.x, y: p.y, up: onBridge(MAPS[s.map], route, at), hp, maxHp: hp, cooldown: 0, slowLeft: 0, hasteLeft: 0 };
  s.units.push(u);
  return u;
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
    run(s, BUILDINGS.mine.buildTime + 1, [[{ type: 'build', plot: 4, building: 'mine' }], []]);
    expect(incomeOf(s, 0)).toBeCloseTo(RULES.goldPerSec + BUILDINGS.mine.income, 5);
    step(s, [[{ type: 'sell', plot: 4 }], []]);
    expect(s.players[0].plots[4]).toBeNull();
  });
  it('buy extra unit gives a soldier at once, costs gold, and has a short cooldown', () => {
    const s = createGame();
    s.players[0].gold = 1000;
    run(s, BUILDINGS.barracks.buildTime + 0.5, [[{ type: 'build', plot: 0, building: 'barracks' }], []]);
    const before = s.units.length, gold = s.players[0].gold;
    step(s, [[{ type: 'rush', plot: 0 }], []]);
    expect(s.units.length).toBe(before + 1);
    expect(s.players[0].gold).toBeLessThan(gold - rushCost(s.players[0].plots[0]!)! + 2);
    expect(whyNot(s, 0, { type: 'rush', plot: 0 })).toBe('not ready');
  });
});

describe('maps are fair', () => {
  for (const id of MAP_ORDER) {
    it(`${id}: the road set looks the same from both forts`, () => {
      const map = MAPS[id];
      // Every route, turned half a circle and walked backwards, must lie on one of the routes.
      for (const r of map.routes) {
        const end = mirror(r.pts[r.pts.length - 1]);
        expect(map.gates.some(g => Math.abs(g - end.x) < 1e-6)).toBe(true);
        const mid = mirror(r.pts[Math.floor(r.pts.length / 2)]);
        const near = Math.min(...map.routes.flatMap(o => o.pts.map(q => Math.hypot(q.x - mid.x, q.y - mid.y))));
        expect(near).toBeLessThan(6);
      }
      expect(map.plots.every(p => p.route < map.routes.length)).toBe(true);
      expect(map.plots.some(p => p.front) && map.plots.some(p => !p.front)).toBe(true);
    });
    it(`${id}: identical commands end in a draw`, () => {
      const s = createGame(id);
      const cmd: Input[] = [{ type: 'build', plot: 0, building: 'barracks' }, { type: 'build', plot: 3, building: 'archery' }];
      step(s, [cmd, cmd]);
      while (s.winner === null && s.time < 900) step(s, [[], []]);
      expect(s.winner).toBe('draw');
    });
  }
});

describe('fighting in map space', () => {
  it('a barracks keeps sending soldiers and an unopposed army breaks the gate', () => {
    const s = createGame();
    s.players[0].gold = 5000;
    step(s, [[{ type: 'build', plot: 0, building: 'gajshala' }, { type: 'build', plot: 1, building: 'gajshala' }, { type: 'build', plot: 2, building: 'barracks' }], []]);
    for (let i = 0; i < 3000 && s.winner === null; i++) step(s, [[], []]);
    expect(s.winner).toBe(0);
    expect(s.time).toBeLessThan(RULES.suddenDeathAt);   // broken by the army, not by the sudden-death timer
  });
  it('on separate roads melee soldiers pass each other, but archers shoot across if in range', () => {
    const far = createGame('doraha');
    place(far, 0, 'sainik', 0, 500); place(far, 1, 'sainik', 0, 500);   // left road vs right road: far apart
    run(far, 5);
    expect(far.units.every(u => u.hp === u.maxHp)).toBe(true);

    const near = createGame('sangam');
    // Both on the shared stem by my gate: same ground, so they fight.
    place(near, 0, 'sainik', 0, 40); place(near, 1, 'sainik', 1, MAPS.sangam.routes[1].total - 60);
    run(near, 3);
    expect(near.units.some(u => u.hp < u.maxHp)).toBe(true);
  });
  it('soldiers on a bridge and under it cannot melee each other, but an archer on the bridge hits below', () => {
    const map = MAPS.setu;
    const mid0 = map.routes[0].total / 2, mid1 = map.routes[1].total / 2;
    const melee = createGame('setu');
    const top = place(melee, 0, 'sainik', 0, mid0), under = place(melee, 1, 'sainik', 1, mid1);
    expect(top.up).toBe(true); expect(under.up).toBe(false);
    expect(Math.hypot(top.x - under.x, top.y - under.y)).toBeLessThan(5);
    step(melee, [[], []]);
    expect(melee.units.every(u => u.hp === u.maxHp)).toBe(true);

    const shoot = createGame('setu');
    place(shoot, 0, 'dhanvi', 0, mid0); const victim = place(shoot, 1, 'gaja', 1, mid1);
    run(shoot, 3);
    expect(victim.hp).toBeLessThan(victim.maxHp);
  });
  it('a tower only hits what is inside its circle', () => {
    const s = createGame();
    s.players[1].gold = 5000;
    run(s, 4, [[], [{ type: 'tower', slot: 0, tower: 'watch' }]]);
    const total = MAPS.rajpath.routes[0].total;
    const close = place(s, 0, 'gaja', 0, total - 120), away = place(s, 0, 'gaja', 0, total / 2);
    run(s, 3);
    expect(close.hp).toBeLessThan(close.maxHp);
    expect(away.hp).toBe(away.maxHp);
  });
  it('a forward hold stops one road only, and on a bridge the army waits above the other road', () => {
    const s = createGame('setu');
    const m = mapOf(s);
    const post = holdPoints(m, 0)[1];
    expect(post.kind).toBe('bridge');
    step(s, [[{ type: 'hold', on: true, route: 0, point: 1 }], []]);
    const a = place(s, 0, 'dhanvi', 0, 100), b = place(s, 0, 'sainik', 1, 100);
    for (let i = 0; i < 900; i++) step(s, [[], []]);
    expect(a.s).toBeCloseTo(post.s, 3);
    expect(a.up).toBe(true);
    expect(b.s).toBeGreaterThan(post.s + 50);   // the other road marches on
    // An archer held on the bridge shoots an enemy passing underneath.
    const g = createGame('setu');
    step(g, [[{ type: 'hold', on: true, route: 0, point: 1 }], []]);
    const archer = place(g, 0, 'dhanvi', 0, post.s);
    step(g, [[], []]);
    const under = place(g, 1, 'gaja', 1, mapOf(g).routes[1].total / 2 - 20, 2000);
    expect(under.up).toBe(false);
    expect(Math.hypot(under.x - archer.x, under.y - archer.y)).toBeLessThan(UNITS.dhanvi.range);
    for (let i = 0; i < 30; i++) step(g, [[], []]);
    expect(under.hp).toBeLessThan(2000);
    // Releasing lets them go.
    step(s, [[{ type: 'hold', on: false }], []]);
    for (let i = 0; i < 50; i++) step(s, [[], []]);
    expect(a.s).toBeGreaterThan(post.s);
  });
  it('an outpost goes to the side standing on it alone, stays taken, and pays gold', () => {
    const s = createGame();
    const at = outposts(mapOf(s))[0];
    expect(s.posts).toEqual([null]);
    const mid = mapOf(s).routes[0].total / 2;
    const mine = place(s, 0, 'sainik', 0, mid);
    expect(Math.hypot(mine.x - at.x, mine.y - at.y)).toBeLessThan(RULES.postReach);
    const before = incomeOf(s, 0);
    step(s, [[], []]);
    expect(s.posts[0]).toBe(0);
    expect(incomeOf(s, 0)).toBeCloseTo(before + RULES.postIncome, 5);
    expect(incomeOf(s, 1)).toBeCloseTo(before, 5);
    // Contested: nothing changes. Left empty: still mine. Enemy alone: flips.
    const foe = place(s, 1, 'sainik', 0, mid, 5000);
    step(s, [[], []]);
    expect(s.posts[0]).toBe(0);
    mine.hp = 0;
    for (let i = 0; i < 5; i++) step(s, [[], []]);
    expect(s.posts[0]).toBe(foe.hp > 0 ? 1 : 0);
  });
  it('a kit limits what a player can build and cast, and the bot plays inside its kit', () => {
    const s = createGame('rajpath', [STARTER_KIT, STARTER_KIT]);
    expect(whyNot(s, 0, { type: 'build', plot: 0, building: 'stable' })).toBe('not unlocked');
    expect(whyNot(s, 0, { type: 'build', plot: 0, building: 'barracks' })).toBeNull();
    expect(whyNot(s, 0, { type: 'tower', slot: 0, tower: 'agni' })).toBe('not unlocked');
    expect(whyNot(s, 0, { type: 'spell', spell: 'hima', x: 1, y: 1 })).toBe('not unlocked');
    expect(kitFor(['stable', 'hima']).buildings).toContain('stable');
    expect(kitFor(['stable', 'hima']).spells).toEqual(['ulka', 'hima']);
    const bots = [createBot(0, 'hard', 3), createBot(1, 'hard', 4)];
    const seen = new Set<string>();
    while (s.winner === null && s.time < 900) {
      const ins: [Input[], Input[]] = [bots[0].think(s), bots[1].think(s)];
      step(s, ins);
      for (const p of s.players) for (const b of p.plots) if (b) seen.add(b.type);
    }
    expect([...seen].every(b => STARTER_KIT.buildings.includes(b as never))).toBe(true);
    expect(seen.size).toBeGreaterThan(1);
    expect(s.winner).not.toBeNull();
  });
  it('flyers are out of reach of ground melee but not of archers', () => {
    const s = createGame();
    const bird = place(s, 0, 'garuda', 0, 400), foot = place(s, 1, 'sainik', 0, mapOf(s).routes[0].total - 420);
    expect(Math.hypot(bird.x - foot.x, bird.y - foot.y)).toBeLessThan(UNITS.sainik.range);
    for (let i = 0; i < 30; i++) step(s, [[], []]);
    expect(bird.hp).toBe(bird.maxHp);
    expect(foot.hp).toBeLessThan(foot.maxHp);
    const g = createGame();
    const b2 = place(g, 0, 'garuda', 0, 400);
    place(g, 1, 'dhanvi', 0, mapOf(g).routes[0].total - 500);
    for (let i = 0; i < 30; i++) step(g, [[], []]);
    expect(b2.hp).toBeLessThan(b2.maxHp);
  });
  it('a siege engine batters the gate from outside the gate archers reach', () => {
    const s = createGame();
    const y = place(s, 0, 'yantra', 0, mapOf(s).routes[0].total - 400, 85);
    for (let i = 0; i < 400; i++) step(s, [[], []]);
    expect(s.players[1].gateHp).toBeLessThan(RULES.gateHp);
    expect(y.hp).toBe(85);
  });
  it('hold keeps soldiers at the rally point; haste covers more ground', () => {
    const s = createGame();
    step(s, [[{ type: 'build', plot: 0, building: 'barracks' }, { type: 'hold', on: true }], []]);
    for (let i = 0; i < 400; i++) step(s, [[], []]);
    expect(Math.max(...s.units.map(u => u.s))).toBeLessThanOrEqual(RULES.rallyX + 0.001);

    const walk = (haste: boolean) => {
      const g = createGame();
      g.players[0].spellCd.vega = 0;
      const u = place(g, 0, 'sainik', 0, 100);
      step(g, [haste ? [{ type: 'spell', spell: 'vega', x: u.x, y: u.y }] : [], []]);
      for (let i = 0; i < 40; i++) step(g, [[], []]);
      return g.units[0].s;
    };
    expect(walk(true)).toBeGreaterThan(walk(false) + 30);
  });
});

describe('research and tiers', () => {
  it('support buildings only fit the back row', () => {
    const s = createGame();
    s.players[0].gold = 2000;
    expect(whyNot(s, 0, { type: 'build', plot: 0, building: 'lohar' })).toBe('front row is for troops');
    expect(whyNot(s, 0, { type: 'build', plot: 5, building: 'lohar' })).toBeNull();
    expect(whyNot(s, 0, { type: 'build', plot: 5, building: 'barracks' })).toBeNull();
  });
  it('a research takes time, then improves soldiers for the rest of the match', () => {
    const s = createGame();
    s.players[0].gold = 3000;
    run(s, 5, [[{ type: 'build', plot: 4, building: 'lohar' }], []]);
    expect(whyNot(s, 0, { type: 'research', plot: 4, id: 'tax' })).toBe('not offered here');
    step(s, [[{ type: 'research', plot: 4, id: 'health' }], []]);
    expect(s.players[0].research.health).toBe(0);
    expect(whyNot(s, 0, { type: 'research', plot: 4, id: 'blade' })).toBe('busy');
    run(s, 7);
    expect(s.players[0].research.health).toBe(1);
    run(s, 10, [[{ type: 'build', plot: 0, building: 'barracks' }], []]);
    expect(s.units.find(u => u.owner === 0)!.maxHp).toBeGreaterThan(90);
  });
  it('a level 3 building trains a much tougher soldier than a level 1', () => {
    const s = createGame();
    s.players[0].gold = 3000;
    run(s, 4, [[{ type: 'build', plot: 0, building: 'barracks' }], []]);
    run(s, 1, [[{ type: 'upgrade', plot: 0 }], []]);
    run(s, 12, [[{ type: 'upgrade', plot: 0 }], []]);
    const best = Math.max(...s.units.filter(u => u.owner === 0).map(u => u.maxHp));
    expect(best).toBeGreaterThan(90 * 1.6);
  });
});

describe('full match', () => {
  it('two bots finish on every map, and the same seeds replay identically', () => {
    for (const id of MAP_ORDER) {
      const play = (seed: number) => {
        const s = createGame(id);
        const a = createBot(0, 'hard', seed), b = createBot(1, 'hard', seed + 99);
        while (s.winner === null && s.time < 900) step(s, [a.think(s), b.think(s)]);
        return s;
      };
      const one = play(7), two = play(7);
      expect(one.winner).not.toBeNull();
      expect(one.time).toBe(two.time);
      expect(one.winner).toBe(two.winner);
    }
  });
});
