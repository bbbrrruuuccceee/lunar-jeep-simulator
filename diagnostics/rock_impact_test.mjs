import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import { createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight } from '../js/vehicle.js';

const radius = Number(process.argv[2] ?? 0.35);
const stoneX = Number(process.argv[3] ?? 4.0);
const dt = 1 / 240;
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
world.timestep = dt;
const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
terrain.heightAt = () => 0;
terrain.addBoulders = () => {};
terrain.createSurface(hashString('rock-test'), world);
const { chassis, vehicle } = createVehiclePhysics({ RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0) });
world.step();
// Smooth convex test stone resting on flat ground, offset under the right-hand wheel track.
const rockBody = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
  .setTranslation(stoneX, radius, 0.86)
  .setLinearDamping(2.6).setAngularDamping(3.6).setCanSleep(false));
world.createCollider(RAPIER.ColliderDesc.ball(radius).setDensity(350).setFriction(0.98).setRestitution(0)
  .setCollisionGroups((0x0002 << 16) | 0xFFFF), rockBody);
let maxRoll = 0, maxPitch = 0, maxY = 0, maxAng = 0, maxWheelForce = 0, lateRoll = 0;
for (let step = 0; step < 1080; step++) {
  stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
    { throttle: 1, brake: false }, dt, 0);
  world.step();
  const p = chassis.translation(), w = chassis.angvel(), q = chassis.rotation();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  maxRoll = Math.max(maxRoll, Math.abs(up.z));
  maxPitch = Math.max(maxPitch, Math.abs(up.x));
  maxY = Math.max(maxY, p.y);
  maxAng = Math.max(maxAng, Math.hypot(w.x, w.y, w.z));
  for (const wheel of vehicle.wheels) maxWheelForce = Math.max(maxWheelForce, wheel.normalLoad);
  if (step > 960) lateRoll = Math.max(lateRoll, Math.abs(up.z));
}
const p = chassis.translation(), rp = rockBody.translation(), qf = chassis.rotation();
const upf = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(qf.x, qf.y, qf.z, qf.w));
console.log(JSON.stringify({
  finalRollDeg: +(Math.asin(Math.min(1, Math.abs(upf.z))) * 180 / Math.PI).toFixed(1),
  rockFinal: [+rp.x.toFixed(2), +rp.y.toFixed(2), +rp.z.toFixed(2)],
  radius, stoneX,
  finalX: +p.x.toFixed(2), finalY: +p.y.toFixed(2),
  maxRollDeg: +(Math.asin(Math.min(1, maxRoll)) * 180 / Math.PI).toFixed(1),
  maxPitchDeg: +(Math.asin(Math.min(1, maxPitch)) * 180 / Math.PI).toFixed(1),
  maxY: +maxY.toFixed(2), lateRollDeg: +(Math.asin(Math.min(1, lateRoll)) * 180 / Math.PI).toFixed(1), maxAngular: +maxAng.toFixed(2), maxWheelForce: Math.round(maxWheelForce),
}));
