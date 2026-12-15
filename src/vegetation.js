import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  groundY,
  groundNormalY,
  creekX,
  trailDist,
  inOutcrop,
  OUTCROP,
  CAVE_Z,
  WATER_Y,
  WORLD_HALF,
  terrainH,
  BOULDERS,
} from './world.js';
import { mulberry32, noise2, fbm, smoothstep } from './noise.js';

export const wind = { value: 0 };

// Adds a gentle wind sway (bigger higher up the model) to a built-in material.
export function addSway(material, amp) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = wind;
    shader.vertexShader =
      'uniform float uTime;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        #else
          vec3 ip = vec3(0.0);
        #endif
        float sw = sin(uTime * 1.6 + ip.x * 0.37 + ip.z * 0.29) + 0.4 * sin(uTime * 3.1 + ip.z * 0.7);
        float hy = max(position.y, 0.0);
        transformed.x += sw * ${amp.toFixed(5)} * hy * hy;
        transformed.z += sw * ${(amp * 0.6).toFixed(5)} * hy * hy;`
      );
    // foliage normals point up; keep both faces lit like the top so blades never go black
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', '')
    );
  };
  return material;
}

function paint(geo, fn) {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    fn(c, pos.getX(i), pos.getY(i), pos.getZ(i), i);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function solid(geo, color) {
  const c = new THREE.Color(color);
  return paint(geo.index ? geo.toNonIndexed() : geo, (o) => o.copy(c));
}

// ------------------------------------------------------------------ geometry builders
function makeFir(rnd, { height, tiers, spread, droop = 0.35, palette = ['#174f3a', '#23704a', '#3c9655'] }) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.06, 0.22, height, 6, 1, true);
  trunk.translate(0, height / 2, 0);
  parts.push(solid(trunk, '#5a4030'));

  const [dark, mid, light] = palette.map((c) => new THREE.Color(c));
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const y = height * (0.3 + 0.66 * t);
    const r = spread * (1 - 0.82 * t) * (0.85 + 0.3 * rnd());
    const h = 1.1 - 0.4 * t;
    const segs = 8;
    const cone = new THREE.ConeGeometry(r, h, segs, 1, true).toNonIndexed();
    const pos = cone.attributes.position;
    for (let k = 0; k < pos.count; k++) {
      const vy = pos.getY(k);
      if (vy < 0) {
        // spiky, drooping branch tips
        const a = Math.atan2(pos.getZ(k), pos.getX(k));
        const idx = Math.round(((a + Math.PI) / (Math.PI * 2)) * segs) % segs;
        const long = idx % 2 === 0 ? 1.0 : 0.55;
        pos.setX(k, pos.getX(k) * long);
        pos.setZ(k, pos.getZ(k) * long);
        pos.setY(k, vy - droop * r * long);
      }
    }
    cone.rotateY(rnd() * Math.PI);
    cone.translate(0, y, 0);
    paint(cone, (c, x, yy) => {
      const k = yy > y ? 1 : 0;
      c.copy(dark).lerp(k ? light : mid, k ? 0.6 + 0.4 * t : 0.3 + 0.4 * t);
    });
    parts.push(cone);
  }
  const tip = new THREE.ConeGeometry(0.12, 1.4, 5).toNonIndexed();
  tip.translate(0, height + 0.5, 0);
  parts.push(solid(tip, '#2d7a4a'));
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

function makeSnag(rnd, height) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.05, 0.2, height, 5, 1, true);
  trunk.translate(0, height / 2, 0);
  parts.push(solid(trunk, '#6b5a4c'));
  for (let i = 0; i < 7; i++) {
    const y = height * (0.35 + 0.6 * rnd());
    const len = 0.6 + rnd() * 1.0;
    const b = new THREE.CylinderGeometry(0.015, 0.04, len, 3, 1, true);
    b.translate(0, len / 2, 0);
    b.rotateZ(1.0 + rnd() * 0.6);
    b.rotateY(rnd() * Math.PI * 2);
    b.translate(0, y, 0);
    parts.push(solid(b, '#7a6a5c'));
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

function makeGrassClump(rnd) {
  const positions = [];
  const colors = [];
  const base = new THREE.Color('#3d8c27');
  const tip = new THREE.Color('#b6e04a');
  const blades = 7;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2 + rnd() * 0.5;
    const h = 0.3 + rnd() * 0.32;
    const lean = 0.12 + rnd() * 0.2;
    const r0 = 0.04;
    const w = 0.045;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const px = -cz;
    const pz = cx;
    positions.push(
      cx * r0 + px * w, 0, cz * r0 + pz * w,
      cx * r0 - px * w, 0, cz * r0 - pz * w,
      cx * (r0 + lean), h, cz * (r0 + lean)
    );
    for (const c of [base, base, tip]) colors.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  // point the normals up so both faces light like the ground they grow from
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.3, 1, n.getZ(i) * 0.3);
  return g;
}

function makeLeafy(rnd) {
  // broad strappy leaves arching out from the centre
  const positions = [];
  const colors = [];
  const base = new THREE.Color('#2f7a2c');
  const midC = new THREE.Color('#6abb36');
  const tipC = new THREE.Color('#9ad548');
  const leaves = 7;
  for (let i = 0; i < leaves; i++) {
    const a = (i / leaves) * Math.PI * 2 + rnd() * 0.4;
    const len = 0.55 + rnd() * 0.35;
    const w = 0.09 + rnd() * 0.04;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const px = -cz;
    const pz = cx;
    const midR = len * 0.5;
    const midY = 0.32 + rnd() * 0.15;
    const B = [0, 0.02, 0];
    const L = [cx * midR + px * w, midY, cz * midR + pz * w];
    const R = [cx * midR - px * w, midY, cz * midR - pz * w];
    const T = [cx * len, 0.12 + rnd() * 0.1, cz * len];
    positions.push(...B, ...L, ...R, ...R, ...L, ...T);
    for (const c of [base, midC, midC, midC, midC, tipC]) colors.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, n.getX(i) * 0.4, 1, n.getZ(i) * 0.4);
  return g;
}

function makeDaisy() {
  const positions = [];
  const colors = [];
  const white = new THREE.Color('#f7f3ea');
  const blush = new THREE.Color('#e9d6c8');
  const yellow = new THREE.Color('#f2b632');
  const stemC = new THREE.Color('#4e9a2f');
  const headY = 0.32;
  // stem
  positions.push(-0.012, 0, 0, 0.012, 0, 0, 0, headY, 0);
  for (let k = 0; k < 3; k++) colors.push(stemC.r, stemC.g, stemC.b);
  const petals = 11;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const px = -cz;
    const pz = cx;
    const r0 = 0.035;
    const r1 = 0.16;
    const w = 0.028;
    const C0 = [cx * r0, headY, cz * r0];
    const L = [cx * 0.1 + px * w, headY + 0.012, cz * 0.1 + pz * w];
    const R = [cx * 0.1 - px * w, headY + 0.012, cz * 0.1 - pz * w];
    const T = [cx * r1, headY + 0.03, cz * r1];
    positions.push(...C0, ...L, ...R, ...L, ...T, ...R);
    for (const c of [blush, white, white, white, white, white]) colors.push(c.r, c.g, c.b); // C0 L R L T R
  }
  // yellow centre
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    positions.push(0, headY + 0.03, 0, Math.cos(a1) * 0.045, headY + 0.015, Math.sin(a1) * 0.045, Math.cos(a0) * 0.045, headY + 0.015, Math.sin(a0) * 0.045);
    for (let k = 0; k < 3; k++) colors.push(yellow.r, yellow.g, yellow.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const nrm = new Float32Array(positions.length);
  for (let i = 0; i < nrm.length; i += 3) nrm[i + 1] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return g;
}

function makeBoulder(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const n = 1 + 0.22 * noise2(v.x * 1.7 + seed, v.z * 1.7 + v.y * 1.3) + 0.08 * noise2(v.x * 4 + v.y * 3, v.z * 4 - seed);
    v.multiplyScalar(n);
    v.y = v.y * 0.72;
    if (v.y < -0.25) v.y = -0.25 + (v.y + 0.25) * 0.4; // flattish bottom
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  const grey = new THREE.Color('#8c9295');
  const greyD = new THREE.Color('#6a7175');
  const moss = new THREE.Color('#66b236');
  paint(g, (c, x, y, z, i) => {
    c.copy(greyD).lerp(grey, 0.5 + 0.5 * Math.sin(y * 6 + x * 2));
    if (nrm.getY(i) > 0.72 && noise2(x * 2 + seed, z * 2) > -0.2) c.lerp(moss, 0.85);
  });
  return g;
}

function makeLog() {
  const g = new THREE.CylinderGeometry(0.3, 0.36, 1, 7, 1, false).toNonIndexed();
  g.rotateZ(Math.PI / 2);
  const bark = new THREE.Color('#b3a38c');
  const barkD = new THREE.Color('#8a7a66');
  const end = new THREE.Color('#d8c3a0');
  paint(g, (c, x, y, z) => {
    if (Math.abs(x) > 0.49 && Math.hypot(y, z) < 0.3) c.copy(end);
    else c.copy(bark).lerp(barkD, 0.5 + 0.5 * Math.sin(Math.atan2(z, y) * 7));
  });
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ placement
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const sc = new THREE.Vector3();
const p3 = new THREE.Vector3();

function place(mesh, i, x, y, z, rotY, scale, tilt = 0, sy = scale) {
  e.set((Math.random() - 0.5) * tilt, rotY, (Math.random() - 0.5) * tilt);
  q.setFromEuler(e);
  p3.set(x, y, z);
  sc.set(scale, sy, scale);
  m4.compose(p3, q, sc);
  mesh.setMatrixAt(i, m4);
}

function scatter(rnd, count, maxTries, area, accept) {
  const out = [];
  for (let t = 0; t < maxTries && out.length < count; t++) {
    const x = area.x + (rnd() * 2 - 1) * area.r;
    const z = area.z + (rnd() * 2 - 1) * area.r;
    const res = accept(x, z, rnd);
    if (res) out.push(res);
  }
  return out;
}

// the meadow beside the trail just east of the outcrop (kept open, full of flowers)
const MEADOW = { x: OUTCROP.x + 15, z: OUTCROP.z + 6, r: 11 };
const inMeadow = (x, z) => Math.hypot(x - MEADOW.x, z - MEADOW.z) < MEADOW.r + 3 * noise2(x * 0.2, z * 0.2);
const underCave = (x, z) => z < CAVE_Z + 5 && Math.abs(x - creekX(z)) < 19;
const onBoulder = (x, z, pad = 0) =>
  BOULDERS.some((b) => ((x - b.x) / (b.rx + pad)) ** 2 + ((z - b.z) / (b.rz + pad)) ** 2 < 1);

export function buildVegetation() {
  const group = new THREE.Group();
  group.name = 'vegetation';
  const rnd = mulberry32(1234);

  // ---- trees
  const firA = makeFir(rnd, { height: 16, tiers: 9, spread: 2.6 });
  // western red cedar look: wider, droopier, yellow-green sprays like the sunlit trees in the photos
  const firB = makeFir(rnd, { height: 13, tiers: 8, spread: 3.0, droop: 0.7, palette: ['#3f6f2a', '#5f9a34', '#a3c853'] });
  const snag = makeSnag(rnd, 14);
  const treeMat = addSway(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 0.0009);
  const snagMat = new THREE.MeshLambertMaterial({ vertexColors: true });

  const treeSpots = scatter(rnd, 1100, 30000, { x: 0, z: 0, r: WORLD_HALF - 4 }, (x, z, r) => {
    const d = Math.abs(x - creekX(z));
    if (d < 10 || underCave(x, z)) return null;
    if (inMeadow(x, z) || inOutcrop(x, z, -2.5)) return null;
    if (trailDist(x, z) < 3.2) return null;
    const ny = groundNormalY(x, z, 0.8);
    if (ny < 0.72) return null;
    const dens = 0.35 + 0.65 * (0.5 + 0.5 * fbm(x * 0.025 + 7, z * 0.025, 3));
    // keep the view from the outcrop toward the cave open
    const nearView = Math.hypot(x - OUTCROP.x, z - OUTCROP.z) < 14 ? 0.25 : 1;
    if (r() > dens * nearView) return null;
    return { x, z, y: groundY(x, z) };
  });
  const nA = Math.floor(treeSpots.length * 0.55);
  const nSnag = Math.floor(treeSpots.length * 0.06);
  const nB = treeSpots.length - nA - nSnag;
  const meshA = new THREE.InstancedMesh(firA, treeMat, nA);
  const meshB = new THREE.InstancedMesh(firB, treeMat, nB);
  const meshS = new THREE.InstancedMesh(snag, snagMat, nSnag);
  const tint = new THREE.Color();
  treeSpots.forEach((s, i) => {
    const rot = rnd() * Math.PI * 2;
    if (i < nA) {
      place(meshA, i, s.x, s.y - 0.2, s.z, rot, 0.8 + rnd() * 0.5, 0.06);
      meshA.setColorAt(i, tint.setHSL(0, 0, 0.85 + rnd() * 0.25));
    } else if (i < nA + nB) {
      const k = i - nA;
      place(meshB, k, s.x, s.y - 0.2, s.z, rot, 0.75 + rnd() * 0.6, 0.06);
      meshB.setColorAt(k, tint.setHSL(0, 0, 0.85 + rnd() * 0.25));
    } else {
      place(meshS, i - nA - nB, s.x, s.y - 0.2, s.z, rot, 0.7 + rnd() * 0.5, 0.1);
    }
  });
  group.add(meshA, meshB, meshS);

  // ---- grass clumps, densest around the outcrop / meadow / canyon
  const grassGeo = makeGrassClump(rnd);
  const grassMat = addSway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.25);
  const focus = { x: OUTCROP.x - 2, z: OUTCROP.z + 2 };
  const grassSpots = scatter(rnd, 9000, 60000, { x: focus.x, z: focus.z, r: 75 }, (x, z, r) => {
    const dist = Math.hypot(x - focus.x, z - focus.z);
    if (r() > smoothstep(75, 15, dist) * 0.9 + 0.1) return null;
    if (underCave(x, z) || onBoulder(x, z, 0.2)) return null;
    const y = groundY(x, z);
    if (y < WATER_Y + 0.12) return null;
    const ny = groundNormalY(x, z);
    if (ny < 0.78) return null;
    if (trailDist(x, z) < 0.9 + 0.4 * r()) return null;
    if (inOutcrop(x, z, -0.5) && r() < 0.6) return null; // keep the lookout fairly clear
    return { x, z, y };
  });
  const grass = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
  grassSpots.forEach((s, i) => {
    place(grass, i, s.x, s.y - 0.03, s.z, rnd() * 6.28, 0.6 + rnd() * 0.6, 0.2);
    grass.setColorAt(i, tint.setRGB(0.85 + rnd() * 0.2, 0.9 + rnd() * 0.15, 0.85 + rnd() * 0.1));
  });
  group.add(grass);

  // ---- leafy plants / ferns along the canyon edge and in the forest
  const leafGeo = makeLeafy(rnd);
  const leafMat = addSway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.12);
  const leafSpots = scatter(rnd, 2600, 40000, { x: focus.x, z: focus.z, r: 80 }, (x, z, r) => {
    const dist = Math.hypot(x - focus.x, z - focus.z);
    if (r() > smoothstep(80, 20, dist) * 0.85 + 0.15) return null;
    if (underCave(x, z) || inMeadow(x, z) || inOutcrop(x, z, -0.5) || onBoulder(x, z, 0.3)) return null;
    const y = groundY(x, z);
    if (y < WATER_Y + 0.25) return null;
    if (groundNormalY(x, z) < 0.68) return null;
    if (trailDist(x, z) < 1.4) return null;
    return { x, z, y };
  });
  const leafy = new THREE.InstancedMesh(leafGeo, leafMat, leafSpots.length);
  leafSpots.forEach((s, i) => place(leafy, i, s.x, s.y - 0.05, s.z, rnd() * 6.28, 0.6 + rnd() * 0.7, 0.25));
  group.add(leafy);

  // ---- daisies in the meadow, along the trail and on the outcrop
  const daisyGeo = makeDaisy();
  const daisyMat = addSway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.35);
  const daisySpots = scatter(rnd, 900, 30000, { x: focus.x + 8, z: focus.z + 6, r: 40 }, (x, z, r) => {
    const meadow = inMeadow(x, z);
    const td = trailDist(x, z);
    const onTop = inOutcrop(x, z, 0.6);
    const patch = noise2(x * 0.15, z * 0.15) > 0.25;
    if (!(meadow || onTop || (td > 1.0 && td < 3.5) || patch)) return null;
    if (underCave(x, z) || onBoulder(x, z)) return null;
    const y = groundY(x, z);
    if (y < 0.5 || groundNormalY(x, z) < 0.82) return null;
    if (!meadow && !onTop && r() > 0.5) return null;
    return { x, z, y };
  });
  const daisies = new THREE.InstancedMesh(daisyGeo, daisyMat, daisySpots.length);
  daisySpots.forEach((s, i) => place(daisies, i, s.x, s.y - 0.02, s.z, rnd() * 6.28, 0.7 + rnd() * 0.6, 0.5));
  group.add(daisies);

  // ---- boulders: on the banks, in the water, at the foot of walls, beside the trail
  const rockMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const rockGeos = [makeBoulder(1.3), makeBoulder(7.7)];
  const rockSpots = scatter(rnd, 260, 40000, { x: 0, z: 0, r: 110 }, (x, z, r) => {
    if (underCave(x, z) || inOutcrop(x, z, -1) || onBoulder(x, z, 1)) return null;
    const y = terrainH(x, z);
    const d = Math.abs(x - creekX(z));
    const td = trailDist(x, z);
    let size;
    if (d < 7 && y > -0.9 && y < 0.8) size = 0.4 + r() * 0.9; // creek boulders
    else if (td > 1.4 && td < 3) size = 0.4 + r() * 0.9; // trail edge
    else if (r() < 0.25 && groundNormalY(x, z) > 0.6) size = 0.6 + r() * 1.8; // scattered
    else return null;
    return { x, z, y, size };
  });
  const rocks = rockGeos.map((g) => new THREE.InstancedMesh(g, rockMat, rockSpots.length));
  const counts = [0, 0];
  rockSpots.forEach((s) => {
    const k = rnd() < 0.5 ? 0 : 1;
    const mesh = rocks[k];
    place(mesh, counts[k]++, s.x, s.y + s.size * 0.12, s.z, rnd() * 6.28, s.size, 0.3, s.size * (0.8 + rnd() * 0.5));
  });
  rocks.forEach((m, k) => {
    m.count = counts[k];
    group.add(m);
  });

  // ---- log jam downstream and a couple of fallen trees
  const logMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const logs = new THREE.InstancedMesh(makeLog(), logMat, 14);
  let li = 0;
  const jamZ = 16;
  for (let i = 0; i < 9; i++) {
    const z = jamZ + (rnd() - 0.5) * 5;
    const cx = creekX(z) + (rnd() - 0.5) * 3;
    const len = 7 + rnd() * 6;
    e.set((rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.9, (rnd() - 0.5) * 0.25);
    q.setFromEuler(e);
    p3.set(cx, 0.1 + i * 0.16 + rnd() * 0.2, z);
    const s = 0.8 + rnd() * 0.5;
    sc.set(len, s, s);
    m4.compose(p3, q, sc);
    logs.setMatrixAt(li++, m4);
  }
  const fallen = [
    [OUTCROP.x + 26, OUTCROP.z - 6, 0.6],
    [OUTCROP.x - 26, OUTCROP.z + 20, -0.4],
    [creekX(-6) + 3, -6, 1.3],
  ];
  for (const [x, z, rot] of fallen) {
    e.set(0, rot, 0.08);
    q.setFromEuler(e);
    p3.set(x, groundY(x, z) + 0.2, z);
    sc.set(12, 1, 1);
    m4.compose(p3, q, sc);
    logs.setMatrixAt(li++, m4);
  }
  logs.count = li;
  group.add(logs);

  // ---- small dark cave openings in the canyon walls
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x0d1413 });
  const holeGeo = new THREE.SphereGeometry(1, 10, 8);
  const holes = new THREE.InstancedMesh(holeGeo, holeMat, 5);
  const holeSpots = [
    [-8, -1],
    [4, 1],
    [22, -1],
    [-26, -1],
    [34, 1],
  ];
  holeSpots.forEach(([z, side], i) => {
    // walk out from the creek until we hit wall height ~1.6 m
    let d = 4;
    while (d < 14 && terrainH(creekX(z) + side * d, z) < 1.4) d += 0.2;
    const x = creekX(z) + side * (d + 0.1);
    e.set(0, side > 0 ? 0 : Math.PI, 0);
    q.setFromEuler(e);
    p3.set(x, 1.0, z);
    sc.set(0.5, 0.9 + rnd() * 0.4, 1.1 + rnd() * 0.6);
    m4.compose(p3, q, sc);
    holes.setMatrixAt(i, m4);
  });
  group.add(holes);

  group.traverse((o) => {
    if (o.isInstancedMesh) {
      o.instanceMatrix.needsUpdate = true;
      if (o.instanceColor) o.instanceColor.needsUpdate = true;
      o.computeBoundingSphere();
    }
  });
  return group;
}
