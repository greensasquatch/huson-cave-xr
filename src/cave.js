import * as THREE from 'three';
import {
  creekX,
  archY,
  CAVE_Z,
  CAVE_END_Z,
  CAVE_HALF_WIDTH,
  CAVE_HEIGHT,
  CAVE_BROW,
  OUTCROP,
  outcropRadius,
  BOULDERS,
} from './world.js';
import { noise2, mulberry32 } from './noise.js';
import { rockColor, addRockDetail } from './terrain.js';
import { addSway } from './vegetation.js';

const CX = creekX(CAVE_Z - 1);

// The overhang tapers toward the ends of the arch: 1 in the middle, 0 at the sides.
function browTaper(lx) {
  return Math.pow(Math.max(0, 1 - (lx / (CAVE_HALF_WIDTH - 0.4)) ** 2), 0.7);
}

// The cave: a block of limestone with a wide, low, arched mouth, set into the cliff.
export function buildCave() {
  const depth = CAVE_Z - CAVE_END_Z;
  const w = CAVE_HALF_WIDTH;

  // Outer silhouette: wider at the base so the sides slope back into the hillside.
  const ow = 15;
  const outer = new THREE.Shape();
  outer.moveTo(-ow - 3, -3);
  outer.lineTo(ow + 3, -3);
  outer.lineTo(ow + 1.5, 9);
  const nOuter = 30;
  for (let i = nOuter; i >= 0; i--) {
    const x = -ow + (2 * ow * i) / nOuter;
    outer.lineTo(x, 21.2 + 1.2 * noise2(x * 0.3, 8.1));
  }
  outer.lineTo(-ow - 1.5, 9);
  outer.lineTo(-ow - 3, -3);

  // Wide, low arch with a ragged edge.
  const hole = new THREE.Path();
  const nArch = 44;
  hole.moveTo(-w, -2.4);
  for (let i = 0; i <= nArch; i++) {
    const lx = -w + (2 * w * i) / nArch;
    const y = archY(lx) + 0.25 * noise2(i * 0.7, 2.3);
    hole.lineTo(lx, y);
  }
  hole.lineTo(w, -2.4);
  hole.lineTo(-w, -2.4);
  outer.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outer, { depth, steps: 10, bevelEnabled: false, curveSegments: 1 });
  geo.translate(CX, 0, CAVE_END_Z);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const lx = x - CX;
    const into = CAVE_Z - z; // 0 on the front face
    if (into > 0.5) {
      // lumpy walls and ceiling inside
      pos.setX(i, x + 0.4 * noise2(y * 0.4 + z * 0.3, 1.7));
      pos.setY(i, y > 0.8 ? y + 0.35 * noise2(x * 0.4, z * 0.4) : y);
    } else {
      // keep the big cliff face nearly flat: it is made of large triangles
      pos.setZ(i, z + 0.25 * noise2(x * 0.28, y * 0.28));
    }
  }
  geo.computeVertexNormals();

  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const moss = new THREE.Color('#7fa83a');
  const ceiling = new THREE.Color('#7b7064');
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nrm.getY(i);
    rockColor(col, x, y, z);
    if (ny > 0.55) col.lerp(moss, 0.85);
    // the underside of the overhang: warmer, water-polished, in shade
    if (ny < -0.3) col.lerp(ceiling, 0.6).multiplyScalar(0.72);
    const into = CAVE_Z - z;
    const lx = Math.abs(x - CX);
    const inside = lx < CAVE_HALF_WIDTH + 1.2 && y < CAVE_HEIGHT + 1.5;
    if (inside && into > 0) col.multiplyScalar(Math.exp(-into / 7) * 0.8 + 0.03);
    if (y < 1.0) col.multiplyScalar(0.72); // wet near the water
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(
    geo,
    addRockDetail(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  );
  mesh.name = 'cave';

  const group = new THREE.Group();
  group.add(mesh);

  // darkness at the back of the cave
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(CAVE_HALF_WIDTH * 2.4, CAVE_HEIGHT + 4),
    new THREE.MeshBasicMaterial({ color: 0x020404, fog: false })
  );
  back.position.set(CX, CAVE_HEIGHT / 2 - 1, CAVE_END_Z + 1.5);
  group.add(back);

  group.add(buildBrow());
  group.add(buildHangingMoss());
  return group;
}

// The overhang: a thick, rounded lip of rock that juts out over the water above the
// mouth, its underside continuing the cave ceiling. Built as a grid (along the arch x
// around a rounded cross-section) so it shades smoothly instead of in big facets.
function browProfile(lx) {
  const T = browTaper(lx);
  const a = archY(lx);
  const H = 0.4 + 3.0 * T * (1 + 0.15 * noise2(lx * 0.5, 3.3));
  const D = (CAVE_BROW + 0.5) * T;
  const z0 = CAVE_Z - 0.5;
  // [z, y] from the ceiling at the cliff, out along the underside, round the lip, back over the top
  return [
    [z0, a - 0.05],
    [z0 + 0.55 * D, a - 0.12 * T],
    [z0 + 0.9 * D, a + 0.05 * H],
    [z0 + D, a + 0.25 * H],
    [z0 + 0.95 * D, a + 0.5 * H],
    [z0 + 0.75 * D, a + 0.78 * H],
    [z0 + 0.4 * D, a + 0.95 * H],
    [z0 - 0.2, a + 1.05 * H],
  ];
}

function buildBrow() {
  const w = CAVE_HALF_WIDTH - 0.4;
  const cols = 56;
  const rows = browProfile(0).length;
  const positions = [];
  for (let i = 0; i <= cols; i++) {
    const lx = -w + (2 * w * i) / cols;
    const prof = browProfile(lx);
    for (let j = 0; j < rows; j++) {
      const [z, y] = prof[j];
      const n = noise2(lx * 0.7 + j * 1.3, j * 0.9);
      positions.push(CX + lx + 0.15 * n, y + 0.12 * n, z + 0.25 * n * browTaper(lx));
    }
  }
  const index = [];
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const A = i * rows + j;
      const B = A + 1;
      const C = A + rows;
      const D = C + 1;
      index.push(A, C, B, B, C, D);
    }
  }
  let geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const moss = new THREE.Color('#7fa83a');
  const mossDark = new THREE.Color('#58862c');
  const ceiling = new THREE.Color('#7b7064');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nrm.getY(i);
    rockColor(col, x, y, z);
    // moss in patches on top of the ledge only
    if (ny > 0.6 && noise2(x * 0.5, z * 0.8) > -0.2) col.copy(moss).lerp(mossDark, 0.5 + 0.5 * noise2(x, z));
    if (ny < -0.2) col.lerp(ceiling, 0.6).multiplyScalar(0.62);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, addRockDetail(new THREE.MeshLambertMaterial({ vertexColors: true })));
  mesh.name = 'brow';
  return mesh;
}

// Strands of moss and small ferns hanging from the lip of the overhang.
function buildHangingMoss() {
  const rnd = mulberry32(31);
  const geo = new THREE.BufferGeometry();
  // a tapered strip, hanging down from y=0 to y=-1
  const top = new THREE.Color('#5f8f2e');
  const tip = new THREE.Color('#a9c94a');
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-0.12, 0, 0, 0.12, 0, 0, -0.05, -0.6, 0.03, 0.05, -0.6, 0.03, 0, -1, 0.06], 3)
  );
  geo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute([top.r, top.g, top.b, top.r, top.g, top.b, tip.r, tip.g, tip.b, tip.r, tip.g, tip.b, tip.r, tip.g, tip.b], 3)
  );
  geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0.3, 1, 0, 0.3, 1, 0, 0.3, 1, 0, 0.3, 1, 0, 0.3, 1], 3));
  geo.setIndex([0, 2, 1, 1, 2, 3, 2, 4, 3]);
  // addSway with no sway: just the foliage lighting (both faces lit)
  const mat = addSway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.0);
  const count = 260;
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < count; i++) {
    const lx = (rnd() * 2 - 1) * (CAVE_HALF_WIDTH - 0.8);
    // clumps rather than an even fringe
    if (noise2(lx * 0.35, 4.4) < -0.15 && rnd() < 0.8) continue;
    const prof = browProfile(lx);
    const y = prof[2][1] + 0.05;
    const z = prof[2][0] - rnd() * 0.6;
    e.set((rnd() - 0.5) * 0.3, rnd() * Math.PI, (rnd() - 0.5) * 0.3);
    q.setFromEuler(e);
    p.set(CX + lx, y, z);
    const len = 0.4 + rnd() * 1.3 * (0.4 + 0.6 * (1 - Math.abs(lx) / CAVE_HALF_WIDTH));
    s.set(0.45 + rnd() * 0.5, len, 1);
    m.compose(p, q, s);
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

// Big rounded boulders in the creek (shapes match BOULDERS in world.js so you can stand on them).
export function buildBoulders() {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const mat = addRockDetail(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const group = new THREE.Group();
  const v = new THREE.Vector3();
  const moss = new THREE.Color('#8fb33a');
  const mossDark = new THREE.Color('#5d8a2e');
  BOULDERS.forEach((b, k) => {
    const g = geo.clone();
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).normalize();
      // gentle lumps, flatter on top so the standing surface matches the ellipsoid
      const lump = 1 + 0.07 * noise2(v.x * 2.1 + k * 3, v.z * 2.1 + v.y * 1.7) * (1 - Math.max(v.y, 0));
      pos.setXYZ(i, b.x + v.x * b.rx * lump, b.y + v.y * b.ry * (v.y > 0 ? 1 : lump * 1.1), b.z + v.z * b.rz * lump);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      rockColor(c, x, y, z);
      const ny = n.getY(i);
      if (ny > 0.62 && noise2(x * 0.8 + k, z * 0.8) > -0.35) c.copy(moss).lerp(mossDark, 0.5 + 0.5 * noise2(x * 2, z * 2));
      if (y < 0.4) c.multiplyScalar(0.62); // wet and dark at the waterline
      if (z < CAVE_Z) c.multiplyScalar(Math.exp(-(CAVE_Z - z) / 7) * 0.75 + 0.2); // shade inside the mouth
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    group.add(new THREE.Mesh(g, mat));
  });
  group.name = 'boulders';
  return group;
}

// The prominence: a chunky, undercut limestone pillar with a mossy flat top.
export function buildOutcrop() {
  const radial = 22;
  const rings = 7;
  const geo = new THREE.CylinderGeometry(1, 1, 1, radial, rings, false);
  const pos = geo.attributes.position;
  const H = OUTCROP.top - OUTCROP.bottom;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i); // -0.5..0.5
    const lz = pos.getZ(i);
    const y = OUTCROP.bottom + (ly + 0.5) * H;
    const len = Math.hypot(lx, lz);
    const theta = Math.atan2(lz, lx);
    const r = outcropRadius(theta, y) * len;
    const ledge = 1 + 0.06 * Math.sin(y * 2.3);
    const isTop = ly > 0.49;
    pos.setXYZ(
      i,
      OUTCROP.x + Math.cos(theta) * r * (isTop ? 1 : ledge),
      isTop ? OUTCROP.top + 0.04 * noise2(lx * 3, lz * 3) : y,
      OUTCROP.z + Math.sin(theta) * r * (isTop ? 1 : ledge)
    );
  }
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  const p2 = g.attributes.position;
  const n2 = g.attributes.normal;
  const colors = new Float32Array(p2.count * 3);
  const col = new THREE.Color();
  const moss = new THREE.Color('#62ad34');
  const mossDark = new THREE.Color('#4a8f2c');
  for (let i = 0; i < p2.count; i++) {
    const x = p2.getX(i);
    const y = p2.getY(i);
    const z = p2.getZ(i);
    rockColor(col, x, y, z);
    const ny = n2.getY(i);
    if (ny > 0.7) col.copy(moss).lerp(mossDark, 0.5 + 0.5 * noise2(x * 0.7, z * 0.7));
    else if (y > OUTCROP.top - 0.6) col.lerp(moss, 0.4);
    if (y < 0.7) col.multiplyScalar(0.65);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(g, addRockDetail(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  mesh.name = 'outcrop';
  return mesh;
}
