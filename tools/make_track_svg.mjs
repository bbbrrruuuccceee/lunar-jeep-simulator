import fs from 'node:fs';
import * as THREE from '../three.module.js';
import { FlatLunarWorld, hashString } from '../js/world.js';

const w = new FlatLunarWorld({ THREE, RAPIER: null, scene: new THREE.Scene() });
w.seed = hashString('mare-tranquillitatis');
w.trackBaseY = 0;
const X0 = 90, X1 = 1730, Y0 = 205, Y1 = 525;
const xMin = 0, xMax = 148, hMin = -3.8, hMax = 3.6;
const sx = x => X0 + (x - xMin) / (xMax - xMin) * (X1 - X0);
const sy = h => Y1 - (h - hMin) / (hMax - hMin) * (Y1 - Y0);
const val = (x, z) => w.heightAt(x, z);
const step = 0.25;
const paths = {};
for (const [name, z] of [['left', -1.6], ['right', 1.6]]) {
  const pts = [];
  for (let x = 0; x <= 148.001; x += step) pts.push(`${sx(x).toFixed(1)},${sy(val(x, z)).toFixed(1)}`);
  paths[name] = 'M' + pts.join(' L');
}
const grid = [];
for (const h of [-3, -2, -1, 0, 1, 2, 3]) {
  grid.push(`<line x1="${X0}" y1="${sy(h)}" x2="${X1}" y2="${sy(h)}" stroke="${h === 0 ? '#63758a' : '#1b2836'}" stroke-width="${h === 0 ? 1.4 : 1}"/>`);
  grid.push(`<text x="${X0 - 14}" y="${sy(h) + 5}" fill="#74879b" font-family="Menlo, monospace" font-size="15" text-anchor="end">${h > 0 ? '+' + h : h} m</text>`);
}
for (let x = 0; x <= 140; x += 20) {
  grid.push(`<line x1="${sx(x)}" y1="${Y0}" x2="${sx(x)}" y2="${Y1}" stroke="#172430" stroke-width="1"/>`);
  grid.push(`<text x="${sx(x)}" y="${Y1 + 26}" fill="#637588" font-family="Menlo, monospace" font-size="14" text-anchor="middle">${x} m</text>`);
}
const bands = [
  { x0: 4, x1: 40, c: '#d9b382', label: '1.0 m platform', sub: 'ramp 4–9 · top 9–35 · ramp 35–40' },
  { x0: 44, x1: 100, c: '#9bd2dc', label: '2.8 m platform', sub: 'ramp 44–56 · top 56–88 · ramp 88–100' },
  { x0: 104, x1: 136, c: '#718aa4', label: '3.2 m rock cavity', sub: 'down 104–116 · floor 116–124 · up 124–136' },
];
const bandSvg = bands.map(b => `
  <rect x="${sx(b.x0)}" y="${Y0}" width="${sx(b.x1) - sx(b.x0)}" height="${Y1 - Y0}" fill="${b.c}" opacity="0.055"/>
  <line x1="${sx(b.x0)}" y1="${Y0}" x2="${sx(b.x0)}" y2="${Y1}" stroke="${b.c}" stroke-opacity="0.55" stroke-dasharray="4 5"/>
  <line x1="${sx(b.x1)}" y1="${Y0}" x2="${sx(b.x1)}" y2="${Y1}" stroke="${b.c}" stroke-opacity="0.55" stroke-dasharray="4 5"/>
  <text x="${sx((b.x0 + b.x1) / 2)}" y="${Y0 - 28}" fill="${b.c}" font-family="Helvetica, Arial, sans-serif" font-size="19" font-weight="700" text-anchor="middle">${b.label}</text>
  <text x="${sx((b.x0 + b.x1) / 2)}" y="${Y0 - 8}" fill="#8fa1b3" font-family="Menlo, monospace" font-size="13" text-anchor="middle">${b.sub}</text>
`).join('');
const waves = [
  { x0: 10, x1: 16, label: 'washboard' },
  { x0: 16, x1: 28, label: 'split L/R waves' },
  { x0: 28, x1: 33.5, label: 'alt. bumps' },
  { x0: 58, x1: 68, label: 'sin / cos waves' },
  { x0: 68, x1: 79, label: 'large cos / sin waves' },
  { x0: 79, x1: 87, label: 'alt. bumps' },
];
const waveSvg = waves.map((b, i) => {
  const y = Y1 + 66 + (i % 2) * 44;
  return `
  <line x1="${sx(b.x0)}" y1="${Y1}" x2="${sx(b.x0)}" y2="${y - 18}" stroke="#3e5366" stroke-width="1" stroke-dasharray="2 4"/>
  <line x1="${sx(b.x1)}" y1="${Y1}" x2="${sx(b.x1)}" y2="${y - 18}" stroke="#3e5366" stroke-width="1" stroke-dasharray="2 4"/>
  <line x1="${sx(b.x0)}" y1="${y - 18}" x2="${sx(b.x1)}" y2="${y - 18}" stroke="#566b7f" stroke-width="1"/>
  <text x="${sx((b.x0 + b.x1) / 2)}" y="${y}" fill="#9bb0c3" font-family="Menlo, monospace" font-size="13" text-anchor="middle">${b.label}</text>`;
}).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="760" viewBox="0 0 1800 760">
<rect width="1800" height="760" fill="#070c13"/>
<text x="90" y="54" fill="#e8eef5" font-family="Helvetica, Arial, sans-serif" font-size="30" font-weight="700">LUNAR JEEP V10.57 · FIXED TEST TRACK</text>
<text x="90" y="88" fill="#8799ab" font-family="Menlo, monospace" font-size="15">148 m course · sampled from the same height function as the render and collision meshes · identical for every seed</text>
<rect x="${X0}" y="${Y0}" width="${X1 - X0}" height="${Y1 - Y0}" fill="#0b131d" stroke="#263647"/>
${bandSvg}
${grid.join('\n')}
<path d="${paths.left}" fill="none" stroke="#8ad3e3" stroke-width="2.2"/>
<path d="${paths.right}" fill="none" stroke="#e6b782" stroke-width="2.2"/>
<text x="1160" y="58" fill="#8ad3e3" font-family="Menlo, monospace" font-size="14">— left wheel path (z = −1.6 m)</text>
<text x="1160" y="84" fill="#e6b782" font-family="Menlo, monospace" font-size="14">— right wheel path (z = +1.6 m)</text>
${waveSvg}
<text x="${sx(120)}" y="${sy(-3.2) - 18}" fill="#a9bbcc" font-family="Menlo, monospace" font-size="13" text-anchor="middle">five-layer dynamic stone pile (445 stones)</text>
<text x="90" y="704" fill="#65798d" font-family="Menlo, monospace" font-size="13">The two traces use the independent left/right terrain samples; they diverge on every wave section and rejoin on flat pads.</text>
<text x="90" y="728" fill="#65798d" font-family="Menlo, monospace" font-size="13">Rock cavity floor is filled with 445 dynamic convex-hull stones in five layers (awake on contact).</text>
</svg>`;
fs.mkdirSync('media', { recursive: true });
fs.writeFileSync('media/test-track-profile.svg', svg);
console.log('Wrote media/test-track-profile.svg');
