import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight,
  VEHICLE_CONFIG, GRIP_MODES, getGripMode, setGripMode,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();

function makeWorld() {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('grip-modes-test'), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  return { world, terrain, chassis, vehicle };
}

function frictionUse(wheel) {
  const lateralLimit = VEHICLE_CONFIG.tireMu * wheel.normalLoad;
  const longitudinalLimit = VEHICLE_CONFIG.tireLongitudinalMu * wheel.normalLoad;
  if (lateralLimit <= 0 || longitudinalLimit <= 0) return 0;
  return Math.hypot(
    wheel.lateralForce / lateralLimit,
    wheel.longitudinalForce / longitudinalLimit,
  );
}

function corner(mode) {
  setGripMode(mode);
  const { world, terrain, chassis, vehicle } = makeWorld();
  const v0 = 40 / 3.6;
  chassis.setLinvel({ x: v0, y: 0, z: 0 }, true);
  for (const wheel of vehicle.wheels) wheel.angularVelocity = v0 / VEHICLE_CONFIG.wheelRadius;
  let lateral = 0, maxSat = 0, maxSlip = 0, maxUtil = 0, samples = 0;
  for (let i = 0; i < 2 * 240; i++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, 0.3);
    world.step();
    const p = chassis.translation();
    terrain.updateAround(p.x, p.z, world);
    if (i < 120) continue;
    lateral += vehicle.wheels.reduce((sum, wheel) => sum + Math.abs(wheel.lateralForce), 0);
    maxSat = Math.max(maxSat, Math.abs(vehicle.steering.satTorque));
    maxSlip = Math.max(maxSlip, ...vehicle.wheels.map(wheel => Math.abs(wheel.slipAngle)));
    maxUtil = Math.max(maxUtil, ...vehicle.wheels.map(frictionUse));
    samples++;
  }
  return {
    mode: getGripMode(),
    averageLateralForceN: +(lateral / samples).toFixed(0),
    maxSelfAligningTorqueNm: +maxSat.toFixed(1),
    maxSlipAngleRad: +maxSlip.toFixed(3),
    maxCombinedUtilization: +maxUtil.toFixed(2),
  };
}

function lowSpeedAcceleration(mode) {
  setGripMode(mode);
  const { world, terrain, chassis, vehicle } = makeWorld();
  let rearSlip = 0, samples = 0;
  for (let i = 0; i < 2 * 240; i++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, 0);
    world.step();
    const p = chassis.translation();
    terrain.updateAround(p.x, p.z, world);
    if (i < 60) continue;
    for (const wheel of vehicle.wheels) {
      if (wheel.meta.index === 1 || wheel.meta.index === 3) {
        rearSlip += Math.abs(wheel.slipRatio);
        samples++;
      }
    }
  }
  return {
    averageRearSlipRatio: +(rearSlip / samples).toFixed(3),
  };
}

// The HUD path uses the same setter as this test: switching must update the
// live VEHICLE_CONFIG values immediately, without rebuilding the vehicle.
setGripMode('simulation');
const simulationSwitch = {
  mode: getGripMode(),
  muLat: VEHICLE_CONFIG.tireMu,
  muLong: VEHICLE_CONFIG.tireLongitudinalMu,
};
setGripMode('realistic');
const realisticSwitch = {
  mode: getGripMode(),
  muLat: VEHICLE_CONFIG.tireMu,
  muLong: VEHICLE_CONFIG.tireLongitudinalMu,
};

const simulationCorner = corner('simulation');
const realisticCorner = corner('realistic');
const simulationAccel = lowSpeedAcceleration('simulation');
const realisticAccel = lowSpeedAcceleration('realistic');
setGripMode('simulation');

const checks = {
  modesDeclared: GRIP_MODES.realistic.muLat >= 0.5 && GRIP_MODES.realistic.muLat <= 0.6
    && GRIP_MODES.realistic.muLong >= 0.5 && GRIP_MODES.realistic.muLong <= 0.6
    && GRIP_MODES.simulation.muLat === 2.20
    && GRIP_MODES.simulation.muLong === 1.40,
  switchAppliesImmediately: simulationSwitch.mode === 'simulation'
    && simulationSwitch.muLat === 2.20 && simulationSwitch.muLong === 1.40
    && realisticSwitch.mode === 'realistic'
    && realisticSwitch.muLat === 0.55 && realisticSwitch.muLong === 0.55,
  lateralForceRespondsToMode: realisticCorner.averageLateralForceN
    < simulationCorner.averageLateralForceN * 0.5,
  selfAligningTorqueRespondsToMode: realisticCorner.maxSelfAligningTorqueNm
    < simulationCorner.maxSelfAligningTorqueNm * 0.5,
  slipAngleGrowsWithLowerGrip: realisticCorner.maxSlipAngleRad
    > simulationCorner.maxSlipAngleRad * 1.5,
  frictionCircleClampedInBothModes: simulationCorner.maxCombinedUtilization <= 1.02
    && realisticCorner.maxCombinedUtilization <= 1.02,
  tractionSlipRespondsToMode: realisticAccel.averageRearSlipRatio
    > simulationAccel.averageRearSlipRatio + 0.1,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  config: GRIP_MODES,
  switch: { simulation: simulationSwitch, realistic: realisticSwitch },
  corner: { simulation: simulationCorner, realistic: realisticCorner },
  lowSpeedAcceleration: { simulation: simulationAccel, realistic: realisticAccel },
}, null, 2));
process.exit(pass ? 0 : 1);
