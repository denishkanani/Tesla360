import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRotatedLocalPoint,
  parseManualCoordinates,
  resolveOsmTileConfig,
  selectActiveRouteCorridor,
} from './osmConfig';
import type { RouteSummary } from '../types/trip';

test('resolveOsmTileConfig defaults safely to OpenStreetMap with attribution and respects custom tile providers', () => {
  const def = resolveOsmTileConfig({});
  assert.equal(def.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
  assert.ok(def.attribution.includes('openstreetmap.org/copyright'));
  assert.equal(def.isDefaultPublicOsm, true);

  const custom = resolveOsmTileConfig({
    VITE_OSM_TILE_URL: 'https://tiles.example.org/osm/{z}/{x}/{y}.png',
    VITE_OSM_TILE_ATTRIBUTION: '&copy; Custom Tile Provider',
  });
  assert.equal(custom.url, 'https://tiles.example.org/osm/{z}/{x}/{y}.png');
  assert.equal(custom.attribution, '&copy; Custom Tile Provider');
  assert.equal(custom.isDefaultPublicOsm, false);

  const badUrl = resolveOsmTileConfig({
    VITE_OSM_TILE_URL: 'javascript:alert(1)',
  });
  assert.equal(badUrl.url, 'https://tile.openstreetmap.org/{z}/{x}/{y}.png');
});

test('parseManualCoordinates validates numeric geographic bounds without fabrication', () => {
  const ok = parseManualCoordinates('21.195912', '72.793345');
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.deepEqual(ok.location, { lat: 21.195912, lng: 72.793345 });
  }

  assert.equal(parseManualCoordinates('', '72.8').valid, false);
  assert.equal(parseManualCoordinates('95', '72.8').valid, false);
  assert.equal(parseManualCoordinates('21.1', '-195').valid, false);
  assert.equal(parseManualCoordinates('abc', '72.8').valid, false);
});

test('computeRotatedLocalPoint maps viewport pointer clicks accurately across map rotations', () => {
  const unrotated = computeRotatedLocalPoint({
    clientX: 600,
    clientY: 400,
    outerCenterX: 500,
    outerCenterY: 400,
    innerWidth: 1000,
    innerHeight: 800,
    rotationDeg: 0,
  });
  assert.deepEqual(unrotated, { x: 600, y: 400 });

  const rot90 = computeRotatedLocalPoint({
    clientX: 600,
    clientY: 400,
    outerCenterX: 500,
    outerCenterY: 400,
    innerWidth: 1000,
    innerHeight: 800,
    rotationDeg: 90,
  });
  assert.ok(Math.abs(rot90.x - 500) < 0.001);
  assert.ok(Math.abs(rot90.y - 500) < 0.001);
});

test('selectActiveRouteCorridor cleanly swaps to user-selected OSRM alternate route', () => {
  const primary: RouteSummary = {
    distanceMeters: 5200,
    durationMillis: 900_000,
    description: 'Primary NH',
    path: [
      { lat: 28.61, lng: 77.2 },
      { lat: 28.63, lng: 77.22 },
    ],
    legs: [{ distanceMeters: 5200, durationMillis: 900_000 }],
    alternates: [
      {
        index: 1,
        description: 'Ring Road Alternate',
        distanceMeters: 6100,
        durationMillis: 780_000,
        staticDurationMillis: 780_000,
        path: [
          { lat: 28.61, lng: 77.2 },
          { lat: 28.625, lng: 77.23 },
          { lat: 28.63, lng: 77.22 },
        ],
      },
    ],
  };

  assert.equal(selectActiveRouteCorridor(null, 1), null);
  assert.equal(selectActiveRouteCorridor(primary, null)?.distanceMeters, 5200);
  const chosen = selectActiveRouteCorridor(primary, 1);
  assert.equal(chosen?.distanceMeters, 6100);
  assert.equal(chosen?.durationMillis, 780_000);
  assert.equal(chosen?.description, 'Ring Road Alternate');
});
