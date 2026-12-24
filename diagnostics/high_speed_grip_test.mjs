import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight, VEHICLE_CONFIG,
  getGripMode, setGripMode,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();
setGripMode(process.env.GRIP_MODE || 'simulation');

function makeWorld(stones) {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('high-speed-test'), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  if (stones) {
    for (const [x, z, radius] of [
      [10, 0.86, 0.20], [18, -0.86, 0.22], [26, 0.2, 0.16], [34, -0.4, 0.24], [44, 0.9, 0.18],
    ]) {
      const rock = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, radius, z).setLinearDamping(2.6).setAngularDamping(3.6).setCanSleep(false));
      world.createCollider(RAPIER.ColliderDesc.ball(radius).setDensity(350).setFriction(0.98)
        .setRestitution(0).setCollisionGroups((0x0002 << 16) | 0xFFFF), rock);
    }
  }
  return { world, terrain, chassis, vehicle };
}

function run({ v0, steer, seconds, stones = false }) {
  const { world, terrain, chassis, vehicle } = makeWorld(stones);
  chassis.setLinvel({ x: v0, y: 0, z: 0 }, true);
  for (const wheel of vehicle.wheels) wheel.angularVelocity = v0 / VEHICLE_CONFIG.wheelRadius;
  let maxRoll = 0, maxPitch = 0, minSpeed = Infinity, maxSlip = 0;
  let frontContactSteps = 0, totalSteps = 0, pathDistance = 0;
  let previous = chassis.translation();
  const startX = previous.x;
  for (let step = 0; step < seconds * 240; step++) {
    const t = step / 240;
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, t > 0.6 ? steer : 0);
    world.step();
    const p = chassis.translation();
    pathDistance += Math.hypot(p.x - previous.x, p.z - previous.z);
    previous = { x: p.x, z: p.z };
    terrain.updateAround(p.x, p.z, world);
    const v = chassis.linvel();
    minSpeed = Math.min(minSpeed, Math.hypot(v.x, v.z));
    const q = chassis.rotation();
    const bodyQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(bodyQ);
    const right = new THREE.Vector3(0, 0, 1).applyQuaternion(bodyQ);
    maxRoll = Math.max(maxRoll, Math.abs(Math.asin(Math.max(-1, Math.min(1, -right.y)))));
    maxPitch = Math.max(maxPitch, Math.abs(Math.asin(Math.max(-1, Math.min(1, up.x)))));
    for (const wheel of vehicle.wheels) maxSlip = Math.max(maxSlip, Math.abs(wheel.slipAngle));
    if (t > 0.6) {
      const frontLoad = vehicle.wheels[0].normalLoad + vehicle.wheels[2].normalLoad;
      if (frontLoad > 10) frontContactSteps++;
      totalSteps++;
    }
  }
  const p = chassis.translation(), v = chassis.linvel();
  return {
    startKmh: +(v0 * 3.6).toFixed(1),
    endKmh: +(Math.hypot(v.x, v.z) * 3.6).toFixed(1),
    minSpeedKmh: +(minSpeed * 3.6).toFixed(1),
    distance: +(p.x - startX).toFixed(1),
    pathDistance: +pathDistance.toFixed(1),
    maxRollDeg: +(maxRoll * 180 / Math.PI).toFixed(2),
    maxPitchDeg: +(maxPitch * 180 / Math.PI).toFixed(2),
    maxSlipAngle: +maxSlip.toFixed(3),
    frontContactFraction: +(frontContactSteps / Math.max(1, totalSteps)).toFixed(3),
  };
}

const flatRuns = [
  run({ v0: 8.33, steer: 0.6, seconds: 5 }),
  run({ v0: 13.9, steer: 0.6, seconds: 5 }),
  run({ v0: 19.4, steer: 0.5, seconds: 5 }),
  run({ v0: 22.2, steer: 0.5, seconds: 5 }),
];
const stoneRuns = [
  run({ v0: 8.33, steer: 0.4, seconds: 5, stones: true }),
  run({ v0: 13.9, steer: 0.4, seconds: 5, stones: true }),
  run({ v0: 19.4, steer: 0.3, seconds: 5, stones: true }),
];
const flatPass = flatRuns.every(r => r.maxRollDeg < 8 && r.maxPitchDeg < 8
  && r.maxSlipAngle < 1.6 && r.minSpeedKmh > r.startKmh * 0.75
  && r.frontContactFraction > 0.90);
const stonePass = stoneRuns.every(r => r.maxRollDeg < 15 && r.maxPitchDeg < 15
  && r.maxSlipAngle < 1.6 && r.minSpeedKmh > r.startKmh * 0.75
  && r.frontContactFraction > 0.5
  && r.pathDistance > r.startKmh / 3.6 * 5 * 0.75);
console.log(JSON.stringify({
  pass: flatPass && stonePass,
  checks: { flatFamilyStable: flatPass, stoneFamilyStable: stonePass },
  flatRuns, stoneRuns,
  config: {
    gripMode: getGripMode(),
    tireMu: VEHICLE_CONFIG.tireMu,
    tireLongitudinalMu: VEHICLE_CONFIG.tireLongitudinalMu,
    steeringSpeedReference: VEHICLE_CONFIG.steeringSpeedReference,
    lateralRelaxationHz: VEHICLE_CONFIG.lateralRelaxationHz,
    frontDriveShare: VEHICLE_CONFIG.frontDriveShare,
    physicsHz: 240,
  },
}, null, 2));
process.exit(flatPass && stonePass ? 0 : 1);
