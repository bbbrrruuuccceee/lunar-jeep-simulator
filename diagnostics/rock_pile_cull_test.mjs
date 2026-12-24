import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';

const dt = 1 / 120;
await RAPIER.init();

function makeWorld(seed = 'rock-pile-cull-test') {
  const world = new RAPIER.World({ x: 0, y: -1.625, z: 0 });
  world.timestep = dt;
  world.numSolverIterations = 8;
  world.numInternalPgsIterations = 2;
  world.maxCcdSubsteps = 4;
  world.integrationParameters.normalizedAllowedLinearError = 0.002;
  const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene() });
  terrain.heightAt = () => 0;
  terrain.setRockModel(
    new THREE.IcosahedronGeometry(1, 2),
    new THREE.MeshStandardMaterial(),
  );
  terrain.createSurface(hashString(seed), world);
  terrain.updateAround(120, 0, world);
  return { world, terrain };
}

const { world, terrain } = makeWorld();
const entries = terrain.loadedCavityEntries;
const startPositions = entries.map(entry => {
  const p = entry.body.translation();
  return { x: p.x, y: p.y, z: p.z };
});

// The chunks can still be loaded while the rover is far away. In that case
// the pile bodies must be removed from the dynamic set, zeroed and frozen.
terrain.updateRockPile(0, 0);
const farStatus = terrain.getRockPileStatus();
const farSleeping = entries.every(entry => entry.body.isSleeping());
const farEnabled = entries.filter(entry => entry.body.isEnabled()).length;
terrain.syncLooseRocks();
const farPositions = entries.map(entry => {
  const p = entry.body.translation();
  return { x: p.x, y: p.y, z: p.z };
});
const farStayedPut = farPositions.every((p, i) => (
  Math.abs(p.x - startPositions[i].x) < 1e-6
  && Math.abs(p.y - startPositions[i].y) < 1e-6
  && Math.abs(p.z - startPositions[i].z) < 1e-6
));

// Hysteresis: 86 m from the pile is still inactive; 76 m reactivates it.
terrain.updateRockPile(30, 0);
const stillInactive = terrain.getRockPileStatus().active === false;
terrain.updateRockPile(40, 0);
const activeStatus = terrain.getRockPileStatus();
const allFixedWhenActive = entries.every(entry => entry.body.isFixed());

// Approaching the pile only converts/wakes the stones inside the near radius.
for (let i = 0; i < 8; i++) terrain.updateRockPile(110, 0);
const nearStatus = terrain.getRockPileStatus();
const someDynamic = entries.filter(entry => entry.body.isDynamic()).length;
const someWoken = nearStatus.awake;

// Let the near section settle. It must not explode into a twitchy pile.
let maxStoneSpeed = 0;
for (let i = 0; i < 120; i++) {
  terrain.updateRockPile(110, 0);
  world.step();
  terrain.syncLooseRocks();
  for (const entry of entries) {
    const v = entry.body.linvel();
    maxStoneSpeed = Math.max(maxStoneSpeed, Math.hypot(v.x, v.y, v.z));
  }
}
const settledNear = terrain.getRockPileStatus();

// A forced nonzero velocity must be cleared when the pile goes far again.
const testEntry = entries.find(entry => entry.body.isDynamic());
testEntry.body.setLinvel({ x: 2, y: 3, z: 4 }, true);
testEntry.body.setAngvel({ x: 1, y: 1, z: 1 }, true);
terrain.updateRockPile(0, 0);
const frozenVelocity = testEntry.body.linvel();
const frozenAngular = testEntry.body.angvel();
const afterFreeze = terrain.getRockPileStatus();

// Timing comparison with the same loaded chunks: far culling versus the
// near section actively simulating. This is noisy by nature, so the test
// asserts only that the culled case is measurably cheaper.
function timedRun(x, activate) {
  const { world: w, terrain: t } = makeWorld('rock-pile-timing');
  t.updateRockPile(0, 0);
  if (activate) {
    t.updateRockPile(40, 0);
    for (let i = 0; i < 8; i++) t.updateRockPile(110, 0);
  }
  const start = performance.now();
  for (let i = 0; i < 240; i++) {
    t.updateRockPile(x, 0);
    w.step();
    t.syncLooseRocks();
  }
  return performance.now() - start;
}
const farMs = timedRun(0, false);
const nearMs = timedRun(110, true);

const checks = {
  pileLoaded: entries.length === 445,
  farCullsPile: farStatus.active === false && farStatus.enabled === 0
    && farStatus.awake === 0,
  farBodiesSleeping: farSleeping,
  farBodiesStayPut: farStayedPut,
  hysteresisDeactivatesAt86m: stillInactive,
  reactivatesAt76m: activeStatus.active === true
    && activeStatus.enabled === 445 && activeStatus.awake === 0,
  farBodiesFixedWhileActive: allFixedWhenActive,
  nearWakesOnlyNearStones: someWoken > 0 && someWoken < entries.length,
  nearBodiesDynamic: someDynamic > 0 && someDynamic < entries.length,
  nearSectionDoesNotTwitch: maxStoneSpeed < 2.0,
  nearSectionCanSettle: settledNear.awake > 0,
  deactivationZerosVelocity: frozenVelocity.x === 0 && frozenVelocity.y === 0
    && frozenVelocity.z === 0 && frozenAngular.x === 0
    && frozenAngular.y === 0 && frozenAngular.z === 0,
  deactivationDisablesAll: afterFreeze.active === false
    && afterFreeze.enabled === 0 && afterFreeze.awake === 0,
  farStepTimeCheaper: farMs < nearMs,
};
const pass = Object.values(checks).every(Boolean);
console.log(JSON.stringify({
  pass, checks,
  stones: entries.length,
  states: {
    far: farStatus,
    activeFar: activeStatus,
    near: nearStatus,
    settledNear,
    afterFreeze,
  },
  near: {
    dynamicBodies: someDynamic,
    wokenBodies: someWoken,
    maxStoneSpeed: +maxStoneSpeed.toFixed(3),
  },
  timing: {
    farMs: +farMs.toFixed(1),
    nearMs: +nearMs.toFixed(1),
    speedup: +(nearMs / farMs).toFixed(2),
  },
}, null, 2));
process.exit(pass ? 0 : 1);
