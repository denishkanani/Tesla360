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

test('Phase 3: detectRoadSignsFromRgba detects red regulatory stop/ring sign in upper-right corridor without guessing blank frames', async () => {
  const { detectRoadSignsFromRgba } = await import('./classicalVisionEngine');
  const width = 180;
  const height = 140;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 80;
    rgba[i * 4 + 1] = 85;
    rgba[i * 4 + 2] = 90;
    rgba[i * 4 + 3] = 255;
  }

  // Paint compact red octagon/ring with white inner glyph at upper-right (x: 118..140, y: 26..48)
  for (let y = 26; y <= 48; y++) {
    for (let x = 118; x <= 140; x++) {
      const idx = (y * width + x) * 4;
      const inInnerWhite = x >= 125 && x <= 133 && y >= 33 && y <= 41;
      rgba[idx] = inInnerWhite ? 245 : 225;
      rgba[idx + 1] = inInnerWhite ? 245 : 20;
      rgba[idx + 2] = inInnerWhite ? 245 : 20;
      rgba[idx + 3] = 255;
    }
  }

  const sign = detectRoadSignsFromRgba({
    rgba,
    width,
    height,
    cameraSlot: 'front_main',
  });
  assert.ok(sign);
  assert.equal(sign.className, 'stop_sign');

  const blank = new Uint8ClampedArray(width * height * 4).fill(110);
  assert.equal(
    detectRoadSignsFromRgba({ rgba: blank, width, height, cameraSlot: 'front_main' }),
    null
  );
});

test('Phase 3: Tracker enforces tentative->confirmed promotion, 2-frame occlusion coasting, bbox clamping, and sky rejection', async () => {
  const { clampBboxNorm } = await import('./classicalVisionEngine');

  // Sky band false positives (bottomYNorm < 0.28) are rejected to unknown_object
  const skyBlob = classifyBlobGeometry({
    widthNorm: 0.16,
    heightNorm: 0.12,
    bottomYNorm: 0.2,
    motionScore: 0.08,
    edgeDensity: 0.28,
  });
  assert.equal(skyBlob.className, 'unknown_object');

  assert.deepEqual(clampBboxNorm([-0.2, 0.999, 1.5, 0.5]), [0, 0.99, 1, 0.01]);

  const tracker = new BrowserClassicalTracker();
  const baseObj = {
    id: 'raw-x',
    className: 'car' as const,
    label: 'Car',
    confidence: 0.82,
    bboxNorm: [0.4, 0.5, 0.15, 0.12] as [number, number, number, number],
    laneIndex: 0 as const,
    distanceMeters: 20,
    distanceUncertaintyMeters: 1.0,
    relativeSpeedKmh: 0,
    ttcSeconds: null,
    wrongSide: false,
    aggressiveWeave: false,
    riskLevel: 'nominal' as const,
    cameraSlot: 'front_main' as const,
    source: 'live_cv' as const,
  };

  const t1 = tracker.update([baseObj], 1000);
  assert.equal(t1[0].confirmationState, 'tentative');
  assert.equal(t1[0].occluded, false);

  const t2 = tracker.update([{ ...baseObj, distanceMeters: 18 }], 1250);
  assert.equal(t2[0].confirmationState, 'confirmed');

  // Occluded missed detection coasts cleanly for up to 2 frames with occluded: true
  const coast1 = tracker.update([], 1500);
  assert.equal(coast1.length, 1);
  assert.equal(coast1[0].occluded, true);
  assert.equal(coast1[0].confirmationState, 'confirmed');
});
