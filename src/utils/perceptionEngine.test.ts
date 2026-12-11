import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRoadSurfacePixels,
  estimateDistanceMeters,
  estimateLaneIndex,
  evaluateLaneChangeAssist,
  evaluatePerceptionSafety,
} from './perceptionEngine';
import { DetectedPerceptionObject } from '../types/trip';

test('distance and lane estimation map Indian road actors accurately', () => {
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
      source: 'live_cv',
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
      source: 'live_cv',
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
    source: 'live_cv',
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

test('evaluatePerceptionSafety triggers priority alerts for crossing pedestrian when traffic signal is off', () => {
  const signalAndPed: DetectedPerceptionObject[] = [
    {
      id: 'sig-off-1',
      className: 'traffic_light',
      label: 'Signal Off',
      signalState: 'off',
      confidence: 0.86,
      bboxNorm: [0.46, 0.14, 0.06, 0.14],
      laneIndex: 0,
      distanceMeters: 28,
      relativeSpeedKmh: 0,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'caution',
      cameraSlot: 'front',
      source: 'live_cv',
    },
    {
      id: 'ped-cross-1',
      className: 'pedestrian',
      label: 'Pedestrian Crossing',
      confidence: 0.9,
      bboxNorm: [0.44, 0.42, 0.08, 0.24],
      laneIndex: 0,
      lateralMeters: 0.6,
      crossingRoad: true,
      distanceMeters: 16,
      relativeSpeedKmh: -25,
      ttcSeconds: 2.3,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'critical',
      cameraSlot: 'front',
      source: 'live_cv',
    },
  ];

  const safety = evaluatePerceptionSafety({
    objects: signalAndPed,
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

test('evaluatePersonAuthenticity and summarizeRealityVerification distinguish real moving people, static figures, and low-confidence artifacts', async () => {
  const { evaluatePersonAuthenticity, summarizeRealityVerification } = await import('./perceptionEngine');

  // 1. Real live camera moving person tracked across multiple frames -> verified_real
  const realVerdict = evaluatePersonAuthenticity({
    source: 'live_cv',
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

  // 2. Live camera motionless figure -> uncertain_static (photo/poster/mannequin check)
  const staticVerdict = evaluatePersonAuthenticity({
    source: 'live_cv',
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

  // 3. Below user-adjustable confidence threshold -> false_positive
  const lowConf = evaluatePersonAuthenticity({
    source: 'live_cv',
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

  // 4. Standby summary cleanly reports no live camera feed
  const standbySummary = summarizeRealityVerification({
    visionSource: 'standby',
    objects: [],
    minConfidence: 0.45,
    strictLiveness: true,
  });
  assert.equal(standbySummary.feedStatus, 'standby_no_feed');
  assert.equal(standbySummary.feedIsReal, false);
  assert.equal(standbySummary.realPeopleCount, 0);

  // 5. Browser CV summary verifies real live feed and moving pedestrian
  const liveObjs: DetectedPerceptionObject[] = [
    {
      id: 'live-ped-1',
      className: 'pedestrian',
      label: 'Pedestrian',
      confidence: 0.89,
      bboxNorm: [0.4, 0.35, 0.12, 0.32],
      laneIndex: 0,
      distanceMeters: 14,
      relativeSpeedKmh: -10,
      ttcSeconds: 4.5,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'caution',
      cameraSlot: 'front',
      source: 'live_cv',
      trackedFrames: 6,
      motionScore: 0.11,
      textureVariance: 0.34,
    },
  ];
  const liveSummary = summarizeRealityVerification({
    visionSource: 'browser_cv',
    objects: liveObjs,
    minConfidence: 0.45,
    strictLiveness: true,
  });
  assert.equal(liveSummary.feedStatus, 'real_live_camera');
  assert.equal(liveSummary.feedIsReal, true);
  assert.equal(liveSummary.realPeopleCount, 1);
});

test('estimateCalibratedDistanceBrowser and computeTtcWithUncertaintyBrowser propagate calibration uncertainty', async () => {
  const {
    CAMERA_INTRINSICS_PRESETS,
    computeTtcWithUncertaintyBrowser,
    estimateCalibratedDistanceBrowser,
  } = await import('./perceptionEngine');

  const uncal = estimateCalibratedDistanceBrowser({
    bboxHeightNorm: 0.14,
    bottomYNorm: 0.68,
    objectClass: 'car',
    intrinsics: CAMERA_INTRINSICS_PRESETS.uncalibrated_default,
  });
  const cal = estimateCalibratedDistanceBrowser({
    bboxHeightNorm: 0.14,
    bottomYNorm: 0.68,
    objectClass: 'car',
    intrinsics: CAMERA_INTRINSICS_PRESETS.standard_dashcam,
  });

  assert.equal(uncal.calibrationStatus, 'uncalibrated_approx');
  assert.equal(cal.calibrationStatus, 'calibrated');
  assert.ok(uncal.uncertaintyMeters > cal.uncertaintyMeters);

  const ttc = computeTtcWithUncertaintyBrowser({
    distanceMeters: 18,
    distanceUncertaintyMeters: 1.5,
    closingSpeedKmh: 36,
  });
  assert.equal(ttc.ttcSeconds, 1.8);
  assert.ok((ttc.ttcUncertaintySeconds ?? 0) > 0.1);

  const receding = computeTtcWithUncertaintyBrowser({
    distanceMeters: 18,
    distanceUncertaintyMeters: 1.5,
    closingSpeedKmh: -10,
  });
  assert.equal(receding.ttcSeconds, null);
  assert.equal(receding.ttcUncertaintySeconds, null);
});

test('estimateCameraVisibility distinguishes dense fog/rain veil, low light, and clear high-contrast scenes', async () => {
  const { estimateCameraVisibility } = await import('./perceptionEngine');
  const w = 64;
  const h = 48;

  // Dense fog: uniform bright grayish veil with almost zero contrast
  const fogRgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    fogRgba[i * 4] = 192;
    fogRgba[i * 4 + 1] = 194;
    fogRgba[i * 4 + 2] = 196;
    fogRgba[i * 4 + 3] = 255;
  }
  const fogRes = estimateCameraVisibility({ rgba: fogRgba, width: w, height: h });
  assert.equal(fogRes.condition, 'heavy_rain_fog');
  assert.ok(fogRes.visibilityScorePct < 45);

  // Night / low light
  const nightRgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    nightRgba[i * 4] = 18;
    nightRgba[i * 4 + 1] = 22;
    nightRgba[i * 4 + 2] = 30;
    nightRgba[i * 4 + 3] = 255;
  }
  const nightRes = estimateCameraVisibility({ rgba: nightRgba, width: w, height: h });
  assert.equal(nightRes.condition, 'low_light');

  // Clear crisp scene with strong natural colour contrast
  const clearRgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const hi = (x + y) % 4 < 2;
      clearRgba[idx] = hi ? 210 : 45;
      clearRgba[idx + 1] = hi ? 165 : 70;
      clearRgba[idx + 2] = hi ? 60 : 140;
      clearRgba[idx + 3] = 255;
    }
  }
  const clearRes = estimateCameraVisibility({ rgba: clearRgba, width: w, height: h });
  assert.equal(clearRes.condition, 'clear');
  assert.ok(clearRes.visibilityScorePct >= 75);
});

test('evaluateBlindSpotZones respects configurable alert range for adjacent lane actors', async () => {
  const { evaluateBlindSpotZones } = await import('./perceptionEngine');
  const objects: DetectedPerceptionObject[] = [
    {
      id: 'left-moto-1',
      className: 'motorcycle',
      label: 'Motorcycle',
      confidence: 0.9,
      bboxNorm: [0.16, 0.44, 0.09, 0.18],
      laneIndex: -1,
      distanceMeters: 12.5,
      relativeSpeedKmh: 2,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'caution',
      cameraSlot: 'front',
      source: 'live_cv',
    },
  ];

  const tightZone = evaluateBlindSpotZones({ objects, alertRangeMeters: 8 });
  const wideZone = evaluateBlindSpotZones({ objects, alertRangeMeters: 16 });
  assert.equal(tightZone.alertRangeMeters, 8);
  assert.equal(wideZone.alertRangeMeters, 16);
  // Motorcycle in left lane at 12.5m is outside 8m zone but inside 16m zone
  assert.equal(tightZone.leftBlocked, false);
  assert.equal(wideZone.leftBlocked, true);
  assert.equal(wideZone.leftNearestLabel, 'Motorcycle');
});

test('evaluatePerceptionSafety suppresses safety-critical lane drift alerts when uncalibrated or low confidence and tags alerts with metadata', () => {
  const uncalibrated = evaluatePerceptionSafety({
    objects: [],
    egoSpeedKmh: 50,
    weather: 'clear',
    laneDetected: true,
    leftLaneOffsetMeters: 0.4,
    rightLaneOffsetMeters: 1.8,
    cameraCalibrated: false,
    laneConfidence: 0.85,
  });
  assert.equal(uncalibrated.alerts.some((a) => a.id.startsWith('alert-lane-drift')), false);

  const lowConfidence = evaluatePerceptionSafety({
    objects: [],
    egoSpeedKmh: 50,
    weather: 'clear',
    laneDetected: true,
    leftLaneOffsetMeters: 0.4,
    rightLaneOffsetMeters: 1.8,
    cameraCalibrated: true,
    laneConfidence: 0.35,
  });
  assert.equal(lowConfidence.alerts.some((a) => a.id.startsWith('alert-lane-drift')), false);

  const calibrated = evaluatePerceptionSafety({
    objects: [],
    egoSpeedKmh: 50,
    weather: 'clear',
    laneDetected: true,
    leftLaneOffsetMeters: 0.4,
    rightLaneOffsetMeters: 1.8,
    cameraCalibrated: true,
    laneConfidence: 0.82,
  });
  const laneAlert = calibrated.alerts.find((a) => a.id.startsWith('alert-lane-drift'));
  assert.ok(laneAlert);
  assert.ok(laneAlert.source);
  assert.ok(laneAlert.timestamp);
  assert.equal(laneAlert.valid, true);
});
