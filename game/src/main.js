// main.js — SENJA ARCHIPELAGO game loop and screens: title with route cards,
// flying, pause, help, landing result and crash. Wires the flight model, world,
// renderer, HUD, input and synth audio together, and provides deterministic
// ?shot=cover|cockpit|title|result&seed=N modes so screenshots are real renders
// of this exact code at a fixed moment.

import { makeWorld, terrainHeight, surfaceAt, SKIES, RUNWAY } from './world.js';
import { makeAircraft, stepFlight } from './flight.js';
import { ROUTES, buildCourse, ringCrossing, landingGrade, scoreSortie } from './missions.js';
import { makeRenderer } from './render.js';
import { makeHud } from './hud.js';
import { makeInput } from './input.js';
import { makeAudio } from './audio.js';

const canvas = document.getElementById('game');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 7;
const shotMode = params.get('shot');

const world = makeWorld(seed);
const renderer = makeRenderer(canvas, world);
const hud = makeHud(renderer.ctx, renderer.W, renderer.H);
const input = makeInput(canvas);
const audio = makeAudio();

const game = {
  screen: 'title', // title | flying | paused | help | result | crash
  helpFrom: 'title',
  selectedRoute: 1,
  route: ROUTES[1],
  rings: buildCourse(ROUTES[1]),
  nextRing: 0,
  plane: null,
  cameraMode: 'chase',
  time: 0,
  sortieTime: 0,
  message: '',
  messageUntil: 0,
  grade: null,
  score: null,
  cause: '',
  titleAngle: 2.4,
  landed: false,
  centrelineOffset: 0,
};

function fitCanvas() {
  const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
  canvas.style.width = Math.floor(1280 * scale) + 'px';
  canvas.style.height = Math.floor(720 * scale) + 'px';
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

function say(message, seconds = 3.2) {
  game.message = message;
  game.messageUntil = game.time + seconds;
}

function startSortie(routeIndex) {
  game.selectedRoute = routeIndex;
  game.route = ROUTES[routeIndex];
  game.rings = buildCourse(game.route);
  game.nextRing = 0;
  game.plane = makeAircraft({
    x: 0, z: RUNWAY.zMin + 70, y: RUNWAY.elevation + 2.1,
    heading: 0, speed: 0, fuel: game.route.fuel, onGround: true,
  });
  game.sortieTime = 0;
  game.landed = false;
  game.grade = null;
  game.score = null;
  game.screen = 'flying';
  renderer.placeCamera(game.plane, game.cameraMode, 0, true);
  say('Full throttle (W), rotate at 55 kt. Ring 1 is north, over the water.', 5);
  audio.unlock();
}

function titleScenePlane() {
  // Slow orbit over the home island behind the title cards: live dusk scene.
  const a = game.titleAngle;
  const radius = 1750;
  return {
    x: Math.sin(a) * radius, z: Math.cos(a) * radius, y: 255,
    heading: a + Math.PI + 0.18, pitch: 0.01, roll: -0.22,
    speed: 48, throttle: 0.7, rpm: 0.75, fuel: 80, hull: 100,
    gearDown: false, flaps: 0, trim: 0, onGround: false, stalled: false,
    verticalSpeed: 0,
  };
}

function targetInfo() {
  const plane = game.plane;
  if (game.nextRing < game.rings.length) {
    const ring = game.rings[game.nextRing];
    const bearing = (Math.atan2(ring.x - plane.x, ring.z - plane.z) * 180) / Math.PI;
    const dist = Math.round(Math.hypot(ring.x - plane.x, ring.z - plane.z));
    return { bearing: (bearing + 360) % 360, label: `RING ${game.nextRing + 1} · ${dist} M`, ring };
  }
  const bearing = (Math.atan2(RUNWAY.x - plane.x, RUNWAY.zMin - plane.z) * 180) / Math.PI;
  const dist = Math.round(Math.hypot(RUNWAY.x - plane.x, RUNWAY.zMin - plane.z));
  return { bearing: (bearing + 360) % 360, label: `LAND · SENJA STRIP 36 · ${dist} M`, ring: null };
}

function finishSortie() {
  const plane = game.plane;
  game.grade = landingGrade(plane.touchdown, game.centrelineOffset);
  game.score = scoreSortie({
    ringsFlown: game.nextRing, ringsTotal: game.rings.length,
    timeSec: game.sortieTime, parTime: game.route.parTime,
    fuelLeft: plane.fuel, hull: plane.hull, grade: game.grade,
  });
  game.screen = 'result';
  audio.quiet();
  audio.success();
}

function crashSortie(cause) {
  game.cause = cause;
  game.screen = 'crash';
  audio.quiet();
  audio.crash();
}

function updateFlying(dt) {
  const plane = game.plane;
  const controls = input.flightControls();
  game.sortieTime += dt;

  // Gusting wind: steady vector plus a slow breathing gust across it.
  const gust = Math.sin(game.time * 0.7) * 0.6 + Math.sin(game.time * 1.9 + 1.3) * 0.4;
  const windX = game.route.wind.x + gust * game.route.wind.gust * 0.7;
  const windZ = game.route.wind.z + gust * game.route.wind.gust * 0.45;

  const prev = { x: plane.x, z: plane.z, y: plane.y };
  const groundHeight = Math.max(0, terrainHeight(world, plane.x, plane.z));
  const events = stepFlight(plane, controls, {
    windX, windZ, groundHeight,
    surface: surfaceAt(world, plane.x, plane.z),
    fuelBurn: game.route.fuelBurn,
  }, dt);

  for (const event of events) {
    if (event === 'liftoff') say('Airborne. Climb to Ring 1 — follow the amber diamond.', 3.6);
    if (event === 'stall-start') say('Stall! Nose down, power on, let speed build.', 2.6);
    if (event === 'fuel-empty') say('Tanks dry — glide her home, best glide about 70 kt.', 4);
    if (event === 'hard-contact') { audio.thump(true); say('Hard contact — hull damaged. Roll out and stop.', 3.4); }
    if (event === 'touchdown') {
      audio.thump(plane.touchdown.damage > 0);
      game.landed = true;
      game.centrelineOffset = plane.x - RUNWAY.x;
      say(plane.touchdown.surface === 'sea'
        ? 'Down on the water. Throttle up to take off again, or stop to end the sortie.'
        : 'Touchdown. Brake (B) and roll to a stop.', 4);
    }
    if (event === 'crash') crashSortie(plane.crashCause);
  }

  // Ring gates, in order. Crossing the plane outside the rim is a miss you can
  // circle back for; the gate stays lit until flown through.
  if (game.nextRing < game.rings.length && !plane.onGround) {
    const ring = game.rings[game.nextRing];
    const crossing = ringCrossing(prev, plane, ring);
    if (crossing.crossed && crossing.through) {
      ring.passed = true;
      game.nextRing++;
      audio.ringChime(game.nextRing);
      say(game.nextRing >= game.rings.length
        ? 'Course complete! Land on Senja Strip 36 — gear down, flaps out.'
        : `Ring ${game.nextRing} clear. Next gate lit.`, 3);
    } else if (crossing.crossed && crossing.radial < ring.radius * 2.1) {
      say('Outside the rim — circle back and thread it clean.', 2.6);
    }
  }

  // Sortie ends when she has landed and rolled to a stop.
  if (game.landed && plane.onGround && plane.speed < 1.2 && plane.airborneTime > 4) {
    finishSortie();
  }
  if (plane.hull <= 0 && game.screen === 'flying') {
    crashSortie('The hull gave up. Nurse a damaged aircraft home gently — or restart and fly cleaner.');
  }
  audio.update(plane.rpm, plane.speed, plane.stalled);
}

function handlePressed(pressed) {
  const click = pressed.has('PointerClick')
    ? hud.buttons.find((b) => input.mouse.clickX >= b.x && input.mouse.clickX <= b.x + b.w
      && input.mouse.clickY >= b.y && input.mouse.clickY <= b.y + b.h)
    : null;
  const action = click ? click.id : null;
  if (action || pressed.size) audio.unlock();

  if (pressed.has('KeyM')) {
    const muted = audio.toggleMute();
    say(muted ? 'Sound off.' : 'Sound on.', 1.6);
  }
  if (pressed.has('KeyC') && (game.screen === 'flying' || game.screen === 'paused')) {
    game.cameraMode = game.cameraMode === 'chase' ? 'cockpit' : 'chase';
    renderer.placeCamera(game.plane, game.cameraMode, 0, true);
    say(game.cameraMode === 'cockpit' ? 'Cockpit view. Instruments lit, yoke live.' : 'Chase view.', 2);
  }
  if (pressed.has('KeyF') && game.screen === 'flying') {
    game.plane.flaps = (game.plane.flaps + 1) % 3;
    say('Flaps ' + ['up.', 'approach — more lift, more drag.', 'landing — slow and steep.'][game.plane.flaps], 2);
  }
  if (pressed.has('KeyG') && game.screen === 'flying' && !game.plane.onGround) {
    game.plane.gearDown = !game.plane.gearDown;
    say(game.plane.gearDown ? 'Gear down — green lamp.' : 'Gear up — cleaner, faster.', 2);
  }
  if (pressed.has('Comma') && game.screen === 'flying') game.plane.trim = Math.min(0.35, game.plane.trim + 0.06);
  if (pressed.has('Period') && game.screen === 'flying') game.plane.trim = Math.max(-0.35, game.plane.trim - 0.06);

  if (game.screen === 'title') {
    for (let i = 0; i < 3; i++) {
      if (pressed.has('Digit' + (i + 1)) || action === 'route' + i) {
        if (game.selectedRoute === i && action === 'route' + i) startSortie(i);
        else { game.selectedRoute = i; game.route = ROUTES[i]; game.rings = buildCourse(game.route); audio.click(); }
      }
    }
    if (pressed.has('Enter')) startSortie(game.selectedRoute);
    if (pressed.has('KeyH') || action === 'help') { game.helpFrom = 'title'; game.screen = 'help'; }
    if (action === 'start') startSortie(game.selectedRoute);
  } else if (game.screen === 'help') {
    if (pressed.has('KeyH') || pressed.has('Escape') || pressed.has('Enter') || action === 'close-help') {
      game.screen = game.helpFrom;
    }
  } else if (game.screen === 'flying') {
    if (pressed.has('KeyP') || pressed.has('Escape')) { game.screen = 'paused'; audio.quiet(); }
    if (pressed.has('KeyH')) { game.helpFrom = 'paused'; game.screen = 'help'; }
    if (pressed.has('KeyR')) startSortie(game.selectedRoute);
  } else if (game.screen === 'paused') {
    if (pressed.has('KeyP') || pressed.has('Escape') || pressed.has('Enter') || action === 'resume') game.screen = 'flying';
    if (pressed.has('KeyR') || action === 'restart') startSortie(game.selectedRoute);
    if (pressed.has('KeyH')) { game.helpFrom = 'paused'; game.screen = 'help'; }
    if (action === 'quit-title') game.screen = 'title';
  } else if (game.screen === 'result') {
    if (pressed.has('KeyN') || action === 'next-route') startSortie((game.selectedRoute + 1) % 3);
    if (pressed.has('KeyR') || pressed.has('Enter') || action === 'fly-again') startSortie(game.selectedRoute);
  } else if (game.screen === 'crash') {
    if (pressed.has('KeyR') || pressed.has('Enter') || action === 'retry') startSortie(game.selectedRoute);
    if (action === 'quit-title') game.screen = 'title';
  }
}

function drawScene(plane, sky, showAircraft) {
  const sun = renderer.drawSky(sky, game.time);
  renderer.drawClouds(sky, game.time);
  renderer.drawSea(sky, sun.az, game.time);
  renderer.drawIslands(sky);
  renderer.drawRunway(sky, game.time);
  renderer.drawLandmarks(sky, game.time);
  renderer.drawRings(game.rings, game.nextRing, game.time);
  renderer.drawBirds(game.time);
  if (game.route.id === 'night') renderer.drawRain(game.time, 0.8);
  if (showAircraft) {
    if (game.cameraMode === 'cockpit') renderer.drawCockpit(plane, game.time);
    else renderer.drawAircraft(plane, game.time);
  }
}

function hudState() {
  const target = targetInfo();
  return {
    plane: game.plane, route: game.route,
    ringsFlown: game.nextRing, ringsTotal: game.rings.length,
    time: game.sortieTime, targetBearingDeg: target.bearing,
    targetLabel: target.label, cameraMode: game.cameraMode,
    message: game.time < game.messageUntil ? game.message : '',
    muted: audio.muted,
  };
}

function frame(nowMs) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  let dt = Math.min(0.05, now - (frame.last ?? now));
  frame.last = now;
  if (shotMode) dt = 0; // deterministic screenshot moment
  game.time += dt;

  handlePressed(input.takePressed());

  if (game.screen === 'title' || (game.screen === 'help' && game.helpFrom === 'title')) {
    game.titleAngle += dt * 0.028;
    const plane = titleScenePlane();
    game.plane = plane;
    game.route = ROUTES[game.selectedRoute];
    renderer.placeCamera(plane, 'chase', dt, !!shotMode);
    drawScene(plane, SKIES[game.route.sky], false);
    if (game.screen === 'title') {
      hud.drawTitle({ routes: ROUTES, selectedRoute: game.selectedRoute });
    } else hud.drawHelp();
    return;
  }

  if (!game.plane) startSortie(game.selectedRoute);
  if (game.screen === 'flying') {
    // Sub-step the model so fast frames and slow frames fly the same aircraft.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    for (let i = 0; i < steps && game.screen === 'flying'; i++) updateFlying(dt / steps);
  }
  renderer.placeCamera(game.plane, game.cameraMode, Math.max(dt, 0.001), !!shotMode);
  drawScene(game.plane, SKIES[game.route.sky], true);

  if (game.screen === 'flying' || game.screen === 'paused') hud.drawFlightHud(hudState());
  if (game.screen === 'paused') hud.drawPause({ route: game.route });
  if (game.screen === 'help') hud.drawHelp();
  if (game.screen === 'result') {
    hud.drawResult({ route: game.route, grade: game.grade, score: game.score });
  }
  if (game.screen === 'crash') {
    hud.drawCrash({
      cause: game.cause, plane: game.plane,
      ringsFlown: game.nextRing, ringsTotal: game.rings.length, time: game.sortieTime,
    });
  }
}

// Deterministic screenshot setups: real game state, frozen at a chosen moment.
function setupShot(mode) {
  game.time = 12.5;
  if (mode === 'title') {
    game.screen = 'title';
    game.selectedRoute = 1;
    game.route = ROUTES[1];
    game.rings = buildCourse(game.route);
    game.nextRing = 2;
    game.titleAngle = 2.36;
    return;
  }
  game.selectedRoute = 1;
  game.route = ROUTES[1];
  game.rings = buildCourse(game.route);
  game.screen = 'flying';
  if (mode === 'cover') {
    game.cameraMode = 'chase';
    game.nextRing = 3;
    game.rings.forEach((ring, i) => { ring.passed = i < 3; });
    const heading = (318 * Math.PI) / 180;
    game.plane = makeAircraft({ x: -170, z: -1520, y: 232, heading, speed: 52, fuel: 74, onGround: false });
    Object.assign(game.plane, {
      pitch: 0.045, roll: -0.16, throttle: 0.78, throttleTarget: 0.78, rpm: 0.82,
      gearDown: false, flaps: 0, hull: 96, verticalSpeed: 2.4,
    });
    // Next gate dead ahead, island and strip beyond it, sun low to port.
    const ring = game.rings[3];
    ring.x = game.plane.x + Math.sin(heading) * 330;
    ring.z = game.plane.z + Math.cos(heading) * 330;
    ring.y = 256;
    // Keep the following gate out of this frame; it waits beyond the island.
    game.rings[4].x = 420; game.rings[4].z = -2050;
    ring.nx = Math.sin(heading); ring.nz = Math.cos(heading);
    game.sortieTime = 96;
    say('Ring 4 ahead — thread it clean.', 99);
  } else if (mode === 'cockpit') {
    game.cameraMode = 'cockpit';
    game.nextRing = game.rings.length;
    game.rings.forEach((ring) => { ring.passed = true; });
    game.plane = makeAircraft({
      x: 18, z: -835, y: 64, heading: (358 * Math.PI) / 180,
      speed: 31, fuel: 58, onGround: false,
    });
    Object.assign(game.plane, {
      pitch: -0.035, roll: 0.05, throttle: 0.34, throttleTarget: 0.34, rpm: 0.46,
      gearDown: true, flaps: 2, hull: 92, verticalSpeed: -2.1,
    });
    game.sortieTime = 204;
    say('Final 36 — gear down, flaps landing, 60 kt.', 99);
  } else if (mode === 'result') {
    game.cameraMode = 'chase';
    game.nextRing = game.rings.length;
    game.rings.forEach((ring) => { ring.passed = true; });
    // Rolled out, turned off onto the apron, nose toward the sunset.
    game.plane = makeAircraft({
      x: 55, z: -445, y: RUNWAY.elevation + 2.1, heading: (305 * Math.PI) / 180,
      speed: 0, fuel: 41, onGround: true,
    });
    Object.assign(game.plane, {
      pitch: 0, roll: 0, throttle: 0, throttleTarget: 0, rpm: 0.18,
      gearDown: true, flaps: 2, hull: 96, airborneTime: 190,
      touchdown: { sink: 0.8, speed: 29, surface: 'runway', bank: 0.02, crash: false, damage: 0 },
    });
    game.sortieTime = 186;
    game.centrelineOffset = 4;
    game.grade = landingGrade(game.plane.touchdown, game.centrelineOffset);
    game.score = scoreSortie({
      ringsFlown: 8, ringsTotal: 8, timeSec: 186, parTime: game.route.parTime,
      fuelLeft: 41, hull: 96, grade: game.grade,
    });
    game.screen = 'result';
  }
  renderer.placeCamera(game.plane, game.cameraMode, 0, true);
}

if (shotMode) setupShot(shotMode);
requestAnimationFrame(frame);
