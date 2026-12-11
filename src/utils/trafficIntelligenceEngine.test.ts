import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCameraTrafficIntelligence } from './trafficIntelligenceEngine';
import type { DetectedPerceptionObject } from '../types/trip';

test('Phase 6: traffic intelligence counts vehicles, estimates queue & occupancy, and withholds uncalibrated speed', () => {
  const uncalibratedCar: DetectedPerceptionObject = {
    id: 'trk-1',
    className: 'car',
    label: 'Car',
    confidence: 0.85,
    bboxNorm: [0.35, 0.45, 0.2, 0.2],
    laneIndex: 0,
    distanceMeters: 16,
    relativeSpeedKmh: -10,
    ttcSeconds: 5.7,
    wrongSide: false,
    aggressiveWeave: false,
    riskLevel: 'nominal',
    cameraSlot: 'front_main',
    source: 'live_cv',
    trackedFrames: 4,
    calibrationStatus: 'uncalibrated_approx',
  };

  const uncalMetrics = computeCameraTrafficIntelligence({
    objects: [uncalibratedCar],
    egoSpeedKmh: 36,
  });
  assert.equal(uncalMetrics.totalVehicles, 1);
  assert.equal(uncalMetrics.countsByClass.car, 1);
  assert.equal(uncalMetrics.estimatedQueueLengthMeters, 5);
  assert.equal(uncalMetrics.speedAvailable, false);
  assert.equal(uncalMetrics.estimatedTrafficSpeedKmh, null);

  const calibratedCar: DetectedPerceptionObject = {
    ...uncalibratedCar,
    calibrationStatus: 'calibrated',
  };
  const calMetrics = computeCameraTrafficIntelligence({
    objects: [calibratedCar],
    egoSpeedKmh: 36,
  });
  assert.equal(calMetrics.speedAvailable, true);
  assert.equal(calMetrics.estimatedTrafficSpeedKmh, 26);
});
