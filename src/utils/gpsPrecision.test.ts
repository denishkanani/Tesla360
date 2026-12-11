import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA_STATUS_LABELS,
  GPS_STALE_THRESHOLD_MS,
  GPS_STATUS_LABELS,
  evaluateGpsAccuracy,
  formatHeadingWithCardinal,
  formatSensorClock,
  isSecureOriginForDeviceSensors,
  mapCameraErrorToState,
  mapGeolocationErrorToState,
  validateGpsCoordinates,
} from './gpsPrecision';

test('evaluateGpsAccuracy classifies high, moderate, poor (>50m), and unknown accuracy', () => {
  const high = evaluateGpsAccuracy(8.4);
  assert.equal(high.tier, 'high');
  assert.equal(high.status, 'active');
  assert.ok(high.signalStrengthPct >= 80);

  const moderate = evaluateGpsAccuracy(32);
  assert.equal(moderate.tier, 'moderate');
  assert.equal(moderate.status, 'active');

  const poor = evaluateGpsAccuracy(125);
  assert.equal(poor.tier, 'poor');
  assert.equal(poor.status, 'poor_accuracy');
  assert.ok(poor.signalStrengthPct <= 35);

  const missing = evaluateGpsAccuracy(null);
  assert.equal(missing.tier, 'none');
  assert.equal(missing.status, 'poor_accuracy');
});

test('formatHeadingWithCardinal handles degrees wraparound and null headings', () => {
  assert.equal(formatHeadingWithCardinal(null), '--');
  assert.equal(formatHeadingWithCardinal(0), '0° N');
  assert.equal(formatHeadingWithCardinal(90), '90° E');
  assert.equal(formatHeadingWithCardinal(225), '225° SW');
  assert.equal(formatHeadingWithCardinal(358), '358° N');
});

test('mapGeolocationErrorToState maps denied, unavailable, and timeout errors cleanly', () => {
  const denied = mapGeolocationErrorToState(1);
  assert.equal(denied.status, 'denied');
  assert.match(denied.message, /permission/i);

  const unavail = mapGeolocationErrorToState(2);
  assert.equal(unavail.status, 'unavailable');

  const timeout = mapGeolocationErrorToState(3);
  assert.equal(timeout.status, 'unavailable');
});

test('mapCameraErrorToState classifies NotAllowedError, NotFoundError, and NotReadableError', () => {
  assert.equal(mapCameraErrorToState({ name: 'NotAllowedError' }).status, 'denied');
  assert.equal(mapCameraErrorToState({ name: 'NotFoundError' }).status, 'unavailable');
  assert.equal(mapCameraErrorToState({ name: 'NotReadableError' }).status, 'error');
});

test('isSecureOriginForDeviceSensors enforces HTTPS except localhost', () => {
  assert.equal(isSecureOriginForDeviceSensors({ protocol: 'https:', hostname: 'tesla360.app' }), true);
  assert.equal(isSecureOriginForDeviceSensors({ protocol: 'http:', hostname: 'localhost' }), true);
  assert.equal(isSecureOriginForDeviceSensors({ protocol: 'http:', hostname: '192.168.1.50' }), false);
  assert.equal(formatSensorClock(null), '--:--:--');
});

test('validateGpsCoordinates rejects NaN, out-of-range, (0,0) null-island, and implausible jumps', () => {
  assert.equal(validateGpsCoordinates({ lat: NaN, lng: 72.7 }).valid, false);
  assert.equal(validateGpsCoordinates({ lat: 95, lng: 72.7 }).valid, false);
  assert.equal(validateGpsCoordinates({ lat: 0, lng: 0 }).valid, false);

  const valid = validateGpsCoordinates({
    lat: 21.1924,
    lng: 72.7755,
    prevReading: { lat: 21.1920, lng: 72.7750, timestamp: 1000 },
    timestampMs: 3000,
  });
  assert.equal(valid.valid, true);

  // Teleport jump from Surat to London in 1 second must fail plausibility
  const teleport = validateGpsCoordinates({
    lat: 51.5074,
    lng: -0.1278,
    prevReading: { lat: 21.1924, lng: 72.7755, timestamp: 1000 },
    timestampMs: 2000,
  });
  assert.equal(teleport.valid, false);
  assert.match(teleport.reason ?? '', /implausible GPS position jump/i);

  assert.equal(GPS_STALE_THRESHOLD_MS, 15_000);
  assert.equal(GPS_STATUS_LABELS.stale, 'Stale Signal');
  assert.equal(GPS_STATUS_LABELS.invalid_data, 'Invalid GPS Data');
  assert.equal(CAMERA_STATUS_LABELS.disconnected, 'Disconnected');
});
