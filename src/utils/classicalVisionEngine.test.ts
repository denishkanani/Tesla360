import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BrowserClassicalTracker,
  classifyBlobGeometry,
  detectTrafficLightFromRgba,
} from './classicalVisionEngine';

test('Phase 3: classifyBlobGeometry classifies passenger cars, buses, pedestrians, and Unknown Object fallback', () => {
  const car = classifyBlobGeometry({
    widthNorm: 0.18,
    heightNorm: 0.12,
    bottomYNorm: 0.72,
    motionScore: 0.08,
    edgeDensity: 0.25,
  });
  assert.equal(car.className, 'car');

  const bus = classifyBlobGeometry({
    widthNorm: 0.25,
    heightNorm: 0.26,
    bottomYNorm: 0.76,
    motionScore: 0.06,
    edgeDensity: 0.22,
  });
  assert.equal(bus.className, 'bus');

  const ped = classifyBlobGeometry({
    widthNorm: 0.06,
    heightNorm: 0.18,
    bottomYNorm: 0.78,
    motionScore: 0.04,
    edgeDensity: 0.2,
  });
  assert.equal(ped.className, 'pedestrian');

  const unknown = classifyBlobGeometry({
    widthNorm: 0.45,
    heightNorm: 0.04, // flat horizontal banner shape
    bottomYNorm: 0.6,
    motionScore: 0.05,
    edgeDensity: 0.2,
  });
  assert.equal(unknown.className, 'unknown_object');
  assert.equal(unknown.label, 'Unknown Object');
});

test('Phase 3: detectTrafficLightFromRgba detects luminous red traffic signal in upper FOV', () => {
  const width = 160;
  const height = 120;
  const rgba = new Uint8ClampedArray(width * height * 4);

  // Paint dark background
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 3] = 255;
  }

  // Paint bright saturated red beacon cluster at upper center (x: 74..84, y: 18..26)
  for (let y = 18; y <= 26; y++) {
    for (let x = 74; x <= 84; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 245;
      rgba[idx + 1] = 25;
      rgba[idx + 2] = 25;
      rgba[idx + 3] = 255;
    }
  }

  const sig = detectTrafficLightFromRgba({
    rgba,
    width,
    height,
    cameraSlot: 'front_main',
  });
  assert.ok(sig);
  assert.equal(sig.className, 'traffic_light');
  assert.equal(sig.signalState, 'red');
});

test('Phase 3: BrowserClassicalTracker maintains persistent IDs and computes closing TTC', () => {
  const tracker = new BrowserClassicalTracker();
  const frame1 = tracker.update(
    [
      {
        id: 'raw-1',
        className: 'car',
        label: 'Car',
        confidence: 0.8,
        bboxNorm: [0.42, 0.48, 0.16, 0.14],
        laneIndex: 0,
        distanceMeters: 24,
        distanceUncertaintyMeters: 1.2,
        relativeSpeedKmh: 0,
        ttcSeconds: null,
        wrongSide: false,
        aggressiveWeave: false,
        riskLevel: 'nominal',
        cameraSlot: 'front_main',
        source: 'live_cv',
      },
    ],
    1000
  );
  assert.equal(frame1[0].trackId, 'cv-trk-1');

  const frame2 = tracker.update(
    [
      {
        id: 'raw-1',
        className: 'car',
        label: 'Car',
        confidence: 0.82,
        bboxNorm: [0.42, 0.49, 0.17, 0.15],
        laneIndex: 0,
        distanceMeters: 18,
        distanceUncertaintyMeters: 1.0,
        relativeSpeedKmh: 0,
        ttcSeconds: null,
        wrongSide: false,
        aggressiveWeave: false,
        riskLevel: 'nominal',
        cameraSlot: 'front_main',
        source: 'live_cv',
      },
    ],
    1500
  );

  assert.equal(frame2[0].trackId, 'cv-trk-1');
  assert.equal(frame2[0].trackedFrames, 2);
  assert.ok(frame2[0].relativeSpeedKmh < 0); // closing
  assert.ok(frame2[0].ttcSeconds !== null && frame2[0].ttcSeconds > 0);
});
