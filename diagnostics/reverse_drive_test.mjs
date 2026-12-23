import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import { createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight, VEHICLE_CONFIG } from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();
function makeWorld(seed) {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString(seed), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  return { world, terrain, chassis, vehicle };
}

const straight = makeWorld('reverse-straight');
const speeds = [];
for (let i = 0; i < 5 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, straight.world, straight.chassis, straight.vehicle,
    { throttle: -1, brake: false }, dt, 0);
  straight.world.step();
  const p = straight.chassis.translation();
  straight.terrain.updateAround(p.x, p.z, straight.world);
  if (i % 240 === 239) {
    const v = straight.chassis.linvel();
    speeds.push(+(v.x).toFixed(2));
  }
}
const v = straight.chassis.linvel();
const wheelSigns = straight.vehicle.wheels.map(w => Math.sign(w.angularVelocity));

const steer = makeWorld('reverse-steer');
let maxSteer = 0, maxYaw = 0;
for (let i = 0; i < 4 * 240; i++) {
  const steerInput = i > 120 ? 0.4 : 0;
  stepVehiclePhysics(THREE, RAPIER, steer.world, steer.chassis, steer.vehicle,
    { throttle: -1, brake: false }, dt, steerInput);
  steer.world.step();
  const p = steer.chassis.translation();
  steer.terrain.updateAround(p.x, p.z, steer.world);
  maxSteer = Math.max(maxSteer, Math.abs(steer.vehicle.steering.angle));
  const av = steer.chassis.angvel();
  maxYaw = Math.max(maxYaw, Math.abs(av.y));
}
const steerV = steer.chassis.linvel();
const checks = {
  reverseAccelerates: v.x < -2.5,
  allWheelsSpinBackward: wheelSigns.every(sign => sign < 0),
  reverseSteeringStable: Math.abs(steerV.x) > 0.4 && maxYaw < 1.5,
};
console.log(JSON.stringify({
  pass: Object.values(checks).every(Boolean),
  checks,
  straightSpeedMps: speeds,
  finalReverseMps: +v.x.toFixed(2),
  wheelSigns,
  reverseSteer: {
    speedMps: +steerV.x.toFixed(2),
    maxSteerDeg: +(maxSteer * 180 / Math.PI).toFixed(2),
    maxYawRateRadS: +maxYaw.toFixed(2),
  },
}, null, 2));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
