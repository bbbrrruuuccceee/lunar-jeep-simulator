Physics regression trace

The flat and crater JSONL files are five-second, 60 Hz runs of the fixed build.
Each row records chassis position/velocities/up-vector; wheel ray hit counts,
normals and distances; suspension compression, spring and damper force; tire
force and application point; and Rapier collision events.

Run from the project directory:
  node diagnostics/trace_vehicle.mjs flat
  node diagnostics/trace_vehicle.mjs crater

The flat_no_torque_reset_repro.jsonl file is an intentional fault reproduction.
The trace runner replaces resetTorques with a no-op. It shows how addForceAtPoint
left torque in Rapier's accumulator, producing rapid tumbling. This switch exists
only in the diagnostic runner; the game always resets forces and torques each
fixed timestep.

Terrain-only audit
  node diagnostics/terrain_audit.mjs [seed]
The audit samples a 360 m × 360 m height field and checks macro relief, slope, shared chunk-edge heights, boulder face orientation/manifold edges, and collider counts.

Vehicle visual audit
  node diagnostics/vehicle_visual_audit.mjs
This checks the four-wheel layout, wheelbase/track/tire dimensions, steering wheel placement behind the dash, left-side driver placement, body-arch clearance and the absence of solid fender meshes.

Suspension and anti-roll audit
  node diagnostics/suspension_arb_test.mjs
This compares cornering and one-sided stone runs with and without the calculated anti-roll bars, reports suspension compression, and checks the full-travel/full-steer tire envelope, link/coil clearance, and trimmed front fender leading edge.

Suspension types and stance audit
  node diagnostics/suspension_types_test.mjs
Checks genuine double-wishbone camber/motion-ratio/track scrub, differences from MacPherson and leaf-spring models, leaf hysteresis/wrap, ride height, target stance (5-10 cm tire protrusion), clean body arches and visible suspension parts.

High-speed grip audit
  node diagnostics/high_speed_grip_test.mjs
Runs 30/50/70/80 km/h cornering and stone-crossing runs at 240 Hz and checks front axle contact, slip angle, roll/pitch, speed retention and distance travelled.

Landing, droop, steering and collider audit
  node diagnostics/landing_droop_steer_test.mjs
Checks static preload/ride height, mid-air droop limit and camber, a 5 m drop landing (compression, clearance, settle time), 39-degree low-speed steering lock and that no chassis/bumper collider hangs below the visible front envelope.

Suspension connection audit
  node diagnostics/suspension_connection_audit.mjs
Checks rest, full compression, full droop and both steering locks: every A-arm endpoint, ball joint, upright, hub spindle, coilover mount, damper mount and wheel hub must coincide (zero gap).

Steering force-feedback audit
  node diagnostics/steering_ffb_test.mjs
Checks near-full steering lock at 10-40 km/h, full target at 30-50 km/h, calculated SAT torque growth, self-centering and the high-speed taper near 100 km/h.

Front axle grip audit
  node diagnostics/front_grip_test.mjs
Logs front/rear normal loads, front lateral/longitudinal force, slip angle and mu*N utilization at 20/30/40/50 km/h; also checks static 50/50 front/rear balance.

Drivetrain and traction audit
  node diagnostics/drivetrain_traction_test.mjs
Logs 0-30 km/h time, 30% slope climb, rear slip ratio, normal load, drive force, friction utilization and combined-slip cornering under power.
Set GRIP_MODE=simulation or GRIP_MODE=realistic when running this, front_grip_test,
high_speed_grip_test or steering_ffb_test to exercise the selected tire-friction preset.

Grip mode audit
  node diagnostics/grip_modes_test.mjs
Checks the two GRIP_MODES presets, immediate live switching, lateral-force and
self-aligning-torque response, slip-angle growth, combined friction-circle clamping
and traction-limited rear slip in both modes.

Rock pile culling audit
  node diagnostics/rock_pile_cull_test.mjs
Loads the 445-stone pile and checks far deactivation at 110 m, reactivation at 80 m,
near-only dynamic/wake conversion inside 8 m, zeroed velocities on freeze, settling
without twitch and lower step time with the pile culled.

Small-stone suspension audit
  node diagnostics/small_stone_suspension_test.mjs
Settles to static sag, then drives a 0.18 m fixed stone at 20 km/h and checks smooth wheel compression, small chassis rise, no force spike and no hop; also logs electromagnetic damper absorbed/regenerated/copper-loss energy.

Latest build regression outputs are stored in flat_forward_trace.jsonl and crater_forward_trace.jsonl. V7.6 retains the suspension force equations and steering/camera behavior while anchoring the visible tires to their center-ray contact, allowing wheel rays to contact loose dynamic rocks, and adding body/fender/cage collision shapes.
