import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVehicleComparisonWinners,
  predictEvRange,
  predictVehicleMaintenance,
} from './automotiveEngine';
import type { VehicleSpec } from '../types/platform';

test('predictEvRange decreases range with higher highway speed and monsoon + HVAC', () => {
  const ideal = predictEvRange({
    batteryKwh: 78,
    efficiencyWhPerKm: 140,
    batteryPct: 80,
    speedKmh: 65,
    weather: 'clear',
    ambientTempC: 24,
    hvacOn: false,
    terrain: 'flat',
    payloadKg: 80,
  });

  const demanding = predictEvRange({
    batteryKwh: 78,
    efficiencyWhPerKm: 140,
    batteryPct: 80,
    speedKmh: 125,
    weather: 'monsoon',
    ambientTempC: 42,
    hvacOn: true,
    terrain: 'hilly',
    payloadKg: 350,
  });

  assert.ok(ideal.estimatedRangeKm > demanding.estimatedRangeKm);
  assert.ok(ideal.safeArrivalRangeKm < ideal.estimatedRangeKm);
  assert.equal(ideal.efficiencyRating, 'Optimal');
  assert.equal(demanding.efficiencyRating, 'High Draw');
  assert.equal(demanding.factorBreakdown.length, 4);
});

test('predictEvRange provides low-battery charging warning below 20%', () => {
  const lowSoc = predictEvRange({
    batteryKwh: 60,
    efficiencyWhPerKm: 150,
    batteryPct: 14,
    speedKmh: 60,
    weather: 'clear',
    ambientTempC: 25,
    hvacOn: false,
    terrain: 'flat',
    payloadKg: 80,
  });

  assert.match(lowSoc.chargingAdvice, /fast charger/i);
  assert.ok(lowSoc.estimatedRangeKm < 70);
});

test('predictVehicleMaintenance flags high wear under spirited monsoon driving vs gentle urban driving', () => {
  const gentle = predictVehicleMaintenance({
    odometerKm: 8000,
    vehicleAgeMonths: 8,
    drivingStyle: 'chill',
    climate: 'temperate',
    batterySohPct: 98,
    regenBrakingLevel: 'high',
    lastServiceKm: 5000,
  });

  const heavy = predictVehicleMaintenance({
    odometerKm: 37500,
    vehicleAgeMonths: 39,
    drivingStyle: 'spirited',
    climate: 'monsoon_dusty',
    batterySohPct: 80,
    regenBrakingLevel: 'standard',
    lastServiceKm: 20000,
  });

  assert.ok(gentle.healthScore > heavy.healthScore);
  assert.equal(gentle.riskTier, 'Healthy');
  assert.notEqual(heavy.riskTier, 'Healthy');
  assert.equal(heavy.components.length, 6);
});

test('computeVehicleComparisonWinners accurately identifies category leaders', () => {
  const sample: VehicleSpec[] = [
    {
      id: 'car-a',
      make: 'Tesla',
      model: 'Model 3',
      trim: 'LR',
      year: 2026,
      bodyStyle: 'sedan',
      priceInrLakhs: 56,
      priceUsd: 47000,
      wltpRangeKm: 629,
      realWorldRangeKm: 548,
      batteryKwh: 78,
      peakChargeKw: 250,
      zeroToHundredSec: 4.4,
      topSpeedKmh: 201,
      powerHp: 498,
      drivetrain: 'AWD',
      adasLevel: 'FSD',
      autopilotFeatures: [],
      defaultColorHex: '#ffffff',
      efficiencyWhPerKm: 138,
      summary: 'Test',
      viewsCount: 10,
      isFeatured: true,
    },
    {
      id: 'car-b',
      make: 'Tata',
      model: 'Curvv.ev',
      trim: 'Empowered+',
      year: 2026,
      bodyStyle: 'suv',
      priceInrLakhs: 22,
      priceUsd: 26000,
      wltpRangeKm: 502,
      realWorldRangeKm: 410,
      batteryKwh: 55,
      peakChargeKw: 70,
      zeroToHundredSec: 8.6,
      topSpeedKmh: 160,
      powerHp: 165,
      drivetrain: 'RWD',
      adasLevel: 'L2',
      autopilotFeatures: [],
      defaultColorHex: '#eeeeee',
      efficiencyWhPerKm: 134,
      summary: 'Test',
      viewsCount: 12,
      isFeatured: false,
    },
  ];

  const winners = computeVehicleComparisonWinners(sample);
  assert.equal(winners.length, 5);
  assert.equal(winners.find((w) => w.metric.includes('Range'))?.winnerId, 'car-a');
  assert.equal(winners.find((w) => w.metric.includes('Value'))?.winnerId, 'car-b');
  assert.equal(winners.find((w) => w.metric.includes('Efficiency'))?.winnerId, 'car-b');
});
