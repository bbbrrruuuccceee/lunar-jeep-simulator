# Lunar Jeep · Scrambler SRT / Apollo LRV

**V29.2** — a browser-based lunar rover physics simulator built with Three.js and Rapier. It has two independent physical rovers: the 2000 kg / 5 kW Scrambler SRT and the 725 kg / 760 W Apollo LRV, both under lunar gravity (1.625 m/s²), with a true double-wishbone suspension, a live contact-patch traction model, a static procedural domain-warped dune terrain, analytical dust-puff clouds and a distance-culled five-layer pile of 445 individually simulated stones.

**Live test run:** [bruce2.com/lunar_rover.html](https://bruce2.com/lunar_rover.html)

![Lunar Jeep on the lunar test pad](media/rover-hero.jpg)

## Run locally

1. Double-click `start.command`, or run `python3 start_local.py` in this folder.
2. A local-only server starts on a random free port and opens the page.
3. Stop the server with Ctrl+C in the terminal.

Everything required by the game is bundled locally; no internet connection is needed. The server is required because browsers block module imports and GLB/texture fetches from `file://` URLs.

Want clean screenshots? Open `index.html?photo` to enable the scripted still-camera API used to generate the README images.

## Controls

- **W / S** — drive and reverse
- **A / D** — steer
- **Space** — brake
- **R** — reset the rover upright at the last safe position
- **C** — switch between Chase and FPV camera
- **V** — switch between the Scrambler SRT and the Apollo LRV
- **Drag** — orbit the Chase camera; in FPV, drag to look around
- **Record / Replay** — capture and replay a driving segment; Backspace exits replay
- Seed buttons — regenerate the world-space mare terrain; diagnostics can opt into the fixed 148 m test track

## Vehicles

Use the HUD **Vehicle** button or **V** to switch between two separate physical vehicles:

- **Scrambler SRT** — the original dust-grey pickup body, parked at the origin.
- **Apollo LRV** — an Apollo-era lunar roving vehicle, parked 6 m behind the Scrambler: 725 kg operational mass, 760 W total drive power, four-wheel steering, low open tubular chassis, 0.81 m wire-mesh wheels with rounded shoulders and an inner bump-stop support hoop, 15 lbf/in suspension rate, tan fiberglass fenders, chevron treads, two seats, a centre T-handle controller that tilts left/right with steering and moves forward/back with throttle and brake, gold-foil equipment boxes, a front-left high-gain umbrella and a between-seats low-gain whip.

Each rover has its own Rapier chassis, four-wheel suspension state, position, velocity, steering and reset history. Both rovers remain visible in the same world; switching only changes which one you control. The inactive rover stays parked and frozen at its own location; speed, suspension travel and travelled distance are never copied between them.

Both rovers use the same universal double-wishbone, tire and drivetrain physics model, and each owns its own instance of those parts. The Apollo has its own tubular body mounts, but its visible suspension is the actual double-wishbone hardware driven by its own physics state.

![Apollo-style LRV body](media/apollo-lrv.jpg)

*The Apollo LRV is a separate physical rover with its own suspension state; this shot was taken after switching to it. The Scrambler remains parked at the origin.*

![Both rovers visible in the same world](media/both-vehicles.jpg)

*Both rovers are always rendered; V switches active control rather than hiding one of them.*

### Apollo LRV tuning

The Apollo profile uses these published LRV values:

| LRV item | Published value | In this build |
| --- | --- | --- |
| Operational mass | 725 kg loaded (209 kg dry) | 725 kg |
| Drive | 4 × 190 W = 760 W at 10,000 rpm, one motor per wheel, 80:1 harmonic drive | 190 W motor shaft per wheel, finite torque/constant-power curve, 0.85 drivetrain efficiency |
| Wheels | 0.81 m diameter × 0.23 m width | Physics and visible wire wheels |
| Suspension rate | 15 lbf/in ≈ 2627 N/m, 6 in jounce / 4 in rebound | 2627 N/m equivalent wheel rate; shared 0.257 m / 0.075 m travel geometry |
| Steering | Four-wheel steering, front and rear opposing | Rear wheels steer opposite the front |
| Ground clearance | 14 in (0.356 m) fully loaded | Visual frame lowered to ≈0.39 m; shared physics hardpoints unchanged |
| Design top speed | 13 km/h (mission maxima 13–17 km/h) | Controller continuous-speed taper at 13 km/h; motor no-load limit 10,000 rpm / 80:1 (≈19 km/h) |
| Lunar regolith | φ = 35°, c = 1.6 kPa, kφ = 8.2 × 10⁵ N/m³, kc ≈ 2.8 kN/m² | Used by contact patch, shear and motion-resistance models |
| Battery / range | 2 × 36 V × 121 A·h = 8.712 kWh, 92 km | Finite 8.712 kWh battery; discharge, regen, charge limits and state of charge are simulated; range is not calibrated |

Not yet matched: the LRV's 3.1 m length / 2.3 m wheelbase / 1.83 m width, the physical double-torsion-bar layout (its equivalent wheel rate is used), the published 6 in / 4 in travel limits, unsprung vertical wheel mass, and a fully rigid-versus-wire-mesh contact patch (wire-mesh compliance is calibrated only in the motion-resistance effective sinkage).

Sources: [NASA LRV mobility data](https://ntrs.nasa.gov/api/citations/20250003470/downloads/Mobility%20Test%20Best%20Practices%20-%20STRIVES%20July2025.pdf?attachment=true), [NASA LRV operations handbook](https://www.nasa.gov/wp-content/uploads/static/history/alsj/LRV_OpsNAS8-25145.pdf), [NASA Apollo 17 mission report](http://www.ibiblio.org/apollo/Documents/1APOLLO17.pdf), [Delco Apollo 17 LRV booklet](https://www.ibiblio.org/apollo/Documents/apollo_17_delco_booklet.pdf), and [NASA Apollo 17 soil mechanics](https://www.nasa.gov/wp-content/uploads/static/history/alsj/WOTM//a17psr_Section8_SoilMechanics.pdf).

## Tire contact and traction

There is no global friction coefficient, `mu*N` limit or Simulation/Realistic grip preset. Every wheel recalculates its traction from the live contact patch each physics step:

- A pressure-sinkage contact angle is solved from the current wheel load and the lunar-regolith bearing modulus, giving live sinkage, contact length and contact area.
- The 13 suspension/contact rays also measure the footprint's plane residual roughness and coverage. Rougher terrain reduces the live contact fraction; slopes change the terrain-normal load.
- Contact pressure and Mohr-Coulomb shear strength follow from the actual patch: `τ = c + p·tan(φ)` with the regolith cohesion and friction angle in `REGOLITH`.
- The longitudinal and lateral traction limits both come from the live contact area and shear strength. Lateral grip is not a separate fixed coefficient.
- Shear mobilization uses the contact-patch shear displacement `j = slip × contactLength` and the calibrated shear-deformation lengths (`K_long = 30 mm`, `K_lat = 25 mm`); the arctan/sine curve is a smooth Janosi–Hanamoto/Bekker-style buildup, not a fixed friction coefficient.
- Bekker pressure–sinkage now includes the cohesive modulus `kc = 2.8 kN/m²` as well as `kφ = 8.2×10⁵ N/m³`, with the documented `n = 1` lunar-soil exponent.
- Motion resistance adds compaction resistance `Rc = b (kc/b + kφ) z_eff^(n+1)/(n+1)` and LRV-calibrated bulldozing resistance. `z_eff` is capped at the measured Apollo LRV track depth (1.25 cm) because the rigid-wheel patch overpredicts the flexible wire-mesh wheel's sinkage. The old generic rolling-resistance torque was removed so soil compaction/bulldozing are not counted twice.
- Bulldozing is mobilized gradually by longitudinal shear displacement; at low slip it is negligible, and it grows only when the contact patch is actually shearing soil.

Changing load transfer, dropping onto a slope, landing after a jump or crossing rough terrain therefore changes the contact patch and both traction limits continuously. Both rovers use this same model, but each has its own independent suspension state.

Validation: `node diagnostics/contact_grip_test.mjs` checks that no global grip coefficient remains, that each wheel has a live contact patch, that longitudinal and lateral limits are computed from it, and that contact area grows with normal load. `node diagnostics/soil_terramechanics_test.mjs` checks the calibrated compaction and bulldozing terms, shear-displacement mobilization, net-force accounting and no static creep.

## Terrain generation

`FlatLunarWorld` in `js/world.js` now owns the deterministic world-space height/albedo logic internally. It is strictly static: no runtime system writes vertices, normals, textures or colliders. The V16 track/deposit shader deformation was removed with the old grain system.

- **Base:** an infinite flat plane at datum zero; no rolling highlands or pre-baked bands.
- **Domain warping:** two independent low-frequency warp fields (`warpX`, `warpZ`) plus a finer second warp distort the dune coordinates before every dune sample. The warp is world-space and intentionally non-periodic; it is the primary defense against straight ridges, grid folds and horizontal bands.
- **Dune ridges:** five closely packed, higher-amplitude scales with independently seeded orientations use ridged noise `1 - |noise|` with a phase shift along each ridge. The asymmetric exponent makes one face steep and the other gentler, giving sharp crests, slip faces and intersecting bifurcations. No thresholded contour bands or fixed-axis wave trains are used.
- **Craters:** a power-law radius distribution (`r_min = 0.18 m`, `r_max = 11 m`, density exponent 1.28), one jittered crater per 18 m cell; many small, few large. Each crater has a flat floor, steep inner wall, a raised rim extending 0.2 R outward and a thin radial ejecta blanket. Overlapping craters sum and naturally superimpose on the dunes; deep overlaps are compressed to avoid isolated random pits.
- **Rare huge craters:** a second sparse crater layer places at most one 30–85 m radius crater in each 288 m cell, with a 30% per-cell chance. These are intentionally very infrequent, use the same flat-floor/steep-wall/0.2 R rim/ejecta profile, and superimpose directly over the dunes and small craters without the small-crater pit compression.
- **Boulders:** five seeded candidates per 24 m chunk, with a 1/1000 chance of a rare giant. All radii are scaled to 60% of the previous values: ordinary boulders are 0.17–0.44 m base radius and giants 1.3–2.3 m. Fixed-large versus dynamic-loose classification scales with them, so the collision and seam logic is unchanged.
- **Micro-roughness:** five fractal octaves from metres down to centimetres (`~6.4 m → 9.4 cm` wavelengths).
- **Seams:** all functions use world coordinates and deterministic integer hashes, so adjacent 24 m chunks evaluate identical shared-edge heights.
- **Runtime world:** the app uses this height function directly. The fixed 148 m course remains an opt-in property of `FlatLunarWorld` for diagnostics; it is static terrain, not a runtime deformation layer.

## Dust clouds

`LunarRegolithSystem` in `js/regolith.js` replaces the per-grain dust internals while keeping the existing class name and public API. It has no grain particles, grain instancing, deposition buffer or wheel-track deformation. A hard cap of 100 pooled puff objects is rendered as five overlapping soft billboards per puff.

- **Emission:** each contacting wheel produces puffs while it slips. Initial speed is exactly `|slip ratio| × |wheel angular speed × radius| × coupling coefficient`; emission rate scales with slip and normal load.
- **Direction:** opposite the wheel's spin sign, with a 40° spread around an upward-lofted ejection axis. Five fixed sub-sprite offsets give each puff volume without particle simulation.
- **Trajectory:** the puff centre integrates its velocity with pure lunar gravity (`vy -= 1.62 dt`); zero drag is applied.
- **Expansion and opacity:** radius grows with `sqrt(age)`; opacity follows `initialOpacity × (initialRadius / radius)³`.
- **Lifetime:** a puff dies when opacity falls below 0.005 or its centre reaches the static terrain heightmap.
- **Rendering:** soft alpha blending, warm-grey colour, no bloom or glow. Puff opacity starts at 0.60, puffs grow from a 0.30 m initial radius with stronger emission, and the five sprites per puff share one pooled Points buffer and one procedural grain/speckle shader. The cloud colour is a darker surface-matched warm grey rather than bright white.
- **Vehicle blocking:** young puffs near the active rover cast swept `THREE.Raycaster` rays against the whole visual body: tub, bed, cage, fenders, lower chassis and Apollo equipment. A hit removes the inward normal component, damps the remaining velocity, sticks the puff to the surface and prevents it from rising through the body. Lateral and underbody probes catch clouds whose centre is below the chassis, with the nearest hit selected. Raycasts are capped at 24 per frame and limited to puffs within 5.5 m, younger than 2.2 s.
- **Clean paint:** there is no dirt layer or material recoloring. Every rover mesh keeps its original material colour; scene regeneration and Reset Vehicle only clear puffs.

## Suspension

![Front suspension detail](media/suspension-detail.jpg)

*Front-right wheel removed to expose the double-wishbone links, hub carrier, coilover and shock tower. The spring, damper and arms are rebuilt every physics step from their actual hardpoints.*

- Front and rear use unequal-length double wishbones with independent upper and lower arms, uprights, hub carriers and coilovers.
- Camber, track scrub, instant centre, roll-centre height and coilover motion ratio are solved from the real hardpoint geometry every step.
- Coilover force is derived from the actual shock-tower-to-lower-arm distance and projected along the real shock axis; it is not a vertical linear spring approximation.
- Spring rate 5800 N/m with 400 N preload per corner. Static corner load is about 812.5 N, so the sag follows from (812.5 − 400) / 5800 ≈ 71 mm.
- Anti-roll bars are torsional couplings between the left and right lower arms: front 6000 N/m, rear 16000 N/m, with separate damping.
- Electromagnetic dampers use back-EMF, chopper current limits, generator torque and real energy accounting.

![Suspension working on the independent wave section](media/suspension-travel.jpg)

*The independent wave section loads all four corners differently. The wishbones and coilovers follow each wheel while the wheels keep contact.*

## Body and stance

- Track width is 1.68 m, putting the tire outer faces about 5 cm outside the body side panels (the old 1.88 m track sat about 15 cm out).
- External flare hoops, the old fender-accent helper geometry and the wheel-well liner arcs are removed. The wheel openings are clean cut-outs in the grey body sides; boxy rear wheelhouse tops close the narrowed bed.
- The hood is now a smooth, crowned shell with a blended centre power dome; the old hood slab, rectangular centre bulge and rectangular louvre vents are gone. Curved shoulder fairings roll the raised fender tops down into the hood.
- The belly/skid plate is 2.20 m long and sits flush with the body sill. The ladder frame, crossmembers and rear crossmember are raised with it; the rear bumper and hitch are tucked up at the tail.
- The structural chassis/collider is a straight central rectangle about 0.84 m wide and 2.68 m long. The Scrambler floor, frame rails, fender posts and inner bed walls were pulled inboard. The Apollo lower ladder was removed: its central equipment deck is now the rectangular chassis, and four separate rectangular tabs at the front/rear corners (at the lower-arm inner pivots, z = ±0.22 m) carry the bottom suspension arms. Wheels, coilovers and suspension arms sit outside the rectangle on both sides. The body sides, fenders, cage and doors remain in their original positions and colours.
- The Apollo rear lower-arm tabs and deck are tied by a closed rear box-section crossmember (0.62 m long × 0.14 m high × 0.44 m wide), matching the indicated rear box. The floating front lamp pair was removed and the high-gain umbrella base now has a chassis bracket from the central deck.
- Suspension body reactions are applied at the real chassis-side points: the spring/damper reaction at the shock tower along the true coil axis, the anti-roll reaction at the lower-arm inner pivots, and tire forces at the filtered contact patch. They are no longer lumped at the wheel centre.
- Apollo bump-stop and anti-roll rates are scaled to its 725 kg mass and 2627 N/m spring rate; the inherited Scrambler bump rate produced about 42× static wheel load on the 5 m landing test. Apollo now peaks at about 22× static and the shared wheel/strut ceiling is 25× static instead of 150×.
- The upper and lower wishbones have wide inner pivot spreads (0.30 m and 0.26 m in X), opening a clear A-frame centre for the coil spring. The spring/damper axes sit inboard at z = ±0.38 m, carried by the lower-arm bracket; the coil length and travel limits are preserved. Rear wheels keep their track position while compressing, so the wider arms do not pull the tyre into the bed sidewall.
- The page and README descriptions now use the current dust-grey/taupe paint name instead of the historical blue name.

## The optional 148 m diagnostic test track

This fixed course is still available to diagnostics through `FlatLunarWorld({ testTrack: true })`; it is part of the terrain height function and Rapier collision mesh, not a decorative ramp. The V18.0 runtime app disables it and uses the mare generator. It is identical for every terrain seed.

![Test track elevation profile](media/test-track-profile.png)

*Left and right wheel paths sampled at z = ±1.6 m. The two traces use the independent left/right surface heights and diverge through every wave section, then rejoin on the flat pads.*

| x (m) | Feature |
| --- | --- |
| 4–40 | 1.0 m platform: ramp 4–9, top 9–35, ramp down 35–40 |
| 10–16 | Washboard: 1.8 m wavelength, 0.06 m amplitude |
| 16–22 | Saddle wave: 6 m wavelength, 0.24 m amplitude |
| 22–28 | Split left/right waves: independent sin/cos, 4 m wavelength, 0.20 m amplitude |
| 28–33.5 | Alternating single-side bumps at x = 29.3 and 31.8, 0.22 m |
| 44–100 | 2.8 m platform: ramp 44–56, top 56–88, ramp down 88–100 |
| 58–68 | Independent sin/cos waves: 6 m wavelength, 0.35 m amplitude |
| 68–79 | Larger independent cos/sin waves: 8 m wavelength, 0.55 m amplitude |
| 79–87 | Alternating single-side bumps at x = 81.0 and 84.5, 0.45 m |
| 104–136 | 3.2 m rock cavity: descent 104–116, floor 116–124, ascent 124–136 |

![Test track overview](media/test-track-overview.jpg)

*The 2.8 m platform and independent wave section from above, with the rock cavity further along the course.*

### Five-layer dynamic stone pile

![Dynamic stone pile in the rock cavity](media/stone-pile.jpg)

*The 3.2 m cavity floor packed with 445 individually simulated stones in five layers. The stones sleep until the rover or a wheel touches them, then push, roll and collide with each other.*

- 445 separate Rapier rigid bodies, each with a scaled convex-hull collider built from the moon-rock mesh.
- Five brick-offset layers with seeded sizes and shapes; density 2200 kg/m³, friction 1.0, restitution 0.02.
- Continuous collision detection and two extra solver iterations per stone. The physics world uses 8 solver iterations, 2 internal PGS iterations, 4 CCD substeps and a contact error of 0.002.
- Instanced rendering follows awake stones only, so the whole pile still batches per streamed chunk.
- Loose stones use collision membership 0x0008, so the body shell collides with them as well as the wheel rays. Large embedded boulders remain wheel-only so the flat tub underside cannot snag.

### Rock pile culling

The 445 dynamic stones are managed as one distance-culled pile. Every physics step measures the distance from the rover to the pile bounds with hysteresis: deactivate beyond **110 m**, reactivate at **80 m**. The thresholds are adjustable on the terrain world object.

- **Deactivated:** zero linear/angular velocity, clear forces and torques, sleep every stone, disable the bodies, freeze the instanced transforms and skip cavity synchronization.
- **Active, not yet close:** stones are held as fixed support bodies so the bed cannot collapse. Only stones inside the **8 m** near radius become dynamic and are woken; the rest stay fixed and asleep. This prevents the whole 445-body contact island from waking at once.
- **Wake-up:** velocities and forces are zeroed, the current rest transforms are preserved, and each near stone is converted and woken at most once per activation cycle.
- **Leaving again:** the whole pile returns to the disabled state. Stale velocities are cleared before the next approach.

Validation: `node diagnostics/rock_pile_cull_test.mjs` checks the 445 loaded bodies, far culling, hysteresis at 86 m/76 m, near-only wake, zero velocity on freeze, settling without twitch and a lower step time with the pile culled.

## Drivetrain and acceleration

- The Scrambler's four motor shafts are rated at **5 kW total** (1.25 kW average per wheel), with the existing 40/60 front/rear split (2 kW front axle, 3 kW rear axle). Its motor curve has a finite low-speed torque plateau, constant mechanical power above its base speed, and a hard no-load speed. The Scrambler's motor/gearing assumptions are **6,000 rpm, 25:1, 0.20 base-speed fraction, 0.90 drivetrain efficiency**; these are estimates because the fictional vehicle has no published motor data.
- Apollo uses the published **4 × 190 W at 10,000 rpm, 80:1** motor set. Its low-speed torque plateau is set by the assumed 0.28 base-speed fraction and 0.85 drivetrain efficiency; the 13 km/h controller continuous-speed taper remains.
- Motor and controller efficiencies are 0.85 / 0.95. The motor curve limits both motoring and regeneration. Regen is blended with friction braking at a 0.45 motor-torque fraction, 0.65 regen efficiency and 0.95 battery charge efficiency, and it is refused when the battery is full.
- No linear drag is applied: the Moon has no atmosphere. The Scrambler's motor no-load speed is about 39.8 km/h before soil resistance; it reaches 30 km/h at 17.58 s and gains 1.95 m on a 30% slope in 5 s, exiting at 9.6 km/h.
- Apollo has the published 8.712 kWh finite battery (8712 Wh). Battery energy, used/recovered charge and conversion losses are tracked independently for each rover; switching vehicles does not reset them.
- Measured Apollo: 11.81 km/h after 8 s from rest, 1.92 m gained on the 30% slope in 8 s, and 0.073 Wh recovered during a 2.5 s regenerative stop from 11.8 km/h (the rest went to friction braking).

## Model assumptions and remaining approximations

- Scrambler motor speed/gearing and efficiencies are estimated and documented in Drivetrain and acceleration.
- Apollo motor RPM/gear ratio, wheel data, mass and battery are published; its base-speed fraction and drivetrain/motor efficiencies are estimates.
- Apollo motion resistance uses the measured LRV track sinkage as an effective flexible-wheel calibration; the traction contact patch itself is still a rigid-wheel Bekker patch.
- The physical double-torsion-bar layout is represented by its equivalent wheel rate; unsprung vertical wheel mass is not yet modeled. Wheel rotational inertia, loss of contact, true suspension linkage geometry, damping, travel limits and progressive bump stops are modeled.
- At V18.0 the terrain is strictly static and the dust clouds are visual only. There is no wheel-rut heightmap, deposition layer or repeated-pass physics memory.

## Diagnostics

Run any diagnostic from the project root with Node:

```bash
node diagnostics/drivetrain_traction_test.mjs
node diagnostics/motor_energy_test.mjs
node diagnostics/soil_terramechanics_test.mjs
node diagnostics/timestep_convergence_test.mjs
node diagnostics/steering_ffb_test.mjs
node diagnostics/suspension_arb_test.mjs
node diagnostics/contact_grip_test.mjs
node diagnostics/rock_pile_cull_test.mjs
node diagnostics/stone_pile_test.mjs
node diagnostics/reverse_drive_test.mjs
```

The full 18-test set:

`terrain_audit`, `vehicle_visual_audit`, `suspension_connection_audit`, `wheel_clearance_test`, `small_stone_suspension_test`, `landing_droop_steer_test`, `drivetrain_traction_test`, `front_grip_test`, `high_speed_grip_test`, `steering_ffb_test`, `suspension_arb_test`, `suspension_types_test`, `rock_impact_test`, `stone_pile_test`, `stone_drive_test`, `reverse_drive_test`, `contact_grip_test`, `rock_pile_cull_test`.

The terrain structural audit is `terrain_audit.mjs`; the suspension connection audit checks that the rendered wishbone, coilover and shock-tower endpoints match the kinematic hardpoints to floating-point tolerance.

## License

Copyright 2026 ASDFGhost.

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE) for the full license text.

## Version history (newest first)

### V29.2 support hangers reattached to the wide wishbones

- The Apollo upper-arm hanger tubes were still at the old 0.16 m inner-pivot positions after the wishbone spread was widened to 0.30 m. They therefore hung from the top rail and did not meet the new upper-arm pivots. They now use the actual solved `upperInnerFront/Rear` pivots, and the per-wheel upper crossbar spans those pivots.
- The Apollo shock-tower support tubes still ended at the old z = 0.48 m spring line after the springs moved to z = 0.38 m. They now end at the real `shockTop.z`.
- Both were verified in the temporary part-isolation copy by removing/coloring them; the loose top rods are gone. All 21 diagnostics pass.

### V29.1 wider wishbones and inboard springs

- Widened the wishbone inner pivots: upper spread 0.13 → 0.30 m, lower spread 0.16 → 0.26 m. The arms now form an open A-frame and the coil spring sits in the middle opening instead of through the outer arms.
- Moved both coilover ends inboard to z = ±0.38 m (from ±0.48 m), with a new lower-arm bracket carrying the spring foot. Coil length, shock stroke and travel limits are preserved.
- Widened the Apollo lower-arm tabs and rear box crossmember to 0.62 m to cover the wider pivots.
- Kept rear wheels at their track position while compressing; the unconstrained rear scrub from the wider arms would otherwise pull the tyre into the bed sidewall.
- All 21 diagnostics pass.

### V29.0 smaller scattered boulders

- Scaled all scattered boulder radii to 60%: normal boulders are now 0.17–0.44 m base radius (previous 0.28–0.74 m); rare giants are now 1.3–2.3 m (previous 2.2–3.8 m).
- The 1/1000 giant chance, 24 m chunk placement, seam checks, fixed/loose classification and collision membership are unchanged.
- Visual checks confirm the background rocks are noticeably smaller; all 21 diagnostics pass.
- Spring clearance patch: the coil spring, upper wishbone tubes and upper ball joint were slimmed visually so the spring no longer intersects the upper suspension. Physical shock hardpoints and force calculations are unchanged. Cache key is `?v=29.0.2`; the visible release remains V29.0.

### V28.0 body force path, rear box and wheel-load realism

- Removed the floating Apollo front lamps; added a chassis bracket from the central deck to the high-gain umbrella base.
- Added a closed rear box-section crossmember between the rear lower-arm tabs and deck to complete the torsional load path.
- Moved the spring/damper body reaction from the wheel centre to the shock tower along the real coil axis, and the anti-roll reaction to the lower-arm inner pivots; tire forces remain at the contact patch.
- Scaled Apollo bump-stop/anti-roll force rates to its mass and spring rate. The 5 m landing peak fell from about 42× to about 22× static; the shared wheel/strut ceiling is now 25× static (the Scrambler landing is capped at 25× instead of 92×).
- All 21 diagnostics pass.

### V27.0 Apollo central deck and lower-arm tabs

- Removed the Apollo lower ladder rails and crossmembers that crossed the lower wishbones.
- The Apollo equipment deck is now the central rectangular chassis (2.68 m long x 0.84 m wide).
- Added four separate rectangular lower-arm mounting tabs at the front/rear corners, at the inner pivot line (z = ±0.22 m), so the bottom arms attach cleanly outside the central rectangle.
- The shared chassis collider is also that central 0.84 x 2.68 m rectangle.
- The Scrambler keeps its narrowed central floor/frame, fenders and original paint; all 21 diagnostics pass.

### V26.0 central rectangular chassis clearance

- Replaced the full-width rounded structural tub with a straight central rectangular collider (about 0.84 m wide) and narrowed the Scrambler floor/frame rails/fender posts/inner bed walls and Apollo outer frame rails/crossmembers to match.
- Wheels, coilovers and suspension brackets now sit outside the central chassis rectangle; the body sides, fenders, cage and original paint remain unchanged.
- This leaves the central chassis as a straight rectangle instead of letting the suspension/wheel envelopes pass through the floor and rails.
- All 21 diagnostics pass.

### V25.0 rare huge craters

- Kept the ordinary crater field active and slightly enlarged: `r = 0.18–11 m`, exponent 1.28, one jittered crater per 18 m cell, with deeper floors.
- Added a separate rare huge-crater field: one possible 30–85 m radius crater per 288 m cell with a 30% chance. It uses the same flat-floor, steep-wall, 0.2 R rim and ejecta profile, superimposes over dunes/small craters, and does not receive the small-crater pit compression.
- The standard seed still shows the normal crater field; a huge crater may appear only occasionally within a streamed region. All 21 diagnostics pass.

### V24.0 clean original vehicle paint

- Removed the entire dust-dirt feature: `uDirtLevel` shader injection, material dirt state, fender/chassis dirt targets, fender splash transfer, dirt reset methods and the main reset hooks.
- Restored every vehicle material to its original colour; Scrambler fenders again share the body paint and Apollo uses its original fender/frame materials.
- Kept the whole-body raycaster blocking, stick behaviour, surface-matched dust colour and packed dune terrain unchanged. All 21 diagnostics pass.

### V23.0 higher packed dunes and surface-matched dust

- Increased the dune amplitude by roughly 30% and pulled the five dune scale bands about 25% closer together, producing taller, more densely packed ridges while keeping the domain-warped ridged-noise geometry.
- Darkened the puff colour from `0.68 / 0.65 / 0.60` to `0.43 / 0.41 / 0.37`, closer to the mare surface tone, while preserving the grain/speckle shader, opacity, expansion and collision behaviour.
- All 21 diagnostics pass.

### V22.1 whole-body dust collision and fender splash

- Expanded dust collision from the dirtable fenders/lower chassis to the whole visible rover body: body panels, tub, bed, cage, fenders, lower chassis and Apollo equipment. This closes the straight-through path the user saw through the car.
- Added lateral and underbody ray probes (from the puff centre and its upper surface) and selected the nearest hit, so expanding dust cannot rise through an open bed or pass through a fender opening. Ray budget is 24 per frame; puffs still stay capped at 100.
- Collisions continue to slide/damp and stick; dirt accumulation remains restricted to the fender and lower-chassis materials and still resets smoothly. Lower-chassis hits splash a fraction onto the fender paint so the dedicated fender surfaces also darken.
- All 21 diagnostics pass.

### V21.0 dust-vehicle blocking and dirt accumulation

- Added lightweight vehicle collision for dust puffs: young puffs near the active rover cast swept `THREE.Raycaster` rays against fenders and lower chassis meshes. Hits slide/damp the velocity along the surface normal, stick the cloud to the surface and prevent it passing through the body.
- Added `uDirtLevel` materials to the Scrambler fenders/lower chassis and Apollo fenders/lower chassis via `onBeforeCompile`; collisions raise the per-vehicle dirt target and the shader smoothly darkens the surface with a fine mottled pattern.
- Added a bounded raycast budget (18/frame), age/distance gating and a 100-puff cap so the interaction stays lightweight and only runs near the vehicle.
- Scene regeneration clears puffs and eases dirt to 0.0; the Reset Vehicle action clears the active rover's dust and smoothly cleans its dirt. All 21 diagnostics pass.

### V20.0 domain-warped ridged dune terrain

- Rebuilt the height field as a flat datum plus domain-warped ridged dunes: two independent low-frequency warp fields, a finer second warp, five randomly seeded dune scales, ridged `1 - |noise|` crests with asymmetric slip-face exponents and a phase shift that splits and merges ridges.
- Removed the old thresholded wrinkle-ridge contour bands, which produced straight lines and horizontal bands. The new ridges use continuous ridged noise with world-space domain warping, so there is no fixed grid, wave train or preferred horizontal orientation.
- Reworked the crater field: one jittered power-law crater per 18 m cell, many small and few large, with flat floors, steep walls, 0.2 R raised rims and ejecta. Overlaps superimpose over the dunes, with only extreme deep pits compressed.
- The terrain remains strictly static, world-space and seam-continuous; five-octave cm-to-metre micro-roughness remains in the height function.
- All 21 diagnostics pass, including `terrain_audit.mjs`.

### V19.0 integrated dust and terrain

- Moved the dust-puff internals into the existing `LunarRegolithSystem` class in `js/regolith.js` and the terrain internals into the existing `FlatLunarWorld` class in `js/world.js`. Public class names, method signatures, imports/exports and the main application loader stayed compatible; the temporary standalone `dustCloud.js` and `terrainGenerator.js` files were removed.
- Made the dust visibly denser and more opaque: starting opacity 0.60, larger initial radius and growth, stronger emission into a hard-capped 100-puff pool, warmer colour and five overlapping billboards with a procedural grain/speckle fragment shader.
- Kept the terrain strictly static: no runtime vertex deformation, deposition buffer or wheel-track shader path remains. All 21 diagnostics pass; `terrain_audit.mjs` audits the integrated mare generator.

### V18.0 analytical dust clouds and static mare terrain

- Deleted the 4,000-grain `js/regolith.js` system: no grain buffers, grain instancing, grain update loop, deposition textures, levitation or wheel-rut deformation.
- Added the pooled `DustCloudSystem`: 100 puffs maximum, five overlapping billboards per puff, slip/surface-speed initial velocity, opposite-spin 40° cone, `sqrt(age)` expansion, `1/radius³` opacity, lunar-ballistic trajectory, terrain-impact death and an object pool.
- Added `TerrainGenerator`: flat mare datum, two stretched-noise wrinkle-ridge systems, a power-law crater field with flat floors/steep walls/raised rims/ejecta and five octaves of micro-roughness. All features are world-space and purely static.
- Removed all runtime terrain deformation/deposition from the world and main loop. The fixed 148 m diagnostic track remains opt-in for tests and is static.
- `terrain_audit.mjs` now audits the new generator; all 21 diagnostics pass.

### V17.0 motor, soil and battery physics

- Replaced the unlimited P/ω low-speed motor with finite low-speed torque, constant power above base speed, a motor-RPM limit, drivetrain/motor/controller efficiency, and an implicit steering integrator that makes 120/240/480 Hz runs converge.
- Added finite 8.712 kWh Apollo battery state with discharge, regenerative braking, charge limits and per-wheel electrical/mechanical energy accounting.
- Calibrated the Bekker pressure–sinkage model with kc, added shear-displacement-derived traction buildup, compaction and LRV-calibrated bulldozing resistances, and removed the old generic rolling-resistance torque so soil resistance is not double counted.
- Added diagnostics for motor/energy/uphill/braking/4WS independence, soil terramechanics/repeated passes, and timestep convergence.
- Measured before/after: Scrambler 0–30 km/h 15.83 s → 17.58 s; max wheel power 5110 W → 4508 W; 30% slope 2.70 m/11.2 km/h → 1.95 m/9.6 km/h; average rear slip 0.048 → 0.010. Apollo flat 8 s 12.61 → 11.81 km/h; 30% slope 3.34 m/6.85 km/h → 1.92 m/5.38 km/h. The 120/240/480 Hz Apollo runs reach 6.012 / 6.010 / 6.009 km/h after 3 s.
- Remaining approximations: unsprung vertical wheel mass, exact Apollo wheelbase/track geometry, physical torsion-bar layout and full wire-mesh contact compliance. At V17.0 rutting/disturbance was recorded by the V16 regolith visual layer; V18.0 removes that layer and makes the terrain strictly static.

### V16.0 physically based lunar regolith
- Removed the old precomputed dust sprite trail.
- Added `js/regolith.js` with a 4000-grain ballistic particle pool: no atmospheric drag, 1.62 m/s² lunar gravity, terrain landing without bounce, and a slip/load probability-driven ejection fan biased opposite wheel rotation.
- Added one-wheel-width berms and 0.5–2 cm track deformation with per-chunk displacement textures and dirty-chunk tracking.
- Added a half-resolution Float16 deposition buffer per terrain chunk; landed grains brighten fresh dust trails up to 0.30 added albedo.
- Added <5% electrostatic dust levitation (1–3 cm, 4–8 s period) and distance/active-count LOD that lowers spawn rate instead of frame rate.
- Terrain material samples the deposit and displacement textures in its fragment/vertex shaders. Deformation is visual; vehicle collision continues to use the analytic terrain heightmap.

### V15.1 T-handle throttle/brake travel

- The Apollo T-handle now pivots forward with throttle, back with reverse or brake, and returns to centre when coasting.
- The handle pitch is stored with each rover's runtime, so it keeps its position across vehicle switching and resets with the vehicle.

### V15.0 Apollo LRV proportions and steering

- Apollo now uses four-wheel steering: the rear wheels steer opposite the front wheels. Scrambler remains front-steer only.
- Lowered the Apollo body by 0.60 m relative to the Scrambler-derived hardpoints, bringing the frame/seat height close to the real LRV and matching the official 14-inch ground clearance much more closely. Suspension towers and crossmembers were reworked to stay attached to the lowered frame.
- Moved the high-gain umbrella to the left outboard front frame member and the low-gain whip between the seats, matching the LRV layout.
- Rebuilt the wire wheels with rounded convex treads, rounded shoulder hoops, denser crossed mesh, a 25.5-inch inner bump-stop ring and vented support spokes.

### V14.5 dust direction fix

- Fixed the dust-direction sign calculation to use the Rapier velocity vector components; V14.4 could throw `chassisVelocity.dot is not a function` at runtime. Forward slip now throws dust backward and backward wheelspin throws it forward.

### V14.4 dust direction follows wheel slip

- Dust is now ejected by the wheel's spin/slip sign: forward wheelspin throws regolith backward, while backward wheelspin/reverse throws it forward. The old fixed backward ejection is gone.
- Dust particles carry only 25% of chassis velocity, so the roostertail direction is determined by wheel slip instead of vehicle motion.

### V14.3 connected lower wishbones

- Both vehicles now have lower A-arm crossbars at the coilover feet and inner pivot cross-shafts, so the lower wishbone is visibly a connected A-frame rather than two separate rods.
- Scrambler lower pivot mounts now use a brighter spring-steel finish and terminate at the chassis rails.

### V14.2 Apollo visual fidelity

- Added the LRV's tan fiberglass fenders over all four wire wheels. They follow suspension travel but do not spin.
- Added riveted chevron tread strips to the wire-mesh wheels, plus metal footrests for both seats.
- Removed the extra white dish; kept the 0.76 m gold-mesh high-gain umbrella antenna and low-gain whip.

### V14.1 both rovers visible and lower wishbone mounts

- Both rovers now stay visible in the same world. The Vehicle button/V key only changes which rover is active; the other stays parked and frozen.
- Scrambler lower-arm anchor beams now end inside the chassis frame rails instead of stopping below them. Apollo lower wishbones now have visible frame supports on both inner pivots.
- Checked the official LRV suspension type: independent double A-frame wishbones with two torsion bars and hydraulic shock absorbers. Apollo already used the double-wishbone A-frame layout, so its type was left unchanged; the coilover presentation remains.

### V14.0 official Apollo LRV tuning

- Added per-rover physics profiles. Apollo now uses the published 725 kg operational mass, 760 W total drive power, 50/50 front/rear drive, 0.81 m × 0.23 m wheels, 15 lbf/in (2627 N/m) suspension rate and a 13 km/h design-speed motor fade. Scrambler keeps its 2000 kg / 5 kW setup.
- Apollo wheels are now physically and visually 0.81 m diameter × 0.23 m wide. The wheel groups scale to the official dimensions while keeping the same independent suspension state.
- Regolith contact parameters now use φ = 35°, c = 1.6 kPa and kφ = 8.2 × 10⁵ N/m³ from Apollo-era LRV soil analysis.
- Still documented but not simulated: battery state of charge/range, four-wheel steering, the double-torsion-bar layout, published jounce/rebound travel, and the 3.1 m / 2.3 m / 1.83 m length/wheelbase/width geometry.

### V13.1 Apollo T-handle steering control

- Rebuilt the Apollo centre controller as a proper T-handle on a console pedestal instead of the old spinning crossbars.
- Apollo steering now tilts the T-handle left/right by a limited angle about the forward axis. It no longer spins around the lateral axis into the console or frame. The Scrambler keeps its rotating steering wheel.
- Only the Apollo visual steering control changed; steering physics and all force calculations are untouched.

### V13.0 live contact-patch traction

- Removed the fixed `tireMu`/`tireLongitudinalMu` coefficients and the Simulation/Realistic grip presets. The HUD grip-mode button and G key are gone.
- Each wheel now solves a live rigid-wheel pressure-sinkage contact patch from its normal load, the measured local footprint roughness/coverage and the lunar-regolith bearing modulus. Contact area, sinkage, contact pressure and Mohr-Coulomb shear strength change with load transfer and terrain.
- Longitudinal and lateral traction limits are both derived from the live contact area and shear strength; peak slip ratio and slip angle are derived from the live contact length. No separate fixed lateral grip constant remains.
- Both rovers keep independent suspension states, and the physics solver remains shared. All 18 diagnostics pass after the former grip-mode test was replaced by `contact_grip_test`.

### V12.0 two independent physical rovers

- The vehicle selector now switches between two separate physics vehicles instead of swapping body meshes on one shared chassis. Each has its own Rapier chassis, wheel set, suspension state, position, velocity, steering and reset history.
- The inactive rover is frozen at its own location and re-enabled when selected; its state is preserved and never copied from the active rover. The Apollo starts parked 6 m behind the Scrambler.
- Both vehicles still use the same universal double-wishbone suspension and tire/drivetrain model. There is no per-vehicle custom physics, and no physics values were changed.

### V11.2 Apollo visual suspension matches the physics again

- Removed the V11.1 Apollo-only visible strut/lower-arm suspension. The Apollo now shows the same shared double-wishbone arms, uprights and coilovers that the suspension solver actually animates.
- The only Apollo-specific suspension geometry left is the tubular mounting structure that connects those shared parts to its frame; there is no second physical suspension model.

### V11.1 Apollo strut/lower-arm suspension visual

- Replaced the Apollo body's visible double-wishbone and coilover hardware with an independent strut and a single lower arm per wheel, mounted to its own tubular towers.
- The physical suspension model, wheel positions and forces are unchanged; the new visual links follow the simulated wheel hub every frame.

### V11.0 realistic Apollo wire-mesh wheels

- Rebuilt the Apollo LRV wheels as finer, denser wire mesh: 28 radial wires per side, three concentric sidewall rings, 42 crossed tread wires and four circumferential tread hoops, plus thicker bead rings, dark dust covers and gold centre caps.
- Both bodies still use the identical physical chassis, wheel positions, suspension hardpoints, tire model and drivetrain; only the visual wheel geometry changed.
- From this version onward, every change gets a new version number.

### V10.57 grip modes, rock-pile culling, stance refresh and Apollo LRV

- Added live **Simulation / Realistic** tire-grip modes (HUD button or G): Simulation keeps μ_lat 2.20 / μ_long 1.40; Realistic uses lunar-regolith μ ≈ 0.55 / 0.55. The 40/60 AWD split, friction-circle clamp, peak-slip curves and self-aligning torque all use the active pair.
- Added distance-culled rock-pile management: 445 bodies deactivate beyond 110 m and reactivate at 80 m, hold far stones as fixed supports, and convert/wake only stones within 8 m with zero velocities.
- Stance/body refresh: track 1.68 m with tire outer faces about 5 cm outside the body, a raised/shortened skid plate and tucked rear bumper/hitch, no remaining flare/liner arcs, a narrowed bed with boxy wheelhouse tops, dust-grey page/README descriptions, a ventless sculpted hood, and curved shoulder fairings from the fender tops into the hood.
- Added an Apollo LRV visual variant selectable with the HUD Vehicle button or V. It keeps the identical physical chassis, wheel/suspension hardpoints, tire model and drivetrain; only the visual shell and wire-mesh wheels differ.
- Diagnostics: added `grip_modes_test` and `rock_pile_cull_test`; the grip-sensitive tests accept `GRIP_MODE=simulation|realistic`. The suite now has 18 tests.

### V10.56 power-only drivetrain, no torque or speed caps

- Removed the fixed 700 N·m wheel-torque rating. The drivetrain now has one free parameter: 5 kW total mechanical power (four 1.25 kW wheel motors), distributed 40/60 front/rear. Wheel torque is always P / ω.
- Removed the wheel-speed cap, the chassis angular-speed cap, the vertical-speed cap, the traction-control torque trim and the rock-reaction force cap. Removed linear chassis drag entirely; the Moon has no air, so speed is no longer capped by a drag term.
- Low-speed force is set by tire grip, and above that by the 5 kW power limit. On a flat surface the rover reaches about 59 km/h after 60 s and continues to accelerate.
- Measured 0–30 km/h is 15.35 s with about 949 N average drive force and about the 5 kW measured wheel power. The 30% slope gains 3.15 m in 5 s at 11.8 km/h exit speed.
- Steering assist is raised to 4000 N·m/rad to retain full-lock authority with the lower front-axle load transfer. Suspension force/travel guards and brake torque remain as structural/actuator limits.
- Diagnostics updated: the drivetrain test checks that no torque, speed, traction-control or rock-force cap exists and verifies the power limit; the high-speed test now measures path distance rather than x displacement when a stone impact yaws the rover. All 16 tests pass.

### V10.55 README image set, newest-first history and photo mode

- Converted the README to Markdown so GitHub renders the images and headings, and reordered the full version history newest-first (V10.55 down to V7.1).
- Added six generated images in `media/`: rover hero, front suspension detail (wheel removed), suspension working on the independent wave section, the 148 m test-track elevation profile, a test-track overview and the five-layer dynamic stone pile.
- Added the `index.html?photo` still-camera helper used for the captures: fixed camera, hidden HUD, teleport, per-wheel visibility, streaming radius, shadow extent, exposure and light controls. Normal play is unchanged.
- Added `tools/make_track_svg.mjs`, which samples the real terrain height function and renders the annotated left/right test-track elevation plot.
- Physics is unchanged from V10.54; all 16 diagnostics pass.

### V10.54 physically rated drivetrain and honest acceleration

- Drivetrain is now a fixed rating instead of a synthetic curve: 25 kW (33.5 hp) total mechanical power and 700 Nm total wheel torque, with the existing 40/60 front/rear split (280 Nm front axle and 420 Nm rear axle, or 140/210 Nm per wheel). Peak torque is held to the 35.7 rad/s base speed (56.6 km/h); above that the motors hold exactly 25 kW, so wheel torque follows power/speed.
- Removed the grade-dependent uphill torque boost and the old 80 km/h speed-taper multiplier. Acceleration now comes only from the torque/power limits, tire slip curve, traction control and the existing mass and damping.
- Nominal low-speed acceleration from the rating is 700 Nm / 0.44 m = 1591 N; 1591 N / 2000 kg = 0.80 m/s2. Measured 0-30 km/h is 13.98 s with ~1562 N average drive force and 0.016 average rear slip. A 30% slope gains 1.24 m in 5 s and exits at 6.5 km/h.
- Wheel-speed solve now scans the full nonlinear tire curve and brackets the lowest-|slip| rolling root instead of running a single local Newton iteration. This stops the solver from selecting the unstable high-slip branch when torque is reduced, which was producing artificially strong initial acceleration and traction-control chatter. Reverse still accelerates cleanly (~3.5 m/s after 5 s) with all four wheels spinning backward.
- Steering assist raised from 2200 to 3600 Nm/rad with damping 45 to 50 to preserve full-lock authority now that the front axle carries more load (and generates more self-aligning torque) under gentler acceleration.
- Diagnostics updated: drivetrain_traction_test.mjs now verifies the realistic 0-30 pull, constant-torque drive force, low-slip traction control and steady 30% slope climb; reverse_drive_test.mjs verifies reverse drive and reverse steering. All diagnostics pass.

### V10.53 dynamic five-layer stone pile and higher-fidelity stone contacts

- The cavity floor stones are no longer fixed spheres. There are now 445 separate dynamic Rapier bodies arranged in five brick-offset layers. Each stone uses its own scaled convex-hull collider built from the moon-rock mesh, density 2200 kg/m3, friction 1.0 with max combine, restitution 0.02, continuous collision detection and two extra solver iterations. Instanced rendering follows every awake body, so the pile still draws in one instance batch per streamed chunk.
- The pile is assembled with an ellipsoid support pass and starts asleep, preserving the five visible layers until the rover or a wheel touches it. Contact wakes the touched stones through Rapier's island graph; they then push, roll, collide with one another and with the body shell before settling again.
- Loose cavity stones use collision membership 0x0008, and the body shell filter now includes that bit. Large embedded boulders remain wheel-only, so the flat tub underside still cannot snag on them.
- Physics world solving is raised to 8 solver iterations, 2 internal PGS iterations, 4 CCD substeps, and a tighter normalized linear error of 0.002. Diagnostics: stone_pile_test.mjs and stone_drive_test.mjs cover the stack and a rover driving through it.

### V10.52 reverse drive fixed with more converged tire solver

- The reverse failure was a wheel-speed Newton solver convergence issue: under negative drive torque the front wheels could settle on a positive-slip root (positive forward tire force) while the rears spun backward, cancelling reverse. The implicit tire solve now uses 12 iterations instead of 5; all four wheels take the correct negative-slip root, and reverse acceleration reaches ~4.8 m/s in 2.75 s with reverse steering stable.

### V10.51 double-sided cavity slopes, 3.2 m depth, three rock layers

- Cavity is now 3.2 m deep with gentle 12 m slopes on both ends: x=104-116 descent, flat rock floor x=116-124, x=124-136 ascent. Pad and rock exclusion extend to x=148.
- Floor is filled with three stacked layers of instanced rocks (296 total across the chunk boundary; 160 + 96 + 40 seeded jittered rocks), sizes 0.09-0.29 m with periodic larger ones, each with a fixed sphere collider. Rock generation now correctly covers chunks 4/-1, 4/0, 5/-1, 5/0 around the floor.

### V10.50 gentle drive-in ramp and fully rock-filled cavity floor

- The cavity now has a 9 m gentle descent (x=106-115) to a 2.2 m-deep flat floor (x=115-119.5), so it can be driven into rather than fallen into. The floor is filled with 130 instanced moon rocks in random seeded sizes/shapes (roughly 0.10-0.42 m; 10x13 jittered grid), each with a fixed sphere collider on the chunk body.

### V10.49 high-speed cornering grip and steering response

- Lateral peak friction raised to 2.20 and lateral relaxation rate from 26 to 65 Hz so high-speed steering builds tire force faster. Steering speed sensitive taper now starts at 14 m/s and reaches 55% by 28 m/s; steering assist stiffness raised to 2200 to retain full-lock authority with higher self-aligning torque. At 70/80 km/h full-steer slip angle dropped from ~0.28 rad to ~0.19/0.14 rad; all handling tests pass.

### V10.48 underground cavity and rock floor at end of test course

- At the end of the extended course (x=106-118, z ±2.6, 2.4 m deep) the heightfield now forms a rectangular underground box cavity with steep walls and a flat floor. Nine fixed rocks of mixed radii (0.30-0.90 m) are placed on the cavity floor using the moon-rock GLB, each with a matching sampled convex-hull collider on the chunk body. The surrounding pad and rock-exclusion zone were extended to x=130.

### V10.47 fix replay after stopping recording

- Recording is now kept in a separate lastRecording reference after Stop, so the Replay button (which showed the recorded duration) actually starts playback instead of seeing a cleared recording. Replay can be started after stopping, or directly from an in-progress recording; Backspace exit keeps the last recording available for another replay.

### V10.46 preserve per-mode camera look across C toggles

- Camera now stores separate look/orbit state for FPV and Chase; pressing C saves the current mode's view and restores the other mode's saved view, so a dragged FPV look or Chase orbit is not reset when switching away and back.

### V10.45 record and replay driving inputs

- Added Record and Replay buttons. Record stores the current chassis/steering/wheel state and every fixed-step input (throttle, steering, brake, smoothed steering input, wheel angle, elapsed time). Replay restores that start state and reproduces the inputs physically while live WASD/Space/R driving input is ignored.
- During replay you can still switch camera mode and look around; terrain/reset/suspension buttons are blocked. Backspace exits replay and restores the exact pre-replay vehicle position, state and camera; the replay freezes at its end until Backspace is pressed. Button shows recorded duration.

### V10.44 FPV follows chassis with mouse look; cockpit clipping fixed

- FPV camera is rigidly attached to the chassis again (body pitch/roll now affect the cockpit view), with the driver eye raised slightly; this removes the horizontal interior/roll-cage strip when descending slopes. Mouse drag in FPV now adds clamped yaw/pitch look offsets instead of being ignored. Third-person chase camera remains world-horizontal and terrain-height stabilized.

### V10.43 full braking stop and static brake hold

- Brake torque now stays at full authority down to 0.05 m/s instead of fading below 0.25 m/s, and braking no longer allows a Newton root that spins a wheel faster. Once stop is reached, a static brake hold locks horizontal velocity, angular velocity and wheel spin below 0.03 m/s. From 30 km/h the vehicle reaches a true stop in ~3.70 s and no longer creeps.

### V10.42 reverse steering stability

- Self-aligning torque now reverses sign with travel direction (using the chassis forward-velocity sign), so tire lateral forces provide negative feedback instead of positive feedback when backing up. Reverse steering with a held 0.4 input now settles near 14-15 deg instead of oscillating between ~2 and ~28 deg. Forward steering is unchanged (travelSign=1).

### V10.41 extended track with larger ramps and independent sin/cos wheel roads

- Kept the entire V10.40 course unchanged and extended it beyond x=44 with a new 12 m ramp up to a 2.8 m-high platform (x=56-88), followed by a 12 m ramp down to x=100. Pad flattening and rock exclusion were extended to x=104.
- New independent wheel features: x=58-68 left/right sin vs cos waves (amplitude 0.35 m, wavelength 6 m); x=68-79 larger cos/sin waves (0.55 m amplitude, 8 m wavelength); x=79-87 alternating 0.45 m single-side bumps. Left/right wheel heights differ by up to ~0.4 m on the extension.

### V10.40 fixed suspension test track at spawn for every seed

- Every seed now gets a flat spawn pad and a raised test platform ahead along +x: 5 m ramp from x=4 to 9, platform x=9-35 about 1 m above the pad, and a ramp down x=35-40. Surrounding terrain is blended to the pad over a wide edge; boulders are suppressed inside the course.
- Platform features: washboard bumps x=10-16, long smooth up/down waves x=16-22, left/right different phase waves x=22-28, and alternating left/right speed bumps x=28-33. Height, normals and colliders all come from the same modified terrain height function, so the track is physical terrain rather than decoration.

### V10.39 rear arch trim removed and liner shortened

- Removed the black beveled wheel-arch trim hoops (the protruding arch strip), and shortened the wheelhouse liner arcs so their rear tails stop at y=-0.30 instead of hanging to the body bottom. Viewed from the rear quarter, no black arc protrudes from the arch.

### V10.38 higher lateral tire grip with independent friction ellipse

- Tire lateral peak friction raised to 1.80 (deep-tread off-road tire on compacted lunar regolith, tan(35 deg) base ~0.70 + tread interlock ~1.10); longitudinal peak friction stays 1.40 so flat acceleration/braking force envelope is unchanged. Combined-slip model now uses a proper friction ellipse with separate mu_lateral and mu_longitudinal limits. Front lateral force in the grip test rises from ~818 N to ~1000 N; 0-30 km/h remains 4.67 s. All handling/grip/steering/drive diagnostics pass.

### V10.37 FPV horizon lock, spin verification and cache-busted modules

- FPV now uses only the vehicle's horizontal heading, fixed world up and a horizontal look direction instead of inheriting body roll/pitch; simulated 360-degree spins with ±0.3 rad body roll give zero camera roll in both FPV and chase.
- Added `?v=10.37` cache-busting query strings to index.html script and all local module imports, preventing browsers from reusing an old cached camera.js.

### V10.36 chase camera follows terrain height, horizon locked

- Camera follow height now samples the terrain under the rover instead of chassis vertical motion, with 1.2 Hz smoothing, and uses the same height for position and look target. Simulated bounces/rolls still produce exactly zero camera roll and zero pitch drift. Only camera.js writes the chase camera; FPV and shadow cameras are separate.

### V10.35 camera vertical shake removed

- Chase camera now low-pass filters the follow height (1.5 Hz) for both camera position and look target, keeping its pitch angle fixed while following terrain slowly; suspension/rock bounce no longer shakes the view. Verified no other module writes camera position/up/lookAt outside camera.js; FPV/shadow code only uses its own objects.

### V10.34 uphill torque assist at low speed

- Added grade-based torque reserve: torque is increased only by the uphill component (forward dot surface normal, capped at +55%). Flat-ground acceleration and top speed are unchanged (0-30 km/h 4.69 s vs 4.68 s); climbing the 30% slope gains height 3.08 m vs 3.01 m. Traction control and all physics tests still pass.

### V10.33 horizontal third-person chase camera

- The chase camera now computes position and look target in world space using only the rover's translation and fixed world-up (0,1,0); it no longer inherits the rover's roll/pitch orientation, so the third-person view stays horizontal while following all vehicle motion. FPV camera behavior is unchanged.

### V10.32 front wheel travel constrained to vertical

- Front-wheel kinematics now remove track scrub: the hub z is held at its chassis track position, with lower/upper ball joints and coilover lower mount shifted together and the coil length/axis recomputed. Front wheels now move only vertically in the chassis plane even while steered; no fore/aft movement relative to the wheel heading. Rear suspension geometry and all physics tests remain unchanged.

### V10.31 stronger braking with ABS-style peak torque limiting

- Brake torque increased from 600 to 800 Nm per wheel, but each wheel's commanded brake torque is now limited to 97% of its peak tire torque (mu*N*r). This keeps the wheel near peak slip instead of locking and falling to sliding grip. From 30 km/h, speed after 2 s of full braking improved from ~15.3 to 13.2 km/h; low-speed brake torque ramp shortened from 0.8 to 0.25 m/s.

### V10.30 higher, physically grounded lunar tire friction

- Tire peak friction raised from 1.20 to 1.40, calculated as base regolith friction tan(35 deg) ~0.70 plus tread interlock ~0.70 for a treaded off-road tire on compacted lunar regolith. Peak slip remains 12% longitudinal / 5.7 deg lateral with Pacejka-like shape factor 1.5; forces still computed through the combined-slip friction circle Fmax = mu*N. Maximum steady lunar lateral acceleration rises from ~1.95 to ~2.28 m/s².

### V10.29 underside front belly panel

- Added a slanted front belly/skid panel (x1.78-2.24, y around -0.47 to -0.28, width 1.0 m) visible from the front and underneath, bridging the front crossmember/floor to the bumper area. The side apron remains. Verified with a low underside render.

### V10.28 Earth gravity removed, Earth suspension mode kept

- Removed the Earth gravity toggle and all 9.81 m/s² gravity code; world gravity is permanently lunar 1.625 m/s². The Suspension button still switches the existing vehicle's suspension numbers between Moon and Earth presets on the Moon, without touching terrain generation or physics equations. Earth suspension on the Moon sits higher at droop; it does not collapse.

### V10.27 front fender-to-chassis braces and slanted apron

- Added three diagonal frame braces per side tying the front fender/bumper area to the chassis rails, plus a slanted body-coloured closeout panel at each front lower corner between fender and bumper. Visual-only change; front-corner render verified.

### V10.26 Earth mode tuning without terrain regeneration

- Earth mode now updates the existing coilover numbers and resets only the vehicle on its current terrain; it no longer regenerates the world or touches world-generation/physics equations.
- Earth damper resistance changed to 0.045 ohm (damping coefficient ~12.8k Ns/m) for a calmer 1 g ride; spring/preload remain 35,000 N/m and 2,400 N.

### V10.25 rear chassis crossmember

- Added a thick black rear crossmember (0.18 x 0.18 x 1.06 m) at x=-2.02, y=-0.43 connecting the two rear frame rails into a closed chassis rectangle. Visual-only change.

### V10.24 Earth suspension mode button

- Added `Suspension: Moon` toolbar button, paired with the gravity button so Moon/ Earth gravity and suspension modes always switch together and Moon suspension cannot be left under Earth gravity.
- Earth suspension preset: spring rate 35,000 N/m, preload 2,400 N, bump rate 60,000 N/m, bump damping 480,000 Ns/m, anti-roll 36,000/96,000 N/m plus damping 4,800/8,400 Ns/m, and EM damper resistance 0.058 ohm with 660/3,600 A current limits. Static sag remains ~0.07 m, ride height ~1.09 m at 1 g.

### V10.23 Earth/Moon gravity toggle button

- Added `Gravity: Moon (1.625 m/s²)` toolbar button that switches the Rapier world gravity and dust gravity to Earth 9.81 m/s² and back. Vehicle suspension parameters, mass and physics code were not changed.

### V10.22 STL wheel integration reverted per request

- Removed the STL wheel loader/apply code and restored the original procedural wheels; `models/moon_rover_wheel.stl` remains in the project for later use.

### V10.21 STL lunar rover wheels replace procedural tyres

- Copied `~/Desktop/Wheel Moon Rover.stl` to `models/moon_rover_wheel.stl` (16,932 triangles, 204.5 mm model diameter).
- Added `js/stlModel.js` binary STL loader and `applyWheelModel` in `vehicle.js`. The STL is recentred, uniformly scaled to the physical 0.88 m wheel diameter (scale 0.00430), and mounted on the existing wheel groups so it spins and steers with the physics. The STL's +Y face is its outer face; right wheels rotate +90° about X and left wheels -90° so the outer face points away from the chassis on both sides. All wheel/vehicle audits pass.

### V10.20 moon texture tile seam removed

- Ground base-colour and normal textures now use MirroredRepeatWrapping instead of butt-jointed RepeatWrapping, so repeated tiles overlap by mirroring at the edges and the visible transition line disappears.

### V10.19 wheel-arch liners and trims stop at the body bottom

- Clipped both the black wheelhouse liners and the beveled arch trim at y=-0.46 (body-side bottom), using the circular-arc intersection angle. No half-circle section hangs below the rover body; the wheel arch now lines the opening only. Visual-only change, verified with a side-view render.

### V10.18 stronger EM rebound damping and top-surface-only moon texture

- Lowered the electromagnetic shocker winding resistance from 0.13 to 0.10 ohm. Damping coefficient k^2/R rises from ~4.4k to ~5.76k Ns/m (damping ratio ~1.7), so the spring no longer launches the chassis upward; rebound energy is converted to heat/regeneration through I^2R instead of being returned as bounce. Small-stone and 5 m drop audits still pass.
- Moon ground texture now baked from only upward-facing top-surface vertices (normal.y > 0.35) of the GLB, projected top-down; vertical side faces, underside and atlas side strips are excluded. `tools/bake_ground_top.py` regenerates `models/moon_ground.jpg` and `models/moon_ground_normal.jpg`.

### V10.17 protruding tie-rod visuals removed

- The rods still showing under the bumpers after lower-arm deletion were the steering tie-rod meshes. Deleted tie-rod visuals on all four corners (front and rear) and removed their stale update code; the remaining suspension matches the reference layout: upper/lower wishbones, steering knuckle, stub axle, coil spring, shock absorber and bump stop. Physics unchanged.

### V10.16 simple lower wishbone restored

- Restored each lower wishbone as two simple tube lines from the chassis inner bushings to the lower ball joint, forming the triangular A-arm again. No plates, webs or cross bars. Physics unchanged.

### V10.15 lower wishbone tubes deleted per request

- Removed the front and rear lower-arm tubular meshes that were visible under the bumpers and moved with the suspension. Upper arms, upright, hub spindle, tie rod and coilover remain; lower ball joints still mark the upright pivot. Physics unchanged.

### V10.14 wishbone visual rebuilt without protruding plates

- Deleted the dynamic triangular A-arm webs, lower cross arm and hub-carrier sphere that showed outside the body at the front and rear and moved with the suspension. The double wishbone is regenerated from clean tubular arms only: two lower legs, two upper legs, upright, hub spindle, tie rod, coilover with spring seats and small ball-joint/bushing spheres. All parts remain inboard of the body sides; physics unchanged and all suspension/connection audits pass.

### V10.13 new Moon surface texture applied to terrain

- Replaced `models/moon_texture.glb` with the new `Moon texture(1).glb` from the Desktop (57 MB) and deleted the Desktop original.
- Extracted its 4096px base-colour PBR texture to `models/moon_ground.jpg` (1024px) and its 4096px normal map to `models/moon_ground_normal.jpg` (1024px). Terrain chunks now use both on the shared terrain material (normal scale 0.45) with world-continuous UVs repeating every 18 m.

### V10.12 visible front suspension subframe beam

- Added a horizontal front subframe beam across the chassis floor at the front axle (x≈1.5, y=-0.535, z±0.55) with drop brackets to both lower-arm inner bushings. The beam is embedded into the floor underside and visibly carries both front wishbones. Visual-only change, verified with a front-quarter render.

### V10.11 vertical front fender-to-chassis support

- Added a vertical inner fender post at each front wheel (x = wheel centre, z = ±0.435, y -0.47..0.24) tying the front upper bodywork/hood structure down to the chassis floor at the middle of the wheel opening. Placed inboard of the full steering envelope (front tire inner face min z about 0.489) so the tire and suspension remain clear. Visual-only change, verified with a side-view render.

### V10.10.6 restore crossmember and remove black arch backplates

- Restored the front underbody crossmember at x=1.86. Removed the solid black half-shape wheel-arch backing plates behind the wheels entirely and deleted the now-unused makeArchBacking helper; only the open black wheelhouse tunnel liners remain. Verified with a low-angle headless front render.

### V10.10.5 last protruding front underbody crossmember removed

- Removed the front-most crossmember at x=1.86 from the underbody ladder; it was the remaining black bar showing under the front bumper from low camera angles. The other three crossmembers remain. Verified again with a low-angle headless front render.

### V10.10.4 protruding lower wheel-arch backing removed

- The black upper half-disc wheelhouse backing extended below the body sides down to the wheel centres, and its lower corners showed under the front bumper as a dark triangular protrusion. Backing plates are now clipped at the body-bottom line (y=-0.46) as circular arch caps, so nothing hangs below the bodywork while the wheel well stays dark. Verified with a headless front-quarter render.

### V10.10.3 front skid plate raised

- Raised the front skid plate from y=-0.245 to y=-0.175 and flattened its tilt so the dark wedge below the front bumper is tucked up into the bumper/body line. Visual-only change.

### V10.10.2 front wheel arch no longer protrudes

- The front side-panel arch curve used a radius that ran past the front edge of the body panel, producing a pointed protruding lip. It is now clipped at the panel front edge and meets the front bodywork cleanly. Visual-only change.

### V10.10.1 revert terrain texture

- Reverted the moon ground texture experiment: terrain material is back to the original vertex-colour-only surface and UVs/texture loading were removed; `models/moon_ground.jpg` deleted. The rare giant boulders and rock GLB changes remain.

### V10.10 full Moon rock GLB in project and rare giant boulders

- Moved the original 96 MB `Moon rock.glb` from the Desktop to `models/moon_rock.glb`; the Desktop copy is deleted. Game rendering still uses the fast 8.6k-triangle derived `moon_rock_fast.glb` for loading speed.
- Each spawned rock has a 1/1000 chance (`HUGE_ROCK_CHANCE`) to be a giant boulder: radius 2.2-3.8 m instead of 0.28-0.74 m. Giant boulders are embedded about half their height below the surface, use the static chunk collider (immovable), and keep a 10 m spawn-pad clearance. They also use the rock GLB visual with matching scaled collision hull.

### V10.9 Moon texture GLB applied to terrain

- Extracted the 4096px base-colour PBR texture from `models/moon_texture.glb`, downscaled to `models/moon_ground.jpg` (1024px, ~265 KB) for fast loading.
- Terrain chunks now generate world-continuous UVs (18 m texture repeat) and use the extracted Moon ground texture on the shared terrain MeshStandardMaterial instead of the old vertex-colour-only surface. Terrain geometry and physics are unchanged.

### V10.8 full double-wishbone visual rebuild

- Lower and upper wishbones now have hollow triangular stamped-arm webs (dynamic 18-vertex A-arm plates updated from the real ball-joint and bushing hardpoints) in addition to thicker tubular legs, so each arm reads as an assembled wishbone instead of loose rods.
- Added visible inner pivot bushings at all four chassis mounts, lower/upper ball-joint spheres, larger upright/knuckle beam, hub carrier sphere, and upper/lower coilover spring seats. The coilover still follows the exact shock axis and the arm plates follow the exact kinematics. Physics parameters untouched.

### V10.7.1 remove subframe crossmembers and stray rod

- Deleted the added axle subframe boxes/floor pads, lower and upper inner cross shafts and transverse coilover tower bars. Only the per-wheel pivot brackets remain, removing the stray protruding rod at the rear end. Physics unchanged.

### V10.7 fast Moon-rock GLB replaces spawned rocks and version badge

- Generated `models/moon_rock_fast.glb` (332 KB): vertex-clustered from the 2.05M-triangle desktop rock to 8,664 triangles, 512px embedded PBR textures, recentred for direct radius scaling. The full 96 MB source is no longer needed in the workspace.
- Every procedurally spawned boulder/loose stone now renders this GLB geometry and material via `FlatLunarWorld.setRockModel`; collision hulls and rock physics remain unchanged. Two extra hero rock instances were removed.
- Index page now shows `BUILD V10.7 · FAST ROCK GLB + 2000 KG LUNAR SUSPENSION`, title/version V10.7 and correct 1.625 m/s² lunar gravity.

### V10.6.1 rear suspension chassis connection visuals

- Added a visible axle subframe crossmember (0.17 x 0.16 x 1.04 m) welded under the chassis floor at each axle, plus a floor mounting pad, and switched all A-arm pivot brackets/cross shafts to the lighter slate frame material so they read clearly against the black underside. Lower/upper inner bushings now branch from the visible crossmember to the chassis.

### V10.6 desktop Moon rock GLB integration

- Copied `~/Desktop/Moon rock.glb` to `models/moon_rock.glb` (1,076,858 vertices, 2,052,214 triangles, 3 embedded PBR textures).
- `js/rockModel.js` parses the GLB container directly (binary accessors + embedded JPEG/PNG textures into THREE.BufferGeometry/MeshStandardMaterial) with no external loader dependency.
- Two large hero boulders are placed around the spawn area on reset (13,-8 scale 1.8 and -15,11 scale 1.4) with matching fixed Rapier ball colliders in the rock collision group.

### V10.5 rear suspension raised and visibly tied to chassis

- Added real coilover preload 400 N per corner (coil free-length geometry, no artificial force): static sag drops from ~0.127 m to ~0.064 m and static chassis clearance rises to ~0.561 m, lifting the rover out of the over-sagged stance.
- Rear/front suspension mounting visuals reinforced: lower A-arm brackets increased to 0.038 m radius, upper brackets to 0.032 m, and a transverse shock-tower crossbar joins the left/right coilover top mounts under each axle so the whole wishbone/coilover assembly visibly ties into the chassis subframe.

### V10.4.1 remove rectangular black wheel backplates

- Replaced the rectangular black BoxGeometry backplates behind the wheels (the visible square/cardboard cutouts in the side screenshot) with upper half-disc CircleGeometry backplates of radius 0.74 m following the curved wheel arch. Physics unchanged.

### V10.4 visual-only curved side-panel arches and body thickness

- No physics values or physics code were changed in this pass.
- Side panels rebuilt with 64-segment curved arch profiles lowered to y=-0.46 so the arch curves visibly wrap over each tire; panels are now 0.07 m thick with beveled ExtrudeGeometry edges (bevel 0.008 m), a 0.70 m wider body sheet, beveled arch trim moldings, rocker side steps with tread strips, and existing doors/seams/handles remain.

### V10.3 2000 kg lunar suspension math, curved arches and thicker bodywork

- Mass is 2000 kg with g_moon = 1.625 m/s^2: total weight 3250 N, 812.5 N per wheel. Primary wheel rate 5800 N/m gives ~0.127 m actual static sag (formula sag 0.140 m; 0.12-0.18 m target range). Rest length 0.65 m keeps static chassis clearance ~0.492 m.
- Suspension hardpoints re-tuned for the larger sag: lower pivot y=0.12, lower ball y=-0.08, upper pivot y=0.455, upper ball y=0.315; arm lengths 0.456/0.339 m (ratio 0.744). Static arms still slope down toward wheels; camber -4.24 deg at full bump, -0.14 deg at full droop. Left/right kinematics are mirrored from one geometry so motion ratios and travel limits match exactly on both sides.
- Rear/front arch openings reduced to 0.758 m radius, contoured curved side-panel cutouts retained, tight beveled black arch moldings (z 0.915-0.955 m) wrap the openings, and rocker side steps with tread strips were added. Front/rear wheelhouse liners remain solid black with backplates.
- Progressive bump stop is now largely viscous at high compression speed (10,000 N/m spring + 80,000 Ns/m damping ramped in above 3.0-3.8 m/s shaft speed) so small stones stay soft while 5 m drops dissipate energy without the chassis launching.
- Validation: 20 km/h over 0.18 m stone: extra compression 0.105 m, chassis rise 0.007 m, no hop. 5 m drop settles in 2.66 s, minimum floor clearance 0.236 m, maximum travel reached 0.259 m without terrain clipping. All geometry, clearance, landing, grip, steering, drive and visual audits pass.

### V10.2 stronger braking, lower static sag, down-angled wishbones and solid-black arches

- Brake torque raised to 600 Nm per wheel; 30 km/h full braking reaches 20.5 km/h after 1.5 s with 0.79 deg max pitch (tire friction limited).
- Spring rate raised to 14,000 N/m so static sag is 0.052 m (5.2 cm); chassis static ground clearance ~0.496 m.
- Wishbone hardpoints rebuilt so at normal static ride height the arms angle downward toward the wheels as in a regular double wishbone: lower pivot y=0.035, lower ball y=-0.08, upper pivot y=0.365, upper ball y=0.285; arm lengths 0.426/0.291 m (ratio 0.684). Camber 0 deg at zero-sag geometry, -4.07 deg at full bump, -1.07 deg at full droop.
- Arch lining is now solid black: dedicated 0x020202 material for wheelhouse tunnel liners plus solid black backplates behind every wheel (front at z=0.44, rear at z=0.68), hiding chassis/bodywork gaps while the suspension arms and coilovers remain in front and visible. Front tunnel spans z=0.46-0.92 m, rear z=0.66-0.92 m; rear tire-to-tub clearance 0.023 m, radial arch clearance 0.050 m.

### V10.1 braking, ride height, wishbone normal attitude and arch liners

- Brake torque raised to 600 Nm per wheel; full braking from 30 km/h uses the tire friction limit (reaches 20.5 km/h in 1.5 s, max pitch 0.79 deg).
- Static spring rate raised to 14,000 N/m so static sag is 0.0564 m (5.6 cm) instead of ~10 cm; the 1950 kg vehicle sits at ~0.496 m chassis ground clearance.
- Wishbone geometry retuned so at static ride height both arms sit nearly horizontal (lower arm -0.32 deg, upper arm -0.28 deg) instead of pointing upward; lower pivot y=-0.02, lower ball y=-0.08, upper pivot y=0.32, upper ball y=0.26; arm ratio remains 0.691. Camber: 0 deg at zero-sag geometry / +0.3 deg at static, -2.38 deg at full bump, -2.22 deg at full droop.
- Arch lining improved: front and rear wheel arches now use full-depth dark wheelhouse tunnels (front from z=0.46 to 0.92 m with inner radius 0.72 m, rear from z=0.69 to 0.92 m joined to the inner bedside wall). Rear tire-to-tub clearance is 0.0088 m through full travel/steer.

### V10.0 fender removal and chassis-connected suspension visuals

- Removed the black angular fender flare meshes and their separate flare collision arcs. The body wheel arches remain as clean openings in the grey bodywork.
- Rebuilt the suspension chassis mounting visuals: each lower and upper A-arm bushing now has its own vertical bracket from the rail/subframe, upper/lower cross shafts join the paired bushings, and shock-tower braces connect each coilover top mount both to the body side panel and to the chassis rail. Suspension arms, brackets and coilovers now visibly meet at the exact calculated hardpoints; connection audit still reports joint gaps ~1e-14 m and spring/damper endpoint gaps ~1e-14 m.

### V9.9 electromagnetic shockers and per-wheel independent energy absorption

- Each corner now has an electromagnetic shocker: shaft speed drives the generator, back-EMF = k*gear*v, current = EMF/R limited by the electronic chopper current limit (130 A), and damper force = k*I along the real coilover axis. Real energy accounting is kept per step: mechanical power absorbed, I^2*R copper heat, regenerated energy with 65% regen efficiency, and dissipated remainder; energy is not artificially destroyed or injected.
- Shock parameters: motor constant 24 N/A (V/(m/s)), gear ratio 1.0, resistance 0.22 ohm, max current 130 A, regen efficiency 0.65. Low-speed damping coefficient is K^2/R ~ 2618 Ns/m and high-speed force saturates physically at K*I_max = 3120 N per wheel.
- Anti-roll bars reduced back for independent bump absorption: front 6,000 N/m, rear 16,000 N/m, damping 800/1,400 Ns/m. Each wheel still has its own double-wishbone kinematics, coilover, bump stop and EM damper; ARB only couples measured left/right travel difference.
- Validation: 20 km/h over a 0.18 m stone compresses an extra 0.0866 m, chassis rises 0.0312 m, peak wheel load 5.76x static; the test logs absorbed 1831.5 J, regenerated 376.4 J, copper loss 1252.5 J and dissipated 1455.2 J. 5 m drop still clears the ground (0.281 m floor clearance) and all other audits pass.

### V9.8 dual-rate soft suspension and digressive damping

- Main wheel rate lowered from 420,000 N/m to 8,000 N/m (soft initial stage for the first 75% of compression); the spring free length has no artificial preload so the 1950 kg Jeep settles to a real ~0.099 m static sag under lunar gravity. Body/arch visual centers and spawn height are offset by that sag.
- Late stage: progressive bump stop starts at 75% of compression travel with 60,000 N/m quadratic rate plus 20,000 Ns/m bump damping. Single-substep load ceiling is 150x static wheel load as a numerical spike clamp.
- Damping: low-speed damping ratio 0.75 (2,962 Ns/m per corner) for body control; digressive blow-off factor 2.0 static load and high-speed slope 800 Ns/m so sharp stone hits do not spike the chassis. Suspension contact filter is 120 Hz with a 12 m/s compression rate limit; damping uses the actual filtered suspension-state rate so pitch motion cannot pump the chassis upward.
- Anti-roll bars retuned for the soft springs: front 5,000 N/m, rear 20,000 N/m, damping 600/1,800 Ns/m. ARB still computes left/right twist from lower-arm travel.
- Validation: `node diagnostics/small_stone_suspension_test.mjs` checks a 0.18 m stone at 20 km/h: static sag 0.099 m, extra compression 0.088 m, chassis rise 0.030 m, peak wheel load 5.45x static, pitch/roll < 3 degrees. 5 m drop still settles without chassis ground contact (minimum floor clearance 0.281 m, compression 0.2496 m of 0.2499 m travel, settle 4.46 s).

### V9.7 heavy armored mass and matching power

- Total mass raised from 1180 kg to 1950 kg (76% low internal drivetrain mass, 24% body shell), keeping the low CG and 50/50 static balance (front axle 1588 N, rear 1571 N).
- Suspension scaled for the new mass: wheel rate 420,000 N/m, damping ratio 0.90, bump rate 210,000 N/m, bump damping 53,000 Ns/m, ARB 35,000/28,000 N/m; static preload remains geometry-derived. 5 m drop landing compression is 0.0858 m (34.3% of travel), minimum floor clearance 0.178 m, settles in 2.73 s.
- Power: max wheel torque command raised to 560 Nm baseline; the 40/60 split gives 448 Nm front / 672 Nm rear per wheel, about 2240 Nm total wheel torque, with full torque held to ~80 km/h. Traction control threshold is 0.12, range 0.15, minimum torque 15%. 0-30 km/h time is 4.71 s at 1950 kg (slightly better than 4.84 s at 1180 kg). A 30% slope climb gains 2.21 m in 5 s and exits at 14.7 km/h.
- Brake torque raised to 260 Nm per wheel; full braking from 30 km/h shows 0.03 degrees pitch and stays upright.

### V9.6 balanced AWD, combined-slip tires and traction control

- Drivetrain: 40/60 front/rear AWD split, max wheel torque 420 Nm, full torque held to ~80 km/h then tapering to top speed. Removed the old per-wheel pre-cap that limited motor torque to the traction limit.
- Tire model replaced the linear-cap longitudinal force with a combined-slip friction-circle model: slip-ratio curve peaks at 0.12 and falls off smoothly (shape C=1.5), slip-angle curve peaks at 0.10 rad; pure longitudinal/lateral forces are scaled together into the mu*N circle so power never consumes all rear lateral grip. Wheel speed is solved implicitly with Newton iterations on the nonlinear tire curve. Lateral relaxation 26 Hz retained.
- Traction control trims drive torque when measured slip ratio exceeds 0.12 (range 0.22, minimum 25% torque).
- Validation: `node diagnostics/drivetrain_traction_test.mjs` logs 0-30 km/h time (4.84 s), slope climb (30% slope, 3.01 m height in 5 s), rear planted loads, slip ratios, drive force and friction utilization; cornering under power keeps 1095 N rear lateral force while delivering 1072 N rear drive force.

### V9.5 front-axle grip and visible coilover attachment

- Front axle load: lowered the CG by giving 24% of mass to the visible tub and 76% to a low internal drivetrain mass (still exactly 1180 kg total). Reduced front drive share to 8% to preserve the front friction circle. Static front axle load is 961 N (50.3% of weight); under full-throttle 20-50 km/h cornering it stays 584-697 N instead of collapsing to ~300 N.
- Tire model: mu = 1.20, lateral cornering stiffness 16,000 N/rad, longitudinal stiffness 14,000 N/(m/s), relaxation frequency raised from 11 Hz to 26 Hz for fast grip build. Combined slip uses fx/fy in the mu*N friction circle; front longitudinal/lateral force and utilization are logged by `node diagnostics/front_grip_test.mjs` (20/30/40/50 km/h).
- Coilover visibility: the shock foot now sits at the midpoint of the lower A-arm crossbeam (shockXOffset = lowerBallX * coilArmFraction = 0.0144 m); a lower-arm crossbeam and chassis shock-tower braces visibly connect the spring/damper top mount to the body and its foot to the lower arm. The connection audit now reports spring and damper endpoint gaps separately (both < 1e-15 m at rest/bump/droop/steer lock).

### V9.4 true unequal-length double wishbone geometry

- Rebuilt all four corners with real 3D hardpoints: lower inner bushings (x spread 0.16 m) at y=-0.04/z=0.32, upper inner bushings (spread 0.13 m) at y=0.30/z=0.30, lower outer ball joint y=-0.02/z offset 0.21 with +0.02 m fore/aft, upper outer ball joint y=0.297/z offset 0.36 with -0.05 m fore/aft, tie-rod inner/outer points, coilover tower/lower-arm mount and wheel hub center.
- Arm lengths: lower 0.410 m, upper 0.280 m (upper/lower = 0.682); upper inner pivot is 0.34 m above and 0.02 m inboard of the lower inner pivot. Caster and KPI are calculated from the ball-joint kingpin axis (about 12.5 degrees caster, 25 degrees KPI at rest).
- Camber is solved every substep from the two unequal links: 0.00 degrees at rest, -3.80 degrees at full compression (0.2499 m), +0.22 degrees at full droop (0.0703 m). Motion ratio stays derived from the real lower-arm coilover mount (about 0.72-0.73).
- Visual A-arms now use the explicit front/rear inner bushings and a second upper arm beam; tie rods are rendered from their inner chassis point to their steered outer knuckle point. Fender arches enlarged slightly to 0.745 m inner radius to keep 0.0405 m radial clearance over the full camber/steer/bump envelope.

### V9.3 steering force feedback and enclosed rear bed

- Steering is no longer capped by the old 10 km/h lateral-acceleration gate. Physical lock is 39 degrees and stays essentially full through 10-80 km/h; only a gentle high-speed taper begins around 86 km/h and reaches about half lock near 105 km/h.
- Steering dynamics use calculated self-aligning torque from front tire lateral forces times pneumatic trail (0.075 m) + caster trail (0.035 m), plus small slope/load kickback. A steering inertia/assist spring-damper returns to center smoothly and responds to tire resistance. The steering wheel visual angle follows the physical steering state and includes the small kickback component.
- Rear bed is closed: added solid inner bedside walls, a solid floor, tailgate and a deep rear wheelhouse tub joining the inner bed wall to the outer body arch. Rear flares now start flush at the body side (z=0.915) instead of floating at z=0.985, with beveled extrusion edges and 8-segment arcs.
- The inner bedside wall is at z=0.695 outer face; rear tire inner sidewall clears it by 0.013 m through full compression/droop. Validation: `node diagnostics/steering_ffb_test.mjs` checks 10-40 km/h near-full lock, 30-50 km/h full target, calculated SAT growth with speed, self-centering, 39-degree lock and high-speed taper near 100 km/h.

### V9.2 connected suspension visuals and physics audit

- Wishbone hardpoints rebuilt for the wide track: lower pivots at z=+/-0.34 m, upper pivots at z=+/-0.36 m, ball joints at z=+/-0.74 m (0.04 m inboard of the tire sidewall), coilovers at z=0.66-0.69 m. Subframe brackets and axle crossmembers now visibly join the body to the A-arm pivots. The wheel mesh, hub spindle, upright, A-arms, coilover and damper all use the same solved kinematic points every frame.
- Travel limits are derived from the physical shock stroke (`DOUBLE_WISHBONE_GEOMETRY.shockStroke`): the fully-extended and fully-compressed coilover lengths are mapped through the linkage by bisection to hub travel limits. The old hardcoded `maxTravel`/`maxDroop` travel clamps and the constant `preloadForce` were removed.
- Spring preload is now a real shorter coil free length computed from static corner load, motion ratio and shock-axis projection. The coil rate is calibrated so vertical wheel rate equals the configured spring rate. The 20-25x spring/damper clamps were replaced by a single 25x static structural load ceiling; the 5 m drop landing peaks at ~23x, below the ceiling, so landing firmness comes from the spring/damper calculation rather than saturation.
- Compression damping is digressive (blow-off valve) with a bump-stop damping term, while low-speed damping ratio is 0.90. Droop camber was reduced by the upper ball-joint position and is about 1.5 degrees at the shock-limited droop.
- Steering full lock is 39 degrees. The full-lock speed is computed from tire friction, lunar gravity, wheelbase and steering geometry instead of a hardcoded km/h threshold; above it the lock is capped by the same lateral-acceleration budget.
- Validation: `node diagnostics/suspension_connection_audit.mjs` checks rest, full compression, full droop and both steering locks; max joint gap is ~1e-15 m and wheel hub gap is 0. `landing_droop_steer_test.mjs` reports ~0.074 m landing compression, ~0.075 m physical droop and 39-degree low-speed lock.

### V9.1 firm landings, limited droop, restored low-speed steering and truthful colliders

- Wheel rate raised to 240,000 N/m with 0.85 damping ratio and a progressive bump stop starting at 75% compression (0.18 m of 0.24 m travel). Spring/damper/normal force caps raised from ~2x to 20-25x static wheel load so landings can actually build force instead of saturating at 2x.
- Static wheel load preload is applied at the coilover so the chassis rests at its calibrated ride height with zero sag. Droop is physically limited to 0.07 m below static, so mid-air camber stays near neutral (~2 degrees at the droop limit) and arms cannot reach singular extensions.
- Low-speed steering lock is restored: max physical lock is 39 degrees, fully available below 10.8 km/h; above that, lock is capped by a lateral-acceleration budget (2.0 m/s^2) so 40-80 km/h remains stable.
- Chassis colliders now match the visible envelopes: the main tub bottom is the visible body sill (-0.26 m), with separate rounded colliders for the visible hood, grille, tailgate, doors, bumpers, skid floor, angled front skid plate and winch. All use low friction (0.12-0.14) and chamfered edges, removing the hidden low front box that caught the ground.
- Validation: `node diagnostics/landing_droop_steer_test.mjs` checks static preload, 5 m drop compression (~33% of travel), chassis clearance, settle time, mid-air droop/camber, 39-degree low-speed lock and front collider alignment.

### V9.0 true double-wishbone, wider stance and high-speed grip

- Suspension is now a generic model layer (`js/suspension.js`) with genuinely different calculations:
  DoubleWishboneSuspension solves independent upper/lower A-arm links, upright rotation, camber gain, track scrub, instant center and roll-center height every step; MacPhersonSuspension uses a single lower arm and a knuckle-fixed telescoping strut aimed at the tower mount; LeafSpringAxleSuspension uses a solid axle with progressive leaf rate, inter-leaf friction hysteresis, asymmetric damping and axle wrap. The Jeep selects the calculated double-wishbone model.
- Coilover compression is measured from the real chassis shock-tower to lower-arm mount distance; the spring force is projected along the shock axis with the solved motion ratio. Anti-roll bars couple the lower-arm travel on each axle through real hardpoint forces.
- Firm lifted setup: 0.56 m rest length, 0.24 m travel, 72,000 N/m wheel rate, 0.78 damping ratio, 180,000 N/m progressive bump stop, stiffer bump/rebound damping, and 18k/14k N/m anti-roll bars. Skid-floor ground clearance is about 0.54 m.
- At V9.0 the track was widened to 1.88 m (wheels at +/-0.94 m); tire outer faces sat about 0.15 m outside the body side panels, and flares were slim 0.03 m angular shells. The current V29.2 stance returns to 1.68 m and removes the remaining flare/liner arcs (see Body and stance).
- Physics now runs at 240 Hz in the browser, uses 13 contact rays per tire, speed-sensitive steering lock (`1/(1+(v/2.6)^2)`), relaxed slip-angle lateral force, a 35/65 front/rear drive split, speed-tapered torque and a 60 rad/s wheel speed cap. The old 42 rad/s cap limited road speed to about 66 km/h; raising it removes wheel drag near 70-80 km/h.
- Validation: `node diagnostics/suspension_types_test.mjs` checks double-wishbone camber gain/motion ratio/track scrub, MacPherson vs wishbone differences, leaf-spring hysteresis and wrap, ride height, stance, compact flares and visible suspension parts. `node diagnostics/high_speed_grip_test.mjs` checks 30-80 km/h cornering and stone crossings at 240 Hz. `node diagnostics/suspension_arb_test.mjs` and `wheel_clearance_test.mjs` check zero fender/tire clipping across full travel and steering lock.

### V8.1 lunar palette, tail-light cleanup and FPV wheel

- Rear red/white tail-light blocks are removed; the tailgate trim and bumper remain.
- Body paint is changed from bright blue to a desaturated lunar dust grey/taupe with dark graphite trim; tow hooks use muted dusty rust.
- First-person eye/look target is lowered and pulled back so the full steering wheel sits in the lower part of the view while still showing the terrain ahead.

### V8.0 calculated anti-roll bars, wishbone suspension and trimmed front fenders

- Anti-roll bars are real torsional couplings on both axles. Each bar twists by the difference in left/right suspension compression and its rate; equal and opposite forces are applied at the two chassis hardpoints, so their separated lines of action create the roll moment through the actual lever arm. No roll-angle clamp and no artificial roll-axis damping torque remains. Front/rear bar stiffness and damping are separate tunable values in VEHICLE_CONFIG (`antiRollFront`, `antiRollRear`, `antiRollDampingFront`, `antiRollDampingRear`).
- Ride height is raised (rest suspension length 0.52 m, 0.20 m travel) and wheel-rate spring stiffness increased to 46,000 N/m with 0.72 damping ratio and progressive bump stops. Wheel position, camber and track change come from a circular lower-arm arc; the upper arm, upright, hub spindle and shock axis are solved from that geometry. The coilover compression is measured from the actual shock-tower-to-hub hardpoint distance and the force is projected along the true shock axis with the motion ratio.
- The suspension is visible from the side: coil springs, damper bodies and rods, top/bottom shock mounts, upright/hub carriers and wishbone links. Links terminate just inboard of the tire inner sidewall and stay within the wheel well at full travel.
- Front fender flares and their collision arcs now start behind the tire leading edge (60-degree start) and the front side panel ends at the wheel opening, giving clean approach clearance. The rear flares keep the full arch.
- Validation: `node diagnostics/suspension_arb_test.mjs` checks corner roll reduction with the ARB, one-sided stone reaction, independent articulation, kinematics envelope at full bump/droop + steering lock, tire/link/coil clearance and front fender leading-edge clearance.

### V7.7 stable suspension, rock contacts and dust

- Suspension compression is measured along the chassis-local vertical ray. Spring, damper and bump-stop force is applied along chassis up only. Per-step travel is rate-limited and smoothed; rebound damping is stronger than compression damping. Filtered terrain normals are used only to orient the tire traction basis.
- Tire longitudinal/lateral force is clamped and applied at the averaged contact patch for the proper chassis lever arm. Reaction force sent to loose rocks is capped. Wheel meshes translate vertically in chassis space and remain aligned to the chassis; terrain normals cannot move them sideways.
- Loose and fixed stones use matching convex hull/mesh poses, seed-stable separation checks across neighboring chunks, no initial terrain penetration, near-zero restitution, increased density and damping, sleep at rest, and terminal linear/angular velocity limits.
- The front bumper sits higher under the grille and has a compact rounded collider. The model adds a recessed winch/fairlead, tow hooks and tucked skid plate. The bronze/gunmetal beadlock wheels, wider tread blocks, angular flares, wheel-well liners, latches and hood vents remain.
- A pooled 700-point soft sprite system adds grey/taupe low-gravity dust at wheel contact points. Emission scales with slip, throttle and braking, then particles arc behind the tires and fade.
- The sparse seeded large basins are 30–80 m across and 6–15 m deep with wider smooth rims, dark floor albedo, sloping walls and optional central peaks/terraces. Height and color use global coordinates, so adjacent streamed chunks agree exactly.


Validation: Run `node diagnostics/trace_vehicle.mjs flat` and `node diagnostics/trace_vehicle.mjs crater`, then `node diagnostics/stability_audit.mjs diagnostics/crater_forward_trace.jsonl`. `node diagnostics/terrain_audit.mjs stone-stability-audit` checks chunk seam agreement and boulder mesh topology. The stored five-second crater pass records zero force-axis deviation beyond floating-point noise, at most 0.055 m per-step suspension compression change, 1.60 rad/s peak chassis angular speed and 69 initial collision contacts. The flat pass peaks at 0.032 rad/s angular speed. The terrain audit found zero chunk-edge height mismatches and no degenerate or non-manifold boulder triangles.

### V7.6 collision and wheel-contact update

The visible tire center now anchors to the center ray's exact terrain contact point plus the matching surface normal times the configured tire radius. The tread blocks were moved inside the 0.44 m radius, so their outer edge no longer extends below the raycast contact envelope. The five-ray average still drives the suspension; no spring rate, damping, torque or steering tuning changed.

The chassis keeps its original sealed tub collider for mass and inertia. Zero-density compound colliders now cover the hood/front and rear panels, doors, bumpers, full fixed fender arcs and roll-cage tubes. They only add contact when those visible parts reach terrain or obstacles.

Boulders now have varied ellipsoid proportions and coherent smooth low-poly deformation. Large rocks are fixed convex hulls embedded into streamed terrain; smaller rocks are dynamic convex bodies with low restitution and friction, and their meshes follow the Rapier poses. Wheel rays now exclude only the Jeep itself, so they can see loose rocks; matching portions of the suspension/tire force are applied back to the loose rock, allowing it to move.

Regression verification: five-second flat run ended at 7.29 m/s with peak angular speed 0.0017 rad/s and no chassis collision starts. The five-second crater run had peak angular speed 0.331 rad/s. A separate flat-ground rock check initialized 83 loose rocks; after 3 s the maximum vertical speed was 0.067 m/s, and a Jeep pass pushed a loose rock 2.61 m. Terrain seam and boulder manifold audits passed.

### V7.5 lunar lighting and left-hand drive

The driver seat, dashboard gauge cluster, steering column and animated wheel are on the vehicle's left side (negative Z while facing forward); FPV is at the left driver's eye position. The passenger remains on the right. Steering input, suspension, wheel contacts and the chase orbit camera are unchanged.

The terrain's shared global height and collision meshes are unchanged. Vertex colors now give mare basalts darker slate-grey tones, highlands and crater rims lighter taupe-grey tones, and crater floors darker contrast. Seeded large-scale albedo variation and darker boulders improve orientation without adding Earth-like colors. A fixed-direction sun at 30 degrees elevation casts 2048 px directional shadows from terrain, rocks and the Jeep. Its shadow volume follows the vehicle across streamed chunks. Low hemisphere and cool fill lighting retain detail in shadow. The sky is near-black with seeded, static world-space stars; atmospheric fog has been removed.

### V7.4 vehicle visual update

The body now follows the attached Scrambler pickup references: vibrant blue panels, matte-black angular overfenders and bumpers, black rock sliders, a short open bed and horizontal tailgate trim with vertical taillights. The oversized rear spare and box-like upper cage are removed. The windshield frame and sport bars form an open connected tube cage that slopes into the bed. Four 0.88 m × 0.32 m mud-terrain tires have gunmetal/bronze beadlock-style multi-spoke rims and block tread. The dark two-seat cabin includes a restored 0.37 m three-spoke steering wheel positioned behind the dash so it remains visible from the FPV eye point.

The body is about 4.60 m long, with a compact hitch behind the rear bumper. The visual wheelbase/track are 3.00 m / 1.68 m. The shared suspension wheel radius, structural chassis collider dimensions and spawn-footprint sampling were updated to align with the larger model; suspension force, raycast, steering, camera, control, gravity and terrain algorithms were left unchanged. The wheel opening radius gives 0.18 m radial margin beyond tire radius plus full bump travel.

Regression check after the dimension alignment: the five-second flat run reached 7.29 m/s with peak angular speed 0.0017 rad/s and no chassis collisions. The five-second terrain run had peak angular speed 0.331 rad/s, below the 1 rad/s spin threshold. Chassis mass remains 1180 kg; only collider extents, wheel radius/layout and spawn-footprint sampling were changed to match the larger visual vehicle.

### V7.3 terrain update

The terrain now combines broad highland/mare regions, smooth ridged mountain chains and several rolling-terrain octaves with overlapping crater bowls and rounded rims. The height field is global-coordinate and deterministic; the 24 m visual/collision chunks use identical sampled heights and triangle indices at their shared seams. Boulders are closed deformed icosahedra with matching convex hulls, outward faces, and a small embedded base. No Jeep, physics, steering, camera or control source was changed in V7.3.

Terrain audit (seed highlands-audit, 360 m × 360 m, 2 m sampling): elevations ranged from -1.22 m to 25.12 m (26.34 m relief); maximum sampled slope was 0.704. All 40 adjacent chunk seam pairs matched with zero height mismatches. The audit found 125 closed boulders and 22,500 triangles, with zero inward/degenerate triangles and zero non-manifold edges. Physics checks: five-second crater run max chassis angular speed 0.377 rad/s, no angular spike above 1 rad/s; flat baseline remained unchanged.

### V7.2 visual/model update

The V7.2 update changes the visual body dimensions, wheel track and wheelbase placement, seat/steering/FPV positions, wheel-arch clearance and boulder surface shape. It does not change gravity, mass, spring rate, damping ratio, wheel torque, tire friction, force integration or the fixed-step solver. The requested track/wheelbase geometry changes the four wheel contact coordinates, so both physics traces were rerun. The 5-second flat run reached 7.29 m/s with peak chassis angular speed 0.0026 rad/s; the crater run had no angular spike above 1 rad/s. A boulder geometry audit checked 123 generated rocks (22,140 triangles): no inward-facing, degenerate or non-finite triangles; the world contained 25 terrain colliders plus 123 rock convex colliders.

### V7.1 physics correction

The V7.0 tumbling bug came from Rapier retaining torque generated by force-at-point calls. The loop reset force but not torque, so old suspension/tire moments accumulated every physics step. V7.1 resets both accumulators once per fixed timestep. Tire forces are applied to the hub point on the chassis because the wheels are rotational degrees of freedom rather than separate rigid bodies; applying them again at the ground patch added an unintended wheel-radius torque. The wheel force remains friction limited.
