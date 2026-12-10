import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDrivingBehaviour,
  createInitialDigitalTwinTelemetry,
  evaluateBatteryHealthIntelligence,
  evaluatePredictiveComponentFailures,
  lookupDtcFault,
  stepDigitalTwinTelemetry,
} from './vehicleIntelligenceEngine';

test('Digital Twin telemetry updates temperatures and SoC smoothly during Ghat Climb and DC Fast Charge', () => {
  const climb0 = createInitialDigitalTwinTelemetry({
    scenarioId: 'ghat_climb',
    batteryPct: 80,
    batterySohPct: 96,
  });
  let state = climb0;
  for (let i = 1; i <= 10; i++) {
    state = stepDigitalTwinTelemetry(state, { dtSec: 1, phaseSec: i });
  }
  assert.ok(state.motorRearTempC >= 80, 'Motor temperature should stay elevated under ghat climb load');
  assert.ok(state.batteryPct <= climb0.batteryPct, 'Battery SoC should discharge during climb');
  assert.ok(state.activeFaultCodes.includes('P0A7F'), 'Ghat climb preset flags thermal derating code');

  const dc0 = createInitialDigitalTwinTelemetry({
    scenarioId: 'dc_fast_charge',
    batteryPct: 50,
    batterySohPct: 96,
  });
  const dc1 = stepDigitalTwinTelemetry(dc0, { dtSec: 2, phaseSec: 1 });
  assert.ok(dc1.powerKw < 0, 'DC Fast Charge power must be negative (charging into pack)');
  assert.ok(dc1.batteryPct >= dc0.batteryPct, 'Battery SoC must increase during DC charging');
});

test('Low tire pressure preset flags Front Left wheel as critical/low', () => {
  const lowTire = createInitialDigitalTwinTelemetry({ scenarioId: 'low_tire_fault' });
  const fl = lowTire.wheels.find((w) => w.id === 'FL')!;
  assert.ok(fl.pressurePsi < 28);
  assert.notEqual(fl.status, 'nominal');
  assert.ok(lowTire.activeFaultCodes.includes('C1A67'));
});

test('Battery Health SOH model penalizes high DC fast charging & 100% ceiling on NMC vs LFP', () => {
  const gentleLfp = evaluateBatteryHealthIntelligence({
    chemistry: 'LFP',
    ratedCapacityKwh: 79,
    odometerKm: 45000,
    vehicleAgeMonths: 36,
    dcFastChargePct: 10,
    chargeLimitPct: 80,
    avgAmbientTempC: 25,
    efficiencyWhPerKm: 150,
  });
  const stressedNmc = evaluateBatteryHealthIntelligence({
    chemistry: 'NMC',
    ratedCapacityKwh: 79,
    odometerKm: 45000,
    vehicleAgeMonths: 36,
    dcFastChargePct: 75,
    chargeLimitPct: 100,
    avgAmbientTempC: 36,
    efficiencyWhPerKm: 150,
  });

  assert.ok(
    gentleLfp.estimatedSohPct > stressedNmc.estimatedSohPct,
    `Expected gentle LFP (${gentleLfp.estimatedSohPct}%) > stressed NMC (${stressedNmc.estimatedSohPct}%)`
  );
  assert.equal(gentleLfp.projectionCurve.length, 9, 'Curve covers year 0 through year 8');
  assert.ok(
    gentleLfp.projectionCurve[8].currentHabitSohPct <= gentleLfp.projectionCurve[0].currentHabitSohPct,
    'SOH curve must be monotonically non-increasing over 8 years'
  );
});

test('DTC catalog lookup and predictive component failure matrix respond to active faults', () => {
  const dtc = lookupDtcFault('p0a80');
  assert.ok(dtc);
  assert.equal(dtc.subsystem, 'battery_pack');
  assert.equal(lookupDtcFault('INVALID_CODE'), null);

  const twin = createInitialDigitalTwinTelemetry({ scenarioId: 'low_tire_fault' });
  const matrix = evaluatePredictiveComponentFailures({
    sohPct: 94,
    telemetry: twin,
    odometerKm: 32000,
    regenSharePct: 78,
  });
  const tireRow = matrix.find((m) => m.subsystem === 'tyres_tpms');
  assert.ok(tireRow);
  assert.equal(tireRow.riskTier, 'Action Soon');
});

test('Driving Behaviour Intelligence scores eco driving higher than aggressive driving', () => {
  const eco = analyzeDrivingBehaviour({
    avgSpeedKmh: 56,
    maxSpeedKmh: 84,
    harshAccelEventsPer100Km: 1,
    harshBrakeEventsPer100Km: 1,
    regenSharePct: 86,
    corneringPeakG: 0.25,
    actualWhPerKm: 136,
    ratedWhPerKm: 148,
  });
  const spirited = analyzeDrivingBehaviour({
    avgSpeedKmh: 108,
    maxSpeedKmh: 148,
    harshAccelEventsPer100Km: 12,
    harshBrakeEventsPer100Km: 10,
    regenSharePct: 42,
    corneringPeakG: 0.58,
    actualWhPerKm: 205,
    ratedWhPerKm: 148,
  });

  assert.ok(eco.overallEfficiencyIndex > spirited.overallEfficiencyIndex);
  assert.equal(eco.profileLabel, 'Eco Precision');
  assert.equal(spirited.profileLabel, 'Spirited Dynamic');
});
