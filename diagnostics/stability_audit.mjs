import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2] ?? 'diagnostics/crater_forward_trace.jsonl';
const rows = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
let maxCompressionStep = 0, maxAxisError = 0, maxAngularSpeed = 0, maxWheelForce = 0, collisionStarts = 0;
let previous = null;
for (const row of rows) {
  for (const wheel of row.wheels ?? []) {
    const old = previous?.get(wheel.index);
    if (old) maxCompressionStep = Math.max(maxCompressionStep, Math.abs(wheel.compression - old.compression));
    const axis = wheel.suspensionAxis, force = wheel.suspensionForce;
    if (axis && force) {
      const keys = ['x', 'y', 'z'];
      const axisLength = Math.hypot(...keys.map(key => axis[key]));
      const forceLength = Math.hypot(...keys.map(key => force[key]));
      if (axisLength > 0 && forceLength > 0) maxAxisError = Math.max(maxAxisError,
        Math.hypot(...keys.map(key => force[key] / forceLength - axis[key] / axisLength)));
    }
    maxWheelForce = Math.max(maxWheelForce, wheel.normalForce ?? 0);
  }
  previous = new Map((row.wheels ?? []).map(wheel => [wheel.index, wheel]));
  maxAngularSpeed = Math.max(maxAngularSpeed, Math.hypot(...Object.values(row.angularVelocity ?? {})));
  collisionStarts += (row.collisions ?? []).filter(collision => collision.started).length;
}
const result = { file: path.basename(file), steps: rows.length, seconds: rows.length / 60,
  maxCompressionChangePerStepM: maxCompressionStep, maxSuspensionAxisError: maxAxisError,
  maxWheelSupportForceN: maxWheelForce, maxAngularSpeedRadPerSec: maxAngularSpeed, collisionStarts };
console.log(JSON.stringify(result, null, 2));
if (!rows.length || maxAxisError > 1e-4 || maxCompressionStep > 0.13 || !Number.isFinite(maxAngularSpeed)) process.exitCode = 1;
