// flight-test.mjs — headless checks of the Kala-9 flight model, ring detection
// and landing grades. Run: node tools/flight-test.mjs (exits non-zero on failure).
import { makeAircraft, stepFlight, stallSpeed } from '../game/src/flight.js';
import { ROUTES, buildCourse, ringCrossing, landingGrade, scoreSortie } from '../game/src/missions.js';
import { makeWorld, terrainHeight, surfaceAt } from '../game/src/world.js';

let passed = 0, failed = 0;
function check(name, condition, detail = '') {
  if (condition) { passed++; console.log(`PASS ${name} ${detail}`); }
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
}
const DT = 1 / 60;
const world = makeWorld(7);
const envFor = (plane, wind = { x: 0, z: 0 }) => ({
  windX: wind.x, windZ: wind.z,
  groundHeight: Math.max(0, terrainHeight(world, plane.x, plane.z)),
  surface: surfaceAt(world, plane.x, plane.z),
  fuelBurn: 1,
});

// 1. Take-off roll: full throttle from the strip, rotate at speed, liftoff.
{
  const plane = makeAircraft({ x: 0, z: -290, y: 18.1, heading: 0, speed: 0, fuel: 100, onGround: true });
  let liftedAt = null, maxZ = plane.z;
  for (let t = 0; t < 30; t += DT) {
    const pitch = plane.speed > 29 ? 0.85 : 0;
    const events = stepFlight(plane, { pitch, roll: 0, throttleDelta: 2 }, envFor(plane), DT);
    maxZ = Math.max(maxZ, plane.z);
    if (events.includes('liftoff')) { liftedAt = { t, z: plane.z, kt: plane.speed * 1.944 }; break; }
  }
  check('takeoff liftoff', liftedAt !== null, liftedAt ? `at ${liftedAt.t.toFixed(1)}s, z=${liftedAt.z.toFixed(0)}m, ${liftedAt.kt.toFixed(0)}kt` : 'never lifted');
  check('takeoff before strip end', liftedAt && liftedAt.z < 360, `z=${liftedAt?.z.toFixed(0)}`);
  // Climb away for 12 s and confirm altitude and speed both build.
  for (let t = 0; t < 12; t += DT) stepFlight(plane, { pitch: 0.42, roll: 0, throttleDelta: 0 }, envFor(plane), DT);
  check('climb builds altitude', plane.y > 90, `y=${plane.y.toFixed(0)}m speed=${(plane.speed * 1.944).toFixed(0)}kt`);
  check('fuel burns', plane.fuel < 100, `fuel=${plane.fuel.toFixed(1)}`);
}

// 2. Stall: slow, nose high, power off — wing lets go, nose drops, sink builds;
//    recovery by lowering the nose restores flying speed.
{
  const plane = makeAircraft({ x: 0, z: -1600, y: 320, heading: 0, speed: 30, fuel: 80, onGround: false });
  plane.gearDown = false;
  let stalled = false, minSpeed = 99, maxSink = 0;
  for (let t = 0; t < 14; t += DT) {
    const events = stepFlight(plane, { pitch: 1, roll: 0, throttleDelta: -2 }, envFor(plane), DT);
    if (events.includes('stall-start')) stalled = true;
    minSpeed = Math.min(minSpeed, plane.speed);
    maxSink = Math.max(maxSink, -plane.verticalSpeed);
  }
  check('stall occurs', stalled, `minSpeed=${(minSpeed * 1.944).toFixed(0)}kt stallSpeed=${(stallSpeed(plane) * 1.944).toFixed(0)}kt`);
  check('stall sink builds', maxSink > 4, `maxSink=${maxSink.toFixed(1)}m/s`);
  for (let t = 0; t < 10; t += DT) stepFlight(plane, { pitch: -0.55, roll: 0, throttleDelta: 2 }, envFor(plane), DT);
  check('stall recovery', !plane.stalled && plane.speed > stallSpeed(plane) + 6,
    `speed=${(plane.speed * 1.944).toFixed(0)}kt stalled=${plane.stalled}`);
}

// 3. Banked turn: sustained right bank turns the heading east of north.
{
  const plane = makeAircraft({ x: 0, z: -1800, y: 300, heading: 0, speed: 48, fuel: 90, onGround: false });
  plane.gearDown = false; plane.throttle = 0.75; plane.throttleTarget = 0.75;
  for (let t = 0; t < 9; t += DT) stepFlight(plane, { pitch: 0.18, roll: 0.72, throttleDelta: 0 }, envFor(plane), DT);
  const hdg = ((plane.heading * 180) / Math.PI % 360 + 360) % 360;
  check('banked turn changes heading', hdg > 55 && hdg < 200, `heading=${hdg.toFixed(0)}deg roll=${(plane.roll * 57.3).toFixed(0)}deg`);
  check('turn keeps flying', !plane.stalled && plane.y > 120, `y=${plane.y.toFixed(0)}m`);
}

// 4. Crosswind drift: westerly wind pushes the ground track east.
{
  const mk = () => {
    const p = makeAircraft({ x: 0, z: -2000, y: 300, heading: 0, speed: 45, fuel: 90, onGround: false });
    p.gearDown = false; p.throttle = 0.7; p.throttleTarget = 0.7;
    return p;
  };
  const calm = mk(), windy = mk();
  for (let t = 0; t < 20; t += DT) {
    stepFlight(calm, { pitch: 0.1, roll: 0, throttleDelta: 0 }, envFor(calm), DT);
    stepFlight(windy, { pitch: 0.1, roll: 0, throttleDelta: 0 }, envFor(windy, { x: 7, z: 0 }), DT);
  }
  check('crosswind drifts track', windy.x - calm.x > 90, `drift=${(windy.x - calm.x).toFixed(0)}m in 20s`);
}

// 5. Ring pass detection: through the rim counts, outside does not.
{
  const course = buildCourse(ROUTES[1]);
  const ring = course[0];
  const through = ringCrossing(
    { x: ring.x - ring.nx * 30, z: ring.z - ring.nz * 30, y: ring.y },
    { x: ring.x + ring.nx * 30, z: ring.z + ring.nz * 30, y: ring.y }, ring);
  check('ring through centre counts', through.crossed && through.through, `radial=${through.radial.toFixed(1)}m`);
  const sideX = ring.nz * 95, sideZ = -ring.nx * 95; // offset across the rim, not along the normal
  const wide = ringCrossing(
    { x: ring.x - ring.nx * 30 + sideX, z: ring.z - ring.nz * 30 + sideZ, y: ring.y + 40 },
    { x: ring.x + ring.nx * 30 + sideX, z: ring.z + ring.nz * 30 + sideZ, y: ring.y + 40 }, ring);
  check('ring outside rim misses', wide.crossed && !wide.through, `radial=${wide.radial.toFixed(1)}m`);
  const noCross = ringCrossing(
    { x: ring.x - 400, z: ring.z - 400, y: ring.y }, { x: ring.x - 380, z: ring.z - 390, y: ring.y }, ring);
  check('no crossing no count', !noCross.crossed);
  check('course sizes', ROUTES.map((r) => r.rings.length).join('/') === '6/8/10',
    ROUTES.map((r) => r.rings.length).join('/'));
}

// 6. Landing grades: greaser beats firm beats sea; crash grades nothing.
{
  const greaser = landingGrade({ sink: 0.7, speed: 29, surface: 'runway', crash: false }, 2);
  const firm = landingGrade({ sink: 3.1, speed: 36, surface: 'runway', crash: false }, 14);
  const sea = landingGrade({ sink: 0.9, speed: 28, surface: 'sea', crash: false }, 0);
  const crash = landingGrade({ sink: 9, speed: 40, surface: 'runway', crash: true }, 0);
  check('greaser grades S/A', ['S', 'A'].includes(greaser.letter), `${greaser.letter} ${greaser.points}pts`);
  check('firm grades below greaser', firm.points < greaser.points, `${firm.letter} ${firm.points}pts`);
  check('sea landing penalised', sea.points < greaser.points, `${sea.letter} ${sea.points}pts`);
  check('crash grades zero', crash.points === 0);
  const score = scoreSortie({ ringsFlown: 8, ringsTotal: 8, timeSec: 186, parTime: 210, fuelLeft: 41, hull: 96, grade: greaser });
  check('score itemised total', score.total === score.rows.reduce((s, r) => s + r.points, 0) && score.total > 9000,
    `total=${score.total}`);
}

// 7. Full approach: from final, gear/flaps, gentle descent to a runway touchdown.
{
  const plane = makeAircraft({ x: 6, z: -1250, y: 92, heading: 0, speed: 33, fuel: 55, onGround: false });
  plane.gearDown = true; plane.flaps = 2; plane.throttle = 0.3; plane.throttleTarget = 0.3;
  let touchdown = null;
  for (let t = 0; t < 60 && !touchdown; t += DT) {
    // Simple pilot: hold about 62 kt down a 3-degree path to an aim point
    // 200 m past the threshold, cut power in the flare and let her settle.
    const distToAim = Math.max(0, -160 - plane.z);
    const targetY = 18 + distToAim * 0.055;
    const pitch = Math.max(-0.5, Math.min(0.65, (targetY - plane.y) * 0.016 - plane.verticalSpeed * 0.035));
    const throttleDelta = plane.y < 30 ? -2 : plane.speed < 31 ? 1.2 : plane.speed > 33.5 ? -1.2 : 0;
    const roll = Math.max(-0.4, Math.min(0.4, -plane.x * 0.01));
    const events = stepFlight(plane, { pitch, roll, throttleDelta }, envFor(plane, { x: 3, z: 0 }), DT);
    if (events.includes('touchdown') || events.includes('crash')) touchdown = { ...plane.touchdown, z: plane.z, x: plane.x };
  }
  check('approach lands on runway', touchdown && !touchdown.crash && touchdown.surface === 'runway',
    touchdown ? `z=${touchdown.z.toFixed(0)} x=${touchdown.x.toFixed(0)} sink=${touchdown.sink.toFixed(1)}m/s` : 'never touched down');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
