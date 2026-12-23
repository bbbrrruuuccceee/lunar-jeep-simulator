import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';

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
terrain.heightAt = () => 0;
terrain.setRockModel(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial());
terrain.createSurface(hashString('stone-pile-test'), world);
terrain.updateAround(116, 0, world);

const entries = [];
for (const chunk of terrain.chunks.values()) {
  for (const entry of chunk.cavityRocks?.entries ?? []) entries.push(entry);
}
const start = entries.map(entry => {
  const p = entry.body.translation();
  return { x: p.x, y: p.y, z: p.z };
});
const heightBuckets = new Set(start.map(p => Math.round(p.y / 0.1)));
const allDynamic = entries.every(entry => entry.body.isDynamic());
const allAsleep = entries.every(entry => entry.body.isSleeping());

// A kinematic pusher moves through the pile. The stones must wake and move
// through their own contacts; the pusher does not apply forces directly.
const pusher = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
  .setTranslation(114.2, 0.75, 0));
world.createCollider(RAPIER.ColliderDesc.ball(0.55)
  .setCollisionGroups((0x0002 << 16) | 0xFFFF), pusher);
let maxAwake = 0, maxStoneSpeed = 0;
for (let i = 0; i < 600; i++) {
  pusher.setNextKinematicTranslation({ x: 114.2 + i * dt * 2.4, y: 0.75, z: 0 });
  world.step();
  terrain.syncLooseRocks();
  let awake = 0;
  for (const entry of entries) {
    if (!entry.body.isSleeping()) awake++;
    const v = entry.body.linvel();
    maxStoneSpeed = Math.max(maxStoneSpeed, Math.hypot(v.x, v.y, v.z));
  }
  maxAwake = Math.max(maxAwake, awake);
}
const after = entries.map(entry => {
  const p = entry.body.translation();
  return { x: p.x, y: p.y, z: p.z };
});
const moved = after.map((p, i) => Math.hypot(p.x - start[i].x, p.y - start[i].y, p.z - start[i].z));
console.log(JSON.stringify({
  stones: entries.length,
  allBodiesDynamic: allDynamic,
  allAsleepBeforePush: allAsleep,
  initialLayerBands: heightBuckets.size,
  initialMaxY: +Math.max(...start.map(p => p.y)).toFixed(3),
  maxAwakeWhilePushing: maxAwake,
  moved05: moved.filter(d => d > 0.05).length,
  moved025: moved.filter(d => d > 0.25).length,
  maxDisplacement: +Math.max(...moved).toFixed(2),
  maxStoneSpeed: +maxStoneSpeed.toFixed(2),
}, null, 2));
