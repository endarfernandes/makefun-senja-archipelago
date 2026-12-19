// flight.js — the Kala-9 flight model: throttle spool, lift against airspeed,
// pitch/roll with banked turns, stall, crosswind drift, fuel burn, hull damage,
// flaps/gear drag and lift, ground effect and rolling take-off/landing.
// Pure simulation with no DOM, so tools/flight-test.mjs can fly it headlessly in node.
// Units: metres, metres/second, radians. Heading 0 = north, turning east is positive.

export const KALA9 = {
  stallSpeedClean: 23,        // m/s, about 45 kt
  rotateSpeed: 28,            // m/s, about 54 kt
  maxSpeed: 78,               // m/s, about 152 kt
  gearHeight: 2.1,            // fuselage datum above the surface on its gear/floats
  maxPitch: 0.46, maxRoll: 1.08,
};

export function makeAircraft(start) {
  return {
    x: start.x, z: start.z, y: start.y,
    heading: start.heading ?? 0,
    pitch: 0, roll: 0, speed: start.speed ?? 0, verticalSpeed: 0,
    throttle: 0, throttleTarget: 0, rpm: 0.18,
    fuel: start.fuel ?? 100, hull: 100,
    gearDown: true, flaps: 0, trim: 0,
    onGround: start.onGround ?? true, stalled: false, stallTime: 0,
    airborneTime: 0, touchdown: null,
  };
}

export function stallSpeed(plane) {
  return KALA9.stallSpeedClean - plane.flaps * 3.2 - (plane.gearDown ? 0.6 : 0);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const approach = (v, target, rate, dt) => v + clamp(target - v, -rate * dt, rate * dt);

// One simulation step. input: {pitch -1..1 (positive climbs), roll -1..1 (positive banks
// right), throttleDelta, brake}. env: {windX, windZ, groundHeight, surface, fuelBurn}.
// Returns events: 'liftoff', 'touchdown', 'stall-start', 'stall-end', 'fuel-empty',
// 'hard-contact', 'crash' with details on plane.touchdown / plane.crashCause.
export function stepFlight(plane, input, env, dt) {
  const events = [];
  dt = Math.min(dt, 0.05);

  // Throttle lever moves, then the engine spools toward it: power is never instant.
  plane.throttleTarget = clamp(plane.throttleTarget + (input.throttleDelta ?? 0) * dt, 0, 1);
  if (plane.fuel <= 0) plane.throttleTarget = 0;
  plane.throttle = approach(plane.throttle, plane.throttleTarget, 0.55, dt);
  plane.rpm = approach(plane.rpm, 0.18 + plane.throttle * 0.82, 0.9, dt);
  plane.fuel = Math.max(0, plane.fuel - (0.12 + plane.throttle * 1.05) * (env.fuelBurn ?? 1) * dt);
  if (plane.fuel <= 0 && !plane.fuelEmptyWarned) { plane.fuelEmptyWarned = true; events.push('fuel-empty'); }

  // Stick: pitch and roll chase the pilot's demand at a rate that answers at every
  // speed, but a slow wing answers softly and a stalled wing barely at all.
  const authority = plane.onGround ? 0.35 : clamp(plane.speed / 34, 0.3, 1.15) * (plane.stalled ? 0.35 : 1);
  const pitchDemand = clamp(input.pitch + plane.trim, -1, 1) * KALA9.maxPitch;
  plane.pitch = approach(plane.pitch, plane.stalled ? -0.34 : pitchDemand, 1.5 * authority, dt);
  plane.roll = approach(plane.roll, clamp(input.roll, -1, 1) * KALA9.maxRoll,
    (plane.onGround ? 0.8 : 2.1) * authority, dt);

  // Longitudinal forces: thrust, parasite drag (gear and flaps cost speed),
  // gravity along the flight path, rolling friction and brakes on the ground.
  const dragK = 0.00105 * (1 + (plane.gearDown ? 0.34 : 0) + plane.flaps * 0.3);
  let accel = plane.throttle * 8.6 - dragK * plane.speed * plane.speed
    - 9.81 * Math.sin(plane.pitch) * (plane.onGround ? 0.25 : 0.62);
  if (plane.onGround) {
    accel -= 0.55 + (input.brake ? 4.6 : 0);
    if (plane.speed <= 0.05 && plane.throttle < 0.08) accel = Math.max(accel, 0);
  }
  plane.speed = clamp(plane.speed + accel * dt, 0, KALA9.maxSpeed);

  // Banked turn: heading rate is gravity through the bank, divided by speed.
  if (!plane.onGround) {
    const turnRate = (9.81 * Math.tan(clamp(plane.roll, -1.2, 1.2))) / Math.max(plane.speed, 17);
    plane.heading += turnRate * dt;
  } else if (plane.speed > 2) {
    plane.heading += clamp(input.roll, -1, 1) * 0.16 * dt * clamp(plane.speed / 12, 0.3, 1);
  }

  // Lift against airspeed decides the flight path; below stall speed at a climbing
  // attitude the wing lets go: nose drops (above), sink builds, shake and warning.
  const vStall = stallSpeed(plane);
  const wasStalled = plane.stalled;
  plane.stalled = !plane.onGround && plane.speed < vStall && plane.pitch > -0.05;
  if (plane.stalled && !wasStalled) events.push('stall-start');
  if (!plane.stalled && wasStalled) events.push('stall-end');
  plane.stallTime = plane.stalled ? plane.stallTime + dt : 0;

  const liftRatio = clamp(plane.speed / (vStall * 1.55), 0, 1);
  let flightPath = plane.pitch * (0.25 + 0.75 * liftRatio);
  let sink = plane.stalled ? 5.5 + plane.stallTime * 2.2 : Math.max(0, (vStall - plane.speed)) * 0.16;
  // Ground effect: the wing floats in the last metres, easing the flare.
  const heightAboveGround = plane.y - env.groundHeight;
  if (!plane.onGround && heightAboveGround < 9 && plane.verticalSpeed < 0) sink *= 0.45;
  plane.verticalSpeed = plane.onGround ? 0 : plane.speed * Math.sin(flightPath) - sink;

  // Move through the air, then let the wind move the air itself (crosswind drift).
  const fwdX = Math.sin(plane.heading), fwdZ = Math.cos(plane.heading);
  const drift = plane.onGround ? 0.06 : 1;
  plane.x += (fwdX * plane.speed * Math.cos(flightPath) + (env.windX ?? 0) * drift) * dt;
  plane.z += (fwdZ * plane.speed * Math.cos(flightPath) + (env.windZ ?? 0) * drift) * dt;
  if (!plane.onGround) {
    plane.y += plane.verticalSpeed * dt;
    plane.airborneTime += dt;
  }

  // Ground contact: liftoff, touchdown judgement, or a crash with a stated cause.
  const floorY = env.groundHeight + KALA9.gearHeight;
  if (plane.onGround) {
    plane.y = floorY;
    if (plane.speed >= KALA9.rotateSpeed && plane.pitch > 0.1) {
      plane.onGround = false;
      plane.y = floorY + 0.4;
      plane.verticalSpeed = 1.2;
      events.push('liftoff');
    }
  } else if (plane.y <= floorY) {
    plane.y = floorY;
    const verdict = judgeTouchdown(plane, env);
    plane.touchdown = verdict;
    if (verdict.crash) {
      plane.hull = Math.max(0, plane.hull - verdict.damage);
      plane.crashCause = verdict.cause;
      events.push('crash');
    } else {
      plane.onGround = true;
      plane.pitch = approach(plane.pitch, 0, 2, 1);
      if (verdict.damage > 0) { plane.hull = Math.max(0, plane.hull - verdict.damage); events.push('hard-contact'); }
      events.push('touchdown');
    }
  }
  return events;
}

// How an arrival reads: soft on the strip is the goal; the sea forgives a gentle
// float landing (she is a seaplane), terrain and violence do not.
export function judgeTouchdown(plane, env) {
  const sink = -plane.verticalSpeed;
  const bank = Math.abs(plane.roll);
  const base = { sink, speed: plane.speed, surface: env.surface, bank };
  if (env.surface === 'land') {
    return { ...base, crash: true, damage: 100, cause: 'You flew into the island. The rings are over the water — terrain is not a runway.' };
  }
  if (!plane.gearDown && env.surface === 'runway') {
    return { ...base, crash: true, damage: 85, cause: 'Gear-up arrival on the strip. Press G and check the green lamp before final.' };
  }
  if (sink > 6.2) {
    return { ...base, crash: true, damage: 100, cause: plane.stalled
      ? 'Stalled in from height. Keep 60 kt over the threshold and flare late, not early.'
      : 'You drove her into the surface. Flare: ease the nose up and let her settle.' };
  }
  if (bank > 0.62) {
    return { ...base, crash: true, damage: 90, cause: 'A wingtip dug in. Wings level before touchdown, whatever the crosswind says.' };
  }
  if (plane.speed > 46 && env.surface === 'runway') {
    return { ...base, crash: false, damage: 34, cause: 'Fast and long — brakes smoking, hull bent, but she stopped.' };
  }
  const damage = sink > 3.4 ? Math.round((sink - 3.4) * 14) : 0;
  return { ...base, crash: false, damage, cause: damage ? 'Firm arrival; the hull felt that one.' : 'A greaser. The floats barely kissed.' };
}
