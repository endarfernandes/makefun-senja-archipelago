// missions.js — the three sorties: dawn speed run, dusk crosswind precision,
// night-storm fuel economy. Ring courses, wind, fuel, landing grades and scoring.
// A sortie is always the same shape: take off north from Senja Strip, fly every
// ring in order, then land back on the strip. What changes is the sky and the wind.

export const ROUTES = [
  {
    id: 'dawn', name: 'ROUTE 1 · DAWN CALM', goal: 'SPEED RUN', sky: 'dawn',
    brief: 'Still air over glassy water. Six rings, a full tank: how fast can you thread the chain?',
    wind: { x: -1.2, z: -0.8, gust: 0.4, label: 'CALM · 3 KT NE' },
    fuel: 100, fuelBurn: 1, parTime: 150,
    rings: [
      [0, 950, 150], [850, 1550, 190], [1650, 800, 210],
      [1500, -350, 190], [650, -1150, 160], [0, -1250, 125],
    ],
  },
  {
    id: 'dusk', name: 'ROUTE 2 · DUSK CROSSWIND', goal: 'PRECISION', sky: 'dusk',
    brief: 'A steady westerly shoves you off every gate. Crab the final, kick her straight, grease it on.',
    wind: { x: 6.8, z: 0.6, gust: 1.6, label: 'CROSSWIND · 14 KT W' },
    fuel: 86, fuelBurn: 1.05, parTime: 210,
    rings: [
      [0, 1000, 160], [-950, 1650, 205], [-1550, 650, 225], [-1150, -600, 200],
      [-250, -1500, 175], [800, -1750, 195], [1450, -750, 215], [0, -1300, 125],
    ],
  },
  {
    id: 'night', name: 'ROUTE 3 · NIGHT STORM', goal: 'FUEL ECONOMY', sky: 'night',
    brief: 'Gusting dark, ten rings, a lean tank. Every second at full throttle is borrowed.',
    wind: { x: 7.5, z: 6.0, gust: 4.6, label: 'STORM · 20 KT SW GUSTING' },
    fuel: 60, fuelBurn: 1.16, parTime: 280,
    rings: [
      [0, 1050, 170], [1000, 1750, 230], [1900, 900, 260], [2100, -200, 240],
      [1300, -1400, 220], [200, -1950, 190], [-900, -1650, 210], [-1750, -500, 235],
      [-1600, 850, 250], [0, -1350, 130],
    ],
  },
];

export const RING_RADIUS = 58;

// Build ring objects with a facing normal: each gate faces the next waypoint,
// the last one faces the runway threshold so the course delivers you to final.
export function buildCourse(route) {
  return route.rings.map(([x, z, y], i) => {
    const next = route.rings[i + 1] ?? [0, -360, 60];
    const dx = next[0] - x, dz = next[1] - z;
    const len = Math.hypot(dx, dz) || 1;
    return {
      index: i, x, z, y, radius: RING_RADIUS,
      nx: dx / len, nz: dz / len, passed: false, missedFlash: 0,
    };
  });
}

// A ring counts when the aircraft crosses its plane inside the rim, either
// direction of travel through the gate being the course direction in practice.
export function ringCrossing(prev, pos, ring) {
  const side = (p) => (p.x - ring.x) * ring.nx + (p.z - ring.z) * ring.nz;
  const before = side(prev), after = side(pos);
  if ((before < 0 && after >= 0) || (before > 0 && after <= 0)) {
    const t = Math.abs(before) / (Math.abs(before) + Math.abs(after) || 1);
    const cx = prev.x + (pos.x - prev.x) * t;
    const cz = prev.z + (pos.z - prev.z) * t;
    const cy = prev.y + (pos.y - prev.y) * t;
    const radial = Math.hypot(cx - ring.x, cz - ring.z, cy - ring.y);
    return { crossed: true, through: radial <= ring.radius, radial };
  }
  return { crossed: false, through: false, radial: Infinity };
}

// Landing grade from the touchdown itself: softness, centreline, speed discipline.
export function landingGrade(touchdown, centrelineOffset) {
  if (!touchdown || touchdown.crash) return { letter: '—', points: 0, note: 'No landing to grade.' };
  let score = 100;
  score -= Math.max(0, touchdown.sink - 0.7) * 13;
  score -= Math.min(34, Math.abs(centrelineOffset) * 1.5);
  score -= Math.max(0, touchdown.speed - 31) * 1.6;
  if (touchdown.surface === 'sea') score -= 22;
  score = Math.max(4, Math.round(score));
  const letter = score >= 88 ? 'S' : score >= 74 ? 'A' : score >= 56 ? 'B' : 'C';
  const note = touchdown.surface === 'sea'
    ? 'Down safe on the water — but the strip was the assignment.'
    : letter === 'S' ? 'Textbook: soft, centred, on speed.'
    : letter === 'A' ? 'A landing to be proud of.'
    : letter === 'B' ? 'Down and stopped. The passengers felt it.'
    : 'Any landing you walk away from…';
  return { letter, points: score * 12, note, score };
}

// The result card's arithmetic, kept honest and itemised.
export function scoreSortie({ ringsFlown, ringsTotal, timeSec, parTime, fuelLeft, hull, grade }) {
  const rows = [
    { label: `RINGS ${ringsFlown}/${ringsTotal}`, points: ringsFlown * 1000 },
    { label: ringsFlown === ringsTotal ? 'FULL COURSE BONUS' : 'COURSE INCOMPLETE', points: ringsFlown === ringsTotal ? 1500 : 0 },
    { label: `TIME ${formatTime(timeSec)} (PAR ${formatTime(parTime)})`, points: Math.max(0, Math.round((parTime - timeSec) * 14)) },
    { label: `FUEL REMAINING ${Math.round(fuelLeft)}%`, points: Math.round(fuelLeft) * 18 },
    { label: `HULL ${Math.round(hull)}%`, points: Math.round(hull) * 6 },
    { label: `LANDING GRADE ${grade.letter}`, points: grade.points },
  ];
  return { rows, total: rows.reduce((sum, row) => sum + row.points, 0) };
}

export function formatTime(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Compass words for the heading readout and the wind callout.
export function compassWord(headingDeg) {
  const words = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return words[Math.round(((headingDeg % 360) + 360) % 360 / 45) % 8];
}
