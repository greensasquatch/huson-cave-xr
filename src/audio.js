import * as THREE from 'three';
import { creekX, CAVE_Z, OUTCROP } from './world.js';
import { mulberry32 } from './noise.js';

// All sound is synthesised, so there are no audio files to download:
// rushing water placed along the creek (loudest at the cave mouth), wind, and birds.
export function createSoundscape(scene, camera) {
  const listener = new THREE.AudioListener();
  camera.add(listener);
  const ctx = listener.context;
  let started = false;

  function noiseBuffer(seconds, brown) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w * 0.5;
    }
    return buf;
  }

  function waterSource(x, y, z, { gain, ref, freq, q }) {
    const a = new THREE.PositionalAudio(listener);
    const src = ctx.createBufferSource();
    src.buffer = waterBuf;
    src.loop = true;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    a.setNodeSource(src);
    a.setFilter(bp);
    a.setRefDistance(ref);
    a.setRolloffFactor(1.4);
    a.setDistanceModel('inverse');
    a.setVolume(gain);
    a.position.set(x, y, z);
    scene.add(a);
    return src;
  }

  let waterBuf;
  const sources = [];

  function start() {
    if (started) return;
    started = true;
    ctx.resume();
    waterBuf = noiseBuffer(4, false);

    // cave mouth: big churning roar, plus a deeper rumble from inside
    sources.push(waterSource(creekX(CAVE_Z) , 0.6, CAVE_Z + 2, { gain: 1.6, ref: 7, freq: 900, q: 0.5 }));
    sources.push(waterSource(creekX(CAVE_Z), 1.0, CAVE_Z - 8, { gain: 1.2, ref: 6, freq: 300, q: 0.7 }));
    // babbling along the creek
    for (const z of [-20, -2, 16, 34, 55]) {
      sources.push(waterSource(creekX(z), 0.3, z, { gain: 0.55, ref: 3.5, freq: 1600 + Math.random() * 600, q: 0.8 }));
    }

    // wind in the trees: brown noise, low-passed, slowly swelling
    const wind = ctx.createBufferSource();
    wind.buffer = noiseBuffer(6, true);
    wind.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const wg = ctx.createGain();
    wg.gain.value = 0.12;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.07;
    lfo.connect(lfoGain).connect(wg.gain);
    wind.connect(lp).connect(wg).connect(listener.getInput());
    sources.push(wind, lfo);

    for (const s of sources) s.start();
    scheduleBirds();
  }

  // birds: short synthesised chirps from a few trees around the outcrop
  const rnd = mulberry32(99);
  const birds = [];
  function scheduleBirds() {
    const spots = [
      [OUTCROP.x + 18, 14, OUTCROP.z - 10],
      [OUTCROP.x - 22, 15, OUTCROP.z + 4],
      [OUTCROP.x + 8, 13, OUTCROP.z + 25],
      [OUTCROP.x - 6, 20, OUTCROP.z - 30],
    ];
    for (const [x, y, z] of spots) {
      const a = new THREE.PositionalAudio(listener);
      const input = ctx.createGain();
      a.setNodeSource(input);
      a.setRefDistance(6);
      a.position.set(x, y, z);
      scene.add(a);
      birds.push(input);
    }
    const loop = () => {
      const bird = birds[Math.floor(rnd() * birds.length)];
      song(bird, Math.floor(rnd() * 3));
      setTimeout(loop, 2500 + rnd() * 6000);
    };
    setTimeout(loop, 1500);
  }

  function chirp(dest, t, f0, f1, dur, vol) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function song(dest, kind) {
    let t = ctx.currentTime + 0.05;
    if (kind === 0) {
      // descending whistle, like a thrush
      for (let i = 0; i < 3; i++) {
        chirp(dest, t, 3200 - i * 300, 2600 - i * 300, 0.18, 0.12);
        t += 0.24;
      }
    } else if (kind === 1) {
      // quick trill
      for (let i = 0; i < 8; i++) {
        chirp(dest, t, 4200, 3600, 0.05, 0.08);
        t += 0.07;
      }
    } else {
      // two-note call
      chirp(dest, t, 2500, 3400, 0.2, 0.12);
      chirp(dest, t + 0.32, 3400, 2300, 0.28, 0.1);
    }
  }

  let muted = false;
  return {
    start,
    toggleMute() {
      muted = !muted;
      listener.setMasterVolume(muted ? 0 : 1);
      return muted;
    },
  };
}
