import * as THREE from 'three';
import { groundY, isWalkable } from './world.js';

const EYE_HEIGHT = 1.65;
const SNAP_ANGLE = THREE.MathUtils.degToRad(30);
const MOVE_SPEED = 2.0; // m/s, walking pace
const ARC_SPEED = 8.5;
const GRAVITY = 9.8;
const ARC_POINTS = 60;

// Locomotion for both the headset (teleport arc, snap turn, smooth stick walking)
// and a desktop preview (click to look around, WASD to walk).
export function createControls({ renderer, scene, camera, rig, onFirstInteraction, onNextView = () => {} }) {
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const head = new THREE.Vector3();

  // ------------------------------------------------------------ teleport visuals
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
  const arcMat = new THREE.LineBasicMaterial({ color: 0x9cf5ff, fog: false });
  const arc = new THREE.Line(arcGeo, arcMat);
  arc.frustumCulled = false;
  arc.visible = false;
  scene.add(arc);

  const marker = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.36, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x9cf5ff, fog: false, transparent: true, opacity: 0.9, depthTest: false })
  );
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(0.08, 16).rotateX(-Math.PI / 2),
    ring.material
  );
  ring.renderOrder = dot.renderOrder = 10;
  marker.add(ring, dot);
  marker.visible = false;
  scene.add(marker);

  const OK = new THREE.Color(0x9cf5ff);
  const BAD = new THREE.Color(0xff6a5a);

  // ------------------------------------------------------------ controllers
  const controllers = [0, 1].map((i) => {
    const c = renderer.xr.getController(i);
    c.userData = { aiming: false, stickAim: false, turned: false, inputSource: null };
    c.addEventListener('connected', (e) => {
      c.userData.inputSource = e.data;
      c.userData.hand = !!e.data.hand;
      pointer.visible = !e.data.hand;
    });
    c.addEventListener('disconnected', () => {
      c.userData.inputSource = null;
      c.userData.aiming = c.userData.stickAim = false;
    });
    c.addEventListener('selectstart', () => {
      c.userData.aiming = true;
      onFirstInteraction();
    });
    c.addEventListener('selectend', () => {
      if (c.userData.aiming) tryTeleport();
      c.userData.aiming = false;
    });
    // a short pointer stick so you can see where your hand points
    const pg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -0.25)]);
    const pointer = new THREE.Line(pg, new THREE.LineBasicMaterial({ color: 0xffffff, fog: false }));
    c.add(pointer);
    rig.add(c);
    return c;
  });

  let target = null; // {x,y,z,valid}

  function computeArc(controller) {
    controller.updateMatrixWorld();
    const o = tmp.setFromMatrixPosition(controller.matrixWorld);
    const dir = tmp2.set(0, 0, -1).transformDirection(controller.matrixWorld);
    const vx = dir.x * ARC_SPEED;
    const vy = dir.y * ARC_SPEED;
    const vz = dir.z * ARC_SPEED;
    const at = (t, out) => {
      out[0] = o.x + vx * t;
      out[1] = o.y + vy * t - 0.5 * GRAVITY * t * t;
      out[2] = o.z + vz * t;
      return out;
    };
    const p = [0, 0, 0];
    const arr = arcGeo.attributes.position.array;
    const dt = 0.04;
    let hitT = -1;
    let count = 0;
    let prevT = 0;
    for (let i = 0; i < ARC_POINTS; i++) {
      const t = i * dt;
      at(t, p);
      if (p[1] <= groundY(p[0], p[2])) {
        // refine between prevT and t
        let lo = prevT;
        let hi = t;
        for (let k = 0; k < 6; k++) {
          const mid = (lo + hi) / 2;
          at(mid, p);
          if (p[1] <= groundY(p[0], p[2])) hi = mid;
          else lo = mid;
        }
        hitT = hi;
        break;
      }
      arr[count * 3] = p[0];
      arr[count * 3 + 1] = p[1];
      arr[count * 3 + 2] = p[2];
      count++;
      prevT = t;
    }
    if (hitT < 0) {
      target = null;
      arcGeo.setDrawRange(0, count);
      arcGeo.attributes.position.needsUpdate = true;
      arcMat.color.copy(BAD);
      marker.visible = false;
      return;
    }
    at(hitT, p);
    if (count < ARC_POINTS) {
      arr[count * 3] = p[0];
      arr[count * 3 + 1] = p[1];
      arr[count * 3 + 2] = p[2];
      count++;
    }
    arcGeo.setDrawRange(0, count);
    arcGeo.attributes.position.needsUpdate = true;
    const valid = isWalkable(p[0], p[2]);
    target = { x: p[0], y: groundY(p[0], p[2]), z: p[2], valid };
    marker.position.set(target.x, target.y + 0.03, target.z);
    marker.visible = true;
    const col = valid ? OK : BAD;
    ring.material.color.copy(col);
    arcMat.color.copy(col);
  }

  function headWorld(out) {
    // in XR the camera's world matrix is the head pose
    camera.updateMatrixWorld();
    const xrCam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    return out.setFromMatrixPosition(xrCam.matrixWorld);
  }

  function moveHeadTo(x, z) {
    headWorld(head);
    rig.position.x += x - head.x;
    rig.position.z += z - head.z;
    rig.position.y = groundY(x, z);
  }

  function tryTeleport() {
    if (target && target.valid) moveHeadTo(target.x, target.z);
    target = null;
  }

  function snapTurn(angle) {
    headWorld(head);
    const hx = head.x;
    const hz = head.z;
    rig.rotation.y += angle;
    rig.updateMatrixWorld(true);
    headWorld(head);
    rig.position.x += hx - head.x;
    rig.position.z += hz - head.z;
  }

  function walk(dx, dz) {
    headWorld(head);
    const nx = head.x + dx;
    const nz = head.z + dz;
    if (isWalkable(nx, nz)) {
      rig.position.x += dx;
      rig.position.z += dz;
    } else if (isWalkable(nx, head.z)) {
      rig.position.x += dx; // slide along whatever blocked us
    } else if (isWalkable(head.x, nz)) {
      rig.position.z += dz;
    }
    headWorld(head);
    const gy = groundY(head.x, head.z);
    rig.position.y += (gy - rig.position.y) * 0.35;
  }

  // ------------------------------------------------------------ desktop preview
  const keys = new Set();
  let pitch = 0;
  const dom = renderer.domElement;
  dom.addEventListener('click', () => {
    onFirstInteraction();
    if (!renderer.xr.isPresenting && dom.requestPointerLock) dom.requestPointerLock();
  });
  document.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement !== dom) return;
    rig.rotation.y -= e.movementX * 0.0022;
    pitch = THREE.MathUtils.clamp(camera.rotation.x - e.movementY * 0.0022, -1.3, 1.3);
    camera.rotation.x = pitch;
  });
  window.addEventListener('keydown', (e) => keys.add(e.code));
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  renderer.xr.addEventListener('sessionstart', () => {
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
  });
  renderer.xr.addEventListener('sessionend', () => {
    camera.position.set(0, EYE_HEIGHT, 0);
    camera.rotation.set(pitch, 0, 0);
    arc.visible = marker.visible = false;
  });

  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  function horizontalBasis() {
    const xrCam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    xrCam.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    right.set(-fwd.z, 0, fwd.x);
  }

  function update(dt) {
    if (renderer.xr.isPresenting) {
      let aimingController = null;
      for (const c of controllers) {
        const src = c.userData.inputSource;
        if (!src) continue;
        const gp = src.gamepad;
        if (gp && gp.axes.length >= 2) {
          const ax = gp.axes.length >= 4 ? gp.axes[2] : gp.axes[0];
          const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1];
          if (src.handedness === 'left') {
            // smooth walking, direction relative to where you look
            const mag = Math.hypot(ax, ay);
            if (mag > 0.15) {
              horizontalBasis();
              const s = MOVE_SPEED * dt * Math.min(1, (mag - 0.15) / 0.75);
              const k = s / mag;
              walk((fwd.x * -ay + right.x * ax) * k, (fwd.z * -ay + right.z * ax) * k);
            }
          } else {
            // right stick: push forward to aim a teleport, release to go; flick sideways to turn
            if (ay < -0.6) c.userData.stickAim = true;
            if (c.userData.stickAim && Math.hypot(ax, ay) < 0.25) {
              tryTeleport();
              c.userData.stickAim = false;
            }
            if (!c.userData.stickAim) {
              if (!c.userData.turned && Math.abs(ax) > 0.7) {
                snapTurn(ax > 0 ? -SNAP_ANGLE : SNAP_ANGLE);
                c.userData.turned = true;
              } else if (Math.abs(ax) < 0.3) c.userData.turned = false;
            }
          }
        }
        // A or X button: jump to the next viewpoint
        const btn = gp && gp.buttons[4];
        const down = !!(btn && btn.pressed);
        if (down && !c.userData.btnDown) onNextView();
        c.userData.btnDown = down;
        if (c.userData.aiming || c.userData.stickAim) aimingController = c;
      }
      if (aimingController) {
        computeArc(aimingController);
        arc.visible = true;
      } else {
        arc.visible = false;
        marker.visible = false;
      }
    } else {
      // desktop
      let mx = 0;
      let mz = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) mz -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) mz += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
      if (keys.has('KeyQ')) rig.rotation.y += 1.6 * dt;
      if (keys.has('KeyE')) rig.rotation.y -= 1.6 * dt;
      if (mx || mz) {
        horizontalBasis();
        const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 5 : MOVE_SPEED) * dt;
        const len = Math.hypot(mx, mz);
        walk(((fwd.x * -mz + right.x * mx) / len) * speed, ((fwd.z * -mz + right.z * mx) / len) * speed);
      }
    }
  }

  function placeAt(x, z, lookX, lookZ) {
    rig.rotation.y = Math.atan2(-(lookX - x), -(lookZ - z));
    if (renderer.xr.isPresenting) {
      rig.updateMatrixWorld(true);
      moveHeadTo(x, z); // put your head, not the centre of your play space, on the spot
    } else {
      rig.position.set(x, groundY(x, z), z);
      camera.position.set(0, EYE_HEIGHT, 0);
    }
  }

  return { update, placeAt };
}
