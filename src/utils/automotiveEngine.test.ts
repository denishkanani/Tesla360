import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calibrateRangeModelFromLogs,
  computeVehicleComparisonWinners,
  predictEvRange,
  predictVehicleMaintenance,
} from './automotiveEngine';
import type { EvDriveLog, VehicleSpec } from '../types/platform';

test('predictEvRange decreases range with higher highway speed and monsoon + HVAC and outputs 90% CI', () => {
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
  assert.ok(ideal.rangeLowKm < ideal.estimatedRangeKm);
  assert.ok(ideal.rangeHighKm > ideal.estimatedRangeKm);
  assert.equal(ideal.confidenceLevelPct, 90);
  assert.equal(ideal.modelMode, 'rule_based_physics');
  assert.equal(ideal.efficiencyRating, 'Optimal');
  assert.equal(demanding.efficiencyRating, 'High Draw');
  assert.equal(demanding.factorBreakdown.length, 4);
});

test('calibrateRangeModelFromLogs computes MAE/RMSE/MAPE and adapts predictEvRange to real trip consumption', () => {
  const logs: EvDriveLog[] = [
    {
      id: 'l1',
      vehicleId: 'mahindra-xev-9e-pack3',
      distanceKm: 120,
      energyConsumedKwh: 21.6,
      actualWhPerKm: 180,
      predictedWhPerKm: 150,
      avgSpeedKmh: 85,
      ambientTempC: 35,
      terrain: 'highway',
      weather: 'clear',
      hvacOn: true,
      notes: 'Expressway run',
      recordedAt: '2025-05-01T10:00:00Z',
    },
    {
      id: 'l2',
      vehicleId: 'mahindra-xev-9e-pack3',
      distanceKm: 100,
      energyConsumedKwh: 18.6,
      actualWhPerKm: 186,
      predictedWhPerKm: 155,
      avgSpeedKmh: 90,
      ambientTempC: 36,
      terrain: 'highway',
      weather: 'clear',
      hvacOn: true,
      notes: 'Return trip',
      recordedAt: '2025-05-02T10:00:00Z',
    },
  ];

  const metrics = calibrateRangeModelFromLogs(logs);
  assert.ok(metrics);
  assert.equal(metrics.sampleCount, 2);
  assert.ok(metrics.maeWhPerKm > 25);
  assert.ok(metrics.rmseWhPerKm >= metrics.maeWhPerKm);
  assert.ok(metrics.biasMultiplier > 1.05);

  const baseInput = {
    batteryKwh: 79,
    efficiencyWhPerKm: 152,
    batteryPct: 80,
    speedKmh: 80,
    weather: 'clear' as const,
    ambientTempC: 32,
    hvacOn: true,
    terrain: 'highway' as const,
    payloadKg: 140,
  };
  const uncal = predictEvRange(baseInput, 9.5, []);
  const cal = predictEvRange(baseInput, 9.5, logs);
  assert.equal(cal.modelMode, 'telemetry_calibrated');
  assert.ok(cal.effectiveWhPerKm > uncal.effectiveWhPerKm);
  assert.ok(cal.estimatedRangeKm < uncal.estimatedRangeKm);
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
  assert.match(heavy.modelBasis, /Rule-Based/i);
});

test('computeVehicleComparisonWinners accurately identifies category leaders', () => {
  const sample: VehicleSpec[] = [
    {
      id: 'car-a',
      make: 'Tesla',
      model: 'Model 3',
      trim: 'LR',
      year: 2025,
      bodyStyle: 'sedan',
      priceInrLakhs: 56,
      priceUsd: 47000,
      priceStatus: 'estimated_import_inr',
      availabilityIndia: 'import_only_not_launched',
      specSourceName: 'Tesla Official Specs',
      specSourceUrl: 'https://www.tesla.com/model3',
      verifiedDate: '2025-05-01',
      rangeTestCycle: 'WLTP',
      glbModelUrl: null,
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
      year: 2025,
      bodyStyle: 'suv',
      priceInrLakhs: 22,
      priceUsd: 26000,
      priceStatus: 'official_india_ex_showroom',
      availabilityIndia: 'available_india',
      specSourceName: 'Tata.ev India',
      specSourceUrl: 'https://ev.tatamotors.com/curvv/ev.html',
      verifiedDate: '2025-05-01',
      rangeTestCycle: 'MIDC (ARAI)',
      glbModelUrl: null,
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

test('fitOnlineRidgeEvModel fits EV drive logs accurately and detectVehicleHealthAnomalies flags thermal outliers', async () => {
  const { fitOnlineRidgeEvModel, detectVehicleHealthAnomalies } = await import('./automotiveEngine');
  const logs: EvDriveLog[] = [
    {
      id: 'r1', vehicleId: 'v1', distanceKm: 60, energyConsumedKwh: 8.4,
      actualWhPerKm: 140, predictedWhPerKm: 142, avgSpeedKmh: 50, ambientTempC: 24,
      terrain: 'flat', weather: 'clear', hvacOn: false, notes: '', recordedAt: '2026-01-01',
    },
    {
      id: 'r2', vehicleId: 'v1', distanceKm: 100, energyConsumedKwh: 18.2,
      actualWhPerKm: 182, predictedWhPerKm: 168, avgSpeedKmh: 95, ambientTempC: 36,
      terrain: 'highway', weather: 'clear', hvacOn: true, notes: '', recordedAt: '2026-01-02',
    },
    {
      id: 'r3', vehicleId: 'v1', distanceKm: 45, energyConsumedKwh: 8.8,
      actualWhPerKm: 196, predictedWhPerKm: 175, avgSpeedKmh: 45, ambientTempC: 30,
      terrain: 'hilly', weather: 'monsoon', hvacOn: true, notes: '', recordedAt: '2026-01-03',
    },
    {
      id: 'r4', vehicleId: 'v1', distanceKm: 75, energyConsumedKwh: 12.0,
      actualWhPerKm: 160, predictedWhPerKm: 158, avgSpeedKmh: 72, ambientTempC: 28,
      terrain: 'city_traffic', weather: 'clear', hvacOn: true, notes: '', recordedAt: '2026-01-04',
    },
  ];
  const ridge = fitOnlineRidgeEvModel(logs);
  assert.ok(ridge);
  assert.equal(ridge.sampleCount, 4);
  assert.ok(ridge.rmseWhPerKm < 15);
  const highwayPred = ridge.predictWhPerKm({
    avgSpeedKmh: 95,
    ambientTempC: 36,
    hvacOn: true,
    terrain: 'highway',
    weather: 'clear',
  });
  const chillPred = ridge.predictWhPerKm({
    avgSpeedKmh: 50,
    ambientTempC: 24,
    hvacOn: false,
    terrain: 'flat',
    weather: 'clear',
  });
  assert.ok(highwayPred > chillPred);

  const anomalies = detectVehicleHealthAnomalies({
    batteryTempC: 52,
    motorTempC: 58,
    avgTirePsi: 41.5,
    sohPct: 96,
  });
  const batCheck = anomalies.find((a) => a.metric.includes('Battery Pack Temp'));
  assert.equal(batCheck?.anomalous, true);
  assert.equal(batCheck?.severity, 'critical');
});
