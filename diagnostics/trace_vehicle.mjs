import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import { createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight, VEHICLE_CONFIG } from '../js/vehicle.js';

const mode = process.argv[2] ?? 'flat';
if (!['flat', 'crater', 'flat-no-torque-reset'].includes(mode)) throw new Error('Use: node diagnostics/trace_vehicle.mjs flat|crater|flat-no-torque-reset');
await RAPIER.init();
const dt = 1 / 60;
const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
world.timestep = dt;
const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
if (mode !== 'crater') {
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
}
terrain.createSurface(hashString(mode === 'flat' ? 'deterministic-flat-test' : 'rim-81'), world);
const { chassis, vehicle } = createVehiclePhysics({
  RAPIER, world,
  startY: vehicleSpawnHeight((x, z) => terrain.heightAt(x, z), 0, 0),
});
if (mode === 'flat-no-torque-reset') chassis.resetTorques = () => {};
vehicle.captureTrace = true;
world.step(); // populate Rapier's broadphase before ray tests
const events = new RAPIER.EventQueue(true);
const spikeThreshold = 1.0;
let firstSpinStep = null, firstForceCapStep = null, maxAngular = 0, maxWheelForce = 0, collisionStarts = 0, collisionStops = 0;
for (let step = 0; step < 300; step++) {
  stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
    { throttle: 1, brake: false }, dt, 0);
  const appliedForce = chassis.userForce(), appliedTorque = chassis.userTorque();
  world.step(events);
  terrain.updateAround(chassis.translation().x, chassis.translation().z, world);
  const p = chassis.translation(), v = chassis.linvel(), w = chassis.angvel(), q = chassis.rotation();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  const ang = Math.hypot(w.x, w.y, w.z);
  const maxWheel = Math.max(...vehicle.lastTrace.map(t => t.normalForce ?? 0));
  maxAngular = Math.max(maxAngular, ang); maxWheelForce = Math.max(maxWheelForce, maxWheel);
  if (firstSpinStep === null && ang >= spikeThreshold) firstSpinStep = step;
  if (firstForceCapStep === null && maxWheel >= VEHICLE_CONFIG.mass * 1.62 / 4 * 1.999) firstForceCapStep = step;
  const collisions = [];
  events.drainCollisionEvents((h1, h2, started) => {
    collisions.push({ h1, h2, started });
    if (started) collisionStarts++; else collisionStops++;
  });
  console.log(JSON.stringify({
    step, time: Number((step * dt).toFixed(4)), mode,
    position: p, linearVelocity: v, angularVelocity: w, upVector: up.toArray(),
    appliedForce, appliedTorque,
    wheels: vehicle.lastTrace, collisions,
  }));
}
console.error(JSON.stringify({
  summary: true, mode, mass: chassis.mass(), principalInertia: chassis.principalInertia(),
  localCom: chassis.localCom(), colliderCount: chassis.numColliders(), chunks: terrain.chunks.size,
  finalPosition: chassis.translation(), finalLinearVelocity: chassis.linvel(), finalAngularVelocity: chassis.angvel(),
  maxAngularVelocity: maxAngular, maxWheelNormalForce: maxWheelForce,
  firstAngularSpikeStep: firstSpinStep, firstForceLimitStep: firstForceCapStep,
  collisionStarts, collisionStops,
}));
