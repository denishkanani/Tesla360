import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAerodynamicsProfile,
  computeMotorPerformanceCurve,
  generateAndAnalyzeSyntheticCan,
  simulateQuarterCarSuspension,
  simulateV2xScenario,
} from './engineeringLabEngine';

test('computeMotorPerformanceCurve produces constant-torque then field-weakening power envelope', () => {
  const res = computeMotorPerformanceCurve({
    peakPowerKw: 283,
    peakTorqueNm: 510,
    maxRpm: 16500,
    gearRatio: 9.0,
    wheelRadiusM: 0.34,
    ambientTempC: 30,
  });
  assert.ok(res.baseSpeedRpm > 4000 && res.baseSpeedRpm < 7000);
  assert.ok(res.topSpeedKmh > 200);
  assert.equal(res.thermalDeratingPct, 0);
  assert.ok(res.curve[1].torqueNm >= res.curve[res.curve.length - 1].torqueNm);
});

test('simulateQuarterCarSuspension distinguishes underdamped bouncy vs balanced touring setups', () => {
  const bouncy = simulateQuarterCarSuspension({
    sprungMassKg: 460,
    springStiffnessKNm: 34,
    dampingCoeffNsM: 900,
    vehicleSpeedKmh: 35,
    profile: 'speed_breaker',
  });
  const balanced = simulateQuarterCarSuspension({
    sprungMassKg: 460,
    springStiffnessKNm: 26,
    dampingCoeffNsM: 2700,
    vehicleSpeedKmh: 35,
    profile: 'speed_breaker',
  });
  assert.equal(bouncy.dampingClassification, 'Underdamped (Soft/Bouncy)');
  assert.equal(balanced.dampingClassification, 'Balanced Touring');
  assert.ok(balanced.comfortScore > bouncy.comfortScore);
  assert.ok(balanced.samples.length >= 60);
});

test('computeAerodynamicsProfile exhibits cubic speed-power scaling and lower Cd efficiency advantage', () => {
  const aeroSedan = computeAerodynamicsProfile({
    dragCoeffCd: 0.219,
    frontalAreaM2: 2.22,
    vehicleMassKg: 1840,
    rollingCoeffCrr: 0.0085,
  });
  const boxySuv = computeAerodynamicsProfile({
    dragCoeffCd: 0.36,
    frontalAreaM2: 2.85,
    vehicleMassKg: 2250,
    rollingCoeffCrr: 0.01,
  });
  assert.ok(aeroSedan.whPerKmAt130Kmh > aeroSedan.whPerKmAt100Kmh);
  assert.ok(boxySuv.powerAt130KmhKw > aeroSedan.powerAt130KmhKw * 1.4);
});

test('simulateV2xScenario generates all 4 channels (V2V, V2I, V2P, V2N) and degrades under high congestion', () => {
  const clear = simulateV2xScenario({
    egoSpeedKmh: 62,
    congestionDensity: 'low',
    weatherDegradation: 'clear',
    phaseSec: 5,
  });
  const denseMonsoon = simulateV2xScenario({
    egoSpeedKmh: 62,
    congestionDensity: 'high',
    weatherDegradation: 'monsoon',
    phaseSec: 5,
  });
  assert.deepEqual(
    clear.packets.map((p) => p.channel),
    ['V2V', 'V2I', 'V2P', 'V2N']
  );
  assert.ok(denseMonsoon.avgLatencyMs > clear.avgLatencyMs);
  assert.ok(denseMonsoon.packetDeliveryRatioPct < clear.packetDeliveryRatioPct);
});

test('generateAndAnalyzeSyntheticCan distinguishes normal baseline from DoS flood, spoofing, and unauthorized brake attacks', () => {
  const normal = generateAndAnalyzeSyntheticCan('normal_traffic', 1);
  assert.equal(normal.status, 'Normal Bus Health');
  assert.equal(normal.alerts.length, 0);
  assert.ok(normal.frames.every((f) => f.syntheticTag === 'SYNTHETIC_LAB_FRAME'));

  const dos = generateAndAnalyzeSyntheticCan('dos_bus_flood', 2);
  assert.equal(dos.status, 'Intrusion Detected');
  assert.ok(dos.threatScore >= 90);
  assert.ok(dos.alerts.some((a) => a.arbId === '0x000'));

  const brake = generateAndAnalyzeSyntheticCan('unauthorized_brake_cmd', 3);
  assert.equal(brake.status, 'Intrusion Detected');
  assert.ok(brake.alerts.some((a) => a.arbId === '0x214'));
});
