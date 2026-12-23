import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight, VEHICLE_CONFIG,
  BODY_COLLIDER_LAYOUT, suspensionKinematics, suspensionTravelLimits,
  WHEEL_LAYOUT, WHEEL_REST_CENTER_Y,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();
const travelLimits = suspensionTravelLimits(WHEEL_LAYOUT[0]);

function makeFlat(lift = 0) {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('landing-test'), world);
  const base = vehicleSpawnHeight(() => 0, 0, 0);
  const { chassis, vehicle } = createVehiclePhysics({ RAPIER, world, startY: base + lift });
  world.step();
  return { world, terrain, chassis, vehicle, base };
}

// 1. Static ride height and preload.
const staticRun = makeFlat();
for (let i = 0; i < 480; i++) {
  stepVehiclePhysics(THREE, RAPIER, staticRun.world, staticRun.chassis, staticRun.vehicle,
    { throttle: 0, brake: false }, dt, 0);
  staticRun.world.step();
}
const staticCompression = Math.max(...staticRun.vehicle.wheels.map(
  w => Math.abs(VEHICLE_CONFIG.restLength - w.suspensionLength),
));
const staticLoad = staticRun.vehicle.wheels.reduce((sum, w) => sum + w.normalLoad, 0);

// 2. Mid-air droop and camber.
const air = makeFlat(4.0);
let airSteps = 0;
while (air.chassis.translation().y > air.base + 1.2 && airSteps < 240) {
  stepVehiclePhysics(THREE, RAPIER, air.world, air.chassis, air.vehicle,
    { throttle: 0, brake: false }, dt, 0);
  air.world.step();
  airSteps++;
}
const airLengths = air.vehicle.wheels.map(w => w.suspensionLength);
const airCamberMax = Math.max(...air.vehicle.wheels.map(w =>
  Math.abs(suspensionKinematics(w.meta, w.suspensionLength).camber) * 180 / Math.PI));

// 3. Drop from 5 m: max compression, chassis clearance, settling.
const drop = makeFlat(5.0);
let maxCompression = 0, minClearance = Infinity, maxImpactSpeed = 0, settled = -1, landed = false;
let maxWheelLoad = 0;
for (let i = 0; i < 6 * 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, drop.world, drop.chassis, drop.vehicle,
    { throttle: 0, brake: false }, dt, 0);
  drop.world.step();
  const p = drop.chassis.translation(), v = drop.chassis.linvel(), w = drop.chassis.angvel();
  maxCompression = Math.max(maxCompression, ...drop.vehicle.wheels.map(
    wheel => VEHICLE_CONFIG.restLength - wheel.suspensionLength,
  ));
  maxWheelLoad = Math.max(maxWheelLoad, ...drop.vehicle.wheels.map(wheel => wheel.normalLoad));
  minClearance = Math.min(minClearance, p.y - 0.5175);
  maxImpactSpeed = Math.max(maxImpactSpeed, -v.y);
  if (p.y < drop.base + 0.25) landed = true;
  if (landed && settled < 0 && Math.abs(v.y) < 0.04 && Math.abs(v.x) < 0.06
    && Math.abs(v.z) < 0.06 && Math.hypot(w.x, w.y, w.z) < 0.08) settled = i;
}

// 4. Low-speed full steering lock.
const steerRun = makeFlat();
for (let i = 0; i < 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, steerRun.world, steerRun.chassis, steerRun.vehicle,
    { throttle: 0, brake: false }, dt, 1);
  steerRun.world.step();
}
const lowSpeedSteerDeg = Math.max(...steerRun.vehicle.wheels.map(w => w.steerAngle)) * 180 / Math.PI;

// 5. Collider layout: nothing hangs below the visible front bumper/skid.
const frontParts = BODY_COLLIDER_LAYOUT.parts.filter(p => p.at[0] > 1.5 && p.name !== 'skidFloor');
const frontLowest = Math.min(...frontParts.map(p => p.at[1] - p.half[1] - (p.rotZ ? p.half[0] * Math.abs(Math.sin(p.rotZ)) : 0)));
const tubLowest = BODY_COLLIDER_LAYOUT.tub.at[1] - BODY_COLLIDER_LAYOUT.tub.half[1];
const frontMost = Math.max(...frontParts.map(p => p.at[0] + p.half[0]));

const checks = {
  staticPreloadSupportsWeight: Math.abs(staticLoad - VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity) < 40
    && staticCompression >= 0.04 && staticCompression <= 0.11,
  droopIsLimited: Math.max(...airLengths) <= travelLimits.droopLengthLimit + 0.002,
  droopCamberNeutral: airCamberMax <= 3.0,
  landingDoesNotBottomOut: maxCompression <= travelLimits.maxCompressionTravel * 1.001,
  landingLoadStaysBelowCeiling: maxWheelLoad <= VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity / 4 * VEHICLE_CONFIG.maxWheelLoadFactor * 1.001,
  landingKeepsChassisClear: minClearance > 0.15,
  landingSettlesQuickly: settled >= 0 && settled / 240 < 5.5,
  lowSpeedFullSteeringLock: lowSpeedSteerDeg > 35
    && Math.abs(lowSpeedSteerDeg - VEHICLE_CONFIG.maxSteerAngle * 180 / Math.PI) < 0.2,
  noHiddenLowerFrontCollider: frontLowest > -0.33 && tubLowest > -0.32 && frontMost < 2.42,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  metrics: {
    staticLoad: Math.round(staticLoad),
    weight: Math.round(VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity),
    staticCompression: +staticCompression.toFixed(4),
    maxAirSuspensionLength: +Math.max(...airLengths).toFixed(3),
    maxDroopAllowed: +travelLimits.droopLengthLimit.toFixed(3),
    airCamberMaxDeg: +airCamberMax.toFixed(2),
    maxCompression: +maxCompression.toFixed(4),
    maxCompressionRatio: +(maxCompression / travelLimits.maxCompressionTravel).toFixed(3),
    maxWheelLoadFactorReached: +(maxWheelLoad / (VEHICLE_CONFIG.mass * VEHICLE_CONFIG.gravity / 4)).toFixed(2),
    maxWheelLoadFactorCeiling: VEHICLE_CONFIG.maxWheelLoadFactor,
    minChassisClearance: +minClearance.toFixed(3),
    maxImpactSpeed: +maxImpactSpeed.toFixed(2),
    settleSeconds: settled >= 0 ? +(settled / 240).toFixed(2) : null,
    lowSpeedSteerDeg: +lowSpeedSteerDeg.toFixed(2),
    maxSteerDeg: +(VEHICLE_CONFIG.maxSteerAngle * 180 / Math.PI).toFixed(2),
    frontColliderLowest: +frontLowest.toFixed(3),
    tubColliderLowest: +tubLowest.toFixed(3),
    frontColliderMostForward: +frontMost.toFixed(3),
    springRate: VEHICLE_CONFIG.springRate,
    dampingRatio: VEHICLE_CONFIG.dampingRatio,
    bumpStopTravelFraction: VEHICLE_CONFIG.bumpStopTravelFraction,
    bumpRate: VEHICLE_CONFIG.bumpRate,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
