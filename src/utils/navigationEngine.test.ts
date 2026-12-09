import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLiveNavigationProgress,
  extractGeocoderRoadContext,
  extractRoadNameFromInstruction,
  formatCompassDirection,
  mapGoogleSpeedToTrafficLevel,
} from './navigationEngine';
import { RouteSummary } from '../types/trip';

test('formatCompassDirection maps bearings to cardinal and intercardinal directions', () => {
  assert.equal(formatCompassDirection(0), 'N (0°)');
  assert.equal(formatCompassDirection(92), 'E (92°)');
  assert.equal(formatCompassDirection(225), 'SW (225°)');
  assert.equal(formatCompassDirection(null), null);
});

test('extractRoadNameFromInstruction extracts Indian road names cleanly', () => {
  assert.equal(
    extractRoadNameFromInstruction('Turn <b>left</b> onto <b>Outer Ring Rd</b> toward Bellandur'),
    'Outer Ring Rd'
  );
  assert.equal(
    extractRoadNameFromInstruction('Head north on MG Road'),
    'MG Road'
  );
});

test('mapGoogleSpeedToTrafficLevel converts Google Routes speed strings cleanly', () => {
  assert.equal(mapGoogleSpeedToTrafficLevel('NORMAL'), 'low');
  assert.equal(mapGoogleSpeedToTrafficLevel('SLOW'), 'medium');
  assert.equal(mapGoogleSpeedToTrafficLevel('TRAFFIC_JAM'), 'heavy');
});

test('extractGeocoderRoadContext parses road, locality, city, and nearby landmarks without fabrication', () => {
  const empty = extractGeocoderRoadContext([]);
  assert.equal(empty.source, 'unavailable');
  assert.equal(empty.roadName, null);

  const parsed = extractGeocoderRoadContext([
    {
      formatted_address: '100 Feet Rd, Indiranagar, Bengaluru, Karnataka',
      types: ['route'],
      address_components: [
        { long_name: '100 Feet Rd', short_name: '100 Feet Rd', types: ['route'] },
        { long_name: 'Indiranagar', short_name: 'Indiranagar', types: ['sublocality_level_1', 'sublocality'] },
        { long_name: 'Bengaluru', short_name: 'Bengaluru', types: ['locality'] },
      ],
    },
    {
      formatted_address: 'Indiranagar Metro Station, Indiranagar, Bengaluru',
      types: ['transit_station', 'point_of_interest'],
      address_components: [
        { long_name: 'Indiranagar Metro Station', short_name: 'Metro', types: ['point_of_interest'] },
      ],
    },
  ]);

  assert.equal(parsed.source, 'google_geocoder');
  assert.equal(parsed.roadName, '100 Feet Rd');
  assert.equal(parsed.neighborhood, 'Indiranagar');
  assert.equal(parsed.city, 'Bengaluru');
  assert.ok(parsed.nearbyLandmarks.includes('Indiranagar Metro Station'));
});

test('computeLiveNavigationProgress tracks remaining distance, next turn, and upcoming roads', () => {
  const route: RouteSummary = {
    distanceMeters: 2200,
    durationMillis: 600000,
    description: 'Outer Ring Rd',
    path: [
      { lat: 12.9716, lng: 77.5946 },
      { lat: 12.976, lng: 77.5946 },
      { lat: 12.982, lng: 77.601 },
    ],
    legs: [{ distanceMeters: 2200, durationMillis: 600000 }],
    steps: [
      {
        id: 'step-0',
        instruction: 'Head north on Kasturba Rd',
        roadName: 'Kasturba Rd',
        maneuver: 'STRAIGHT',
        distanceMeters: 500,
        staticDurationMillis: 120000,
        startLocation: { lat: 12.9716, lng: 77.5946 },
        endLocation: { lat: 12.976, lng: 77.5946 },
        trafficLevel: 'low',
      },
      {
        id: 'step-1',
        instruction: 'Turn right onto Queens Rd',
        roadName: 'Queens Rd',
        maneuver: 'TURN_RIGHT',
        distanceMeters: 900,
        staticDurationMillis: 240000,
        startLocation: { lat: 12.976, lng: 77.5946 },
        endLocation: { lat: 12.982, lng: 77.601 },
        trafficLevel: 'heavy',
      },
    ],
  };

  const progress = computeLiveNavigationProgress({
    vehiclePosition: { lat: 12.9759, lng: 77.5946 },
    headingDeg: 45,
    routeSummary: route,
  });

  assert.equal(progress.compassDirection, 'NE (45°)');
  assert.ok((progress.remainingDistanceMeters ?? 99999) < 1200);
  assert.equal(progress.nextStep?.roadName, 'Queens Rd');
  assert.equal(progress.nextStep?.trafficLevel, 'heavy');
});
