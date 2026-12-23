import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import fs from 'node:fs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import {
  createVehiclePhysics, createVehicleVisual, refreshVehicle, stepVehiclePhysics,
  vehicleSpawnHeight, VEHICLE_CONFIG, WHEEL_LAYOUT, WHEEL_GEOMETRY, SUSPENSION_GEOMETRY,
  suspensionKinematics, suspensionTravelLimits, WHEEL_REST_CENTER_Y,
} from '../js/vehicle.js';

const dt = 1 / 240;
await RAPIER.init();
const travelLimits = suspensionTravelLimits(WHEEL_LAYOUT[0]);

function makeFlatWorld(addStone) {
  const world = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
  world.timestep = dt;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.addBoulders = () => {};
  terrain.createSurface(hashString('suspension-arb-test'), world);
  const { chassis, vehicle } = createVehiclePhysics({
    RAPIER, world, startY: vehicleSpawnHeight(() => 0, 0, 0),
  });
  world.step();
  if (addStone) addStone(world);
  return { world, chassis, vehicle };
}

function rollAngle(chassis) {
  const q = chassis.rotation();
  const right = new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  return Math.asin(Math.max(-1, Math.min(1, -right.y)));
}

function runCorner(antiRollScale) {
  const { world, chassis, vehicle } = makeFlatWorld();
  vehicle.antiRollScale = antiRollScale;
  let peakRoll = 0;
  for (let step = 0; step < 1440; step++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, 0.55);
    world.step();
    if (step > 720) peakRoll = Math.max(peakRoll, Math.abs(rollAngle(chassis)));
  }
  return { peakRollDeg: +(peakRoll * 180 / Math.PI).toFixed(3) };
}

function runStone(antiRollScale) {
  const { world, chassis, vehicle } = makeFlatWorld((w) => {
    const rock = w.createRigidBody(RAPIER.RigidBodyDesc.fixed()
      .setTranslation(4.0, 0.30, 0.86));
    w.createCollider(RAPIER.ColliderDesc.ball(0.30).setDensity(350).setFriction(0.98).setRestitution(0)
      .setCollisionGroups((0x0002 << 16) | 0xFFFF), rock);
  });
  vehicle.antiRollScale = antiRollScale;
  let peakRoll = 0, maxAxleTravelDiff = 0, maxArbForce = 0;
  for (let step = 0; step < 1440; step++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle,
      { throttle: 1, brake: false }, dt, 0);
    world.step();
    peakRoll = Math.max(peakRoll, Math.abs(rollAngle(chassis)));
    const c0 = VEHICLE_CONFIG.restLength - vehicle.wheels[0].suspensionLength;
    const c2 = VEHICLE_CONFIG.restLength - vehicle.wheels[2].suspensionLength;
    maxAxleTravelDiff = Math.max(maxAxleTravelDiff, Math.abs(c0 - c2));
    for (const entry of vehicle.lastAntiRoll ?? []) {
      maxArbForce = Math.max(maxArbForce, Math.abs(entry.force));
    }
  }
  return {
    peakRollDeg: +(peakRoll * 180 / Math.PI).toFixed(3),
    maxAxleTravelDiff: +maxAxleTravelDiff.toFixed(4),
    maxArbForce: Math.round(maxArbForce),
  };
}

// Kinematic envelope: full travel + full steering lock + camber gain. The tire
// must stay inside the fender arch and no suspension link may enter the tire.
function envelopeCheck() {
  let maxRadial = 0, maxTireZ = 0, maxLinkZ = 0, maxCoilZ = 0;
  const R = VEHICLE_CONFIG.wheelRadius, halfWidth = WHEEL_GEOMETRY.tireHalfWidth;
  const limits = travelLimits;
  for (const meta of WHEEL_LAYOUT) {
    const side = Math.sign(meta.z);
    for (let i = 0; i <= 40; i++) {
      const length = VEHICLE_CONFIG.restLength - limits.maxCompressionTravel
        + (limits.maxCompressionTravel + limits.maxDroopTravel) * i / 40;
      const kin = suspensionKinematics(meta, length);
      const maxSteer = VEHICLE_CONFIG.maxSteerAngle;
      for (const steer of [-maxSteer, 0, maxSteer]) {
        for (let a = 0; a < 360; a += 5) {
          const theta = a * Math.PI / 180;
          for (const z of [-halfWidth, 0, halfWidth]) {
            const p = new THREE.Vector3(Math.cos(theta) * R, Math.sin(theta) * R, z);
            p.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), kin.camber));
            p.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), steer));
            p.add(new THREE.Vector3(kin.hub.x, kin.hub.y, kin.hub.z));
            maxRadial = Math.max(maxRadial, Math.hypot(p.x - meta.x, p.y - WHEEL_REST_CENTER_Y));
            maxTireZ = Math.max(maxTireZ, Math.abs(p.z));
          }
        }
      }
      for (const p of [kin.lowerBallJoint, kin.upperBallJoint, kin.lowerPivot, kin.upperPivot]) {
        maxLinkZ = Math.max(maxLinkZ, Math.abs(p.z) + 0.030);
      }
      for (const p of [kin.shockTop, kin.shockBottom]) {
        maxCoilZ = Math.max(maxCoilZ,
          Math.abs(p.z) + SUSPENSION_GEOMETRY.coilRadius + SUSPENSION_GEOMETRY.coilWireRadius);
      }
    }
  }
  return {
    maxTireRadial: +maxRadial.toFixed(4),
    fenderInnerRadius: WHEEL_GEOMETRY.fenderInnerRadius,
    radialGap: +(WHEEL_GEOMETRY.fenderInnerRadius - maxRadial).toFixed(4),
    maxTireZ: +maxTireZ.toFixed(4),
    tireInnerFaceZ: +(Math.abs(WHEEL_LAYOUT[0].z) - WHEEL_GEOMETRY.tireHalfWidth).toFixed(4),
    maxLinkZ: +maxLinkZ.toFixed(4),
    maxCoilZ: +maxCoilZ.toFixed(4),
  };
}

// Front flare leading edge must not extend ahead of the front tire.
function fenderCheck() {
  const model = createVehicleVisual(THREE, new THREE.Scene());
  model.rover.updateMatrixWorld(true);
  let frontFenderMaxX = -Infinity;
  model.rover.traverse((object) => {
    if (!object.isMesh || object.geometry?.type !== 'ExtrudeGeometry') return;
    if (object.material?.color?.getHex() !== 0x111416) return;
    const box = new THREE.Box3().setFromObject(object);
    if (box.min.x > 0) frontFenderMaxX = Math.max(frontFenderMaxX, box.max.x);
  });
  const frontTireFrontEdge = WHEEL_LAYOUT[0].x + VEHICLE_CONFIG.wheelRadius;
  return {
    frontFenderMaxX: +frontFenderMaxX.toFixed(4),
    frontTireFrontEdge: +frontTireFrontEdge.toFixed(4),
    clearance: +(frontTireFrontEdge - frontFenderMaxX).toFixed(4),
  };
}

const cornerWith = runCorner(1), cornerWithout = runCorner(0);
const stoneWith = runStone(1), stoneWithout = runStone(0);
const envelope = envelopeCheck();
const fender = fenderCheck();
let visualRefreshRuns = true;
try {
  const { world, chassis, vehicle } = makeFlatWorld();
  const model = createVehicleVisual(THREE, new THREE.Scene());
  for (let i = 0; i < 4; i++) {
    stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle, { throttle: 1, brake: false }, dt, 0.3);
    world.step();
    refreshVehicle(THREE, model, chassis, vehicle, 0.3, 0);
  }
} catch { visualRefreshRuns = false; }
const source = fs.readFileSync(new URL('../js/vehicle.js', import.meta.url), 'utf8');
const checks = {
  visualRefreshRuns,
  arbResistsCornerRoll: cornerWith.peakRollDeg < cornerWithout.peakRollDeg,
  arbReactsToOneSidedStone: stoneWith.maxArbForce > 200 && stoneWith.peakRollDeg !== stoneWithout.peakRollDeg,
  allowsIndependentArticulation: stoneWith.maxAxleTravelDiff > 0.02,
  rollIsCalculatedNotClamped: cornerWith.peakRollDeg > 0.001 && cornerWith.peakRollDeg < 12,
  noArtificialRollClampOrDamping: !/\brollDamping\b|maxRollAngle/.test(source),
  tireStaysInsideFender: envelope.radialGap >= 0.02,
  steeredTireZIsPhysical: envelope.maxTireZ <= 1.40,
  linksStayInboardOfTire: envelope.maxLinkZ < envelope.tireInnerFaceZ,
  coilStaysInboardOfTire: envelope.maxCoilZ < envelope.tireInnerFaceZ,
  frontFenderBehindTireFrontEdge: fender.clearance > 0,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks, cornerWith, cornerWithout, stoneWith, stoneWithout, envelope, fender,
  suspension: {
    restLength: VEHICLE_CONFIG.restLength,
    maxCompressionTravel: +travelLimits.maxCompressionTravel.toFixed(4),
    maxDroopTravel: +travelLimits.maxDroopTravel.toFixed(4),
    springRate: VEHICLE_CONFIG.springRate,
    coilRate: +(VEHICLE_CONFIG.springRate / (suspensionKinematics(WHEEL_LAYOUT[0], VEHICLE_CONFIG.restLength).motionRatio ** 2)).toFixed(0),
    dampingRatio: VEHICLE_CONFIG.dampingRatio,
    antiRollFront: VEHICLE_CONFIG.antiRollFront, antiRollRear: VEHICLE_CONFIG.antiRollRear,
  },
}, null, 2));
process.exit(pass ? 0 : 1);
