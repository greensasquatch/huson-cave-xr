import * as THREE from 'three';
import { fbm, noise2 } from './noise.js';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.75, 0.35).normalize();
export const FOG_COLOR = new THREE.Color('#9fdcf3');

export function buildSky() {
  const geo = new THREE.SphereGeometry(700, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTop: { value: new THREE.Color('#0f86e0') },
      uMid: { value: new THREE.Color('#2aaeef') },
      uHorizon: { value: FOG_COLOR.clone() },
      uSunDir: { value: SUN_DIR },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // always at the far plane
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTop, uMid, uHorizon, uSunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, -1.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.18, h));
        col = mix(col, uTop, smoothstep(0.18, 0.75, h));
        float sun = max(dot(normalize(vDir), uSunDir), 0.0);
        col += vec3(1.0, 0.95, 0.8) * (pow(sun, 64.0) * 0.6 + pow(sun, 8.0) * 0.08);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.name = 'sky';
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

// A ring of hazy blue mountains far away, like the silhouettes in the reference.
export function buildMountains() {
  const seg = 160;
  const radii = [200, 245, 300];
  const positions = [];
  const colors = [];
  const near = new THREE.Color('#4f86ad');
  const far = new THREE.Color('#7fb4d6');
  const top = new THREE.Color('#9cc9e6');
  const ringHeights = (a, k) => {
    const x = Math.cos(a) * 3;
    const z = Math.sin(a) * 3;
    if (k === 0) return -8;
    if (k === 1) return 28 + 40 * (0.5 + 0.5 * fbm(x + 10, z, 4)) + 8 * noise2(x * 6, z * 6);
    return 10 + 22 * (0.5 + 0.5 * fbm(x - 20, z + 4, 3));
  };
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    for (let k = 0; k < radii.length - 1; k++) {
      const p = (a, kk) => [Math.cos(a) * radii[kk], ringHeights(a, kk), Math.sin(a) * radii[kk]];
      const A = p(a0, k);
      const B = p(a1, k);
      const Cc = p(a0, k + 1);
      const D = p(a1, k + 1);
      positions.push(...A, ...Cc, ...B, ...B, ...Cc, ...D);
      const cA = k === 0 ? near : top;
      const cC = k === 0 ? top : far;
      for (const c of [cA, cC, cA, cA, cC, cC]) colors.push(c.r, c.g, c.b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: true })
  );
  mesh.name = 'mountains';
  return mesh;
}
