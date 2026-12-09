import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAdvisorySpeed,
  checkWaypointArrival,
  computeAccelerationTelemetry,
  computeBearingDegrees,
  createDefaultPreferences,
  deriveGearState,
  deriveGpsSpeedKmh,
  evaluateDrivingTransition,
  formatDistanceKm,
  formatDurationSeconds,
  haversineMeters,
  recordPlaceVisit,
  toggleFavoritePlace,
} from './tripEngine';
import { RealPlace, TripWaypoint } from '../types/trip';

test('Haversine distance and bearing calculate accurately between real coordinates', () => {
  const origin = { lat: 12.9716, lng: 77.5946 };
  const north = { lat: 12.9806, lng: 77.5946 }; // ~1 km north

  const dist = haversineMeters(origin, north);
  assert.ok(dist > 980 && dist < 1020, `Expected ~1000m, got ${dist}`);

  const bearing = computeBearingDegrees(origin, north);
  assert.ok(bearing < 2 || bearing > 358, `Expected ~0 deg North, got ${bearing}`);
});

test('deriveGpsSpeedKmh converts reported m/s and computes Haversine fallback', () => {
  const fromReported = deriveGpsSpeedKmh({
    prevReading: null,
    lat: 19.076,
    lng: 72.8777,
    timestamp: 10_000,
    reportedSpeedMps: 10, // 36 km/h
  });
  assert.equal(fromReported, 36);

  const fallback = deriveGpsSpeedKmh({
    prevReading: {
      lat: 19.076,
      lng: 72.8777,
      speedKmh: 0,
      headingDeg: null,
      accuracyMeters: 10,
      timestamp: 10_000,
      source: 'gps',
    },
    lat: 19.0769, // ~100m north in 10s -> 10 m/s -> 36 km/h
    lng: 72.8777,
    timestamp: 20_000,
    reportedSpeedMps: null,
  });
  assert.ok(fallback >= 34 && fallback <= 38, `Expected ~36 km/h, got ${fallback}`);
});

test('Driving auto-activates on motion and respects Stop & Wait hold lock', () => {
  const activated = evaluateDrivingTransition({
    currentState: 'standby',
    speedKmh: 18,
    holdLocked: false,
    autoActivateOnMotion: true,
    autoResumeFromWait: true,
    hasActiveRoute: true,
  });
  assert.equal(activated.nextState, 'driving_active');
  assert.equal(deriveGearState(activated.nextState), 'D');

  // When manually holding in Stop & Wait, low GPS drift (< 14 km/h) does not cancel wait
  const lockedWait = evaluateDrivingTransition({
    currentState: 'stop_and_wait',
    speedKmh: 7,
    holdLocked: true,
    autoActivateOnMotion: true,
    autoResumeFromWait: true,
    hasActiveRoute: true,
  });
  assert.equal(lockedWait.nextState, 'stop_and_wait');
  assert.equal(deriveGearState(lockedWait.nextState), 'P');

  // When sustained driving resumes (>= 14 km/h), wait releases automatically if autoResumeFromWait=true
  const autoResumed = evaluateDrivingTransition({
    currentState: 'stop_and_wait',
    speedKmh: 22,
    holdLocked: true,
    autoActivateOnMotion: true,
    autoResumeFromWait: true,
    hasActiveRoute: true,
  });
  assert.equal(autoResumed.nextState, 'driving_active');

  // When movement stops (< 2 km/h for >= 8s), driving_active switches to standby automatically
  const stoppedStandby = evaluateDrivingTransition({
    currentState: 'driving_active',
    speedKmh: 0,
    holdLocked: false,
    autoActivateOnMotion: true,
    autoResumeFromWait: true,
    hasActiveRoute: true,
    stationaryDurationSec: 9,
  });
  assert.equal(stoppedStandby.nextState, 'standby');
});

test('Waypoint arrival detects Stop & Wait stopovers before final Destination', () => {
  const waypoints: TripWaypoint[] = [
    {
      uid: 'stop-1',
      placeId: 'p1',
      name: 'Midpoint Stop',
      address: 'NH48',
      location: { lat: 18.5204, lng: 73.8567 },
      kind: 'stop_and_wait',
      completed: false,
      waitDurationSec: 0,
    },
    {
      uid: 'dest-1',
      placeId: 'p2',
      name: 'Final Destination',
      address: 'Pune',
      location: { lat: 18.55, lng: 73.9 },
      kind: 'destination',
      completed: false,
      waitDurationSec: 0,
    },
  ];

  const atStop = checkWaypointArrival({
    position: { lat: 18.5205, lng: 73.8567 },
    waypoints,
  });
  assert.equal(atStop.event, 'reached_stop');
  assert.equal(atStop.reachedWaypoint?.uid, 'stop-1');

  const updatedWaypoints = waypoints.map((w) =>
    w.uid === 'stop-1' ? { ...w, completed: true } : w
  );
  const atDest = checkWaypointArrival({
    position: { lat: 18.5501, lng: 73.9 },
    waypoints: updatedWaypoints,
  });
  assert.equal(atDest.event, 'arrived_destination');
});

test('Weather speed reactivity and preference storage work cleanly', () => {
  const monsoon = calculateAdvisorySpeed({
    currentSpeedKmh: 52,
    weather: 'monsoon',
    driveProfile: 'chill',
    baseCapKmh: 60,
  });
  assert.ok(monsoon.advisoryMaxKmh < 45);
  assert.equal(monsoon.status, 'over_advisory');

  assert.equal(formatDurationSeconds(75), '01:15');
  assert.equal(formatDurationSeconds(3665), '1:01:05');
  assert.equal(formatDistanceKm(450), '450 m');
  assert.equal(formatDistanceKm(14250), '14.3 km');

  const place: RealPlace = {
    placeId: 'ChIJtest',
    name: 'Selected Hub',
    address: 'India',
    location: { lat: 28.6139, lng: 77.209 },
  };
  let prefs = createDefaultPreferences();
  prefs = recordPlaceVisit(prefs, place);
  assert.equal(prefs.recentPlaces.length, 1);
  assert.equal(prefs.placeVisitCounts['ChIJtest'], 1);

  prefs = toggleFavoritePlace(prefs, place);
  assert.equal(prefs.favoritePlaces.length, 1);
  prefs = toggleFavoritePlace(prefs, place);
  assert.equal(prefs.favoritePlaces.length, 0);
});

test('computeAccelerationTelemetry classifies idle, accelerating, cruising, braking, and hazard yield', () => {
  const idle = computeAccelerationTelemetry({
    prevSpeedKmh: 0,
    currentSpeedKmh: 0,
    dtSec: 1,
    drivingState: 'standby',
  });
  assert.equal(idle.state, 'idle');

  const accel = computeAccelerationTelemetry({
    prevSpeedKmh: 20,
    currentSpeedKmh: 34,
    dtSec: 1.5,
    drivingState: 'driving_active',
  });
  assert.equal(accel.state, 'accelerating');
  assert.ok(accel.mps2 > 1);

  const cruise = computeAccelerationTelemetry({
    prevSpeedKmh: 40,
    currentSpeedKmh: 40.5,
    dtSec: 1,
    drivingState: 'driving_active',
  });
  assert.equal(cruise.state, 'cruising');

  const braking = computeAccelerationTelemetry({
    prevSpeedKmh: 45,
    currentSpeedKmh: 25,
    dtSec: 1.5,
    drivingState: 'driving_active',
  });
  assert.equal(braking.state, 'braking');
  assert.ok(braking.mps2 < -1);

  const hazardYield = computeAccelerationTelemetry({
    prevSpeedKmh: 36,
    currentSpeedKmh: 36,
    dtSec: 1,
    drivingState: 'driving_active',
    hazardBraking: true,
  });
  assert.equal(hazardYield.state, 'braking');
  assert.equal(hazardYield.label, 'Yield Braking');
});
