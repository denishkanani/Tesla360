import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyTrafficDensity,
  computeSmartJourneyEta,
  evaluateSmartRouteRecommendation,
  predictTrafficOutlook,
  recordCorridorCongestion,
} from './trafficEngine';
import { createDefaultPreferences } from './tripEngine';
import { DetectedPerceptionObject, RoadConditionSummary } from '../types/trip';

const CLEAR_ROAD: RoadConditionSummary = {
  laneDetected: true,
  leftLaneOffsetMeters: 1.65,
  rightLaneOffsetMeters: 1.65,
  congestionLevel: 'free',
  surfaceStatus: 'dry',
  nearestLeadDistanceMeters: 25,
  recommendedSafeDistanceMeters: 12,
  safeDistanceOk: true,
  blindSpotLeftBlocked: false,
  blindSpotRightBlocked: false,
  signalState: null,
  pedestrianCrossingActive: false,
  alerts: [],
};

test('classifyTrafficDensity maps Google traffic ratio and live crowd count to Low/Medium/Heavy', () => {
  const low = classifyTrafficDensity({
    durationMillis: 600_000,
    staticDurationMillis: 580_000,
    objects: [],
  });
  assert.equal(low.level, 'low');

  const peds: DetectedPerceptionObject[] = Array.from({ length: 3 }, (_, i) => ({
    id: `ped-${i}`,
    className: 'pedestrian',
    label: 'Pedestrian',
    confidence: 0.9,
    bboxNorm: [0.1, 0.4, 0.1, 0.2],
    laneIndex: -1,
    distanceMeters: 12,
    relativeSpeedKmh: 0,
    ttcSeconds: null,
    wrongSide: false,
    aggressiveWeave: false,
    riskLevel: 'caution',
    cameraSlot: 'front',
    source: 'live_cv',
  }));

  const heavy = classifyTrafficDensity({
    durationMillis: 1_500_000,
    staticDurationMillis: 900_000,
    objects: peds,
  });
  assert.equal(heavy.level, 'heavy');
  assert.equal(heavy.nearbyPedestriansCount, 3);
  assert.equal(heavy.crowdedAreaAlert, true);
});

test('computeSmartJourneyEta adjusts ETA for monsoon and waterlogging hazards', () => {
  const eta = computeSmartJourneyEta({
    routeSummary: {
      distanceMeters: 12000,
      durationMillis: 1_800_000, // 30 min
      staticDurationMillis: 1_200_000,
      path: [],
      legs: [],
    },
    weather: 'monsoon',
    roadSummary: { ...CLEAR_ROAD, surfaceStatus: 'waterlogged' },
    trafficDensity: {
      level: 'heavy',
      label: 'Heavy (Red)',
      delayRatio: 1.5,
      nearbyVehiclesCount: 6,
      nearbyPedestriansCount: 1,
      crowdScore: 7.4,
      crowdedAreaAlert: true,
    },
    nowMs: new Date('2026-12-08T10:00:00Z').getTime(),
  });

  assert.ok(eta);
  assert.equal(eta.baseMinutes, 30);
  assert.ok(eta.adjustedMinutes > 38);
  assert.ok(eta.factors.includes('Monsoon Slowdown'));
  assert.ok(eta.factors.includes('Waterlogging'));
});

test('recordCorridorCongestion learns hourly ratio and drives predictive traffic outlook', () => {
  let prefs = createDefaultPreferences();
  prefs = recordCorridorCongestion(prefs, {
    corridorKey: 'MG_ROAD_BLR',
    hourOfDay: 18,
    delayRatio: 1.75,
  });
  const outlook = predictTrafficOutlook({
    prefs,
    corridorKey: 'MG_ROAD_BLR',
    currentHour: 17,
    liveDelayRatio: 1.35,
  });
  assert.equal(outlook.predictedLevel, 'heavy');
  assert.ok(outlook.confidenceLabel.includes('Learned Corridor Pattern'));
});

test('evaluateSmartRouteRecommendation highlights faster alternate corridor when available', () => {
  const rec = evaluateSmartRouteRecommendation({
    routeSummary: {
      distanceMeters: 18000,
      durationMillis: 2_400_000,
      path: [],
      legs: [],
      alternates: [
        {
          index: 1,
          description: 'Outer Ring Road Bypass',
          distanceMeters: 19500,
          durationMillis: 2_040_000,
          staticDurationMillis: 1_800_000,
        },
      ],
    },
    roadSummary: CLEAR_ROAD,
    trafficDensity: {
      level: 'heavy',
      label: 'Heavy (Red)',
      delayRatio: 1.6,
      nearbyVehiclesCount: 5,
      nearbyPedestriansCount: 0,
      crowdScore: 5,
      crowdedAreaAlert: false,
      provenance: 'Provider Live',
    },
  });

  assert.equal(rec.hasAlternateSavings, true);
  assert.equal(rec.alternateSavingsMin, 6);
  assert.equal(rec.provenance, 'Provider Live');
  assert.ok(rec.headline.includes('Outer Ring Road Bypass'));

  const unverified = evaluateSmartRouteRecommendation({
    routeSummary: {
      distanceMeters: 18000,
      durationMillis: 2_400_000,
      path: [],
      legs: [],
      alternates: [
        {
          index: 1,
          description: 'Outer Ring Road Bypass',
          distanceMeters: 19500,
          durationMillis: 2_040_000,
          staticDurationMillis: 1_800_000,
        },
      ],
    },
    roadSummary: CLEAR_ROAD,
    trafficDensity: {
      level: 'low',
      label: 'Low (Green)',
      delayRatio: 1.0,
      nearbyVehiclesCount: 0,
      nearbyPedestriansCount: 0,
      crowdScore: 0,
      crowdedAreaAlert: false,
      provenance: 'Traffic-Unverified',
    },
  });

  assert.equal(unverified.hasAlternateSavings, false);
  assert.equal(unverified.provenance, 'Traffic-Unverified');
});
