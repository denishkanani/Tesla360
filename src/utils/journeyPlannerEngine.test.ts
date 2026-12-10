import test from 'node:test';
import assert from 'node:assert/strict';
import { computeEvJourneyPlan } from './journeyPlannerEngine';

test('Short flat journey is feasible without charging stops', () => {
  const res = computeEvJourneyPlan({
    vehicleName: 'Mahindra XEV 9e',
    batteryKwh: 79,
    batterySohPct: 97,
    baseEfficiencyWhPerKm: 152,
    peakChargeKw: 175,
    startBatteryPct: 85,
    minArrivalReservePct: 15,
    tripDistanceKm: 180,
    avgSpeedKmh: 75,
    elevationGainMeters: 120,
    elevationLossMeters: 110,
    weather: 'clear',
    traffic: 'free_flow',
    ambientTempC: 27,
    hvacOn: true,
  });

  assert.equal(res.feasibleWithoutStops, true);
  assert.equal(res.stops.length, 0);
  assert.ok(res.finalArrivalSocPct >= 30);
});

test('Long highway trip with steep elevation schedules DC fast-charge stops and keeps reserve', () => {
  const flatTrip = computeEvJourneyPlan({
    vehicleName: 'Tesla Model 3 LR',
    batteryKwh: 78.1,
    batterySohPct: 95,
    baseEfficiencyWhPerKm: 142,
    peakChargeKw: 250,
    startBatteryPct: 80,
    minArrivalReservePct: 15,
    tripDistanceKm: 620,
    avgSpeedKmh: 100,
    elevationGainMeters: 100,
    elevationLossMeters: 100,
    weather: 'clear',
    traffic: 'free_flow',
    ambientTempC: 28,
    hvacOn: true,
  });

  const mountainTrip = computeEvJourneyPlan({
    vehicleName: 'Tesla Model 3 LR',
    batteryKwh: 78.1,
    batterySohPct: 95,
    baseEfficiencyWhPerKm: 142,
    peakChargeKw: 250,
    startBatteryPct: 80,
    minArrivalReservePct: 15,
    tripDistanceKm: 620,
    avgSpeedKmh: 100,
    elevationGainMeters: 1800,
    elevationLossMeters: 200,
    weather: 'monsoon',
    traffic: 'moderate',
    ambientTempC: 34,
    hvacOn: true,
  });

  assert.ok(mountainTrip.totalEnergyRequiredKwh > flatTrip.totalEnergyRequiredKwh);
  assert.ok(mountainTrip.energyBreakdown.elevationNetKwh > 5);
  assert.ok(mountainTrip.stops.length >= 1, '620 km mountain trip requires at least 1 charging stop');
  assert.ok(mountainTrip.totalChargingMinutes > 0);
  assert.ok(
    mountainTrip.providerCostComparison[0].totalTripCostInr <
      mountainTrip.providerCostComparison[3].totalTripCostInr,
    'Home AC tariff should be cheaper than Ultra-Fast DC hub'
  );
  const offPeak = mountainTrip.smartChargingWindows.find((w) => w.recommended);
  assert.ok(offPeak && offPeak.savingsVsPeakInr > 0);
});
