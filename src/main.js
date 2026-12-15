import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { buildTerrain } from './terrain.js';
import { buildCave, buildOutcrop } from './cave.js';
import { buildWater } from './water.js';
import { buildVegetation, wind } from './vegetation.js';
import { buildSky, buildMountains, SUN_DIR, FOG_COLOR } from './sky.js';
import { createControls } from './controls.js';
import { createSoundscape } from './audio.js';
import { OUTCROP, creekX, CAVE_Z } from './world.js';

const params = new URLSearchParams(location.search);
const status = document.getElementById('status');

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
renderer.xr.setFoveation(0.8);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = FOG_COLOR.clone();
scene.fog = new THREE.Fog(FOG_COLOR, 50, 330);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 1500);
const rig = new THREE.Group();
rig.name = 'rig';
rig.add(camera);
scene.add(rig);

// light: bright, warm sun from the upper left like the reference, soft blue/green fill
scene.add(new THREE.HemisphereLight('#d6f1ff', '#6f9440', 1.5));
const sun = new THREE.DirectionalLight('#fff1d6', 2.3);
sun.position.copy(SUN_DIR).multiplyScalar(100);
scene.add(sun);

let sound = null;
let firstInteraction = false;
function onFirstInteraction() {
  if (firstInteraction || params.has('nosound')) return;
  firstInteraction = true;
  sound?.start();
}

const controls = createControls({ renderer, scene, camera, rig, onFirstInteraction });

let water;
let sky;

function build() {
  const t0 = performance.now();
  sky = buildSky();
  scene.add(sky);
  scene.add(buildMountains());
  scene.add(buildTerrain());
  scene.add(buildCave());
  scene.add(buildOutcrop());
  water = buildWater();
  scene.add(water.mesh);
  scene.add(buildVegetation());
  sound = createSoundscape(scene, camera);

  // start standing on the outcrop, looking up the creek at the cave mouth
  const view = params.get('view');
  if (view) {
    const [x, z, lx, lz, pitch] = view.split(',').map(Number);
    controls.placeAt(x, z, lx, lz);
    if (pitch) camera.rotation.x = pitch;
  } else {
    controls.placeAt(OUTCROP.x + 0.6, OUTCROP.z + 0.4, creekX(CAVE_Z) - 1, CAVE_Z);
    camera.rotation.x = -0.18; // desktop only: tilt down a little toward the cave
  }
  console.log(`world built in ${(performance.now() - t0).toFixed(0)} ms`);
  status.textContent = '';
  document.body.classList.add('ready');
  window.__ready = true;
}

const button = VRButton.createButton(renderer, { optionalFeatures: ['hand-tracking'] });
button.addEventListener('click', onFirstInteraction);
document.body.appendChild(button);

document.getElementById('mute').addEventListener('click', (e) => {
  onFirstInteraction();
  if (sound) e.target.textContent = sound.toggleMute() ? 'Sound: off' : 'Sound: on';
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const timer = new THREE.Timer();
timer.connect(document);
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.1);
  const t = timer.getElapsed();
  if (water) {
    controls.update(dt);
    water.update(t);
    wind.value = t;
    sky.position.copy(rig.position);
  }
  renderer.render(scene, camera);
});

// let the loading message paint before the (synchronous) world build
requestAnimationFrame(() => setTimeout(build, 30));

window.__app = { scene, camera, rig, controls, renderer };
