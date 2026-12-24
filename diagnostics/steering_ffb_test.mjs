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

function run({ kmh, seconds, steerAt }) {
  const v0 = kmh / 3.6;
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('steering-ffb-test'), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  chassis.setLinvel({ x: v0, y: 0, z: 0 }, true);
  for (const wheel of vehicle.wheels) wheel.angularVelocity = v0 / VEHICLE_CONFIG.wheelRadius;
  let maxSteer = 0, maxTarget = 0, maxSat = 0, maxResistance = 0;
  for (let step = 0; step < seconds * 240; step++) {
    const t = step / 240;
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, steerAt(t));
    world.step();
    const p = chassis.translation();
    terrain.updateAround(p.x, p.z, world);
    maxSteer = Math.max(maxSteer, Math.abs(vehicle.steering.angle));
    maxTarget = Math.max(maxTarget, Math.abs(vehicle.steering.targetAngle));
    maxSat = Math.max(maxSat, Math.abs(vehicle.steering.satTorque));
    maxResistance = Math.max(maxResistance, vehicle.steering.resistance);
  }
  return {
    finalSteerDeg: +(vehicle.steering.angle * 180 / Math.PI).toFixed(2),
    maxSteerDeg: +(maxSteer * 180 / Math.PI).toFixed(2),
    targetDeg: +(maxTarget * 180 / Math.PI).toFixed(2),
    maxSatTorque: +maxSat.toFixed(1),
    maxResistance: +maxResistance.toFixed(1),
  };
}

const speeds = [10, 20, 30, 40];
const fullLockRuns = speeds.map(kmh => ({ kmh, ...run({ kmh, seconds: 1.5, steerAt: () => 1 }) }));
const releaseRun = run({ kmh: 30, seconds: 2.5, steerAt: t => t < 1 ? 1 : 0 });
const highSpeedTarget = run({ kmh: 100, seconds: 0.1, steerAt: () => 1 });

const maxSteerDeg = VEHICLE_CONFIG.maxSteerAngle * 180 / Math.PI;
const checks = {
  nearFullLockAt10to40: fullLockRuns.every(r => r.finalSteerDeg >= maxSteerDeg * 0.85),
  fullSteerTargetAvailableAt30to50: fullLockRuns.filter(r => r.kmh >= 30)
    .every(r => r.targetDeg >= maxSteerDeg * 0.99),
  calculatedSatTorqueBuildsWithSpeed: fullLockRuns.every((r, i) =>
    r.maxSatTorque > 10 && (i === 0 || r.maxSatTorque >= fullLockRuns[i - 1].maxSatTorque * 0.95)),
  selfCenteringReturnsToCenter: Math.abs(releaseRun.finalSteerDeg) < 4,
  highSpeedTaperOnlyNear100: highSpeedTarget.targetDeg < maxSteerDeg * 0.65
    && highSpeedTarget.targetDeg > maxSteerDeg * 0.35,
  steeringLockIs39Degrees: Math.abs(maxSteerDeg - 38.96) < 0.2,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  gripMode: getGripMode(),
  maxSteerDeg: +maxSteerDeg.toFixed(2),
  fullLockRuns, releaseRun, highSpeedTarget,
}, null, 2));
process.exit(pass ? 0 : 1);
