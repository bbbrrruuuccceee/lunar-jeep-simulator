import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight,
  applyVehicleProfile,
} from '../js/vehicle.js';

await RAPIER.init();

function makeWorld(dt) {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('timestep'), world);
  applyVehicleProfile('apollo');
  const startY = vehicleSpawnHeight(() => 0, 0, 0);
  const { chassis, vehicle } = createVehiclePhysics({ RAPIER, world, startY });
  world.step();
  return { world, chassis, vehicle, startY };
}

function run(dt, seconds) {
  const m = makeWorld(dt);
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    stepVehiclePhysics(THREE, RAPIER, m.world, m.chassis, m.vehicle,
      { throttle: 1, brake: false }, dt, 0);
    m.world.step();
  }
  const p = m.chassis.translation();
  const v = m.chassis.linvel();
  return {
    dt,
    speedKmh: Math.hypot(v.x, v.z) * 3.6,
    height: p.y,
    x: p.x,
    usedWh: m.vehicle.battery.usedWh,
  };
}

const runs = [1 / 120, 1 / 240, 1 / 480].map(dt => run(dt, 3.0));
const finest = runs[runs.length - 1];
const speedErrors = runs.slice(0, -1).map(r =>
  Math.abs(r.speedKmh - finest.speedKmh) / Math.max(1e-6, finest.speedKmh));
const heightErrors = runs.slice(0, -1).map(r =>
  Math.abs(r.height - finest.height));
const checks = {
  timestepSettingsApplied: runs.every(r => r.dt > 0),
  speedConverges: Math.max(...speedErrors) < 0.03,
  heightConverges: Math.max(...heightErrors) < 0.002,
  noBatteryStepBlowup: runs.every(r => r.usedWh > 0 && r.usedWh < 10),
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  runs: runs.map(r => ({
    dt: r.dt,
    stepsPerSecond: +(1 / r.dt).toFixed(0),
    speedKmh: +r.speedKmh.toFixed(3),
    heightM: +r.height.toFixed(5),
    xM: +r.x.toFixed(5),
    batteryUsedWh: +r.usedWh.toFixed(6),
  })),
  relativeSpeedErrorVsFinest: speedErrors.map(e => +e.toFixed(5)),
  heightErrorVsFinestM: heightErrors.map(e => e.toExponential(2)),
}, null, 2));
process.exit(pass ? 0 : 1);
