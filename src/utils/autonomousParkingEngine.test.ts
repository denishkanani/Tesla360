import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeObbSeparationMeters,
  detectAvailableParkingSpaces,
  evaluateParkingClearances,
  evaluateParkingResult,
  PARKING_SCENARIOS,
  planAutonomousParkingTrajectory,
  stepVehicleKinematics,
} from './autonomousParkingEngine';

test('stepVehicleKinematics advances vehicle smoothly along Ackermann arc', () => {
  const start = { x: 0, y: 0, headingRad: 0, steerRad: 0, gear: 'D' as const, speedMps: 0 };
  const straight = stepVehicleKinematics(start, { speedMps: 2.0, steerRad: 0, dtSec: 0.25 });
  assert.ok(straight.x > 0.45 && Math.abs(straight.y) < 0.01);

  const turning = stepVehicleKinematics(start, { speedMps: 2.0, steerRad: 0.4, dtSec: 0.25 });
  assert.ok(turning.headingRad > 0.05, 'Positive steering angle should increase heading');
  assert.equal(turning.gear, 'D');

  const reverse = stepVehicleKinematics(start, { speedMps: -1.5, steerRad: 0.3, dtSec: 0.25 });
  assert.equal(reverse.gear, 'R');
  assert.ok(reverse.x < 0);
});

test('detectAvailableParkingSpaces identifies open bays and occupied bays accurately across all 3 scenarios', () => {
  for (const scenario of Object.values(PARKING_SCENARIOS)) {
    const spaces = detectAvailableParkingSpaces(scenario);
    const open = spaces.filter((s) => s.status === 'available');
    assert.equal(open.length, 1, `Expected exactly 1 open bay in ${scenario.id}`);
    assert.equal(open[0].bayId, scenario.targetBayId);
    assert.ok(open[0].lengthClearanceM > 0.4 && open[0].widthClearanceM > 0.3);
  }
});

test('planAutonomousParkingTrajectory delivers collision-free, high-precision park across parallel, 90°, and 45° bays', () => {
  for (const scenario of Object.values(PARKING_SCENARIOS)) {
    const traj = planAutonomousParkingTrajectory(scenario, 0);
    assert.ok(traj.length >= 40, `Expected smooth multi-waypoint trajectory for ${scenario.id}`);

    let collisionCount = 0;
    let gearShifts = 0;
    let lastGear = traj[0].gear;

    for (const wp of traj) {
      if (wp.gear !== lastGear) {
        gearShifts += 1;
        lastGear = wp.gear;
      }
      const clearance = evaluateParkingClearances(
        {
          x: wp.x,
          y: wp.y,
          headingRad: wp.headingRad,
          steerRad: wp.steerRad,
          gear: wp.gear,
          speedMps: wp.gear === 'R' ? -1.1 : 1.5,
        },
        scenario.obstacles
      );
      if (clearance.collisionDetected) collisionCount += 1;
    }

    assert.equal(collisionCount, 0, `Expected 0 collisions along planned trajectory for ${scenario.id}`);

    const last = traj[traj.length - 1];
    const targetBay = scenario.bays.find((b) => b.id === scenario.targetBayId)!;
    const finalClearance = evaluateParkingClearances(
      {
        x: last.x,
        y: last.y,
        headingRad: last.headingRad,
        steerRad: 0,
        gear: 'P',
        speedMps: 0,
      },
      scenario.obstacles
    );
    const result = evaluateParkingResult({
      pose: {
        x: last.x,
        y: last.y,
        headingRad: last.headingRad,
        steerRad: 0,
        gear: 'P',
        speedMps: 0,
      },
      targetBay,
      clearance: finalClearance,
      progress: 1,
      gearShifts,
      hasStarted: true,
    });

    assert.equal(result.status, 'parked_success', `Expected parked_success in ${scenario.id}: ${result.summary}`);
    assert.ok(result.precisionScore >= 85, `Expected precisionScore >= 85 in ${scenario.id}, got ${result.precisionScore}`);
  }
});

test('computeObbSeparationMeters detects exact overlap vs separation', () => {
  const overlap = computeObbSeparationMeters(
    { x: 0, y: 0, length: 4, width: 2, headingRad: 0 },
    { x: 1.5, y: 0.5, length: 4, width: 2, headingRad: 0 }
  );
  assert.equal(overlap, 0);

  const separated = computeObbSeparationMeters(
    { x: 0, y: 0, length: 4, width: 2, headingRad: 0 },
    { x: 5.5, y: 0, length: 4, width: 2, headingRad: 0 }
  );
  assert.ok(Math.abs(separated - 1.5) < 0.01);
});
