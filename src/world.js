// The shape of the world: creek, canyon, cliff, cave, outcrop and trail.
// Everything here is plain math so meshes, plant placement and locomotion
// all agree on where the ground is.

import { noise2, fbm, clamp, lerp, smoothstep } from './noise.js';

export const WATER_Y = 0;
export const WORLD_HALF = 150; // terrain spans -150..150 on x and z

// Cave: the creek comes out of a limestone cliff at CAVE_Z and runs south (+z).
export const CAVE_Z = -37;
export const CAVE_END_Z = -62;
export const CAVE_HALF_WIDTH = 5.2; // half width of the arch at water level
export const CAVE_HEIGHT = 7.6; // height of the arch above the water

export function creekX(z) {
  const zc = Math.max(z, -35);
  return 5 * Math.sin(zc * 0.035 + 0.6) + 2.5 * Math.sin(zc * 0.09 + 1.3);
}

export function creekHalfWidth(z) {
  return lerp(3.4 + 0.6 * noise2(z * 0.05, 3.7), 2.9, cliffAmount(z));
}

// How strongly the north cliff (the hill the cave goes into) rises at z.
export function cliffAmount(z) {
  return smoothstep(-32, -38.5, z);
}

function rimHeight(x, z) {
  return 7 + 2.2 * fbm(x * 0.012 + 3.1, z * 0.012 - 1.7, 3) + 0.6 * noise2(x * 0.08, z * 0.08);
}

// Distances (from the creek centreline) where the bank and wall start and end on each side.
function canyonEdges(z, side) {
  const W = creekHalfWidth(z);
  const B = 2.0 + 1.4 * (0.5 + 0.5 * noise2(z * 0.045, side * 11.3));
  const wallW = 3.2 + 2.2 * (0.5 + 0.5 * noise2(z * 0.03 + 40, side * 5.1));
  let e0 = W + B;
  let e1 = e0 + wallW;
  // Inside the hill the walls hug the cave block so the cliff looks solid.
  const c = cliffAmount(z);
  e0 = lerp(e0, 7.2, c);
  e1 = lerp(e1, 8.6, c);
  return { W, e0, e1 };
}

// Ledgy profile for limestone walls: flat beds with steep risers between them.
function terrace(t) {
  const steps = 3;
  const s = t * steps;
  const f = Math.floor(s);
  const r = s - f;
  const stepped = (f + smoothstep(0.45, 1.0, r)) / steps;
  return lerp(t, Math.min(stepped, 1), 0.75);
}

// Raw terrain height (no outcrop).
export function terrainH(x, z) {
  const cx = creekX(z);
  const dx = x - cx;
  const side = dx >= 0 ? 1 : -1;
  const d = Math.abs(dx);
  const { W, e0, e1 } = canyonEdges(z, side);
  const cliff = cliffAmount(z) * (15 + 3 * noise2(x * 0.06, 2.2));
  const rim = rimHeight(x, z) + cliff;

  if (d < W) {
    const t = d / W;
    return -1.8 * (1 - t * t) - 0.15 + 0.15 * noise2(x * 0.5, z * 0.5);
  }
  if (d < e0) {
    // gravel bank / shelf beside the water
    const t = (d - W) / (e0 - W);
    return lerp(-0.15, 0.55, smoothstep(0, 1, t)) + 0.12 * noise2(x * 0.7, z * 0.7);
  }
  if (d < e1) {
    const t = (d - e0) / (e1 - e0);
    return lerp(0.55, rim, terrace(t)) + 0.25 * noise2(x * 0.4, z * 0.4) * Math.sin(t * Math.PI);
  }
  // forest floor above the canyon, rising gently away from it
  const away = d - e1;
  const rise = 0.05 * Math.max(0, away - 10) + 0.0004 * Math.max(0, away - 40) ** 2;
  const bumps = 0.5 * fbm(x * 0.09, z * 0.09, 2) * smoothstep(0, 3, away);
  return rim + rise + bumps;
}

// ---------------------------------------------------------------- outcrop
// A limestone prominence that juts out from the east rim over the creek.
const OUTCROP_Z = -12;
const OUTCROP_X = creekX(OUTCROP_Z) + 7.0;
export const OUTCROP = {
  x: OUTCROP_X,
  z: OUTCROP_Z,
  // a little proud of the canyon rim behind it, so it reads as a prominence
  top: Math.max(terrainH(OUTCROP_X + 5, OUTCROP_Z), terrainH(OUTCROP_X + 4, OUTCROP_Z - 3), terrainH(OUTCROP_X + 4, OUTCROP_Z + 3)) + 0.45,
  bottom: -0.6,
  rTop: 4.3,
  rBottom: 2.4,
};

export function outcropRadius(theta, y) {
  const t = clamp((y - OUTCROP.bottom) / (OUTCROP.top - OUTCROP.bottom), 0, 1);
  const base = lerp(OUTCROP.rBottom, OUTCROP.rTop, Math.pow(t, 0.6));
  const n = noise2(Math.cos(theta) * 1.6 + 5, Math.sin(theta) * 1.6 + y * 0.35);
  return base * (1 + 0.16 * n);
}

export function inOutcrop(x, z, margin = 0) {
  const dx = x - OUTCROP.x;
  const dz = z - OUTCROP.z;
  const r = Math.hypot(dx, dz);
  if (r > OUTCROP.rTop * 1.3) return false;
  return r < outcropRadius(Math.atan2(dz, dx), OUTCROP.top) - margin;
}

// ---------------------------------------------------------------- trail
const O = OUTCROP;
export const TRAILS = [
  // from the outcrop east into the forest
  [
    [O.x - 0.5, O.z + 0.5],
    [O.x + 5, O.z + 0.5],
    [O.x + 10, O.z + 3],
    [O.x + 16, O.z + 9],
    [O.x + 21, O.z + 17],
    [O.x + 24, O.z + 28],
    [O.x + 31, O.z + 38],
    [O.x + 40, O.z + 46],
    [O.x + 52, O.z + 50],
  ],
  // north along the rim toward the cliff above the cave
  [
    [O.x + 8, O.z + 1.5],
    [creekX(-25) + 13, -25],
    [creekX(-30) + 14, -30.5],
  ],
];

function segDist(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const t = clamp(((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz), 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

export function trailDist(x, z) {
  let best = Infinity;
  for (const pts of TRAILS) {
    for (let i = 0; i < pts.length - 1; i++) {
      const d = segDist(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < best) best = d;
    }
  }
  return best;
}

// ---------------------------------------------------------------- ground queries
export function groundY(x, z) {
  const h = terrainH(x, z);
  if (inOutcrop(x, z)) return Math.max(h, OUTCROP.top);
  return h;
}

export function groundNormalY(x, z, e = 0.35) {
  const hx = groundY(x + e, z) - groundY(x - e, z);
  const hz = groundY(x, z + e) - groundY(x, z - e);
  const nx = -hx / (2 * e);
  const nz = -hz / (2 * e);
  return 1 / Math.sqrt(nx * nx + nz * nz + 1);
}

export function inCave(x, z) {
  return z < CAVE_Z + 0.3 && z > CAVE_END_Z + 2 && Math.abs(x - creekX(z)) < CAVE_HALF_WIDTH - 0.45;
}

// Can a person stand here? Used for teleport and stick movement.
export function isWalkable(x, z) {
  if (Math.abs(x) > WORLD_HALF - 8 || Math.abs(z) > WORLD_HALF - 8) return false;
  if (z < CAVE_Z + 0.3 && !inCave(x, z)) return false; // the cliff and the rock over the cave
  const y = groundY(x, z);
  if (y < WATER_Y - 0.4) return false; // too deep to wade
  if (inOutcrop(x, z, 0.25)) return true;
  return groundNormalY(x, z) > 0.7;
}
