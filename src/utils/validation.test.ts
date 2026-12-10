import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidLatLng,
  sanitizeIncidentSnapshot,
  sanitizePlaceQuery,
  sanitizeStoredPreferences,
  validateConfidenceFloor,
} from './validation';
import {
  classifyLiveSceneContext,
  formatRealObjectLabel,
  mapCocoClass,
} from './perceptionEngine';

test('sanitizePlaceQuery strips control characters and HTML brackets while preserving place names', () => {
  assert.equal(
    sanitizePlaceQuery('  <script>MG Road, Bengaluru\x00  '),
    'scriptMG Road, Bengaluru'
  );
  assert.equal(sanitizePlaceQuery('Indiranagar 100 Feet Road'), 'Indiranagar 100 Feet Road');
});

test('isValidLatLng validates coordinate bounds and rejects NaN or out-of-range values', () => {
  assert.equal(isValidLatLng({ lat: 12.9756, lng: 77.6066 }), true);
  assert.equal(isValidLatLng({ lat: 95, lng: 77.6 }), false);
  assert.equal(isValidLatLng({ lat: Number.NaN, lng: 77.6 }), false);
  assert.equal(isValidLatLng(null), false);
});

test('validateConfidenceFloor clamps extreme or invalid values safely', () => {
  assert.equal(validateConfidenceFloor(0.1), 0.25);
  assert.equal(validateConfidenceFloor(1.8), 0.95);
  assert.equal(validateConfidenceFloor(Number.NaN), 0.45);
  assert.equal(validateConfidenceFloor(0.65), 0.65);
});

test('sanitizeStoredPreferences safely falls back on corrupted JSON structures', () => {
  const safe = sanitizeStoredPreferences({
    driveProfile: 'invalid_mode',
    favoritePlaces: [
      { placeId: 'p1', name: 'MG Road', address: 'Bengaluru', location: { lat: 12.97, lng: 77.6 } },
      { placeId: 'bad', name: 'Broken', location: { lat: 999, lng: 0 } },
    ],
    placeVisitCounts: { p1: 4.8, corrupt: -5 },
  });
  assert.equal(safe.driveProfile, 'standard');
  assert.equal(safe.favoritePlaces.length, 1);
  assert.equal(safe.placeVisitCounts.p1, 4);
  assert.equal(safe.placeVisitCounts.corrupt, undefined);
});

test('sanitizeIncidentSnapshot accepts valid JPEG data URLs and drops invalid image payloads', () => {
  const valid = sanitizeIncidentSnapshot({
    id: 'snap-1',
    capturedAt: '10:30:00',
    roadName: 'MG Road',
    speedKmh: 42,
    visionSource: 'browser_tfjs',
    summary: 'Pedestrian detected',
    objectsCount: 3,
    imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  });
  assert.ok(valid);
  assert.equal(valid.imageDataUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');

  const blocked = sanitizeIncidentSnapshot({
    id: 'snap-2',
    capturedAt: '10:31:00',
    roadName: 'MG Road',
    speedKmh: 500,
    visionSource: 'standby',
    summary: 'Test',
    objectsCount: 1,
    imageDataUrl: 'javascript:alert(1)',
  });
  assert.ok(blocked);
  assert.equal(blocked.imageDataUrl, null);
  assert.equal(blocked.speedKmh, 260);
});

test('mapCocoClass and formatRealObjectLabel recognize real-world objects beyond vehicles', () => {
  assert.equal(mapCocoClass('chair'), 'real_object');
  assert.equal(mapCocoClass('laptop'), 'real_object');
  assert.equal(mapCocoClass('stop sign'), 'stop_sign');
  assert.equal(mapCocoClass('person'), 'pedestrian');
  assert.equal(formatRealObjectLabel('dining table'), 'Dining Table');
});

test('classifyLiveSceneContext never reports fake buildings when nearbyBuildingsCount is zero', () => {
  const standbyCtx = classifyLiveSceneContext({
    visionSource: 'standby',
    objects: [],
    nearbyBuildingsCount: 0,
    speedKmh: 0,
  });
  assert.equal(standbyCtx.environmentType, 'standby');
  assert.equal(standbyCtx.realBuildingsCount, 0);

  const liveObjCtx = classifyLiveSceneContext({
    visionSource: 'browser_tfjs',
    objects: [
      {
        id: 'tf-0-real_object',
        className: 'real_object',
        label: 'Chair',
        rawCocoClass: 'chair',
        confidence: 0.88,
        bboxNorm: [0.3, 0.4, 0.2, 0.3],
        laneIndex: 0,
        distanceMeters: 2.8,
        relativeSpeedKmh: 0,
        ttcSeconds: null,
        wrongSide: false,
        aggressiveWeave: false,
        riskLevel: 'nominal',
        cameraSlot: 'front',
        source: 'live_ai',
      },
    ],
    nearbyBuildingsCount: 0,
    speedKmh: 0,
  });
  assert.equal(liveObjCtx.environmentType, 'live_objects');
  assert.equal(liveObjCtx.realObjectsCount, 1);
  assert.equal(liveObjCtx.realBuildingsCount, 0);
});
