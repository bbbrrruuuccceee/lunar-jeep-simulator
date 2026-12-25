import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';
import { createVehiclePhysics, stepVehiclePhysics, vehicleSpawnHeight } from '../js/vehicle.js';

const dt = 1 / 120;
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -1.625, z: 0 });
world.timestep = dt;
world.numSolverIterations = 8;
world.numInternalPgsIterations = 2;
world.maxCcdSubsteps = 4;
world.integrationParameters.normalizedAllowedLinearError = 0.002;
const scene = new THREE.Scene();
const terrain = new FlatLunarWorld({ THREE, RAPIER, scene });
terrain.testTrack = true;
terrain.setRockModel(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial());
terrain.createSurface(hashString('stone-drive-test'), world);
terrain.updateAround(112, 0, world);
const heightAt = (x, z) => terrain.heightAt(x, z);
const startX = 112, startZ = 0;
const startY = vehicleSpawnHeight(heightAt, startX, startZ);
const { chassis, vehicle } = createVehiclePhysics({ RAPIER, world, startY });
chassis.setTranslation({ x: startX, y: startY, z: startZ }, true);
for (let i = 0; i < 240; i++) {
  stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle, { throttle: 0, steering: 0, brake: false }, dt, 0);
  world.step();
  terrain.updateAround(chassis.translation().x, chassis.translation().z, world);
  terrain.updateRockPile(chassis.translation().x, chassis.translation().z);
}
const entries = [];
for (const chunk of terrain.chunks.values()) for (const entry of chunk.cavityRocks?.entries ?? []) entries.push(entry);
const before = entries.map(e => { const p = e.body.translation(); return { x: p.x, y: p.y, z: p.z }; });
let maxRoll = 0, maxPitch = 0, maxSpeed = 0, maxStoneSpeed = 0;
for (let i = 0; i < 900; i++) {
  if (chassis.translation().x > 140) break;
  stepVehiclePhysics(THREE, RAPIER, world, chassis, vehicle, { throttle: 1, steering: 0, brake: false }, dt, 0);
  world.step();
  const p = chassis.translation();
  terrain.updateAround(p.x, p.z, world);
  terrain.updateRockPile(p.x, p.z);
  const q = chassis.rotation();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));
  maxRoll = Math.max(maxRoll, Math.abs(up.z));
  maxPitch = Math.max(maxPitch, Math.abs(up.x));
  const v = chassis.linvel();
  maxSpeed = Math.max(maxSpeed, Math.hypot(v.x, v.y, v.z));
  for (const e of entries) { const sv = e.body.linvel(); maxStoneSpeed = Math.max(maxStoneSpeed, Math.hypot(sv.x, sv.y, sv.z)); }
}
const after = entries.map(e => { const p = e.body.translation(); return { x: p.x, y: p.y, z: p.z }; });
const moved = after.map((p, i) => Math.hypot(p.x - before[i].x, p.y - before[i].y, p.z - before[i].z));
const outside = after.filter(p => p.x > 124.5 || p.x < 115.5 || Math.abs(p.z) > 2.5).length;
console.log(JSON.stringify({
  finalX: +chassis.translation().x.toFixed(2),
  finalY: +chassis.translation().y.toFixed(2),
  maxSpeed: +maxSpeed.toFixed(2),
  maxStoneSpeed: +maxStoneSpeed.toFixed(2),
  maxRollDeg: +(Math.asin(maxRoll) * 180 / Math.PI).toFixed(1),
  maxPitchDeg: +(Math.asin(maxPitch) * 180 / Math.PI).toFixed(1),
  stones: entries.length,
  moved05: moved.filter(d => d > 0.05).length,
  moved025: moved.filter(d => d > 0.25).length,
  movedMax: +Math.max(...moved).toFixed(2),
  displacedFromFloor: outside,
  asleep: entries.filter(e => e.body.isSleeping()).length,
}, null, 2));
