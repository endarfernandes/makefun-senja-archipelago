# SENJA ARCHIPELAGO: Ring Runner

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/endarfernandes/makefun-senja-archipelago/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/endarfernandes/makefun-senja-archipelago/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)

Entry for the make.fun bounty [Make the best flight game](https://make.fun/c/best-flight-game-20261219-1200).

Golden hour over a procedural island chain. You pilot the **Kala-9**, an original
twin-boom seaplane, through glowing ring gates strung between the islands, watch
your fuel and hull, then bring her home to the lit runway strip on the home island.
A real little flight model — throttle spool, lift against airspeed, banked turns,
stall with nose-drop and shake, crosswind drift, flaps and gear drag, ground
effect — drawn with a hand-written canvas 3D projection. No library, no network,
no external assets: everything under `game/` runs offline in desktop Chrome.

## Three routes, three sorties

- **Route 1 — Dawn Calm** (speed run): still air, 6 rings, generous fuel.
- **Route 2 — Dusk Crosswind** (precision): a steady crosswind pushes you off
  every gate and crabbing the final approach earns the landing grade.
- **Route 3 — Night Storm** (fuel economy): gusting wind, rain-dark sky, 10
  rings and a lean tank — throttle discipline or a swim home.

Score: rings flown, time, fuel remaining and a landing grade (S/A/B/C) for
touchdown softness, centreline and speed. Crash and the card tells you plainly
why — stalled into the sea, gear-up arrival, terrain, and so on.

## How to fly

| Control | Action |
| --- | --- |
| Mouse (offset from centre) | Stick: steer pitch and roll |
| Arrow keys / A, D | Pitch and roll |
| W / S or Shift / Ctrl | Throttle up / down |
| F | Flaps (up / approach / landing) |
| G | Landing gear |
| B | Wheel brakes |
| , and . | Pitch trim |
| C | Chase camera / cockpit |
| P or Esc | Pause |
| H | Help |
| M | Mute |
| R | Restart sortie |
| Enter | Take off / confirm |
| 1, 2, 3 | Choose route on the title screen |
| N | Next route after landing |

Take off from the runway: throttle full, rotate at 55 kt, climb through the
rings in order (the arrow and compass point to the next gate), then land back
on the strip — gear down, flaps out, about 60 kt over the threshold.

Sound is synthesised live with WebAudio: engine hum tracking RPM, wind over the
airframe, ring chimes, stall warning, touchdown thump. M mutes.

## Run it

```sh
node serve.ts            # serves game/ at http://localhost:8080
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # hand-in: copies game/ + screenshots/, writes dossier.json
node tools/flight-test.mjs                            # headless flight-model / ring / landing tests
```

## Layout

- `game/index.html` — page shell and design tokens
- `game/src/world.js` — seeded archipelago: islands, sea, sky, runway, lighthouse
- `game/src/flight.js` — the flight model (pure, node-testable)
- `game/src/missions.js` — routes, ring courses, landing grades, scoring
- `game/src/render.js` — hand-written 3D projection, scene, Kala-9, cockpit
- `game/src/hud.js` — compass tape, instrument cluster, cards and screens
- `game/src/input.js` — keyboard and mouse stick
- `game/src/audio.js` — WebAudio synthesis
- `game/src/main.js` — game loop, screens, deterministic screenshot modes
- `main.ts` + `vendor/makefun-game.ts` — the make.fun hand-in program

MIT licensed. Original name, art and sound.
