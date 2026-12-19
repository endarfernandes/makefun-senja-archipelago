// render.js — hand-written 3D projection and all scene painting for SENJA
// ARCHIPELAGO: sky and sun, glittering sea, faceted island heightfields, the lit
// runway, ring gates, lighthouse, village lights, clouds and birds, the Kala-9
// herself in chase view, and the lit instrument panel in cockpit view.
// No library: a pinhole camera, painter's sorting, and canvas paths.

import { RUNWAY, terrainHeight, seededRandom } from './world.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

function hexRgb(hex) {
  if (hex.startsWith('rgb')) return hex.match(/\d+/g).slice(0, 3).map(Number);
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function mixColor(a, b, t) {
  const ca = hexRgb(a), cb = hexRgb(b);
  return `rgb(${Math.round(lerp(ca[0], cb[0], t))},${Math.round(lerp(ca[1], cb[1], t))},${Math.round(lerp(ca[2], cb[2], t))})`;
}
function shadeColor(hex, f) {
  const c = hexRgb(hex);
  return `rgb(${Math.round(clamp(c[0] * f, 0, 255))},${Math.round(clamp(c[1] * f, 0, 255))},${Math.round(clamp(c[2] * f, 0, 255))})`;
}
function angleLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

export function makeRenderer(canvas, world) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const FOCAL = H * 1.08;
  const cam = { x: 0, y: 60, z: -600, heading: 0, pitch: 0, roll: 0, ready: false };

  // Island meshes are static: heights and sun-facing shade baked once, colours
  // re-mixed per sky each frame so dawn/dusk/night share one archipelago.
  const meshes = world.islands.map((isle) => {
    const cells = 21, quads = [];
    const step = (isle.r * 2) / cells;
    const heightAt = (i, j) => terrainHeight(world, isle.x - isle.r + i * step, isle.z - isle.r + j * step);
    const grid = [];
    for (let j = 0; j <= cells; j++) { grid.push([]); for (let i = 0; i <= cells; i++) grid[j].push(heightAt(i, j)); }
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
      const hs = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]];
      if (Math.max(...hs) < 0.5) continue;
      const x0 = isle.x - isle.r + i * step, z0 = isle.z - isle.r + j * step;
      const slopeX = (hs[1] + hs[2] - hs[0] - hs[3]) / (2 * step);
      const slopeZ = (hs[3] + hs[2] - hs[0] - hs[1]) / (2 * step);
      quads.push({
        pts: [[x0, hs[0], z0], [x0 + step, hs[1], z0], [x0 + step, hs[2], z0 + step], [x0, hs[3], z0 + step]],
        hAvg: (hs[0] + hs[1] + hs[2] + hs[3]) / 4,
        shade: clamp(1 - slopeX * 0.55 + slopeZ * 0.3, 0.55, 1.25)
          * (0.94 + 0.12 * Math.abs(Math.sin(i * 12.9898 + j * 78.233 + isle.index * 3.7))),
        cx: x0 + step / 2, cz: z0 + step / 2,
      });
    }
    return { isle, quads };
  });

  const starRand = seededRandom(world.seed * 31 + 5);
  const stars = Array.from({ length: 170 }, () => ({
    az: starRand() * TAU, el: 0.08 + starRand() * 1.1, r: 0.6 + starRand() * 1.3, tw: starRand() * TAU,
  }));

  // Camera follows the aircraft without fighting it: heading and pitch lag
  // gently, roll is shared only in part so the horizon stays a reference.
  function placeCamera(plane, mode, dt, snap) {
    const fwdX = Math.sin(plane.heading), fwdZ = Math.cos(plane.heading);
    let tx, ty, tz, tPitch, tRoll;
    if (mode === 'cockpit') {
      tx = plane.x + fwdX * 2.4; ty = plane.y + 1.7; tz = plane.z + fwdZ * 2.4;
      tPitch = plane.pitch * 0.88; tRoll = plane.roll * 0.92;
    } else {
      tx = plane.x - fwdX * 30; ty = plane.y + 8.5 - plane.pitch * 10; tz = plane.z - fwdZ * 30;
      tPitch = plane.pitch * 0.52 - 0.045; tRoll = plane.roll * 0.5;
    }
    if (snap || !cam.ready) {
      Object.assign(cam, { x: tx, y: ty, z: tz, heading: plane.heading, pitch: tPitch, roll: tRoll, ready: true });
    } else {
      const k = 1 - Math.exp(-dt * 5.2), kh = 1 - Math.exp(-dt * 3.4);
      cam.x = lerp(cam.x, tx, k); cam.y = lerp(cam.y, ty, k); cam.z = lerp(cam.z, tz, k);
      cam.heading = angleLerp(cam.heading, plane.heading, kh);
      cam.pitch = lerp(cam.pitch, tPitch, k);
      cam.roll = lerp(cam.roll, tRoll, k);
    }
  }

  // Pinhole projection. Returns null behind the camera; depth in metres ahead.
  function project(x, y, z) {
    const rx = x - cam.x, ry = y - cam.y, rz = z - cam.z;
    const sinH = Math.sin(cam.heading), cosH = Math.cos(cam.heading);
    const camX = rx * cosH - rz * sinH;
    const camZ = rx * sinH + rz * cosH;
    if (camZ < 2.5) return null;
    const sinP = Math.sin(cam.pitch), cosP = Math.cos(cam.pitch);
    const upY = ry * cosP - camZ * sinP;
    const fwdZ = ry * sinP + camZ * cosP;
    if (fwdZ < 2.5) return null;
    let sx = (FOCAL * camX) / fwdZ;
    let sy = (-FOCAL * upY) / fwdZ;
    const cosR = Math.cos(cam.roll), sinR = Math.sin(cam.roll);
    const px = sx * cosR - sy * sinR, py = sx * sinR + sy * cosR;
    return { x: W / 2 + px, y: H / 2 + py, depth: fwdZ, scale: FOCAL / fwdZ };
  }

  function poly(points, fill) {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function drawSky(sky, time) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, sky.zenith);
    grad.addColorStop(0.52, sky.mid);
    grad.addColorStop(0.78, sky.horizon);
    grad.addColorStop(1, sky.horizon);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    if (sky.stars > 0) {
      for (const star of stars) {
        const p = project(
          cam.x + Math.sin(star.az) * Math.cos(star.el) * 8000,
          cam.y + Math.sin(star.el) * 8000,
          cam.z + Math.cos(star.az) * Math.cos(star.el) * 8000);
        if (!p) continue;
        const tw = 0.55 + 0.45 * Math.sin(time * 2 + star.tw);
        ctx.globalAlpha = sky.stars * tw * clamp(1 - p.y / H, 0, 1);
        ctx.fillStyle = '#e8f1f8';
        ctx.beginPath(); ctx.arc(p.x, p.y, star.r, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Sun (or moon at night): glow halo plus a hard core disc.
    const az = (sky.sunAzimuthDeg * Math.PI) / 180, el = (sky.sunElevationDeg * Math.PI) / 180;
    const sun = project(
      cam.x + Math.sin(az) * Math.cos(el) * 8000,
      cam.y + Math.sin(el) * 8000,
      cam.z + Math.cos(az) * Math.cos(el) * 8000);
    if (sun) {
      const glow = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 340);
      glow.addColorStop(0, sky.sunGlow);
      glow.addColorStop(0.25, sky.sunGlow + '55');
      glow.addColorStop(1, sky.sunGlow + '00');
      ctx.globalAlpha = sky.stars >= 1 ? 0.35 : 0.85;
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(sun.x, sun.y, 340, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = sky.sunCore;
      ctx.beginPath(); ctx.arc(sun.x, sun.y, sky.stars >= 1 ? 21 : 34, 0, TAU); ctx.fill();
      if (sky.stars >= 1) { // crescent shadow for the moon
        ctx.fillStyle = sky.mid;
        ctx.beginPath(); ctx.arc(sun.x + 11, sun.y - 6, 18, 0, TAU); ctx.fill();
      }
    }
    return { az, el };
  }

  function drawSea(sky, sunAz, time) {
    // Sea plane below the (rolled, pitched) horizon line.
    const horizonDrop = Math.tan(cam.pitch) * FOCAL + (cam.y * FOCAL) / 6500;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(cam.roll);
    const grad = ctx.createLinearGradient(0, horizonDrop, 0, H);
    grad.addColorStop(0, sky.seaFar);
    grad.addColorStop(0.35, sky.seaNear);
    grad.addColorStop(1, shadeColor(sky.seaNear, 0.72));
    ctx.fillStyle = grad;
    ctx.fillRect(-W, horizonDrop, W * 2, H * 1.6);
    ctx.restore();

    // Sun glitter path: dashes along the sun azimuth, jittered by a hash.
    ctx.strokeStyle = sky.glitter;
    ctx.lineCap = 'round';
    for (let d = 120; d < 5200; d *= 1.16) {
      const spread = d * 0.16;
      for (let s = -2; s <= 2; s++) {
        const jitter = Math.sin(d * 12.9898 + s * 78.233 + Math.floor(time * 3)) * spread * 0.4;
        const px = cam.x + Math.sin(sunAz) * d + Math.cos(sunAz) * (s * spread * 0.5 + jitter);
        const pz = cam.z + Math.cos(sunAz) * d - Math.sin(sunAz) * (s * spread * 0.5 + jitter);
        const p = project(px, 0, pz);
        if (!p) continue;
        const len = clamp(p.scale * 14, 2, 46);
        ctx.globalAlpha = clamp(0.5 - d / 9000, 0.05, 0.5);
        ctx.lineWidth = clamp(p.scale * 0.9, 1, 3.4);
        ctx.beginPath(); ctx.moveTo(p.x - len / 2, p.y); ctx.lineTo(p.x + len / 2, p.y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // Near wave sparkle on a hash grid so the water has texture under the wing.
    ctx.strokeStyle = sky.glitter;
    const step = 150, range = 2300;
    const gx0 = Math.floor((cam.x - range) / step), gx1 = Math.floor((cam.x + range) / step);
    const gz0 = Math.floor((cam.z - range) / step), gz1 = Math.floor((cam.z + range) / step);
    for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
      const h = Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453;
      const frac = h - Math.floor(h);
      if (frac < 0.45) continue;
      const p = project(gx * step + frac * 90, 0, gz * step + frac * 70);
      if (!p || p.depth > range) continue;
      const len = clamp(p.scale * 9, 1.5, 26);
      ctx.globalAlpha = clamp(0.34 - p.depth / 8000, 0.03, 0.34);
      ctx.lineWidth = clamp(p.scale * 0.7, 1, 2.6);
      ctx.beginPath(); ctx.moveTo(p.x - len / 2, p.y); ctx.lineTo(p.x + len / 2, p.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawClouds(sky, time) {
    const items = [];
    for (const cloud of world.clouds) {
      const drift = (time * 6) % 9000;
      const x = cloud.x + drift * 0.4, z = cloud.z;
      const p = project(x, cloud.y, z);
      if (p && p.depth < 9000) items.push({ p, cloud });
    }
    items.sort((a, b) => b.p.depth - a.p.depth);
    for (const { p, cloud } of items) {
      const w = cloud.scale * p.scale * 0.42;
      if (w < 8) continue;
      const fogFade = clamp(1.15 - p.depth / 7500, 0.12, 0.8);
      for (let i = 0; i < 4; i++) {
        const off = (i - 1.5) * w * 0.36;
        const r = w * (0.3 - Math.abs(i - 1.5) * 0.045) * cloud.puff;
        const lift = Math.sin(i * 2.3 + cloud.scale) * r * 0.24;
        ctx.globalAlpha = fogFade * 0.34;
        ctx.fillStyle = sky.cloudShade;
        ctx.beginPath(); ctx.ellipse(p.x + off, p.y + lift + r * 0.2, r, r * 0.4, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = fogFade * 0.52;
        ctx.fillStyle = sky.cloudLit;
        ctx.beginPath(); ctx.ellipse(p.x + off, p.y + lift - r * 0.12, r * 0.9, r * 0.38, 0, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawIslands(sky) {
    const quads = [];
    for (const mesh of meshes) {
      const dx = mesh.isle.x - cam.x, dz = mesh.isle.z - cam.z;
      if (Math.hypot(dx, dz) - mesh.isle.r > 7600) continue;
      for (const quad of mesh.quads) {
        const depth = Math.hypot(quad.cx - cam.x, quad.cz - cam.z);
        if (depth > 7600) continue;
        quads.push({ quad, depth });
      }
    }
    quads.sort((a, b) => b.depth - a.depth);
    for (const { quad, depth } of quads) {
      const pts = quad.pts.map(([x, y, z]) => project(x, Math.max(y, -2), z));
      if (pts.some((p) => !p)) continue;
      const hT = clamp(quad.hAvg / 120, 0, 1);
      const land = mixColor(sky.landLow, sky.landHigh, hT);
      let base = mixColor(sky.beach, land, clamp(quad.hAvg / 7, 0, 1));
      if (quad.hAvg >= 1.7 && quad.shade < 0.78) base = mixColor(sky.landShade, base, 0.45);
      const fogT = clamp((depth - 2600) / 5200, 0, 0.78);
      const lit = shadeColor(rgbToHex(base), quad.shade * sky.ambient + 0.22);
      poly(pts, fogT > 0.02 ? mixColor(lit, sky.fog, fogT) : lit);
    }
  }

  function rgbToHex(rgb) {
    if (rgb.startsWith('#')) return rgb;
    const m = rgb.match(/\d+/g);
    return '#' + m.slice(0, 3).map((v) => Number(v).toString(16).padStart(2, '0')).join('');
  }

  function groundQuad(x0, z0, x1, z1, y, fill) {
    const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => project(x, y, z));
    if (pts.some((p) => !p)) return null;
    poly(pts, fill);
    return pts;
  }

  function drawRunway(sky, time) {
    const y = RUNWAY.elevation + 0.25;
    const dist = Math.hypot(cam.x, cam.z);
    if (dist > 6500) return;
    // Apron and strip.
    groundQuad(-70, -430, 190, -270, y - 0.1, shadeColor('#4a5560', sky.ambient + 0.25));
    groundQuad(-RUNWAY.halfWidth, RUNWAY.zMin, RUNWAY.halfWidth, RUNWAY.zMax, y, shadeColor('#39424c', sky.ambient + 0.3));
    // Threshold piano keys both ends.
    for (const zEnd of [RUNWAY.zMin + 14, RUNWAY.zMax - 14]) {
      for (let i = -2; i <= 2; i++) {
        groundQuad(i * 8 - 2.2, zEnd - 16, i * 8 + 2.2, zEnd + 16, y + 0.06, '#e8e2d2');
      }
    }
    // Centreline dashes and edge lines.
    for (let z = RUNWAY.zMin + 60; z < RUNWAY.zMax - 50; z += 62) {
      groundQuad(-1.1, z, 1.1, z + 30, y + 0.06, '#f4ead8');
    }
    groundQuad(-RUNWAY.halfWidth + 0.8, RUNWAY.zMin, -RUNWAY.halfWidth + 2, RUNWAY.zMax, y + 0.05, '#ffb454');
    groundQuad(RUNWAY.halfWidth - 2, RUNWAY.zMin, RUNWAY.halfWidth - 0.8, RUNWAY.zMax, y + 0.05, '#ffb454');
    // Edge lights: amber globes that carry the strip at dusk and night.
    for (let z = RUNWAY.zMin; z <= RUNWAY.zMax; z += 60) {
      for (const side of [-1, 1]) {
        const p = project(side * (RUNWAY.halfWidth + 3), y + 1, z);
        if (!p) continue;
        const r = clamp(p.scale * 1.1, 1.2, 5);
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4);
        glow.addColorStop(0, 'rgba(255,196,110,0.95)');
        glow.addColorStop(1, 'rgba(255,180,84,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 4, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffe2ae';
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.55, 0, TAU); ctx.fill();
      }
    }
    // PAPI-style glidepath lights beside the south threshold.
    for (let i = 0; i < 4; i++) {
      const p = project(-RUNWAY.halfWidth - 14 - i * 5, y + 1.2, RUNWAY.zMin + 120);
      if (!p) continue;
      ctx.fillStyle = i < 2 ? '#ff5a4e' : '#f4ead8';
      ctx.beginPath(); ctx.arc(p.x, p.y, clamp(p.scale, 1.4, 4.4), 0, TAU); ctx.fill();
    }
    drawHangar(sky);
    drawWindsock(sky, time);
  }

  function drawHangar(sky) {
    const { x, z } = world.hangar;
    const base = terrainHeight(world, x, z);
    const corners = [[-34, -20], [34, -20], [34, 20], [-34, 20]];
    const top = corners.map(([dx, dz]) => project(x + dx, base + 17, z + dz));
    const foot = corners.map(([dx, dz]) => project(x + dx, base, z + dz));
    if (top.some((p) => !p) || foot.some((p) => !p)) return;
    poly([foot[0], foot[1], top[1], top[0]], shadeColor('#7a4a3a', sky.ambient + 0.2));
    poly([foot[1], foot[2], top[2], top[1]], shadeColor('#5e382c', sky.ambient + 0.2));
    poly(top, shadeColor('#a85f43', sky.ambient + 0.28));
    const door = [project(x - 20, base, z - 20.4), project(x + 20, base, z - 20.4),
      project(x + 20, base + 12, z - 20.4), project(x - 20, base + 12, z - 20.4)];
    if (door.every(Boolean)) poly(door, '#22303c');
  }

  function drawWindsock(sky, time) {
    const { x, z } = world.windsock;
    const base = terrainHeight(world, x, z);
    const foot = project(x, base, z), head = project(x, base + 11, z);
    if (!foot || !head) return;
    ctx.strokeStyle = '#d8dee2';
    ctx.lineWidth = Math.max(1.4, head.scale * 0.35);
    ctx.beginPath(); ctx.moveTo(foot.x, foot.y); ctx.lineTo(head.x, head.y); ctx.stroke();
    const flap = Math.sin(time * 5) * 0.14;
    const tip = project(x + 7, base + 10.2 + flap * 4, z + 1.5);
    if (tip) {
      ctx.strokeStyle = '#ff8c42';
      ctx.lineWidth = Math.max(2.4, head.scale * 1.1);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(head.x, head.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
    }
  }

  function drawLandmarks(sky, time) {
    // Village windows on the east shore.
    const lit = sky.stars > 0 || sky.label === 'DUSK';
    for (const house of world.village) {
      const y = terrainHeight(world, house.x, house.z);
      const p = project(house.x, y + 3, house.z);
      if (!p || p.depth > 4200) continue;
      const r = clamp(p.scale * 2.2, 1, 4.6);
      ctx.globalAlpha = lit ? 0.95 : 0.55;
      ctx.fillStyle = house.warm > 0.4 ? '#ffcf8a' : '#f4ead8';
      ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r * 0.8);
      if (lit) {
        ctx.globalAlpha = 0.12;
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 1.8, 0, TAU); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // Lighthouse on the NW point, beam sweeping at dusk and night.
    const { x, z } = world.lighthouse;
    const base = terrainHeight(world, x, z);
    const footL = project(x - 6, base, z), footR = project(x + 6, base, z);
    const topL = project(x - 3.4, base + 34, z), topR = project(x + 3.4, base + 34, z);
    if (footL && footR && topL && topR) {
      for (let band = 0; band < 4; band++) {
        const t0 = band / 4, t1 = (band + 1) / 4;
        const l0 = { x: lerp(footL.x, topL.x, t0), y: lerp(footL.y, topL.y, t0) };
        const r0 = { x: lerp(footR.x, topR.x, t0), y: lerp(footR.y, topR.y, t0) };
        const l1 = { x: lerp(footL.x, topL.x, t1), y: lerp(footL.y, topL.y, t1) };
        const r1 = { x: lerp(footR.x, topR.x, t1), y: lerp(footR.y, topR.y, t1) };
        poly([l0, r0, r1, l1], band % 2 ? shadeColor('#c84b3a', sky.ambient + 0.3) : shadeColor('#f0e6d2', sky.ambient + 0.3));
      }
      const lamp = project(x, base + 37, z);
      if (lamp) {
        const sweep = time * 0.55;
        if (sky.label !== 'DAWN') {
          const beamEnd = project(x + Math.sin(sweep) * 900, base + 30, z + Math.cos(sweep) * 900);
          if (beamEnd) {
            ctx.globalAlpha = 0.13;
            ctx.fillStyle = '#ffe9b8';
            ctx.beginPath();
            ctx.moveTo(lamp.x, lamp.y);
            ctx.lineTo(beamEnd.x, beamEnd.y - 26);
            ctx.lineTo(beamEnd.x, beamEnd.y + 26);
            ctx.closePath(); ctx.fill();
            ctx.globalAlpha = 1;
          }
        }
        const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, 21);
        glow.addColorStop(0, 'rgba(255,233,184,0.9)');
        glow.addColorStop(1, 'rgba(255,233,184,0)');
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(lamp.x, lamp.y, 21, 0, TAU); ctx.fill();
      }
    }
  }

  function drawRings(rings, nextIndex, time) {
    const ordered = rings
      .map((ring) => ({ ring, depth: Math.hypot(ring.x - cam.x, ring.z - cam.z) }))
      .sort((a, b) => b.depth - a.depth);
    for (const { ring, depth } of ordered) {
      if (depth > 7000) continue;
      const isNext = ring.index === nextIndex;
      // Ring basis: side vector perpendicular to the gate normal.
      const sx = ring.nz, sz = -ring.nx;
      const pts = [];
      let ok = true;
      for (let i = 0; i <= 42; i++) {
        const a = (i / 42) * TAU;
        const px = ring.x + sx * Math.cos(a) * ring.radius;
        const pz = ring.z + sz * Math.cos(a) * ring.radius;
        const py = ring.y + Math.sin(a) * ring.radius;
        const p = project(px, py, pz);
        if (!p) { ok = false; break; }
        pts.push(p);
      }
      if (!ok) continue;
      const centre = project(ring.x, ring.y, ring.z);
      if (isNext) {
        // Light pillar so the next gate reads from across the archipelago.
        const foot = project(ring.x, 0, ring.z);
        if (foot && centre) {
          const grad = ctx.createLinearGradient(0, centre.y, 0, foot.y);
          grad.addColorStop(0, 'rgba(255,180,84,0.30)');
          grad.addColorStop(1, 'rgba(255,180,84,0)');
          ctx.fillStyle = grad;
          const wdt = clamp(centre.scale * 7, 3, 26);
          ctx.fillRect(centre.x - wdt / 2, centre.y, wdt, Math.max(0, foot.y - centre.y));
        }
      }
      const pulse = isNext ? 0.82 + 0.18 * Math.sin(time * 4.2) : 1;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath();
      if (ring.passed) {
        ctx.strokeStyle = 'rgba(80,220,160,0.4)';
        ctx.lineWidth = clamp(centre.scale * 1.6, 1.4, 5);
      } else if (isNext) {
        ctx.shadowColor = '#ffb454';
        ctx.shadowBlur = 22 * pulse;
        ctx.strokeStyle = '#ffb454';
        ctx.lineWidth = clamp(centre.scale * 3.4, 3, 13);
      } else {
        ctx.strokeStyle = 'rgba(55,208,196,0.62)';
        ctx.lineWidth = clamp(centre.scale * 2, 1.6, 7);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (isNext) {
        ctx.strokeStyle = 'rgba(255,243,214,0.95)';
        ctx.lineWidth = clamp(centre.scale * 1.1, 1.2, 4);
        ctx.stroke();
        // The HUD reticle carries the gate number and distance; the gate
        // itself stays clean geometry with its light pillar.
      }
    }
  }

  function drawBirds(time) {
    ctx.strokeStyle = 'rgba(20,36,48,0.75)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let flock = 0; flock < 2; flock++) {
      const cx = Math.sin(time * 0.05 + flock * 2.4) * 1500 + (flock ? -700 : 800);
      const cz = Math.cos(time * 0.04 + flock * 1.7) * 1500 + 600;
      for (let i = 0; i < 7; i++) {
        const p = project(cx + (i % 3) * 26 - 26, 210 + flock * 60 + Math.sin(time + i) * 4, cz + Math.floor(i / 3) * 30);
        if (!p || p.depth > 2600) continue;
        const s = clamp(p.scale * 3.4, 2, 11);
        const flap = Math.sin(time * 7 + i * 1.3) * s * 0.55;
        ctx.beginPath();
        ctx.moveTo(p.x - s, p.y + flap);
        ctx.quadraticCurveTo(p.x - s * 0.3, p.y - s * 0.35, p.x, p.y);
        ctx.quadraticCurveTo(p.x + s * 0.3, p.y - s * 0.35, p.x + s, p.y + flap);
        ctx.stroke();
      }
    }
  }

  function drawRain(time, strength) {
    if (strength <= 0) return;
    ctx.strokeStyle = 'rgba(190,216,232,0.4)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    const rand = seededRandom(Math.floor(time * 24) + 99);
    for (let i = 0; i < 130 * strength; i++) {
      const x = rand() * W, y = rand() * H, len = 14 + rand() * 22;
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.32, y + len);
    }
    ctx.stroke();
  }

  // The Kala-9 from behind and above: cream fuselage, amber cheatline, high wing
  // with twin nacelles and prop blur, twin booms to a shared tailplane, floats,
  // nav lights. Banks and pitches with the aircraft; flaps and gear show.
  function drawAircraft(plane, time) {
    const cx = W / 2, cy = H * 0.60 - plane.pitch * 110;
    const shake = plane.stalled ? Math.sin(time * 47) * 3.4 : 0;
    ctx.save();
    ctx.translate(cx + shake, cy + Math.sin(time * 1.7) * 2.2);
    ctx.rotate(plane.roll * 0.78);
    ctx.scale(0.76, 0.50); // foreshortened: seen from behind and above
    const ink = 'rgba(11,29,42,0.55)';

    const shape = (pts, fill, stroke = true) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) { ctx.strokeStyle = ink; ctx.lineWidth = 1.6; ctx.stroke(); }
    };
    const ellipse = (x, y, rx, ry, fill, rot = 0) => {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
      ctx.fillStyle = fill;
      ctx.fill();
    };

    // Floats on struts, low and wide: she is a seaplane first.
    for (const s of [-1, 1]) {
      ctx.strokeStyle = '#8a97a2';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(s * 26, 6); ctx.lineTo(s * 62, 58);
      ctx.moveTo(s * 20, 44); ctx.lineTo(s * 62, 66);
      ctx.stroke();
      const floatGrad = ctx.createLinearGradient(s * 44, 0, s * 82, 0);
      floatGrad.addColorStop(0, '#e8dcc2');
      floatGrad.addColorStop(0.55, '#f7efdb');
      floatGrad.addColorStop(1, '#b7a888');
      shape([[s * 50, -34], [s * 68, -30], [s * 74, 30], [s * 68, 92], [s * 54, 96], [s * 48, 34]], floatGrad);
      shape([[s * 50, 30], [s * 73, 30], [s * 70, 52], [s * 52, 52]], '#ff8c42', false);
      if (plane.gearDown) { // little wheels tucked under the floats
        ellipse(s * 62, 104, 10, 13, '#1c2733');
        ellipse(s * 62, 104, 4, 5.5, '#9fb6c3');
      }
    }

    // Twin booms running back from the nacelles to the tailplane.
    for (const s of [-1, 1]) {
      const boomGrad = ctx.createLinearGradient(s * 92, 0, s * 122, 0);
      boomGrad.addColorStop(0, '#d9c9a6');
      boomGrad.addColorStop(0.5, '#f7efdb');
      boomGrad.addColorStop(1, '#a8946f');
      shape([[s * 98, -52], [s * 118, -48], [s * 104, 128], [s * 90, 128]], boomGrad);
    }

    // Tailplane with twin rudders and amber tips, nearest the viewer.
    shape([[-128, 116], [128, 116], [118, 146], [-118, 146]], '#e6d7b8');
    shape([[-128, 116], [-104, 116], [-106, 146], [-118, 146]], '#ffb454', false);
    shape([[128, 116], [104, 116], [106, 146], [118, 146]], '#ffb454', false);
    for (const s of [-1, 1]) {
      shape([[s * 88, 138], [s * 112, 138], [s * 108, 84], [s * 94, 78], [s * 88, 104]],
        s < 0 ? '#f2e7cd' : '#e2d2ae');
      shape([[s * 94, 84], [s * 108, 86], [s * 110, 104], [s * 92, 102]], '#37d0c4', false);
    }
    // Red anti-collision beacon, blinking on the tail.
    if (Math.sin(time * 4.4) > 0.25) {
      const glow = ctx.createRadialGradient(0, 132, 0, 0, 132, 30);
      glow.addColorStop(0, 'rgba(255,90,78,0.9)');
      glow.addColorStop(1, 'rgba(255,90,78,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(0, 132, 30, 0, TAU); ctx.fill();
    }
    ellipse(0, 132, 5, 5, '#ff5a4e');

    // Main wing: slight sweep, panel lines, ailerons, flaps that visibly droop,
    // amber tips and nav lights.
    const wingGrad = ctx.createLinearGradient(0, -72, 0, -4);
    wingGrad.addColorStop(0, '#f7efdb');
    wingGrad.addColorStop(0.72, '#e9dcbc');
    wingGrad.addColorStop(1, '#c3ac7e');
    shape([[-252, -38], [-60, -66], [60, -66], [252, -38], [246, -2], [60, -14], [-60, -14], [-246, -2]], wingGrad);
    shape([[-252, -38], [-216, -44], [-214, -8], [-246, -2]], '#ffb454', false);
    shape([[252, -38], [216, -44], [214, -8], [246, -2]], '#ffb454', false);
    ctx.strokeStyle = 'rgba(11,29,42,0.32)';
    ctx.lineWidth = 1.4;
    for (const s of [-1, 1]) {
      ctx.beginPath(); // aileron hinge
      ctx.moveTo(s * 150, -22); ctx.lineTo(s * 240, -12);
      ctx.moveTo(s * 150, -50); ctx.lineTo(s * 150, -22);
      ctx.stroke();
      if (plane.flaps > 0) { // drooped flap panel behind the trailing edge
        const drop = plane.flaps * 13;
        shape([[s * 44, -13], [s * 146, -20], [s * 146, -20 + drop], [s * 44, -13 + drop]], '#d8c49a');
      }
    }
    // Nav lights: red port, green starboard, white strobe flash.
    ellipse(-250, -20, 6, 6, '#ff5a4e');
    ellipse(250, -20, 6, 6, '#3ee08a');
    if (Math.sin(time * 2.2) > 0.93) { ellipse(-250, -20, 13, 13, 'rgba(255,255,255,0.85)'); ellipse(250, -20, 13, 13, 'rgba(255,255,255,0.85)'); }

    // Engine nacelles with prop blur discs spinning at engine RPM.
    for (const s of [-1, 1]) {
      const nacGrad = ctx.createLinearGradient(s * 82, 0, s * 134, 0);
      nacGrad.addColorStop(0, '#d9c9a6');
      nacGrad.addColorStop(0.5, '#f7efdb');
      nacGrad.addColorStop(1, '#a8946f');
      shape([[s * 88, -84], [s * 126, -84], [s * 130, -30], [s * 120, 6], [s * 94, 6], [s * 84, -30]], nacGrad);
      shape([[s * 88, -84], [s * 126, -84], [s * 128, -64], [s * 86, -64]], '#22303c', false);
      // Prop disc: translucent ellipse with rotating blade streaks.
      ctx.save();
      ctx.translate(s * 107, -88);
      ctx.globalAlpha = 0.16 + plane.rpm * 0.14;
      ellipse(0, 0, 58, 17, '#dfe9f2');
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#33424f';
      ctx.lineWidth = 3;
      for (let b = 0; b < 3; b++) {
        const a = time * (6 + plane.rpm * 30) * s + (b * TAU) / 3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 10, Math.sin(a) * 3);
        ctx.lineTo(Math.cos(a) * 55, Math.sin(a) * 15.5);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ellipse(0, 0, 9, 6, '#ffb454');
      ctx.restore();
      // Exhaust stub and cooling slots.
      ctx.strokeStyle = 'rgba(11,29,42,0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s * 96, -44); ctx.lineTo(s * 118, -44);
      ctx.moveTo(s * 96, -34); ctx.lineTo(s * 118, -34);
      ctx.stroke();
    }

    // Fuselage: teardrop hull over the wing centre, amber cheatline, glass
    // canopy, cabin windows, registration and antenna. Drawn last, on top.
    const hullGrad = ctx.createLinearGradient(-48, 0, 48, 0);
    hullGrad.addColorStop(0, '#bfae8a');
    hullGrad.addColorStop(0.42, '#fbf3df');
    hullGrad.addColorStop(0.72, '#ecdcba');
    hullGrad.addColorStop(1, '#a8946f');
    ctx.beginPath();
    ctx.moveTo(0, -168);
    ctx.bezierCurveTo(30, -150, 44, -104, 45, -52);
    ctx.bezierCurveTo(46, 6, 34, 74, 14, 118);
    ctx.lineTo(-14, 118);
    ctx.bezierCurveTo(-34, 74, -46, 6, -45, -52);
    ctx.bezierCurveTo(-44, -104, -30, -150, 0, -168);
    ctx.closePath();
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // Amber cheatline sweeping along the hull.
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 40, -96);
      ctx.bezierCurveTo(s * 45, -30, s * 36, 50, s * 15, 112);
      ctx.lineTo(s * 9, 112);
      ctx.bezierCurveTo(s * 28, 46, s * 36, -34, s * 31, -92);
      ctx.closePath();
      ctx.fillStyle = '#ffb454';
      ctx.fill();
    }
    // Canopy glass with a sky reflection streak and frame bars.
    const glassGrad = ctx.createLinearGradient(-30, -140, 30, -60);
    glassGrad.addColorStop(0, '#9fd8dd');
    glassGrad.addColorStop(0.45, '#2c5a68');
    glassGrad.addColorStop(1, '#122b38');
    ctx.beginPath();
    ctx.moveTo(0, -146);
    ctx.bezierCurveTo(24, -134, 32, -104, 30, -72);
    ctx.bezierCurveTo(18, -60, -18, -60, -30, -72);
    ctx.bezierCurveTo(-32, -104, -24, -134, 0, -146);
    ctx.closePath();
    ctx.fillStyle = glassGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(11,29,42,0.75)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -146); ctx.lineTo(0, -64);
    ctx.moveTo(-30, -96); ctx.quadraticCurveTo(0, -84, 30, -96);
    ctx.strokeStyle = 'rgba(11,29,42,0.5)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(-13, -118, 7, 17, 0.35, 0, TAU);
    ctx.fillStyle = 'rgba(255,243,214,0.55)';
    ctx.fill();
    // Cabin windows and door outline.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        ellipse(s * 38, -34 + i * 30, 5.5, 8, '#1d4250');
        ellipse(s * 36.5, -37 + i * 30, 2, 3, 'rgba(190,230,235,0.8)');
      }
    }
    ctx.strokeStyle = 'rgba(11,29,42,0.35)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-40, -52, 17, 58);
    // Registration on the rear hull and a wire antenna to the tail.
    ctx.fillStyle = '#22303c';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('KALA-9', 0, 92);
    ctx.strokeStyle = 'rgba(11,29,42,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -52); ctx.lineTo(0, -66);
    ctx.moveTo(0, -66); ctx.lineTo(0, 126);
    ctx.stroke();
    ellipse(0, -68, 3, 4, '#22303c');
    ctx.restore();
  }

  // Cockpit: windshield frame, glareshield and a lit six-pack of round gauges
  // with needles, a throttle quadrant, warning lamps and the yoke. The scene
  // behind it is the same projected world, seen from the pilot seat.
  function drawCockpit(plane, time) {
    const ink = '#0b1d2a';
    // Windshield pillars and header.
    ctx.fillStyle = '#12242f';
    ctx.beginPath();
    ctx.moveTo(0, 0); ctx.lineTo(150, 0); ctx.lineTo(96, 470); ctx.lineTo(0, 560);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(W, 0); ctx.lineTo(W - 150, 0); ctx.lineTo(W - 96, 470); ctx.lineTo(W, 560);
    ctx.closePath(); ctx.fill();
    ctx.fillRect(0, 0, W, 34);
    ctx.fillStyle = '#ffb454';
    ctx.fillRect(0, 34, W, 3);
    // Centre post.
    ctx.fillStyle = '#12242f';
    ctx.fillRect(W / 2 - 5, 34, 10, 215);

    // Glareshield and main panel.
    const panelY = 448;
    const panelGrad = ctx.createLinearGradient(0, panelY, 0, H);
    panelGrad.addColorStop(0, '#1d3442');
    panelGrad.addColorStop(0.18, '#142836');
    panelGrad.addColorStop(1, '#0a1a26');
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, panelY + 46);
    ctx.quadraticCurveTo(W / 2, panelY - 34, W, panelY + 46);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fillStyle = panelGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,180,84,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, panelY + 46);
    ctx.quadraticCurveTo(W / 2, panelY - 34, W, panelY + 46);
    ctx.stroke();
    // Panel screws and placard.
    ctx.fillStyle = '#5e7482';
    for (const [sx, sy] of [[36, 520], [W - 36, 520], [36, 692], [W - 36, 692]]) {
      ctx.beginPath(); ctx.arc(sx, sy, 4, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = '#9fb6c3';
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('KALA-9 · SENJA ARCHIPELAGO', 54, 500);

    const kt = plane.speed * 1.944;
    const ft = Math.max(0, (plane.y - 16) * 3.281);
    const hdg = ((plane.heading * 180) / Math.PI % 360 + 360) % 360;
    const vsi = plane.verticalSpeed * 196.85;
    gauge(238, 592, 58, 'AIRSPEED', 'KT', kt, 0, 160, [0, 40, 80, 120, 160], Math.round(kt));
    attitudeGauge(400, 592, 58, plane);
    gauge(562, 592, 58, 'ALTITUDE', 'FT', ft % 1000, 0, 1000, [0, 200, 400, 600, 800], Math.round(ft));
    turnGauge(724, 592, 58, plane);
    gauge(886, 592, 58, 'HEADING', 'DEG', hdg, 0, 360, [0, 90, 180, 270], String(Math.round(hdg)).padStart(3, '0'));
    gauge(1048, 592, 58, 'VERT SPEED', 'FPM', clamp(vsi, -1500, 1500), -1500, 1500, [-1000, 0, 1000], Math.round(vsi / 10) * 10);

    // Warning and status lamps flanking the six-pack.
    lamp(96, 528, 'STALL', plane.stalled && Math.sin(time * 9) > -0.2, '#ff5a4e');
    lamp(96, 562, 'GEAR', plane.gearDown, '#3ee08a');
    lamp(96, 596, plane.gearDown ? 'DOWN' : 'UP', !plane.gearDown, '#ffb454');
    lamp(1186, 528, 'FLAP ' + ['UP', 'APP', 'LAND'][plane.flaps], plane.flaps > 0, '#37d0c4');
    lamp(1186, 562, 'FUEL', plane.fuel < 22 && Math.sin(time * 6) > -0.3, '#ffb454');
    lamp(1186, 596, 'TRIM', Math.abs(plane.trim) > 0.04, '#9fb6c3');

    // Throttle quadrant with lever, right of the yoke.
    ctx.fillStyle = '#0a1a26';
    roundRect(1104, 622, 112, 88, 12); ctx.fill();
    ctx.strokeStyle = 'rgba(159,182,195,0.45)';
    ctx.lineWidth = 1.6;
    roundRect(1104, 622, 112, 88, 12); ctx.stroke();
    ctx.fillStyle = '#9fb6c3';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('THROTTLE', 1160, 642);
    ctx.strokeStyle = '#41586a';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(1160, 698); ctx.lineTo(1160, 652); ctx.stroke();
    const leverY = 698 - plane.throttle * 42;
    ctx.fillStyle = '#ffb454';
    roundRect(1136, leverY - 11, 48, 22, 9); ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillText(Math.round(plane.throttle * 100) + '%', 1160, leverY + 5);

    // Yoke: turns with roll, pushes and pulls with pitch.
    ctx.save();
    ctx.translate(W / 2, 672 + plane.pitch * 36);
    ctx.rotate(plane.roll * 0.85);
    ctx.strokeStyle = '#0d1c28';
    ctx.lineWidth = 17;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-118, -34);
    ctx.quadraticCurveTo(-104, 22, -34, 26);
    ctx.lineTo(34, 26);
    ctx.quadraticCurveTo(104, 22, 118, -34);
    ctx.stroke();
    ctx.strokeStyle = '#2c465a';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-118, -34);
    ctx.quadraticCurveTo(-104, 22, -34, 26);
    ctx.lineTo(34, 26);
    ctx.quadraticCurveTo(104, 22, 118, -34);
    ctx.stroke();
    ctx.fillStyle = '#ffb454';
    ctx.beginPath(); ctx.arc(0, 24, 17, 0, TAU); ctx.fill();
    ctx.fillStyle = ink;
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('K9', 0, 29);
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function lamp(x, y, label, lit, colour) {
    ctx.fillStyle = lit ? colour : 'rgba(65,88,106,0.5)';
    if (lit) { ctx.shadowColor = colour; ctx.shadowBlur = 13; }
    ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = lit ? '#f4ead8' : '#7d95a5';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.textAlign = x < W / 2 ? 'left' : 'right';
    ctx.fillText(label, x < W / 2 ? x + 16 : x - 16, y + 5);
  }

  // One round steam gauge: bezel, tick ring, needle, digital window, label.
  function gauge(cx, cy, r, label, unit, value, min, max, marks, digital) {
    ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, TAU);
    ctx.fillStyle = '#060f16'; ctx.fill();
    ctx.strokeStyle = '#41586a'; ctx.lineWidth = 2.4; ctx.stroke();
    const face = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, 6, cx, cy, r);
    face.addColorStop(0, '#22384a');
    face.addColorStop(1, '#0d1e2c');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = face; ctx.fill();
    const angleFor = (v) => Math.PI * 0.75 + ((v - min) / (max - min)) * Math.PI * 1.5;
    ctx.strokeStyle = '#cfe0ea';
    ctx.fillStyle = '#cfe0ea';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i <= 20; i++) {
      const v = min + ((max - min) * i) / 20;
      const a = angleFor(v);
      const long = i % 5 === 0;
      ctx.lineWidth = long ? 2.6 : 1.3;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - (long ? 13 : 8)), cy + Math.sin(a) * (r - (long ? 13 : 8)));
      ctx.lineTo(cx + Math.cos(a) * (r - 3), cy + Math.sin(a) * (r - 3));
      ctx.stroke();
    }
    for (const mark of marks) {
      const a = angleFor(mark);
      ctx.fillText(String(mark), cx + Math.cos(a) * (r - 26), cy + Math.sin(a) * (r - 26) + 4.5);
    }
    const na = angleFor(clamp(value, min, max));
    ctx.strokeStyle = '#ffb454';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 12, cy - Math.sin(na) * 12);
    ctx.lineTo(cx + Math.cos(na) * (r - 9), cy + Math.sin(na) * (r - 9));
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 6.5, 0, TAU);
    ctx.fillStyle = '#ffb454'; ctx.fill();
    // Digital window and label: instruments that look flown, not drawn.
    ctx.fillStyle = 'rgba(4,12,18,0.88)';
    roundRect(cx - 34, cy + r * 0.34, 68, 24, 5); ctx.fill();
    ctx.strokeStyle = 'rgba(55,208,196,0.55)';
    ctx.lineWidth = 1.2;
    roundRect(cx - 34, cy + r * 0.34, 68, 24, 5); ctx.stroke();
    ctx.fillStyle = '#37d0c4';
    ctx.font = '800 17px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillText(String(digital), cx, cy + r * 0.34 + 18);
    ctx.fillStyle = '#f4ead8';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText(label, cx, cy - r - 15);
    ctx.fillStyle = '#9fb6c3';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(unit, cx, cy + r * 0.08);
    // Glass highlight.
    ctx.beginPath();
    ctx.ellipse(cx - r * 0.34, cy - r * 0.44, r * 0.42, r * 0.2, -0.6, 0, TAU);
    ctx.fillStyle = 'rgba(220,240,248,0.10)';
    ctx.fill();
  }

  function attitudeGauge(cx, cy, r, plane) {
    ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, TAU);
    ctx.fillStyle = '#060f16'; ctx.fill();
    ctx.strokeStyle = '#41586a'; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.roll);
    const horizonY = plane.pitch * r * 1.7;
    ctx.fillStyle = '#3d7ea6';
    ctx.fillRect(-r * 1.4, -r * 1.4, r * 2.8, r * 1.4 + horizonY);
    ctx.fillStyle = '#8a5f3a';
    ctx.fillRect(-r * 1.4, horizonY, r * 2.8, r * 1.4);
    ctx.strokeStyle = '#f4ead8';
    ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-r * 1.4, horizonY); ctx.lineTo(r * 1.4, horizonY); ctx.stroke();
    ctx.lineWidth = 1.6;
    for (const step of [-0.32, -0.16, 0.16, 0.32]) {
      const y = horizonY - step * r * 1.7;
      ctx.beginPath(); ctx.moveTo(-17, y); ctx.lineTo(17, y); ctx.stroke();
    }
    ctx.restore();
    // Fixed aircraft symbol and bank pointer.
    ctx.strokeStyle = '#ffb454';
    ctx.lineWidth = 4.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 11, cy); ctx.lineTo(cx - 11, cy + 8);
    ctx.moveTo(cx + 34, cy); ctx.lineTo(cx + 11, cy); ctx.lineTo(cx + 11, cy + 8);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, TAU);
    ctx.fillStyle = '#ffb454'; ctx.fill();
    ctx.fillStyle = '#f4ead8';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ATTITUDE', cx, cy - r - 16);
    const bankA = -Math.PI / 2 - plane.roll;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(bankA) * (r - 4), cy + Math.sin(bankA) * (r - 4));
    ctx.lineTo(cx + Math.cos(bankA + 0.1) * (r - 15), cy + Math.sin(bankA + 0.1) * (r - 15));
    ctx.lineTo(cx + Math.cos(bankA - 0.1) * (r - 15), cy + Math.sin(bankA - 0.1) * (r - 15));
    ctx.closePath();
    ctx.fillStyle = '#ffb454'; ctx.fill();
  }

  function turnGauge(cx, cy, r, plane) {
    ctx.beginPath(); ctx.arc(cx, cy, r + 7, 0, TAU);
    ctx.fillStyle = '#060f16'; ctx.fill();
    ctx.strokeStyle = '#41586a'; ctx.lineWidth = 2.4; ctx.stroke();
    const face = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, 6, cx, cy, r);
    face.addColorStop(0, '#22384a');
    face.addColorStop(1, '#0d1e2c');
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
    ctx.fillStyle = face; ctx.fill();
    ctx.fillStyle = '#f4ead8';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('TURN', cx, cy - r * 0.55);
    ctx.fillStyle = '#9fb6c3';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText('L        R', cx, cy - r * 0.55 + 16);
    // Miniature aircraft banking with the turn, plus slip ball.
    ctx.save();
    ctx.translate(cx, cy - 4);
    ctx.rotate(plane.roll * 0.8);
    ctx.fillStyle = '#ffb454';
    ctx.fillRect(-38, -3, 76, 6);
    ctx.fillRect(-4, -16, 8, 30);
    ctx.restore();
    ctx.strokeStyle = 'rgba(207,224,234,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy + r * 0.52, 30, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    const ballX = cx + clamp(plane.roll, -1, 1) * 24;
    ctx.beginPath(); ctx.arc(ballX, cy + r * 0.52 + 8, 7, 0, TAU);
    ctx.fillStyle = '#37d0c4'; ctx.fill();
  }

  return { placeCamera, project, drawSky, drawSea, drawClouds, drawIslands, drawRunway, drawLandmarks, drawRings, drawBirds, drawRain, drawAircraft, drawCockpit, cam, ctx, W, H };
}
