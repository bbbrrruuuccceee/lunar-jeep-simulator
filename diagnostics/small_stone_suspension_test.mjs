import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight, VEHICLE_CONFIG,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
world.timestep = dt;
const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
terrain.heightAt = () => 0;
terrain.addBoulders = () => {};
terrain.createSurface(hashString('small-stone-test'), world);
const { chassis, vehicle } = createVehiclePhysics({
  RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
});
world.step();

// Settle to static ride height first.
for (let i = 0; i < 3 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
    { throttle: 0, brake: false }, dt, 0);
  world.step();
}
const settledY = chassis.translation().y;
const staticSag = Math.max(...vehicle.wheels.map(
  w => VEHICLE_CONFIG.restLength - w.suspensionLength,
));

// Fixed 0.18 m stone (well below the 0.44 m wheel radius) under the right track.
const stone = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(5.0, 0.18, 0.94));
world.createCollider(RAPIER.ColliderDesc.ball(0.18).setFriction(0.98)
  .setCollisionGroups((0x0002 << 16) | 0xFFFF), stone);

const v0 = 20 / 3.6;
chassis.setLinvel({ x: v0, y: 0, z: 0 }, true);
for (const wheel of vehicle.wheels) wheel.angularVelocity = v0 / VEHICLE_CONFIG.wheelRadius;

let maxRise = 0, maxCompression = 0, maxForce = 0, maxPitch = 0, maxRoll = 0;
let measured = 0;
for (let i = 0; i < 3 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
    { throttle: 0.20, brake: false }, dt, 0);
  world.step();
  const p = chassis.translation();
  terrain.updateAround(p.x, p.z, world);
  if (p.x > 3.5 && p.x < 9.0) {
    measured++;
    maxRise = Math.max(maxRise, p.y - settledY);
    maxCompression = Math.max(maxCompression, ...vehicle.wheels.map(
      w => VEHICLE_CONFIG.restLength - w.suspensionLength,
    ));
    maxForce = Math.max(maxForce, ...vehicle.wheels.map(w => w.normalLoad));
    const q = chassis.rotation();
    const bodyQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(bodyQ);
    const right = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    maxPitch = Math.max(maxPitch, Math.abs(Math.asin(Math.max(-1, Math.min(1, up.x)))));
    maxRoll = Math.max(maxRoll, Math.abs(Math.asin(Math.max(-1, Math.min(1, -right.y)))));
  }
}

const extraCompression = maxCompression - staticSag;
const staticWheelLoad = VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity / 4;
const emEnergy = { ...vehicle.emDamperEnergy };
const checks = {
  staticSagRealistic: staticSag >= 0.04 && staticSag <= 0.11,
  smallBumpCompressesSmoothly: extraCompression >= 0.04 && extraCompression <= 0.15,
  chassisRiseSmall: maxRise < 0.10,
  forceDoesNotSpike: maxForce < staticWheelLoad * 10,
  noBigHop: maxPitch * 180 / Math.PI < 8 && maxRoll * 180 / Math.PI < 8,
  passedOverStone: measured > 100,
  electromagneticDamperAbsorbsWithoutFullReturn: emEnergy.absorbed > 0
    && emEnergy.regenerated > 0 && emEnergy.regenerated < emEnergy.absorbed,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  metrics: {
    staticSag: +staticSag.toFixed(4),
    maxCompression: +maxCompression.toFixed(4),
    extraCompression: +extraCompression.toFixed(4),
    maxChassisRise: +maxRise.toFixed(4),
    maxWheelLoadN: Math.round(maxForce),
    staticWheelLoadN: Math.round(staticWheelLoad),
    loadFactor: +(maxForce / staticWheelLoad).toFixed(2),
    maxPitchDeg: +(maxPitch * 180 / Math.PI).toFixed(2),
    maxRollDeg: +(maxRoll * 180 / Math.PI).toFixed(2),
  },
  config: {
    springRate: VEHICLE_CONFIG.springRate,
    bumpStopTravelFraction: VEHICLE_CONFIG.bumpStopTravelFraction,
    bumpRate: VEHICLE_CONFIG.bumpRate,
    emDamper: VEHICLE_CONFIG.emDamper,
    maxWheelLoadFactor: VEHICLE_CONFIG.maxWheelLoadFactor,
  },
  emDamperEnergyJoules: Object.fromEntries(
    Object.entries(emEnergy).map(([k, v]) => [k, +v.toFixed(1)]),
  ),
}, null, 2));
process.exit(pass ? 0 : 1);
