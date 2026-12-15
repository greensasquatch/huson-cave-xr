import * as THREE from 'three';
import { creekX, terrainH, WATER_Y, CAVE_Z, CAVE_END_Z, WORLD_HALF } from './world.js';

// Turquoise creek: a strip of water following the creek, coloured by depth,
// with moving flow streaks, foam at the edges and rapids at the cave mouth.
export function buildWater() {
  const halfW = 8;
  const stepX = 0.5;
  const stepZ = 1;
  const cols = Math.round((halfW * 2) / stepX) + 1;
  const z0 = CAVE_END_Z + 1;
  const z1 = WORLD_HALF;
  const rows = Math.round((z1 - z0) / stepZ) + 1;

  const positions = new Float32Array(cols * rows * 3);
  const depths = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const z = z0 + r * stepZ;
    const cx = creekX(z);
    for (let c = 0; c < cols; c++) {
      const x = cx - halfW + c * stepX;
      const i = r * cols + c;
      positions[i * 3] = x;
      positions[i * 3 + 1] = WATER_Y;
      positions[i * 3 + 2] = z;
      depths[i] = WATER_Y - terrainH(x, z);
    }
  }
  const index = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      // skip quads that are entirely under the ground
      if (depths[a] < -0.3 && depths[b] < -0.3 && depths[d] < -0.3 && depths[e] < -0.3) continue;
      index.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
  geo.setIndex(index);

  const uniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      uTime: { value: 0 },
      uShallow: { value: new THREE.Color('#7fe3cf') },
      uDeep: { value: new THREE.Color('#0d8f8c') },
      uHighlight: { value: new THREE.Color('#c9fbf0') },
      uFoam: { value: new THREE.Color('#f4fffb') },
      uSky: { value: new THREE.Color('#9fe0f7') },
      uCaveZ: { value: CAVE_Z },
    },
  ]);

  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: true,
    vertexShader: /* glsl */ `
      attribute float aDepth;
      varying float vDepth;
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vDepth = aDepth;
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uShallow, uDeep, uHighlight, uFoam, uSky;
      uniform float uCaveZ;
      varying float vDepth;
      varying vec3 vWorld;
      #include <common>
      #include <fog_pars_fragment>

      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vnoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }

      void main() {
        float d = max(vDepth, 0.0);
        vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 1.6, d));

        // flow streaks running downstream (+z)
        vec2 p = vec2(vWorld.x * 1.1, vWorld.z * 0.32 - uTime * 0.9);
        float n = vnoise(p) * 0.6 + vnoise(p * 2.3 + vec2(3.0, -uTime * 0.6)) * 0.4;
        col = mix(col, uHighlight, smoothstep(0.62, 0.82, n) * 0.5);

        // sparkles
        float sp = vnoise(vWorld.xz * 6.0 + vec2(uTime * 0.7, -uTime * 1.3));
        col += smoothstep(0.93, 1.0, sp) * 0.35;

        // soft sky reflection at grazing angles
        vec3 V = normalize(cameraPosition - vWorld);
        col = mix(col, uSky, pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0) * 0.45);

        // foam along the shore and churn just outside the cave mouth
        float shore = smoothstep(0.2, 0.0, d) * (0.55 + 0.45 * vnoise(vWorld.xz * 3.0 + uTime * 0.5));
        float mouth = smoothstep(-26.0, -35.0, vWorld.z) * step(vWorld.z, uCaveZ + 12.0);
        float churn = mouth * smoothstep(0.45, 0.75, vnoise(vec2(vWorld.x * 4.0, vWorld.z * 2.6 - uTime * 4.0)));
        col = mix(col, uFoam, clamp(shore * 0.8 + churn * 0.85, 0.0, 1.0));

        // the water goes dark inside the cave
        float inside = clamp((uCaveZ - vWorld.z) / 5.5, 0.0, 6.0);
        col *= exp(-inside) * 0.9 + 0.02 + 0.08 * step(inside, 0.0);

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water';
  mesh.frustumCulled = false;
  return { mesh, update: (t) => (uniforms.uTime.value = t) };
}
