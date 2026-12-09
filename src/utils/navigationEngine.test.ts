import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBuildingRelativeGeometry,
  computeLiveNavigationProgress,
  createInitialPassByState,
  extractGeocoderRoadContext,
  extractRoadNameFromInstruction,
  formatCompassDirection,
  mapGoogleSpeedToTrafficLevel,
  sampleRoutePointAtDistance,
  updateRoadAndBuildingPassTracker,
} from './navigationEngine';
import { NearbyMapBuilding, RouteSummary } from '../types/trip';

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

test('computeBuildingRelativeGeometry computes Left/Right side and ahead/passed meters accurately', () => {
  // Car heading due East (90 deg) along MG Road
  const vehiclePos = { lat: 12.9756, lng: 77.6066 };

  // Building ahead (East) and on the Left (North)
  const aheadLeft = computeBuildingRelativeGeometry({
    vehiclePos,
    headingDeg: 90,
    buildingPos: { lat: 12.9759, lng: 77.6075 },
  });
  assert.ok(aheadLeft.alongTrackMeters > 70);
  assert.equal(aheadLeft.side, 'left');

  // Building behind (West) and on the Right (South)
  const passedRight = computeBuildingRelativeGeometry({
    vehiclePos,
    headingDeg: 90,
    buildingPos: { lat: 12.9753, lng: 77.6059 },
  });
  assert.ok(passedRight.alongTrackMeters < -50);
  assert.equal(passedRight.side, 'right');
});

test('updateRoadAndBuildingPassTracker records passed roads and buildings as car drives past', () => {
  const mall: NearbyMapBuilding = {
    placeId: 'place-garuda-mall',
    name: 'Garuda Mall',
    primaryType: 'shopping_mall',
    archetype: 'mall_plaza',
    location: { lat: 12.9754, lng: 77.6095 },
  };

  // Step 1: Car on MG Road, 100m West of Garuda Mall (approaching on right)
  let state = createInitialPassByState();
  state = updateRoadAndBuildingPassTracker(state, {
    vehiclePos: { lat: 12.9756, lng: 77.6085 },
    headingDeg: 90,
    activeRoadName: 'Mahatma Gandhi Road',
    neighborhood: 'Ashok Nagar',
    city: 'Bengaluru',
    nearbyBuildings: [mall],
    nowMs: 1000,
  });
  assert.equal(state.currentRoadName, 'Mahatma Gandhi Road');
  assert.equal(state.passedRoads.length, 0);
  assert.equal(state.trackedBuildings[0]?.status, 'approaching');
  assert.equal(state.trackedBuildings[0]?.side, 'right');

  // Step 1b: Same road with abbreviation difference ("Mahatma Gandhi Rd") must NOT falsely log as passed
  state = updateRoadAndBuildingPassTracker(state, {
    vehiclePos: { lat: 12.9756, lng: 77.6090 },
    headingDeg: 90,
    activeRoadName: 'Mahatma Gandhi Rd',
    neighborhood: 'Ashok Nagar',
    city: 'Bengaluru',
    nearbyBuildings: [mall],
    nowMs: 3000,
  });
  assert.equal(state.passedRoads.length, 0);

  // Step 2: Car right beside Garuda Mall -> passing
  state = updateRoadAndBuildingPassTracker(state, {
    vehiclePos: { lat: 12.9756, lng: 77.6095 },
    headingDeg: 90,
    activeRoadName: 'Mahatma Gandhi Road',
    neighborhood: 'Ashok Nagar',
    city: 'Bengaluru',
    nearbyBuildings: [mall],
    nowMs: 5000,
  });
  assert.equal(state.passingNowBuilding?.name, 'Garuda Mall');
  assert.equal(state.passingNowBuilding?.status, 'passing');

  // Step 3: Car moves 65m past Garuda Mall and transitions onto Trinity Circle -> both logged as passed!
  state = updateRoadAndBuildingPassTracker(state, {
    vehiclePos: { lat: 12.9756, lng: 77.6102 },
    headingDeg: 90,
    activeRoadName: 'Trinity Circle',
    neighborhood: 'Halasuru',
    city: 'Bengaluru',
    nearbyBuildings: [mall],
    nowMs: 12000,
  });
  assert.equal(state.currentRoadName, 'Trinity Circle');
  assert.equal(state.justPassedRoad?.roadName, 'Mahatma Gandhi Road');
  assert.equal(state.passedRoads.length, 1);
  assert.equal(state.justPassedBuilding?.name, 'Garuda Mall');
  assert.equal(state.justPassedBuilding?.side, 'right');
  assert.equal(state.passedBuildings.length, 1);
});

test('sampleRoutePointAtDistance interpolates smoothly along a route polyline', () => {
  const path = [
    { lat: 12.975, lng: 77.600 },
    { lat: 12.975, lng: 77.610 },
  ];
  const mid = sampleRoutePointAtDistance(path, 540);
  assert.ok(mid.position.lng > 77.604 && mid.position.lng < 77.606);
  assert.ok(mid.headingDeg > 85 && mid.headingDeg < 95);
  assert.equal(mid.reachedEnd, false);

  const end = sampleRoutePointAtDistance(path, 5000);
  assert.equal(end.reachedEnd, true);
  assert.equal(end.position.lng, 77.610);
});
