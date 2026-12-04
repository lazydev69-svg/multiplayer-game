# Durg Yuddh (working title)

A 1v1 fort siege game. Two forts, one winding road. You build on plots inside your fort, each
building keeps sending its soldiers up the road, and the first gate to break loses.

Status: **prototype, vs computer**. Online 1v1 is the next milestone.

Everything on screen is drawn in code. There are no image or sound files, and no paid services.

## Run it

```
npm install
npm run dev        # play in the browser with live reload
npm run build      # one self-contained file at dist/index.html
npm test           # rules engine tests
npm run balance    # computer-vs-computer win rates and counter table
```

## How to play

- Your fort is at the bottom. Tap an empty plot, pick a building from the ring.
- Buildings train soldiers on a timer forever. Tap a building to upgrade (up to level 3) or sell it.
- Spells are on the left: tap one, then tap the road. The green arrow beside a spell upgrades it (3 levels: stronger and faster to recharge).
- Four spells: Ulka (meteor), Amrit (heal), Hima (frost), Vega (haste for your soldiers).
- HOLD keeps new soldiers gathered outside your gate; CHARGE sends them all together.
- Drag, scroll, use the minimap or the arrow keys to move around. Space jumps between forts.
- From 6:00 both gates crumble and spells recharge 2.5x faster. If they fall together, the army holding more of the road wins.

| Building | Trains | Good against | Weak against |
| --- | --- | --- | --- |
| Sainya Shivir | Sainik, foot soldier | Cavalry, elephants | Archers, sages |
| Dhanush Shala | Dhanvi, archer | Foot soldiers, cavalry in numbers | Sages |
| Ashva Shala | Ashva, cavalry that dives onto ranged units | Sages, elephants | Foot soldiers, archers |
| Ashram | Tapasvi, sage with splash damage | Foot soldiers, archers, elephants | Cavalry |
| Gaj Shala | Gaja, war elephant, double damage to gates | Archers | Most things in equal number |
| Khadan | Nothing: a gold mine | | |

## Maps, roads and towers

- Four maps: **Rajpath** (one road), **Do Raha** (two gates, two separate roads), **Sangam** (one
  road that forks and rejoins), **Setu** (two gates, roads crossing at a bridge).
- Soldiers walk their road but fight in real map positions. Melee troops hit what is in front of
  them on their own level; archers, sages and towers hit anything inside their radius, including
  from a bridge onto the road below.
- Each plot has a default road for its soldiers. The flag in a building's menu changes it.
- **Extra unit** in a troop building's menu buys one soldier on the spot.
- Tower platforms sit on the wall and out in the field. A tower's menu shows the circle it covers.
  Two types: **Prahari Burj** (fast archers, long reach) and **Agni Burj** (fire, splash damage).
- `docs/original-reference.md` records what the original game does and where ours still differs.

## How the code is laid out

```
sim/      The rules. Pure, deterministic, no graphics, no network.
  maps.ts   Road geometry for every map. The rules need it, so it lives here.
  data.ts   Every balance number. Tune the game here and nowhere else.
  sim.ts    createGame() and step(state, inputs): one tick of the match.
  bot.ts    The computer player. It only issues the same commands a human can.
client/   The browser game.
  map.ts    Screen-side helpers for the current map (plots, gates, bridges to draw).
  art.ts    All drawing: background, forts, buildings, soldiers, icons.
  render.ts Camera, effects, build ring, minimap.
  main.ts   Menu, input, game loop.
test/     Rules tests and the balance runner.
```

The split matters for multiplayer. The server will import `sim/` unchanged, run `step()` ten
times a second, and send state to both players. The client already talks to the match through a
small `Driver` interface in `client/main.ts`; online play is a second driver that sends commands
over a socket instead of running the sim locally. A player's whole command set is four messages:
build, upgrade, sell, cast spell.

## Next

1. Progression: coins, unlocking troops, towers and spells, a campaign.
1. Online 1v1: Node server with rooms and room codes, the top player sees the map flipped.
2. Sound, more spell and death effects, building animations.
3. Campaign map, coins and an upgrade shop between matches.
