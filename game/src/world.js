// world.js — the seeded archipelago: island heightfield, sea level, runway strip,
// lighthouse and village landmarks, cloud field and the three skies (dawn/dusk/night).
// Pure data and maths, no drawing: render.js paints what this module describes.
// Coordinates: metres, x east, z north, y up. Heading 0 = north (+z), 90 = east (+x).

export const SEA_LEVEL = 0;

// The home strip: a lit runway along the north-south spine of the home island.
export const RUNWAY = {
  x: 0, zMin: -360, zMax: 360, halfWidth: 23, elevation: 16,
  headingDeg: 0, name: 'SENJA STRIP 36',
};

// Hand-placed islands so every route flies a recognisable chain; seeded noise
// roughens each cone into ridges. h = summit height in metres.
const ISLANDS = [
  { x: 0, z: 0, r: 980, h: 66, name: 'Pulau Senja' },
  { x: 1550, z: 950, r: 640, h: 128, name: 'Pulau Kala' },
  { x: -1450, z: 1550, r: 540, h: 98, name: 'Pulau Rintik' },
  { x: 2400, z: -650, r: 720, h: 146, name: 'Pulau Bara' },
  { x: -2200, z: -950, r: 660, h: 112, name: 'Pulau Ombak' },
  { x: 650, z: 2700, r: 580, h: 108, name: 'Pulau Utara' },
  { x: -750, z: -2500, r: 620, h: 92, name: 'Pulau Selatan' },
  { x: 3350, z: 1900, r: 820, h: 158, name: 'Pulau Jauh' },
  { x: -3450, z: 650, r: 780, h: 134, name: 'Pulau Barat' },
  { x: 1500, z: -2700, r: 700, h: 118, name: 'Pulau Timur' },
  { x: -600, z: 3600, r: 760, h: 126, name: 'Pulau Kabut' },
  { x: 900, z: -3900, r: 840, h: 140, name: 'Pulau Dalam' },
];

// Deterministic PRNG (mulberry32) so a seed always builds the same archipelago.
export function seededRandom(seed) {
  let a = (seed >>> 0) || 1;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise from an integer lattice hash: ridges without a texture.
function latticeNoise(x, z, seed) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const hash = (i, j) => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function makeWorld(seed = 7) {
  const rand = seededRandom(seed * 7919 + 13);
  const islands = ISLANDS.map((isle, i) => ({ ...isle, phase: rand() * Math.PI * 2, index: i }));
  // Village lights cluster on the home island's east shore; lighthouse on the NW point.
  const village = [];
  for (let i = 0; i < 46; i++) {
    village.push({ x: 430 + (rand() - 0.5) * 300, z: -260 + (rand() - 0.5) * 340, warm: rand() });
  }
  const clouds = [];
  for (let i = 0; i < 42; i++) {
    const ang = rand() * Math.PI * 2, dist = 1400 + rand() * 5200;
    clouds.push({
      x: Math.sin(ang) * dist, z: Math.cos(ang) * dist,
      y: 330 + rand() * 260, scale: 260 + rand() * 480, puff: 0.6 + rand() * 0.7,
    });
  }
  return {
    seed, islands, village, clouds,
    lighthouse: { x: -585, z: 585 },
    windsock: { x: 64, z: -300 },
    hangar: { x: 120, z: -330 },
  };
}

// Terrain height in metres at a point. Island cones with ridge noise, a flattened
// bench for the runway, and open sea (0) everywhere else.
export function terrainHeight(world, x, z) {
  let height = 0;
  for (const isle of world.islands) {
    const dx = x - isle.x, dz = z - isle.z;
    const dist = Math.hypot(dx, dz);
    if (dist > isle.r) continue;
    const t = dist / isle.r;
    const cone = Math.pow(Math.cos(t * Math.PI) * 0.5 + 0.5, 1.35);
    const ridge = latticeNoise(x / 210 + isle.index * 17, z / 210, world.seed) * 0.55
      + latticeNoise(x / 74, z / 74 + isle.index * 9, world.seed + 3) * 0.22;
    const shaped = isle.h * cone * (0.72 + ridge * (1 - t));
    if (shaped > height) height = shaped;
  }
  // Runway bench: blend the home island down to strip elevation near the centreline.
  const benchX = Math.abs(x), benchZ = Math.abs(z);
  if (benchX < 135 && benchZ < 510) {
    const fx = smoothstep(135, 48, benchX), fz = smoothstep(510, 405, benchZ);
    const blend = Math.min(fx, fz);
    height = height * (1 - blend) + RUNWAY.elevation * blend;
  }
  return height;
}

function smoothstep(edge0, edge1, value) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// What the wheels (or floats) meet at a point: strip, dry land, or sea.
export function surfaceAt(world, x, z) {
  if (Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth && z >= RUNWAY.zMin && z <= RUNWAY.zMax) return 'runway';
  return terrainHeight(world, x, z) > 1.2 ? 'land' : 'sea';
}

// One sky per route time of day. Sun azimuth/elevation place the glitter path on
// the sea; fog colour is what distant islands melt into.
export const SKIES = {
  dawn: {
    label: 'DAWN', sunAzimuthDeg: 78, sunElevationDeg: 9,
    zenith: '#2e5f7a', mid: '#7fb0b8', horizon: '#f7c98b', sunCore: '#fff3d6', sunGlow: '#ffb454',
    seaNear: '#1d5a66', seaFar: '#7fb0b8', glitter: '#ffd9a0', fog: '#c9b490',
    landLow: '#3f6b4f', landHigh: '#8a7a52', landShade: '#27473c', beach: '#d9bd8a',
    cloudLit: '#ffe3c2', cloudShade: '#8fb4bd', ambient: 0.92, stars: 0,
  },
  dusk: {
    label: 'DUSK', sunAzimuthDeg: 288, sunElevationDeg: 6,
    zenith: '#1d3557', mid: '#7a5a7e', horizon: '#ff9e5e', sunCore: '#ffe9c4', sunGlow: '#ff8c42',
    seaNear: '#1d4a5e', seaFar: '#8a6a7e', glitter: '#ffb454', fog: '#a87a72',
    landLow: '#3a5f47', landHigh: '#7d6a4a', landShade: '#1e382e', beach: '#cfa87c',
    cloudLit: '#ffb98a', cloudShade: '#5d5a7e', ambient: 0.8, stars: 0.25,
  },
  night: {
    label: 'NIGHT', sunAzimuthDeg: 300, sunElevationDeg: -4,
    zenith: '#060d1a', mid: '#12283e', horizon: '#2c4a5e', sunCore: '#dfe9f2', sunGlow: '#7fa8c4',
    seaNear: '#0a2436', seaFar: '#1d3d52', glitter: '#bcd6e8', fog: '#16283a',
    landLow: '#1c3529', landHigh: '#3d4438', landShade: '#101f1a', beach: '#5e5a4a',
    cloudLit: '#33506a', cloudShade: '#101e2e', ambient: 0.52, stars: 1,
  },
};
