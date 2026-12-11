import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDeterministicAdvisorReply } from './advisor.ts';
import type { VehicleRecord } from './db.ts';

const SAMPLE_VEHICLES: VehicleRecord[] = [
  {
    id: 'tesla-model-3-rwd',
    make: 'Tesla',
    model: 'Model 3',
    trim: 'Long Range RWD',
    year: 2025,
    bodyStyle: 'sedan',
    priceInrLakhs: 54.0,
    priceUsd: 42490,
    priceStatus: 'estimated_import_inr',
    availabilityIndia: 'import_only_not_launched',
    specSourceName: 'Tesla Official Specs',
    specSourceUrl: 'https://www.tesla.com',
    verifiedDate: '2025-02-01',
    rangeTestCycle: 'WLTP',
    glbModelUrl: null,
    wltpRangeKm: 702,
    realWorldRangeKm: 560,
    batteryKwh: 79.0,
    peakChargeKw: 250,
    zeroToHundredSec: 5.2,
    topSpeedKmh: 201,
    powerHp: 283,
    drivetrain: 'RWD',
    adasLevel: 'Autopilot L2',
    autopilotFeatures: ['Traffic-Aware Cruise', 'Autosteer'],
    defaultColorHex: '#38BDF8',
    efficiencyWhPerKm: 138,
    summary: 'High-efficiency electric sedan.',
    viewsCount: 120,
    isFeatured: true,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
  {
    id: 'tata-nexon-ev-45',
    make: 'Tata',
    model: 'Nexon.ev',
    trim: 'Empowered + LR 45',
    year: 2025,
    bodyStyle: 'suv',
    priceInrLakhs: 16.99,
    priceUsd: 20400,
    priceStatus: 'official_india_ex_showroom',
    availabilityIndia: 'available_india',
    specSourceName: 'Tata.ev Official',
    specSourceUrl: 'https://ev.tatamotors.com',
    verifiedDate: '2025-02-01',
    rangeTestCycle: 'ARAI',
    glbModelUrl: null,
    wltpRangeKm: 489,
    realWorldRangeKm: 365,
    batteryKwh: 45.0,
    peakChargeKw: 60,
    zeroToHundredSec: 8.9,
    topSpeedKmh: 150,
    powerHp: 143,
    drivetrain: 'RWD',
    adasLevel: 'L1 Alerts',
    autopilotFeatures: ['Hill Descent', 'ESP'],
    defaultColorHex: '#10B981',
    efficiencyWhPerKm: 145,
    summary: 'Compact Indian electric SUV.',
    viewsCount: 95,
    isFeatured: false,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  },
];

test('advisor resolves known EV DTC codes deterministically with repair guidance', () => {
  const res = generateDeterministicAdvisorReply({
    question: 'Explain DTC P0A80 fault and drivability action',
    history: [],
    vehicles: SAMPLE_VEHICLES,
    context: { selectedVehicleId: 'tesla-model-3-rwd', batteryTempC: 45 },
  });

  assert.equal(res.ruleCategory, 'dtc_diagnostics');
  assert.equal(res.dtcCode, 'P0A80');
  assert.match(res.reply, /High-Voltage Battery Pack Capacity Deterioration/i);
  assert.match(res.reply, /45°C > 43°C/);
});

test('advisor computes deterministic physics range and DC fast-charge time from speed & temp', () => {
  const res = generateDeterministicAdvisorReply({
    question: 'Estimate real range for Model 3 at 100 km/h in 38°C with AC on at 80%',
    history: [],
    vehicles: SAMPLE_VEHICLES,
    context: { selectedVehicleId: 'tesla-model-3-rwd' },
  });

  assert.equal(res.ruleCategory, 'range_and_charging');
  assert.match(res.reply, /Estimated Range:/);
  assert.match(res.reply, /Wh\/km/);
  assert.match(res.reply, /20%→80% DC Fast Charge:/);
});

test('advisor performs objective side-by-side comparison across catalog vehicles', () => {
  const res = generateDeterministicAdvisorReply({
    question: 'Compare Tesla Model 3 vs Tata Nexon.ev',
    history: [],
    vehicles: SAMPLE_VEHICLES,
  });

  assert.equal(res.ruleCategory, 'vehicle_comparison');
  assert.equal(res.matchedVehicleIds.length, 2);
  assert.match(res.reply, /Objective Category Winners:/);
  assert.match(res.reply, /Longest Real-World Range/);
});

test('advisor forecasts scheduled EV maintenance at specified odometer reading', () => {
  const res = generateDeterministicAdvisorReply({
    question: 'What maintenance is due at 40,000 km during monsoon conditions?',
    history: [],
    vehicles: SAMPLE_VEHICLES,
    context: { selectedVehicleId: 'tata-nexon-ev-45' },
  });

  assert.equal(res.ruleCategory, 'maintenance_forecast');
  assert.match(res.reply, /40,000 km/);
  assert.match(res.reply, /Health Score:/);
});

test('advisor filters catalog deterministically by INR Lakhs budget', () => {
  const res = generateDeterministicAdvisorReply({
    question: 'Recommend an EV available in India under ₹25L',
    history: [],
    vehicles: SAMPLE_VEHICLES,
  });

  assert.equal(res.ruleCategory, 'catalog_filter');
  assert.deepEqual(res.matchedVehicleIds, ['tata-nexon-ev-45']);
  assert.match(res.reply, /Nexon\.ev/);
});
