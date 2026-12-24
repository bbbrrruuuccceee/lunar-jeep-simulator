import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { hashString, randAt, FlatLunarWorld } from './world.js?v=15.1';
import {
  createVehiclePhysics,
  createVehicleVisual,
  createApolloVehicleVisual,
  refreshVehicle,
  resetVehicleOnPlane,
  resetWheelStates,
  stepVehiclePhysics,
  VEHICLE_CONFIG,
  vehicleSpawnHeight,
  RolloverRecovery,
  setSuspensionMode,
  refreshSuspensionSetup,
  applyVehicleProfile,
} from './vehicle.js?v=15.1';
import { RoverCamera } from './camera.js?v=15.1';
import { loadMoonRock } from './rockModel.js?v=15.1';

const DT = 1 / 240;
let suspensionMode = 'moon';
const viewport = document.querySelector('#viewport');
const seedInput = document.querySelector('#seed');
const seedLabel = document.querySelector('#seedLabel');
const distanceReadout = document.querySelector('#distance');
const speedReadout = document.querySelector('#speed');
const surfaceReadout = document.querySelector('#roughness');
const stateReadout = document.querySelector('#state');
const recoveryIndicator = document.querySelector('#recovery');
const cameraButton = document.querySelector('#cameraToggle');
const suspensionButton = document.querySelector('#suspensionToggle');
const vehicleButton = document.querySelector('#vehicleToggle');
const recordButton = document.querySelector('#recordButton');
const replayButton = document.querySelector('#replayButton');
const resetButton = document.querySelector('#resetVehicle');

let seedText = seedInput.value;
let seed = hashString(seedText);
let renderer, scene, camera, roverModel, lunarWorld, cameraRig, sun, sunTarget;
let vehicleModels = null;
let vehicleRigs = null;
let vehicleMode = 'scrambler';
let physicsWorld, chassis, vehicle, dustSystem, lastSafe = { x: 0, z: 0 };
let moonRockAsset = null;
let physicsReady = false;
let photoCamera = null;
let frameTime = performance.now();
let accumulator = 0;
let travelledDistance = 0;
let steeringInput = 0;
let steeringWheelAngle = 0;
let handlePitch = 0;
let recording = null;
let lastRecording = null;
let replay = null;
const heldKeys = new Set();
const rollover = new RolloverRecovery({ THREE, indicator: recoveryIndicator });
const VEHICLE_SPAWNS = {
  scrambler: { x: 0, z: 0 },
  apollo: { x: 0, z: 6 },
};

function saveActiveRuntime() {
  const rig = vehicleRigs?.[vehicleMode];
  if (!rig) return;
  rig.runtime = {
    steeringInput, steeringWheelAngle, handlePitch, travelledDistance,
    lastSafe: { ...lastSafe },
  };
}

function loadActiveRuntime() {
  const rig = vehicleRigs?.[vehicleMode];
  if (!rig) return;
  const runtime = rig.runtime;
  steeringInput = runtime.steeringInput;
  steeringWheelAngle = runtime.steeringWheelAngle;
  handlePitch = runtime.handlePitch ?? 0;
  travelledDistance = runtime.travelledDistance;
  lastSafe = { ...runtime.lastSafe };
}

function refreshAllVehicleVisuals() {
  if (!vehicleRigs || !vehicleModels) return;
  for (const [mode, rig] of Object.entries(vehicleRigs)) {
    const model = vehicleModels[mode];
    if (!model) continue;
    applyVehicleProfile(mode);
    refreshVehicle(THREE, model, rig.chassis, rig.vehicle,
      rig.runtime.steeringInput * 0.58, rig.runtime.steeringWheelAngle,
      rig.runtime.handlePitch ?? 0);
  }
  applyVehicleProfile(vehicleMode);
}

function addStars() {
  const positions = [], colors = [];
  for (let i = 0; i < 1900; i++) {
    const vertical = randAt(seed, i, 802) * 2 - 1;
    const angle = randAt(seed, i, 801) * Math.PI * 2;
    const circle = Math.sqrt(1 - vertical * vertical);
    const distance = 570 + randAt(seed, i, 803) * 140;
    positions.push(Math.cos(angle) * circle * distance, vertical * distance, Math.sin(angle) * circle * distance);
    const brightness = 0.56 + randAt(seed, i, 804) * 0.44;
    const temperature = randAt(seed, i, 805);
    colors.push(brightness, brightness * (0.91 + temperature * 0.09), brightness * (0.82 + temperature * 0.18));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    color: 0xffffff, vertexColors: true, size: 0.62, transparent: true,
    opacity: 0.94, sizeAttenuation: true, depthWrite: false, fog: false,
  });
  const stars = new THREE.Points(geometry, material);
  stars.frustumCulled = false;
  stars.renderOrder = -1;
  scene.add(stars);
}


function createDustSystem(THREE, scene, capacity = 700) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 3);
  const sizes = new Float32Array(capacity);
  const alpha = new Float32Array(capacity);
  const particles = Array.from({ length: capacity }, () => ({ age: 99, life: 1.8, vx: 0, vy: 0, vz: 0, size: 0.1 }));
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0, capacity);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uPixelRatio: { value: Math.min(devicePixelRatio || 1, 1.7) } },
    vertexShader: `attribute float aSize; attribute float aAlpha; attribute vec3 aColor; varying vec3 vDustColor; varying float vAlpha; uniform float uPixelRatio; void main(){ vDustColor=aColor; vAlpha=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=clamp(aSize*uPixelRatio*(52.0/max(1.0,-mv.z)),2.0,34.0); }`,
    fragmentShader: `varying vec3 vDustColor; varying float vAlpha; void main(){ vec2 p=gl_PointCoord-vec2(0.5); float r=length(p); float soft=1.0-smoothstep(0.18,0.5,r); gl_FragColor=vec4(vDustColor, vAlpha*soft*0.48); }`,
  });
  const points = new THREE.Points(geometry, material); points.frustumCulled = false; scene.add(points);
  let cursor = 0;
  const carry = [0, 0, 0, 0];
  const spawn = (position, velocity, size, life, tint) => {
    const i = cursor++ % capacity, particle = particles[i];
    particle.age = 0; particle.life = life; particle.vx = velocity.x; particle.vy = velocity.y; particle.vz = velocity.z; particle.size = size;
    positions[i*3] = position.x; positions[i*3+1] = position.y; positions[i*3+2] = position.z;
    colors[i*3] = tint; colors[i*3+1] = tint * 0.98; colors[i*3+2] = tint * 0.91; alpha[i] = 0.72;
  };
  return {
    emit(dt, chassis, vehicle, controls) {
      const q = chassis.rotation(), bodyQ = new THREE.Quaternion(q.x,q.y,q.z,q.w);
      const forward = new THREE.Vector3(1,0,0).applyQuaternion(bodyQ);
      const side = new THREE.Vector3(0,0,1).applyQuaternion(bodyQ);
      const up = new THREE.Vector3(0,1,0).applyQuaternion(bodyQ);
      const chassisVelocity = chassis.linvel();
      for (const wheel of vehicle.wheels) {
        if (!wheel.contactPoint || wheel.normalLoad < 30) { carry[wheel.meta.index] = 0; continue; }
        const speed = Math.hypot(chassisVelocity.x,chassisVelocity.y,chassisVelocity.z);
        const intensity = Math.max(0, wheel.dustSlip - 0.48) * 0.16 + Math.abs(controls.throttle) * Math.max(0, speed - 1.0) * 0.10 + (controls.brake ? speed * 0.035 : 0);
        carry[wheel.meta.index] += intensity * dt * 60;
        const count = Math.min(5, Math.floor(carry[wheel.meta.index]));
        carry[wheel.meta.index] -= count;
        const p = wheel.contactPoint;
        const vLong = chassisVelocity.x * forward.x
          + chassisVelocity.y * forward.y + chassisVelocity.z * forward.z;
        const spinSign = Math.sign(wheel.angularVelocity) || Math.sign(vLong)
          || Math.sign(controls.throttle) || 1;
        const slipSign = Math.abs(wheel.slipRatio) > 0.03
          ? Math.sign(wheel.slipRatio) : spinSign;
        const dustDirection = -slipSign;
        for (let n = 0; n < count; n++) {
          const sideJitter = (Math.random()-0.5)*0.7, upKick = 0.65 + Math.random()*1.55;
          const pos = new THREE.Vector3(p.x,p.y+0.04,p.z).addScaledVector(side, sideJitter*0.18);
          const vel = new THREE.Vector3(chassisVelocity.x*0.25,chassisVelocity.y*0.25,chassisVelocity.z*0.25)
            .addScaledVector(forward, dustDirection * (0.55 + Math.random()*1.3))
            .addScaledVector(side,sideJitter)
            .addScaledVector(up,upKick);
          spawn(pos,vel,0.14+Math.random()*0.22,1.4+Math.random()*1.4,0.48+Math.random()*0.13);
        }
      }
    },
    update(dt) {
      for (let i=0;i<capacity;i++) {
        const p=particles[i]; if (p.age>=p.life) { alpha[i]=0; continue; }
        p.age += dt; const fade=Math.max(0,1-p.age/p.life);
        positions[i*3]+=p.vx*dt; positions[i*3+1]+=p.vy*dt; positions[i*3+2]+=p.vz*dt;
        p.vy -= VEHICLE_CONFIG.gravity*dt; p.vx*=Math.exp(-0.42*dt); p.vz*=Math.exp(-0.42*dt); p.vy*=Math.exp(-0.12*dt);
        p.size += dt*0.13; sizes[i]=p.size; alpha[i]=fade*fade*0.78;
      }
      geometry.attributes.position.needsUpdate=true; geometry.attributes.aColor.needsUpdate=true; geometry.attributes.aSize.needsUpdate=true; geometry.attributes.aAlpha.needsUpdate=true;
    },
  };
}

function setupGraphics() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x02040a);
  camera = new THREE.PerspectiveCamera(54, 1, 0.1, 800);
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  viewport.appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0x9aaec0, 0x30343a, 0.62));
  sun = new THREE.DirectionalLight(0xf5f3ed, 2.65);
  // Fixed 30-degree solar elevation. Its position and shadow camera follow
  // the rover while the light direction remains constant across all chunks.
  sun.position.set(-0.75, 0.5, 0.433).multiplyScalar(85);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -34;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 150;
  sun.shadow.bias = -0.00018;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3;
  sunTarget = new THREE.Object3D();
  scene.add(sunTarget);
  sun.target = sunTarget;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0x9bbad0, 0.22);
  fill.position.set(10, 8, -18);
  scene.add(fill);

  addStars();
  lunarWorld = new FlatLunarWorld({ THREE, RAPIER, scene });
  vehicleModels = {
    scrambler: createVehicleVisual(THREE, scene),
    apollo: createApolloVehicleVisual(THREE, scene),
  };
  roverModel = vehicleModels.scrambler;
  cameraRig = new RoverCamera(THREE, camera);
  dustSystem = createDustSystem(THREE, scene);
  resize();
}

function resize() {
  if (!renderer) return;
  const bounds = viewport.getBoundingClientRect();
  renderer.setSize(bounds.width, bounds.height, false);
  camera.aspect = bounds.width / bounds.height;
  camera.updateProjectionMatrix();
}

function initializePhysics() {
  physicsReady = false;
  if (physicsWorld) lunarWorld.clear(physicsWorld);
  physicsWorld = new RAPIER.World({ x: 0, y: -VEHICLE_CONFIG.gravity, z: 0 });
  physicsWorld.timestep = DT;
  // Extra solver budget for the many simultaneous stone contacts, continuous
  // collision detection for fast-moving stones, and a tighter contact error
  // so a disturbed five-layer pile settles instead of sinking into itself.
  physicsWorld.numSolverIterations = 8;
  physicsWorld.numInternalPgsIterations = 2;
  physicsWorld.maxCcdSubsteps = 4;
  physicsWorld.integrationParameters.normalizedAllowedLinearError = 0.002;
  if (moonRockAsset) lunarWorld.setRockModel(moonRockAsset.geometry, moonRockAsset.material);
  const terrainInfo = lunarWorld.createSurface(seed, physicsWorld);
  rollover.heightAt = (x, z) => lunarWorld.heightAt(x, z);
  vehicleRigs = {};
  for (const mode of Object.keys(VEHICLE_SPAWNS)) {
    const spawn = VEHICLE_SPAWNS[mode];
    applyVehicleProfile(mode);
    const startY = vehicleSpawnHeight(
      (x, z) => lunarWorld.heightAt(x, z), spawn.x, spawn.z,
    );
    const rig = createVehiclePhysics({ RAPIER, world: physicsWorld, startY });
    rig.chassis.setTranslation({ x: spawn.x, y: startY, z: spawn.z }, true);
    rig.runtime = {
      steeringInput: 0, steeringWheelAngle: 0, handlePitch: 0, travelledDistance: 0,
      lastSafe: { x: spawn.x, z: spawn.z },
    };
    rig.chassis.setEnabled(mode === vehicleMode);
    vehicleRigs[mode] = rig;
  }
  const activeRig = vehicleRigs[vehicleMode];
  chassis = activeRig.chassis;
  vehicle = activeRig.vehicle;
  applyVehicleProfile(vehicleMode);
  physicsWorld.step(); // build Rapier broadphase before the first suspension ray sample
  lunarWorld.updateRockPile(VEHICLE_SPAWNS[vehicleMode].x, VEHICLE_SPAWNS[vehicleMode].z);
  loadActiveRuntime();
  accumulator = 0;
  rollover.reset();
  physicsReady = true;
  refreshAllVehicleVisuals();
  stateReadout.textContent = `STREAMED · ${terrainInfo.chunks} CHUNKS · READY`;
}

function resetWorld(nextSeed = seedInput.value) {
  seedText = (nextSeed || 'moon').trim().slice(0, 24) || 'moon';
  seed = hashString(seedText);
  seedInput.value = seedText;
  seedLabel.textContent = seedText;
  initializePhysics();
}

function inputState() {
  const forward = heldKeys.has('w') || heldKeys.has('W') || heldKeys.has('ArrowUp');
  const reverse = heldKeys.has('s') || heldKeys.has('S') || heldKeys.has('ArrowDown');
  const left = heldKeys.has('a') || heldKeys.has('A') || heldKeys.has('ArrowLeft');
  const right = heldKeys.has('d') || heldKeys.has('D') || heldKeys.has('ArrowRight');
  return {
    throttle: Number(forward) - Number(reverse),
    steering: Number(left) - Number(right),
    brake: heldKeys.has(' '),
  };
}

function captureVehicleDynamics() {
  const p = chassis.translation(), r = chassis.rotation();
  const lv = chassis.linvel(), av = chassis.angvel();
  return {
    position: { x: p.x, y: p.y, z: p.z },
    rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
    linvel: { x: lv.x, y: lv.y, z: lv.z },
    angvel: { x: av.x, y: av.y, z: av.z },
    steering: vehicle.steering ? { ...vehicle.steering } : null,
    wheels: vehicle.wheels.map(w => ({
      suspensionLength: w.suspensionLength, angularVelocity: w.angularVelocity, rotation: w.rotation,
      steerAngle: w.steerAngle, lateralSlip: w.lateralSlip, lateralForce: w.lateralForce,
      longitudinalForce: w.longitudinalForce, normalLoad: w.normalLoad,
      prevNormalLoad: w.prevNormalLoad, initializedContact: w.initializedContact,
      filteredNormal: w.filteredNormal ? { ...w.filteredNormal } : null,
      contactPoint: w.contactPoint ? { x: w.contactPoint.x, y: w.contactPoint.y, z: w.contactPoint.z } : null,
      contactNormal: w.contactNormal ? { x: w.contactNormal.x, y: w.contactNormal.y, z: w.contactNormal.z } : null,
      dustSlip: w.dustSlip, slipAngle: w.slipAngle, slipRatio: w.slipRatio,
    })),
    steeringInput, steeringWheelAngle, handlePitch, travelledDistance,
    lastSafe: { ...lastSafe }, emDamperEnergy: { ...vehicle.emDamperEnergy },
  };
}

function restoreVehicleDynamics(state) {
  chassis.setTranslation(state.position, true);
  chassis.setRotation(state.rotation, true);
  chassis.setLinvel(state.linvel, true);
  chassis.setAngvel(state.angvel, true);
  chassis.resetForces(true);
  chassis.resetTorques(true);
  if (state.steering) vehicle.steering = { ...state.steering };
  state.wheels.forEach((saved, i) => {
    const wheel = vehicle.wheels[i];
    Object.assign(wheel, saved);
    wheel.filteredNormal = saved.filteredNormal ? { ...saved.filteredNormal } : { x: 0, y: 1, z: 0 };
    wheel.contactPoint = saved.contactPoint ? { ...saved.contactPoint } : null;
    wheel.contactNormal = saved.contactNormal ? { ...saved.contactNormal } : null;
  });
  steeringInput = state.steeringInput;
  steeringWheelAngle = state.steeringWheelAngle;
  handlePitch = state.handlePitch ?? 0;
  travelledDistance = state.travelledDistance;
  lastSafe = { ...state.lastSafe };
  vehicle.emDamperEnergy = { ...state.emDamperEnergy };
  rollover.reset();
}

function captureCameraState() {
  return {
    firstPerson: cameraRig.firstPerson,
    yaw: cameraRig.yaw, targetYaw: cameraRig.targetYaw,
    pitch: cameraRig.pitch, targetPitch: cameraRig.targetPitch,
    distance: cameraRig.distance,
    lookYaw: cameraRig.lookYaw, targetLookYaw: cameraRig.targetLookYaw,
    lookPitch: cameraRig.lookPitch, targetLookPitch: cameraRig.targetLookPitch,
    position: cameraRig.position.clone(), target: cameraRig.target.clone(),
    followY: cameraRig.followY,
    cameraPosition: camera.position.clone(), cameraQuaternion: camera.quaternion.clone(),
    cameraUp: camera.up.clone(),
  };
}

function restoreCameraState(state) {
  Object.assign(cameraRig, {
    firstPerson: state.firstPerson, yaw: state.yaw, targetYaw: state.targetYaw,
    pitch: state.pitch, targetPitch: state.targetPitch, distance: state.distance,
    lookYaw: state.lookYaw, targetLookYaw: state.targetLookYaw,
    lookPitch: state.lookPitch, targetLookPitch: state.targetLookPitch,
    followY: state.followY,
  });
  cameraRig.position.copy(state.position);
  cameraRig.target.copy(state.target);
  camera.position.copy(state.cameraPosition);
  camera.quaternion.copy(state.cameraQuaternion);
  camera.up.copy(state.cameraUp);
  cameraButton.textContent = state.firstPerson ? 'Camera: FPV (C)' : 'Camera: Chase (C)';
  cameraButton.setAttribute('aria-pressed', String(state.firstPerson));
}

function toggleRecording() {
  if (replay) return;
  if (recording) {
    const duration = recording.frames.length * DT;
    lastRecording = recording;
    recording = null;
    recordButton.textContent = 'Record';
    replayButton.textContent = `Replay (${duration.toFixed(1)}s)`;
    replayButton.disabled = lastRecording.frames.length === 0;
  } else {
    recording = {
      frames: [], start: captureVehicleDynamics(), vehicleMode,
    };
    recordButton.textContent = 'Stop recording';
    replayButton.textContent = 'Replay';
  }
}

function startReplay() {
  if (replay) return;
  const rec = recording ?? lastRecording;
  if (!rec || !rec.frames.length) return;
  if (recording) {
    recording = null;
    recordButton.textContent = 'Record';
  }
  const pre = {
    vehicleMode,
    dynamics: captureVehicleDynamics(),
    camera: captureCameraState(),
  };
  if (rec.vehicleMode !== vehicleMode) applyVehicleMode(rec.vehicleMode);
  replayButton.textContent = 'Replay (Backspace to exit)';
  replay = {
    frames: rec.frames, index: 0, start: rec.start, pre, finished: false,
    vehicleMode: rec.vehicleMode,
  };
  recordButton.disabled = true;
  restoreVehicleDynamics(rec.start);
  lunarWorld.updateAround(rec.start.position.x, rec.start.position.z, physicsWorld);
  accumulator = 0;
  heldKeys.clear();
}

function exitReplay() {
  if (!replay) return;
  const pre = replay.pre;
  replay = null;
  if (vehicleMode !== pre.vehicleMode) applyVehicleMode(pre.vehicleMode);
  restoreVehicleDynamics(pre.dynamics);
  restoreCameraState(pre.camera);
  lunarWorld.updateAround(pre.dynamics.position.x, pre.dynamics.position.z, physicsWorld);
  accumulator = 0;
  heldKeys.clear();
  replayButton.textContent = lastRecording
    ? `Replay (${(lastRecording.frames.length * DT).toFixed(1)}s)` : 'Replay';
  recordButton.textContent = 'Record';
  recordButton.disabled = false;
}

function stepPhysics(deltaTime) {
  if (replay && replay.index >= replay.frames.length) {
    accumulator = 0;
    return;
  }
  accumulator = Math.min(accumulator + deltaTime, DT * 6);
  const liveControls = inputState();
  while (accumulator >= DT) {
    let controls;
    if (replay) {
      const frame = replay.frames[replay.index];
      controls = { throttle: frame.throttle, steering: frame.steering, brake: frame.brake };
      steeringInput = frame.steerInput;
      steeringWheelAngle = frame.steeringWheelAngle;
    } else {
      controls = liveControls;
      const steeringBlend = 1 - Math.exp(-DT * 10);
      steeringInput += (controls.steering - steeringInput) * steeringBlend;
      const physicalSteer = vehicle?.steering?.angle ?? 0;
      const kickback = vehicle?.steering?.kickback ?? 0;
      const wheelTarget = -(physicalSteer / VEHICLE_CONFIG.maxSteerAngle) * Math.PI * 2
        - Math.max(-0.12, Math.min(0.12, kickback * 0.01));
      const wheelBlend = 1 - Math.exp(-DT * 14);
      steeringWheelAngle += (wheelTarget - steeringWheelAngle) * wheelBlend;
    }
    const handleTarget = controls.brake ? -1 : controls.throttle;
    const handleBlend = 1 - Math.exp(-DT * 12);
    handlePitch += (handleTarget - handlePitch) * handleBlend;

    stepVehiclePhysics(THREE, RAPIER, physicsWorld, chassis, vehicle, controls, DT, steeringInput);
    if (recording) {
      recording.frames.push({
        throttle: controls.throttle, steering: controls.steering, brake: controls.brake,
        steerInput: steeringInput, steeringWheelAngle,
        time: recording.frames.length * DT,
      });
    }
    if (replay) {
      replay.index++;
      if (replay.index >= replay.frames.length && !replay.finished) {
        replay.finished = true;
        replayButton.textContent = 'Replay finished · Backspace';
        accumulator = 0;
        break;
      }
    }
    dustSystem?.emit(DT, chassis, vehicle, controls);
    const preStepPosition = chassis.translation();
    lunarWorld.updateRockPile(preStepPosition.x, preStepPosition.z);
    physicsWorld.step();
    const nextPosition = chassis.translation();
    lunarWorld.updateAround(nextPosition.x, nextPosition.z, physicsWorld);
    const ground = lunarWorld.heightAt(nextPosition.x, nextPosition.z);
    if (nextPosition.y > ground - 0.8) lastSafe = { x: nextPosition.x, z: nextPosition.z };
    if (nextPosition.y < ground - 8) {
      resetVehicleOnPlane(THREE, chassis, lastSafe.x, lastSafe.z, vehicleSpawnHeight((x, z) => lunarWorld.heightAt(x, z), lastSafe.x, lastSafe.z));
      resetWheelStates(vehicle);
    }
    const postVelocity = chassis.linvel();
    travelledDistance += Math.hypot(postVelocity.x, postVelocity.y, postVelocity.z) * DT;
    accumulator -= DT;
  }
}

function renderFrame(now) {
  const deltaTime = Math.min((now - frameTime) / 1000, 0.1);
  frameTime = now;

  if (physicsReady) {
    stepPhysics(deltaTime);
    if (!replay && rollover.update(deltaTime, chassis)) resetWheelStates(vehicle);
    refreshVehicle(THREE, roverModel, chassis, vehicle,
      steeringInput * 0.58, steeringWheelAngle, handlePitch);
    if (sun && sunTarget) {
      const p = roverModel.rover.position;
      sunTarget.position.set(p.x, p.y + 0.5, p.z);
      sun.position.set(p.x - 0.75 * 85, p.y + 0.5 * 85, p.z + 0.433 * 85);
      sun.shadow.camera.updateProjectionMatrix();
    }
    const velocity = chassis.linvel();
    distanceReadout.textContent = `${travelledDistance.toFixed(1)} m`;
    speedReadout.textContent = `${(Math.hypot(velocity.x, velocity.y, velocity.z) * 3.6).toFixed(1)} km/h`;
    surfaceReadout.textContent = 'CRATERED';
    if (photoCamera) {
      // Scripted still camera used for the README image set (`index.html?photo`).
      camera.position.copy(photoCamera.position);
      camera.up.copy(photoCamera.up);
      camera.lookAt(photoCamera.target);
      if (camera.fov !== photoCamera.fov) {
        camera.fov = photoCamera.fov;
        camera.updateProjectionMatrix();
      }
    } else {
      cameraRig.update(deltaTime, roverModel.rover, (x, z) => lunarWorld.heightAt(x, z));
    }
  }

  dustSystem?.update(deltaTime);
  renderer.render(scene, camera);
  requestAnimationFrame(renderFrame);
}

function toggleCamera() {
  const firstPerson = cameraRig.toggle();
  cameraButton.textContent = firstPerson ? 'Camera: FPV (C)' : 'Camera: Chase (C)';
  cameraButton.setAttribute('aria-pressed', String(firstPerson));
  if (firstPerson) renderer.domElement.classList.remove('orbiting');
}

function applyMode(mode) {
  suspensionMode = mode;
  setSuspensionMode(mode);
  const earth = mode === 'earth';
  suspensionButton.textContent = earth ? 'Suspension: Earth' : 'Suspension: Moon';
  suspensionButton.setAttribute('aria-pressed', String(earth));
}

function toggleMode() {
  if (replay) return;
  applyMode(suspensionMode === 'moon' ? 'earth' : 'moon');
  if (vehicle) refreshSuspensionSetup(vehicle);
  if (physicsReady) resetVehicleNow();
}

function applyVehicleMode(mode) {
  if (!vehicleModels || !vehicleModels[mode]) return;
  const switching = mode !== vehicleMode;
  if (switching && (recording || replay)) return;
  if (switching && vehicleRigs && physicsReady) {
    saveActiveRuntime();
    const previousRig = vehicleRigs[vehicleMode];
    const nextRig = vehicleRigs[mode];
    previousRig.chassis.setEnabled(false);
    nextRig.chassis.setEnabled(true);
    nextRig.chassis.wakeUp();
    nextRig.chassis.resetForces(true);
    nextRig.chassis.resetTorques(true);
    chassis = nextRig.chassis;
    vehicle = nextRig.vehicle;
    applyVehicleProfile(mode);
    const p = chassis.translation();
    lunarWorld.updateAround(p.x, p.z, physicsWorld);
    lunarWorld.updateRockPile(p.x, p.z);
    accumulator = 0;
    rollover.reset();
  }
  for (const model of Object.values(vehicleModels)) model.rover.visible = true;
  roverModel = vehicleModels[mode];
  vehicleMode = mode;
  if (switching && vehicleRigs && physicsReady) loadActiveRuntime();
  vehicleButton.textContent = mode === 'apollo' ? 'Vehicle: Apollo LRV' : 'Vehicle: Scrambler';
  vehicleButton.setAttribute('aria-pressed', String(mode === 'apollo'));
  if (physicsReady && chassis && vehicle) {
    refreshVehicle(THREE, roverModel, chassis, vehicle,
      steeringInput * 0.58, steeringWheelAngle, handlePitch);
  }
}

function toggleVehicle() {
  if (replay || recording) return;
  applyVehicleMode(vehicleMode === 'apollo' ? 'scrambler' : 'apollo');
}

function resetVehicleNow() {
  if (!physicsReady || !chassis) return;
  const p = chassis.translation();
  const safe = p.y > lunarWorld.heightAt(p.x, p.z) - 3;
  const x = safe ? p.x : lastSafe.x;
  const z = safe ? p.z : lastSafe.z;
  resetVehicleOnPlane(THREE, chassis, x, z, vehicleSpawnHeight((px, pz) => lunarWorld.heightAt(px, pz), x, z));
  lastSafe = { x, z };
  steeringInput = 0;
  steeringWheelAngle = 0;
  handlePitch = 0;
  resetWheelStates(vehicle);
  rollover.reset();
}

// Scripted still-camera helpers used by the README screenshot pass. Enabled
// only when the page is opened with `?photo`, so normal play is untouched.
function installPhotoMode() {
  if (!new URLSearchParams(location.search).has('photo')) return;
  const style = document.createElement('style');
  style.textContent = `
    body.photo-mode header, body.photo-mode .toolbar, body.photo-mode .readout,
    body.photo-mode .seed-tag, body.photo-mode .hint, body.photo-mode .recovery {
      display: none !important;
    }
    body.photo-mode #viewport canvas { cursor: default; }
  `;
  document.head.appendChild(style);
  window.__lunarPhoto = {
    get scene3d() { return scene; },
    get rover3d() { return roverModel.rover; },
    get renderer3d() { return renderer; },
    get camera3d() { return camera; },
    get world3d() { return lunarWorld; },
    get THREE() { return THREE; },
    hideUi() { document.body.classList.add('photo-mode'); },
    showUi() { document.body.classList.remove('photo-mode'); },
    setCamera(position, target, options = {}) {
      photoCamera = {
        position: new THREE.Vector3(...position),
        target: new THREE.Vector3(...target),
        up: new THREE.Vector3(...(options.up ?? [0, 1, 0])),
        fov: options.fov ?? 54,
      };
      camera.fov = photoCamera.fov;
      camera.updateProjectionMatrix();
    },
    clearCamera() {
      photoCamera = null;
      camera.fov = 54;
      camera.updateProjectionMatrix();
    },
    teleport(x, z, heading = 0) {
      if (!physicsReady || !chassis) return false;
      const half = heading * 0.5;
      chassis.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }, true);
      resetVehicleOnPlane(THREE, chassis, x, z,
        vehicleSpawnHeight((px, pz) => lunarWorld.heightAt(px, pz), x, z));
      resetWheelStates(vehicle);
      lunarWorld.updateAround(x, z, physicsWorld);
      lunarWorld.updateRockPile(x, z);
      lunarWorld.syncLooseRocks();
      lastSafe = { x, z };
      rollover.reset();
      return true;
    },
    setKeys(keys) {
      heldKeys.clear();
      for (const key of keys) heldKeys.add(key);
    },
    setWheelsVisible(visible) {
      for (const wheel of roverModel.wheels) wheel.group.visible = visible;
    },
    setWheelVisible(index, visible) {
      if (roverModel.wheels[index]) roverModel.wheels[index].group.visible = visible;
    },
    setExposure(value) { renderer.toneMappingExposure = value; },
    setStreamRadius(radius) {
      lunarWorld.radius = Math.max(1, Math.min(6, Math.round(radius)));
      lunarWorld.center = null;
      const p = chassis.translation();
      lunarWorld.updateAround(p.x, p.z, physicsWorld);
      lunarWorld.updateRockPile(p.x, p.z);
    },
    setShadowExtent(extent) {
      const size = Math.max(8, extent);
      for (const key of ['left', 'right', 'top', 'bottom']) sun.shadow.camera[key] = (key === 'left' || key === 'bottom') ? -size : size;
      sun.shadow.camera.far = Math.max(150, size * 2.5);
      sun.shadow.camera.updateProjectionMatrix();
    },
    setSuspensionMode(mode) { applyMode(mode); refreshSuspensionSetup(vehicle); },
    setVehicle(mode) { applyVehicleMode(mode); },
    state() {
      const p = chassis.translation();
      const v = chassis.linvel();
      return {
        position: { x: p.x, y: p.y, z: p.z },
        speedKmh: Math.hypot(v.x, v.z) * 3.6,
        wheels: vehicle.wheels.map(wheel => ({
          index: wheel.meta.index,
          suspensionLength: wheel.suspensionLength,
          normalLoad: wheel.normalLoad,
          steerAngle: wheel.steerAngle,
          contactPatch: wheel.contactPatch,
        })),
        vehicleMode, handlePitch,
        vehicles: Object.fromEntries(Object.entries(vehicleRigs ?? {}).map(([mode, rig]) => {
          const rp = rig.chassis.translation();
          const rv = rig.chassis.linvel();
          return [mode, {
            position: { x: rp.x, y: rp.y, z: rp.z },
            speedKmh: Math.hypot(rv.x, rv.z) * 3.6,
            wheelSuspension: rig.vehicle.wheels.map(wheel => wheel.suspensionLength),
          }];
        })),
        rockPile: lunarWorld.getRockPileStatus(),
      };
    },
    wait(milliseconds) { return new Promise(resolve => setTimeout(resolve, milliseconds)); },
  };
}

function connectControls() {
  replayButton.disabled = true;
  applyVehicleMode(vehicleMode);
  document.querySelector('#generate').addEventListener('click', () => {
    if (!replay) resetWorld();
  });
  document.querySelector('#random').addEventListener('click', () => {
    if (!replay) resetWorld(Math.random().toString(36).slice(2, 10));
  });
  seedInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !replay) resetWorld();
  });
  cameraButton.addEventListener('click', toggleCamera);
  suspensionButton.addEventListener('click', toggleMode);
  vehicleButton.addEventListener('click', toggleVehicle);
  recordButton.addEventListener('click', toggleRecording);
  replayButton.addEventListener('click', startReplay);
  resetButton.addEventListener('click', () => { if (!replay) resetVehicleNow(); });
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !cameraRig.beginOrbit(event.clientX, event.clientY)) return;
    canvas.setPointerCapture(event.pointerId);
    canvas.classList.add('orbiting');
  });
  canvas.addEventListener('pointermove', event => cameraRig.moveOrbit(event.clientX, event.clientY));
  const endOrbit = () => {
    cameraRig.endOrbit();
    canvas.classList.remove('orbiting');
  };
  canvas.addEventListener('pointerup', endOrbit);
  canvas.addEventListener('pointercancel', endOrbit);
  window.addEventListener('keydown', event => {
    if (event.key === 'Backspace' && replay && document.activeElement !== seedInput) {
      event.preventDefault();
      exitReplay();
      return;
    }
    if (event.key.toLowerCase() === 'r' && document.activeElement !== seedInput) {
      event.preventDefault();
      if (!event.repeat && !replay) resetVehicleNow();
      return;
    }
    if (event.key.toLowerCase() === 'c' && document.activeElement !== seedInput) {
      toggleCamera();
      return;
    }
    if (event.key.toLowerCase() === 'v' && document.activeElement !== seedInput) {
      if (!event.repeat) toggleVehicle();
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(event.key)) event.preventDefault();
    heldKeys.add(event.key);
  });
  window.addEventListener('keyup', event => heldKeys.delete(event.key));
  window.addEventListener('blur', () => { heldKeys.clear(); endOrbit(); });
  window.addEventListener('resize', resize);
}

async function start() {
  try {
    setupGraphics();
    connectControls();
    requestAnimationFrame(renderFrame);
    stateReadout.textContent = 'LOADING LOCAL PHYSICS…';
    await RAPIER.init();
    stateReadout.textContent = 'LOADING MOON ROCK MODEL…';
    try {
      moonRockAsset = await loadMoonRock(THREE, './models/moon_rock_fast.glb');
    } catch (error) {
      console.warn('Moon rock model failed to load:', error);
    }
    try {
      const loader = new THREE.TextureLoader();
      const groundTexture = await loader.loadAsync('./models/moon_ground.jpg');
      const groundNormal = await loader.loadAsync('./models/moon_ground_normal.jpg');
      for (const texture of [groundTexture, groundNormal]) {
        // Mirror at tile borders instead of butting edges together; this
        // removes the visible seam line between repeated ground pictures.
        texture.wrapS = THREE.MirroredRepeatWrapping;
        texture.wrapT = THREE.MirroredRepeatWrapping;
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
      }
      groundTexture.colorSpace = THREE.SRGBColorSpace;
      groundNormal.colorSpace = THREE.NoColorSpace;
      lunarWorld.setGroundTexture(groundTexture, groundNormal);
    } catch (error) {
      console.warn('Moon ground texture failed to load:', error);
    }
    resetWorld();
    installPhotoMode();
  } catch (error) {
    console.error(error);
    stateReadout.textContent = 'ENGINE ERROR · CHECK LOCAL FILES';
  }
}

start();
