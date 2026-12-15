import * as THREE from 'three';
import { creekX, CAVE_Z, CAVE_END_Z, CAVE_HALF_WIDTH, CAVE_HEIGHT, OUTCROP, outcropRadius } from './world.js';
import { noise2, mulberry32 } from './noise.js';
import { rockColor, addRockDetail } from './terrain.js';

// The cave: a block of limestone with an arched tunnel through it, set into the cliff.
export function buildCave() {
  const cx = creekX(CAVE_Z - 1);
  const depth = CAVE_Z - CAVE_END_Z;

  // Outer silhouette: a rough hump that blends into the hillside.
  const outer = new THREE.Shape();
  const ow = 7.8;
  const pts = [];
  const nOuter = 26;
  for (let i = 0; i <= nOuter; i++) {
    const t = i / nOuter;
    const x = -ow + 2 * ow * t;
    const top = 21.2 + 1.2 * noise2(x * 0.35, 8.1);
    pts.push([x, top]);
  }
  // wider at the base so the sides slope back into the hillside
  outer.moveTo(-ow - 3, -3);
  outer.lineTo(ow + 3, -3);
  outer.lineTo(ow + 1.5, 9);
  for (let i = pts.length - 1; i >= 0; i--) outer.lineTo(pts[i][0], pts[i][1]);
  outer.lineTo(-ow - 1.5, 9);
  outer.lineTo(-ow - 3, -3);

  // Arch-shaped hole, ragged edged, a bit wider than it is tall.
  const hole = new THREE.Path();
  const nArch = 30;
  const w = CAVE_HALF_WIDTH;
  hole.moveTo(-w, -2.4);
  for (let i = 0; i <= nArch; i++) {
    const a = Math.PI - (Math.PI * i) / nArch;
    const rag = 1 + 0.07 * noise2(i * 0.9, 2.3);
    const x = Math.cos(a) * w * rag;
    const y = 1.2 + Math.sin(a) * (CAVE_HEIGHT - 1.2) * rag;
    hole.lineTo(x, y);
  }
  hole.lineTo(w, -2.4);
  hole.lineTo(-w, -2.4);
  outer.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    steps: 10,
    bevelEnabled: false,
    curveSegments: 1,
  });
  // Extrusion runs +z from 0..depth; flip so the front face sits at CAVE_Z.
  geo.translate(cx, 0, CAVE_END_Z);

  const pos = geo.attributes.position;
  // roughen everything except the front face outline
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const into = CAVE_Z - z; // 0 at the mouth
    const n = noise2(x * 0.45 + z * 0.3, y * 0.45);
    // push inner walls in/out a little so the tunnel is not a perfect extrusion
    const lx = x - cx;
    const r = Math.hypot(lx, Math.max(0, y - 1.2));
    if (r < CAVE_HALF_WIDTH + 0.5 && into > 0.5) {
      const k = 1 + 0.12 * n;
      pos.setX(i, cx + lx * k);
      pos.setY(i, y > 1.2 ? 1.2 + (y - 1.2) * k : y);
    } else if (into > 0.5) {
      pos.setX(i, x + n * 0.6);
    } else {
      // make the cliff face around the mouth lumpy rather than a flat wall
      pos.setZ(i, z + 0.9 * noise2(x * 0.28, y * 0.28) + 0.4 * noise2(x * 0.9, y * 0.9));
    }
  }
  geo.computeVertexNormals();

  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const moss = new THREE.Color('#5aa632');
  const nrm = geo.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    rockColor(col, x, y, z);
    if (nrm.getY(i) > 0.55) col.lerp(moss, 0.85);
    // inside the tunnel it gets dark quickly
    const into = CAVE_Z - z;
    const lx = Math.abs(x - cx);
    const inside = lx < CAVE_HALF_WIDTH + 1.2 && y < CAVE_HEIGHT + 1.5;
    if (inside && into > 0) col.multiplyScalar(Math.exp(-into / 6.5) * 0.75 + 0.02);
    // the mouth's lip is wet and darker near the water
    if (y < 1.0) col.multiplyScalar(0.7);
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, addRockDetail(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  mesh.name = 'cave';

  const group = new THREE.Group();
  group.add(mesh);

  // darkness at the back of the cave
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(CAVE_HALF_WIDTH * 2.6, CAVE_HEIGHT + 4),
    new THREE.MeshBasicMaterial({ color: 0x020404, fog: false })
  );
  back.position.set(cx, CAVE_HEIGHT / 2 - 1, CAVE_END_Z + 1.5);
  group.add(back);

  // a few stalactites hanging from the roof near the mouth
  const rnd = mulberry32(77);
  const stalGeo = new THREE.ConeGeometry(0.18, 1, 5);
  stalGeo.rotateX(Math.PI);
  stalGeo.translate(0, -0.5, 0);
  const stal = new THREE.InstancedMesh(stalGeo, new THREE.MeshLambertMaterial({ color: 0x6d6a62 }), 24);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i < stal.count; i++) {
    const into = 1 + rnd() * 12;
    const ax = (rnd() * 2 - 1) * 0.75;
    const a = Math.acos(ax);
    const x = cx + Math.cos(a) * CAVE_HALF_WIDTH * 0.95;
    const y = 1.2 + Math.sin(a) * (CAVE_HEIGHT - 1.2) * 0.95;
    p.set(x, y, CAVE_Z - into);
    const len = 0.3 + rnd() * 0.9;
    s.set(1, len, 1);
    m.compose(p, q, s);
    stal.setMatrixAt(i, m);
    const shade = Math.exp(-into / 6.5) * 0.9 + 0.05;
    stal.setColorAt(i, new THREE.Color(shade, shade * 0.97, shade * 0.9));
  }
  group.add(stal);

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
    // ledges: step the sides in and out with the bedding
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

