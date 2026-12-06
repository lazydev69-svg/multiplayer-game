// Bot-versus-bot balance run: `npm run balance`.
// Prints win rates, match lengths and what got built, so changes in sim/data.ts can be judged quickly.

import { BUILDINGS, BUILDING_ORDER, BuildingType } from '../sim/data';
import { MAP_ORDER, MapId } from '../sim/maps';
import { Difficulty, createBot } from '../sim/bot';
import { createGame, mapOf, step, GameState, Input, PlayerId } from '../sim/sim';

function match(a: Difficulty, b: Difficulty, seed: number, map: MapId = 'rajpath') {
  const s = createGame(map);
  const bots = [createBot(0, a, seed), createBot(1, b, seed * 31 + 5)];
  const built: Record<string, number> = {};
  while (s.winner === null && s.time < 900) {
    const ins: [Input[], Input[]] = [bots[0].think(s), bots[1].think(s)];
    for (const list of ins) for (const i of list) if (i.type === 'build') built[i.building] = (built[i.building] ?? 0) + 1;
    step(s, ins);
  }
  return { winner: s.winner, time: s.time, built };
}

function series(a: Difficulty, b: Difficulty, n: number, map: MapId = 'rajpath') {
  const wins = [0, 0];
  let draws = 0, total = 0, shortest = Infinity, longest = 0;
  const built: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const r = match(a, b, i + 1, map);
    if (r.winner === 'draw' || r.winner === null) draws++; else wins[r.winner as PlayerId]++;
    total += r.time; shortest = Math.min(shortest, r.time); longest = Math.max(longest, r.time);
    for (const k of BUILDING_ORDER) built[k] = (built[k] ?? 0) + (r.built[k] ?? 0);
  }
  const mix = BUILDING_ORDER.map(k => `${k} ${(built[k] / n / 2).toFixed(1)}`).join(', ');
  console.log(`[${map}] ${a} (bottom) vs ${b} (top), ${n} matches: bottom ${wins[0]}, top ${wins[1]}, draws ${draws}; length avg ${(total / n / 60).toFixed(1)} min (${(shortest / 60).toFixed(1)} to ${(longest / 60).toFixed(1)})`);
  console.log(`   buildings per player per match: ${mix}`);
}

/** Fill every plot with one building type against another: a crude counter table. */
function spam(a: BuildingType, b: BuildingType): string {
  const s: GameState = createGame();
  let plot = 0;
  while (s.winner === null && s.time < 900) {
    const p = plot % mapOf(s).plots.length;
    step(s, [[{ type: 'build', plot: p, building: a }], [{ type: 'build', plot: p, building: b }]]);
    plot++;
  }
  return s.winner === 0 ? 'W' : s.winner === 1 ? 'L' : '-';
}

for (const m of MAP_ORDER) series('hard', 'hard', 60, m);
series('normal', 'normal', 60);
series('hard', 'normal', 60);
series('normal', 'easy', 60);

const army = BUILDING_ORDER.filter(k => BUILDINGS[k].unit);
console.log('\nOnly one building type vs only another (row vs column, W = row wins):');
console.log(' '.repeat(10) + army.map(k => k.padEnd(9)).join(''));
for (const a of army) console.log(a.padEnd(10) + army.map(b => spam(a, b).padEnd(9)).join(''));
