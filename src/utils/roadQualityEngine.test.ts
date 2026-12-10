import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRoadQualityHeatmap,
  classifyRoadDamageAndPriority,
  type RoadQualityReport,
} from './roadQualityEngine';

test('classifyRoadDamageAndPriority ranks deep arterial monsoon potholes as P1 Critical', () => {
  const severe = classifyRoadDamageAndPriority({
    damageType: 'pothole',
    depthCm: 14,
    areaSqM: 2.2,
    trafficVolume: 'arterial',
    monsoonActive: true,
  });
  assert.equal(severe.severityTier, 'critical');
  assert.equal(severe.priorityCode, 'P1');
  assert.ok(severe.severityScore >= 80);
  assert.ok(severe.estimatedIriMPerKm >= 8.5);
  assert.ok(severe.estimatedRepairInr >= 15000);

  const minor = classifyRoadDamageAndPriority({
    damageType: 'alligator_crack',
    depthCm: 1.5,
    areaSqM: 0.5,
    trafficVolume: 'low',
    monsoonActive: false,
  });
  assert.ok(minor.severityScore < severe.severityScore);
  assert.ok(['P3', 'P4'].includes(minor.priorityCode));
});

test('buildRoadQualityHeatmap aggregates GPS pins into cells, computes corridor health and priority queue', () => {
  const reports: RoadQualityReport[] = [
    {
      id: 'rq-1',
      roadName: 'Outer Ring Road Bellandur',
      city: 'Bengaluru',
      lat: 12.9279,
      lng: 77.6762,
      damageType: 'pothole',
      depthCm: 12,
      areaSqM: 1.8,
      trafficVolume: 'arterial',
      monsoonActive: true,
      severityScore: 92,
      severityTier: 'critical',
      priorityCode: 'P1',
      priorityLabel: 'P1 · Urgent Dispatch (24–48h)',
      estimatedIriMPerKm: 10.6,
      estimatedRepairInr: 22400,
      source: 'camera_cv',
      notes: 'Deep crater near bus bay',
      createdAt: '2025-05-01T10:00:00Z',
    },
    {
      id: 'rq-2',
      roadName: '100 Feet Road Indiranagar',
      city: 'Bengaluru',
      lat: 12.9784,
      lng: 77.6408,
      damageType: 'alligator_crack',
      depthCm: 2.5,
      areaSqM: 3.0,
      trafficVolume: 'medium',
      monsoonActive: false,
      severityScore: 44,
      severityTier: 'moderate',
      priorityCode: 'P3',
      priorityLabel: 'P3 · Scheduled Resurfacing (30d)',
      estimatedIriMPerKm: 6.1,
      estimatedRepairInr: 12300,
      source: 'field_survey',
      notes: 'Surface cracking near junction',
      createdAt: '2025-05-01T11:00:00Z',
    },
  ];

  const hm = buildRoadQualityHeatmap(reports);
  assert.equal(hm.totalReports, 2);
  assert.equal(hm.p1UrgentCount, 1);
  assert.equal(hm.totalEstimatedRepairInr, 34700);
  assert.ok(hm.cells.length >= 1);
  assert.equal(hm.priorityQueue[0].id, 'rq-1');
  assert.ok(hm.corridorHealthIndex > 0 && hm.corridorHealthIndex < 80);
});
