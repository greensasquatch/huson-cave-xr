import * as THREE from 'three';
import { terrainH, trailDist, creekX, WORLD_HALF, WATER_Y, CAVE_Z } from './world.js';
import { noise2, fbm, smoothstep, clamp } from './noise.js';

// Palette taken from the reference style: saturated greens, warm sand, cool grey rock.
const C = {
  grassA: new THREE.Color('#6fbf2e'),
  grassB: new THREE.Color('#9fd63c'),
  grassDark: new THREE.Color('#3f8f2a'),
  moss: new THREE.Color('#5aa632'),
  sand: new THREE.Color('#e3a867'),
  sandDark: new THREE.Color('#c98a4f'),
  gravel: new THREE.Color('#b9a58a'),
  rockA: new THREE.Color('#8d9396'),
  rockB: new THREE.Color('#6c7377'),
  rockC: new THREE.Color('#a8adae'),
  wetRock: new THREE.Color('#4f5a5c'),
  bed: new THREE.Color('#3e5c4c'),
};

export function rockColor(out, x, y, z) {
  // limestone bedding: horizontal bands, slightly wavy
  const band = 0.5 + 0.5 * Math.sin(y * 2.3 + noise2(x * 0.15, z * 0.15) * 1.5);
  out.copy(C.rockB).lerp(C.rockA, band);
  const streak = noise2(x * 0.9 + z * 0.9, y * 0.25);
  if (streak > 0.45) out.lerp(C.rockC, 0.5);
  if (streak < -0.5) out.lerp(C.wetRock, 0.35);
  return out;
}

// Limestone detail drawn per pixel on steep faces: bedding bands, dark seams and drip streaks.
// Vertex colours alone are too coarse for this on big walls.
export function addRockDetail(material) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRdPos;\nvarying float vRdNy;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRdPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRdNy = normalize(mat3(modelMatrix) * objectNormal).y;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRdPos;\nvarying float vRdNy;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float steep = smoothstep(0.8, 0.5, vRdNy);
          float y = vRdPos.y + 0.6 * sin(vRdPos.x * 0.21 + vRdPos.z * 0.17);
          float band = sin(y * 2.6);
          float seam = smoothstep(0.9, 0.99, sin(y * 1.3 + 1.7));
          float drip = smoothstep(0.55, 1.0, sin(vRdPos.x * 1.7 + vRdPos.z * 1.3 + sin(y * 0.3) * 2.0));
          diffuseColor.rgb *= 1.0 + steep * (0.1 * band - 0.38 * seam - 0.12 * drip);
        }`
      );
  };
  return material;
}

export function buildTerrain() {
  const size = WORLD_HALF * 2;
  const seg = 200;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = terrainH(x, z);
    // drop the outer edge a little so the horizon reads as forest/hill, not a cliff edge
    const edge = Math.max(Math.abs(x), Math.abs(z));
    y -= smoothstep(WORLD_HALF - 20, WORLD_HALF, edge) * 4;
    pos.setY(i, y);
  }
  geo.computeVertexNormals();

  const nrm = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const tmp = new THREE.Color();
  const tmp2 = new THREE.Color();
  const step = size / seg;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nrm.getY(i);
    const d = Math.abs(x - creekX(z));

    // grass base with large soft patches
    const patch = 0.5 + 0.5 * fbm(x * 0.05, z * 0.05, 3);
    col.copy(C.grassA).lerp(C.grassB, patch);
    if (noise2(x * 0.3, z * 0.3) > 0.55) col.lerp(C.grassDark, 0.35);

    // gravel and sand near water
    if (y < 0.9) {
      const g = smoothstep(0.9, 0.2, y);
      tmp.copy(C.gravel).lerp(C.sand, 0.5 + 0.5 * noise2(x * 0.6, z * 0.6));
      // near the cave the banks are bare grey rock slabs, not sand
      const slab = smoothstep(-14, -27, z);
      if (slab > 0) {
        rockColor(tmp2, x, y * 3, z);
        tmp.lerp(tmp2, slab * 0.85);
      }
      col.lerp(tmp, g);
    }
    if (y < WATER_Y - 0.05) col.copy(C.bed);

    // rock on steep slopes, moss on the transition
    const steep = smoothstep(0.82, 0.6, ny);
    if (steep > 0) {
      rockColor(tmp, x, y, z);
      if (y < 0.6) tmp.lerp(C.wetRock, 0.4);
      col.lerp(tmp, steep);
    }
    const mossy = smoothstep(0.65, 0.8, ny) * smoothstep(0.92, 0.82, ny);
    if (mossy > 0 && y > 0.8) col.lerp(C.moss, mossy * 0.6);

    // trail
    const td = trailDist(x, z) + 0.35 * noise2(x * 0.8, z * 0.8);
    if (td < 1.6 && ny > 0.8) {
      tmp.copy(C.sand).lerp(C.sandDark, 0.5 + 0.5 * noise2(x * 1.3, z * 1.3));
      col.lerp(tmp, smoothstep(1.6, 0.9, td));
    }

    // fake ambient occlusion: darker in hollows and at the foot of walls
    const hAvg =
      (terrainH(x + step * 2, z) + terrainH(x - step * 2, z) + terrainH(x, z + step * 2) + terrainH(x, z - step * 2)) / 4;
    const cav = clamp((hAvg - y) * 0.25, 0, 0.35);
    col.multiplyScalar(1 - cav);
    // dark inside the cave
    if (z < CAVE_Z && d < 15) col.multiplyScalar(Math.exp(-(CAVE_Z - z) / 7) * 0.7 + 0.03);
    // canyon is a little shadier than the open forest floor
    if (d < 12 && y < 6) col.multiplyScalar(0.88 + 0.12 * clamp(y / 6, 0, 1));

    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = addRockDetail(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  return mesh;
}
