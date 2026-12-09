import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRoadSurfacePixels,
  buildPrototypeTestScenario,
  estimateDistanceMeters,
  estimateLaneIndex,
  evaluateLaneChangeAssist,
  evaluatePerceptionSafety,
  mapCocoClass,
} from './perceptionEngine';
import { DetectedPerceptionObject } from '../types/trip';

test('mapCocoClass and distance/lane estimation map Indian road actors accurately', () => {
  assert.equal(mapCocoClass('cow'), 'animal');
  assert.equal(mapCocoClass('person'), 'pedestrian');
  assert.equal(mapCocoClass('motorcycle'), 'motorcycle');
  assert.equal(mapCocoClass('unknown_item'), null);

  assert.equal(estimateLaneIndex(0.2), -1);
  assert.equal(estimateLaneIndex(0.5), 0);
  assert.equal(estimateLaneIndex(0.8), 1);

  const closeCar = estimateDistanceMeters(0.35, 'car');
  const farCar = estimateDistanceMeters(0.08, 'car');
  assert.ok(closeCar < farCar, `Expected closeCar (${closeCar}m) < farCar (${farCar}m)`);
});

test('analyzeRoadSurfacePixels detects dark pothole cluster on bright asphalt', () => {
  const width = 64;
  const height = 48;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Fill neutral mid-gray asphalt (lum ~120)
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 120;
    rgba[i * 4 + 1] = 120;
    rgba[i * 4 + 2] = 120;
    rgba[i * 4 + 3] = 255;
  }

  // Paint a sharp dark pothole patch in lower center ROI (x: 24..40, y: 30..42)
  for (let y = 30; y < 42; y++) {
    for (let x = 24; x < 40; x++) {
      const idx = (y * width + x) * 4;
      const dark = (x + y) % 2 === 0 ? 15 : 85; // dark with high texture edge
      rgba[idx] = dark;
      rgba[idx + 1] = dark;
      rgba[idx + 2] = dark;
    }
  }

  const result = analyzeRoadSurfacePixels({
    rgba,
    width,
    height,
    cameraSlot: 'front',
  });
  assert.ok(
    result.hazards.some((h) => h.className === 'pothole'),
    'Expected pothole hazard to be detected from dark high-contrast asphalt cluster'
  );
});

test('evaluatePerceptionSafety triggers collision, wrong-side, road-rage, and weather gap alerts', () => {
  const objects: DetectedPerceptionObject[] = [
    {
      id: 'o1',
      className: 'car',
      label: 'Sedan',
      confidence: 0.9,
      bboxNorm: [0.4, 0.4, 0.2, 0.2],
      laneIndex: 0,
      distanceMeters: 9,
      relativeSpeedKmh: -15,
      ttcSeconds: 1.8,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'critical',
      cameraSlot: 'front',
      source: 'live_ai',
    },
    {
      id: 'o2',
      className: 'motorcycle',
      label: 'Motorcycle',
      confidence: 0.88,
      bboxNorm: [0.7, 0.45, 0.1, 0.15],
      laneIndex: 1,
      distanceMeters: 16,
      relativeSpeedKmh: -40,
      ttcSeconds: 1.4,
      wrongSide: true,
      aggressiveWeave: true,
      riskLevel: 'critical',
      cameraSlot: 'front',
      source: 'live_ai',
    },
  ];

  const safety = evaluatePerceptionSafety({
    objects,
    egoSpeedKmh: 50,
    weather: 'monsoon',
    laneDetected: true,
    leftLaneOffsetMeters: 1.65,
    rightLaneOffsetMeters: 1.65,
  });

  assert.equal(safety.safeDistanceOk, false);
  assert.ok(safety.recommendedSafeDistanceMeters > 30);
  assert.ok(safety.alerts.some((a) => a.title.includes('Wrong-Side')));
  assert.ok(safety.alerts.some((a) => a.title.includes('Road Rage')));
  assert.ok(safety.alerts.some((a) => a.title.includes('Safe Distance')));
});

test('evaluateLaneChangeAssist checks 360 blind spots before advising lane shift', () => {
  const motoLeft: DetectedPerceptionObject = {
    id: 'm1',
    className: 'motorcycle',
    label: 'Motorcycle',
    confidence: 0.9,
    bboxNorm: [0.2, 0.4, 0.1, 0.2],
    laneIndex: -1,
    distanceMeters: 9.5,
    relativeSpeedKmh: 2,
    ttcSeconds: null,
    wrongSide: false,
    aggressiveWeave: false,
    riskLevel: 'caution',
    cameraSlot: 'front',
    source: 'live_ai',
  };

  const blocked = evaluateLaneChangeAssist({
    requestedDirection: 'left',
    objects: [motoLeft],
    weather: 'clear',
    egoSpeedKmh: 55,
  });
  assert.equal(blocked.leftLaneClear, false);
  assert.equal(blocked.status, 'blocked_left');
  assert.equal(blocked.effectiveShiftLane, 0);

  const clearRight = evaluateLaneChangeAssist({
    requestedDirection: 'right',
    objects: [motoLeft],
    weather: 'clear',
    egoSpeedKmh: 55,
  });
  assert.equal(clearRight.rightLaneClear, true);
  assert.equal(clearRight.status, 'advising_right');
  assert.equal(clearRight.effectiveShiftLane, 1);
});

test('buildPrototypeTestScenario strictly tags outputs as prototype_test and animates crossing pedestrians when signal is off', () => {
  const protoA = buildPrototypeTestScenario(1.5, 'off');
  const protoB = buildPrototypeTestScenario(3.5, 'off');
  assert.ok(protoA.length >= 6);
  assert.ok(protoA.every((o) => o.source === 'prototype_test'));

  const pedA = protoA.find((o) => o.id === 'proto-ped-cross-1');
  const pedB = protoB.find((o) => o.id === 'proto-ped-cross-1');
  assert.ok(pedA && pedB, 'Expected crossing pedestrian in scenario');
  assert.equal(pedA.crossingRoad, true);
  assert.notEqual(pedA.lateralMeters, pedB.lateralMeters, 'Crossing pedestrian must move laterally across road');

  const safety = evaluatePerceptionSafety({
    objects: protoA,
    egoSpeedKmh: 38,
    weather: 'clear',
    laneDetected: true,
    leftLaneOffsetMeters: 1.65,
    rightLaneOffsetMeters: 1.65,
  });
  assert.equal(safety.signalState, 'off');
  assert.equal(safety.pedestrianCrossingActive, true);
  assert.ok(
    safety.alerts.some(
      (a) => a.severity === 'critical' && a.title.includes('Signal Off') && a.title.includes('Pedestrian Crossing')
    ),
    'Expected top-priority critical alert for Signal Off + Pedestrian Crossing'
  );
});

test('evaluatePersonAuthenticity and summarizeRealityVerification distinguish real moving people, static photos, and simulated test actors', async () => {
  const { evaluatePersonAuthenticity, summarizeRealityVerification } = await import('./perceptionEngine');

  // 1. Simulated test actor is NEVER reported as real
  const simVerdict = evaluatePersonAuthenticity({
    source: 'prototype_test',
    confidence: 0.96,
    bboxNorm: [0.4, 0.4, 0.08, 0.24],
    trackedFrames: 10,
    motionScore: 0.4,
    textureVariance: 0.5,
    minConfidence: 0.45,
    strictLiveness: true,
  });
  assert.equal(simVerdict.status, 'simulated_not_real');
  assert.equal(simVerdict.isReal, false);

  // 2. Real live camera moving person tracked across multiple frames -> verified_real
  const realVerdict = evaluatePersonAuthenticity({
    source: 'live_ai',
    confidence: 0.88,
    bboxNorm: [0.42, 0.35, 0.12, 0.32],
    trackedFrames: 5,
    motionScore: 0.09,
    textureVariance: 0.32,
    minConfidence: 0.5,
    strictLiveness: true,
  });
  assert.equal(realVerdict.status, 'verified_real');
  assert.equal(realVerdict.isReal, true);

  // 3. Live camera motionless figure -> uncertain_static (photo/poster/mannequin check)
  const staticVerdict = evaluatePersonAuthenticity({
    source: 'live_ai',
    confidence: 0.84,
    bboxNorm: [0.42, 0.35, 0.12, 0.32],
    trackedFrames: 5,
    motionScore: 0.002,
    textureVariance: 0.28,
    minConfidence: 0.5,
    strictLiveness: true,
  });
  assert.equal(staticVerdict.status, 'uncertain_static');
  assert.equal(staticVerdict.isReal, false);

  // 4. Below user-adjustable confidence threshold -> false_positive
  const lowConf = evaluatePersonAuthenticity({
    source: 'live_ai',
    confidence: 0.48,
    bboxNorm: [0.42, 0.35, 0.12, 0.32],
    trackedFrames: 5,
    motionScore: 0.12,
    textureVariance: 0.3,
    minConfidence: 0.65,
    strictLiveness: true,
  });
  assert.equal(lowConf.status, 'false_positive');
  assert.equal(lowConf.isReal, false);

  // 5. Summary cleanly flags simulated prototype feed as NOT REAL
  const protoObjs = buildPrototypeTestScenario(2.0, 'off');
  const summary = summarizeRealityVerification({
    visionSource: 'prototype_test',
    objects: protoObjs,
    minConfidence: 0.45,
    strictLiveness: true,
  });
  assert.equal(summary.feedIsReal, false);
  assert.equal(summary.realPeopleCount, 0);
  assert.equal(summary.simulatedPeopleCount, 2);
});

