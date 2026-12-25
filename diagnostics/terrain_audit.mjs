import * as THREE from '../three.module.js';
import RAPIER from '../rapier.mjs';
import { FlatLunarWorld, hashString } from '../js/world.js';

await RAPIER.init();
const seedText = process.argv[2] ?? 'highlands-audit';
const terrain = new FlatLunarWorld({ THREE, RAPIER, scene: new THREE.Scene(), testTrack: false });
const physicsWorld = new RAPIER.World({ x: 0, y: -1.62, z: 0 });
terrain.createSurface(hashString(seedText), physicsWorld);

let minimum = Infinity, maximum = -Infinity, maximumSlope = 0;
const shareAbove = { 3: 0, 8: 0, 15: 0, 20: 0 };
const step = 2, reach = 180;
let samples = 0;
for (let z = -reach; z <= reach; z += step) for (let x = -reach; x <= reach; x += step) {
  const height = terrain.heightAt(x, z);
  const dx = terrain.heightAt(x + 0.5, z) - terrain.heightAt(x - 0.5, z);
  const dz = terrain.heightAt(x, z + 0.5) - terrain.heightAt(x, z - 0.5);
  minimum = Math.min(minimum, height); maximum = Math.max(maximum, height);
  maximumSlope = Math.max(maximumSlope, Math.hypot(dx, dz));
  for (const limit of Object.keys(shareAbove)) if (height > Number(limit)) shareAbove[limit]++;
  samples++;
}
for (const limit of Object.keys(shareAbove)) shareAbove[limit] /= samples;

const meshAt = (cx, cz) => terrain.chunks.get(`${cx},${cz}`)?.group.children[0];
let seamPairs = 0, seamMismatches = 0;
for (let cz = -2; cz <= 2; cz++) for (let cx = -2; cx <= 2; cx++) {
  const mesh = meshAt(cx, cz);
  if (!mesh) continue;
  const n = terrain.resolution, p = mesh.geometry.attributes.position;
  const east = meshAt(cx + 1, cz);
  if (east) {
    const q = east.geometry.attributes.position; seamPairs++;
    for (let iz = 0; iz <= n; iz++) if (Math.abs(p.getY(iz * (n + 1) + n) - q.getY(iz * (n + 1))) > 1e-6) seamMismatches++;
  }
  const north = meshAt(cx, cz + 1);
  if (north) {
    const q = north.geometry.attributes.position; seamPairs++;
    for (let ix = 0; ix <= n; ix++) if (Math.abs(p.getY(n * (n + 1) + ix) - q.getY(ix)) > 1e-6) seamMismatches++;
  }
}

let rocks = 0, triangles = 0, inward = 0, degenerate = 0, nonManifoldEdges = 0;
for (const chunk of terrain.chunks.values()) for (const mesh of chunk.group.children) {
  const p = mesh.geometry?.attributes?.position;
  if (!p || p.count !== 540) continue;
  rocks++;
  const edges = new Map();
  const key = (i) => `${p.getX(i).toFixed(6)},${p.getY(i).toFixed(6)},${p.getZ(i).toFixed(6)}`;
  const addEdge = (a, b) => {
    const edge = [a, b].sort().join('|');
    edges.set(edge, (edges.get(edge) ?? 0) + 1);
  };
  for (let i = 0; i + 2 < p.count; i += 3) {
    triangles++;
    const a = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
    const b = new THREE.Vector3(p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1));
    const c = new THREE.Vector3(p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    if (normal.lengthSq() < 1e-14) degenerate++;
    if (normal.dot(a.clone().add(b).add(c)) <= 0) inward++;
    addEdge(key(i), key(i + 1)); addEdge(key(i + 1), key(i + 2)); addEdge(key(i + 2), key(i));
  }
  for (const count of edges.values()) if (count !== 2) nonManifoldEdges++;
}

const result = {
  seed: seedText, sampledAreaMeters: [reach * 2, reach * 2], sampleStepMeters: step,
  minimumHeightMeters: minimum, maximumHeightMeters: maximum, reliefMeters: maximum - minimum,
  maximumSampledSlope: maximumSlope, shareAboveMeters: shareAbove,
  chunks: terrain.chunks.size, seamPairs, seamMismatches,
  rocks, rockTriangles: triangles, inwardOrDegenerateTriangles: inward + degenerate,
  nonManifoldEdges, physicsColliders: physicsWorld.colliders.len(),
};
console.log(JSON.stringify(result, null, 2));
if (seamMismatches || inward || degenerate || nonManifoldEdges || physicsWorld.colliders.len() < terrain.chunks.size + rocks) process.exitCode = 1;
