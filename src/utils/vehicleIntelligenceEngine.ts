import type { VehicleSpec } from '../types/platform';

export type TelemetrySourceMode = 'simulated' | 'manual_override' | 'live_bridge';

export type DigitalTwinScenarioId =
  | 'city_cruise'
  | 'highway_110'
  | 'ghat_climb'
  | 'dc_fast_charge'
  | 'low_tire_fault';

export type TwinSubsystemId =
  | 'battery_pack'
  | 'front_motor'
  | 'rear_motor'
  | 'tyres_tpms'
  | 'brakes_regen'
  | 'thermal_hvac';

export interface WheelTelemetry {
  id: 'FL' | 'FR' | 'RL' | 'RR';
  label: string;
  pressurePsi: number;
  targetPsi: number;
  brakeTempC: number;
  treadRemainingPct: number;
  status: 'nominal' | 'low_pressure' | 'critical';
}

export interface DigitalTwinTelemetry {
  timestampIso: string;
  sourceMode: TelemetrySourceMode;
  scenarioId: DigitalTwinScenarioId;
  speedKmh: number;
  powerKw: number; // positive = discharge, negative = regen/charging
  batteryPct: number;
  batterySohPct: number;
  batteryTempC: number;
  packVoltageV: number;
  motorFrontTempC: number;
  motorRearTempC: number;
  inverterTempC: number;
  cabinTempC: number;
  ambientTempC: number;
  estimatedRangeKm: number;
  efficiencyWhPerKm: number;
  regenKw: number;
  coolantFlowLpm: number;
  auxiliary12vVolts: number;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
  activeFaultCodes: string[];
}

export interface TwinScenarioPreset {
  id: DigitalTwinScenarioId;
  label: string;
  description: string;
  targetSpeedKmh: number;
  targetPowerKw: number;
  ambientTempC: number;
  batteryTempTargetC: number;
  motorTempTargetC: number;
  brakeTempTargetC: number;
  defaultFaultCodes: string[];
  tireOverridesPsi?: Partial<Record<'FL' | 'FR' | 'RL' | 'RR', number>>;
}

export const DIGITAL_TWIN_SCENARIOS: Record<DigitalTwinScenarioId, TwinScenarioPreset> = {
  city_cruise: {
    id: 'city_cruise',
    label: 'City Cruise',
    description: 'Urban stop-and-go at ~38 km/h with active regenerative braking.',
    targetSpeedKmh: 38,
    targetPowerKw: 4.5,
    ambientTempC: 28,
    batteryTempTargetC: 29,
    motorTempTargetC: 48,
    brakeTempTargetC: 42,
    defaultFaultCodes: [],
  },
  highway_110: {
    id: 'highway_110',
    label: 'Expressway 110 km/h',
    description: 'Sustained aerodynamic load at 110 km/h on Indian expressway.',
    targetSpeedKmh: 110,
    targetPowerKw: 19.2,
    ambientTempC: 33,
    batteryTempTargetC: 35,
    motorTempTargetC: 67,
    brakeTempTargetC: 55,
    defaultFaultCodes: [],
  },
  ghat_climb: {
    id: 'ghat_climb',
    label: 'Ghat Climb (High Load)',
    description: 'Steep mountain ascent with elevated inverter and motor thermal load.',
    targetSpeedKmh: 62,
    targetPowerKw: 54.0,
    ambientTempC: 34,
    batteryTempTargetC: 44,
    motorTempTargetC: 94,
    brakeTempTargetC: 88,
    defaultFaultCodes: ['P0A7F'],
  },
  dc_fast_charge: {
    id: 'dc_fast_charge',
    label: 'DC Fast Charge (150 kW)',
    description: 'Stationary high-power DC session with active liquid battery cooling.',
    targetSpeedKmh: 0,
    targetPowerKw: -135.0,
    ambientTempC: 32,
    batteryTempTargetC: 41,
    motorTempTargetC: 34,
    brakeTempTargetC: 30,
    defaultFaultCodes: [],
  },
  low_tire_fault: {
    id: 'low_tire_fault',
    label: 'Low Tyre Pressure Fault',
    description: 'Front-left TPMS slow puncture drop to 26.5 PSI with rolling drag rise.',
    targetSpeedKmh: 58,
    targetPowerKw: 8.8,
    ambientTempC: 30,
    batteryTempTargetC: 31,
    motorTempTargetC: 54,
    brakeTempTargetC: 50,
    defaultFaultCodes: ['C1A67'],
    tireOverridesPsi: { FL: 26.5 },
  },
};

export interface DtcFaultDefinition {
  code: string;
  title: string;
  subsystem: TwinSubsystemId;
  severity: 'info' | 'caution' | 'critical';
  drivability: 'Safe to Drive' | 'Service Soon' | 'Stop Safely / Inspect';
  description: string;
  possibleCauses: string[];
  recommendedAction: string;
  estimatedRepairInr: string;
}

export const EV_DTC_CATALOG: DtcFaultDefinition[] = [
  {
    code: 'P0A80',
    title: 'High-Voltage Battery Pack Capacity Deterioration',
    subsystem: 'battery_pack',
    severity: 'critical',
    drivability: 'Service Soon',
    description: 'Cell module voltage spread or internal resistance exceeds factory degradation envelope.',
    possibleCauses: [
      'Weak cell group inside HV pack module',
      'Repeated 100% DC fast charging in high ambient heat',
      'BMS cell-balancing circuit drift',
    ],
    recommendedAction: 'Schedule HV pack cell-balance scan and capacity test at authorised EV service bay.',
    estimatedRepairInr: '₹28,000 – ₹1,85,000 (warranty-covered if < 8 yrs)',
  },
  {
    code: 'P0AA6',
    title: 'Hybrid / EV Battery Voltage System Isolation Fault',
    subsystem: 'battery_pack',
    severity: 'critical',
    drivability: 'Stop Safely / Inspect',
    description: 'Reduced electrical insulation resistance detected between HV bus and vehicle chassis.',
    possibleCauses: [
      'Moisture ingress into underbody HV connector during monsoon waterlogging',
      'Damaged orange HV harness shielding',
      'Internal AC compressor or OBC insulation leak',
    ],
    recommendedAction: 'Do not drive through standing water; stop safely and arrange flatbed inspection.',
    estimatedRepairInr: '₹12,000 – ₹45,000',
  },
  {
    code: 'P0A7F',
    title: 'Battery / Drive Unit Thermal Derating Active',
    subsystem: 'thermal_hvac',
    severity: 'caution',
    drivability: 'Safe to Drive',
    description: 'Sustained high kW load elevated pack or stator temperature; power output temporarily moderated.',
    possibleCauses: [
      'Prolonged steep uphill climb in > 35°C ambient air',
      'Partially blocked radiator condenser fins or low glycol coolant flow',
      'Chiller valve stuck in cabin-only loop',
    ],
    recommendedAction: 'Reduce sustained load for 5 minutes and inspect coolant reservoir level once cool.',
    estimatedRepairInr: '₹3,500 – ₹16,000 (coolant flush / pump)',
  },
  {
    code: 'U0100',
    title: 'Lost CAN Communication with Drive Inverter (VCU)',
    subsystem: 'rear_motor',
    severity: 'critical',
    drivability: 'Stop Safely / Inspect',
    description: 'Vehicle Control Unit missed consecutive heartbeat frames from traction inverter.',
    possibleCauses: [
      'Loose CAN-H / CAN-L termination connector',
      'Low 12V auxiliary rail causing ECU brownout',
      'Inverter gate-driver firmware lockup',
    ],
    recommendedAction: 'Pull over safely, verify 12V battery voltage, and run full ECU power-cycle / tow if persistent.',
    estimatedRepairInr: '₹6,500 – ₹38,000',
  },
  {
    code: 'C0035',
    title: 'Front Wheel Speed Sensor / Regen Blending Fault',
    subsystem: 'brakes_regen',
    severity: 'caution',
    drivability: 'Service Soon',
    description: 'Intermittent wheel speed tone-ring signal; regenerative braking and ABS/ESP reduced.',
    possibleCauses: [
      'Debris or metallic dust on wheel hub magnetic encoder',
      'Damaged wheel-arch sensor wire after pothole impact',
      'Faulty Hall-effect wheel speed sensor',
    ],
    recommendedAction: 'Expect longer stopping distances without full regen; inspect wheel hub sensor soon.',
    estimatedRepairInr: '₹4,200 – ₹9,500',
  },
  {
    code: 'C1A67',
    title: 'TPMS Front-Left Low Tyre Pressure Alert',
    subsystem: 'tyres_tpms',
    severity: 'caution',
    drivability: 'Service Soon',
    description: 'Front-left tyre pressure dropped more than 18% below cold target (35–42 PSI).',
    possibleCauses: [
      'Slow nail/screw puncture in tread shoulder',
      'Leaking valve stem core or rim bead',
      'Rapid ambient temperature drop without reinflation',
    ],
    recommendedAction: 'Inflate to manufacturer cold PSI and inspect tread for puncture before highway driving.',
    estimatedRepairInr: '₹350 – ₹2,500 (patch) / ₹14,000 (tyre)',
  },
  {
    code: 'P0562',
    title: '12V Auxiliary Low-Voltage System Warning',
    subsystem: 'thermal_hvac',
    severity: 'caution',
    drivability: 'Service Soon',
    description: 'Low-voltage bus measured below 11.8V; DC-DC converter or 12V battery aging detected.',
    possibleCauses: [
      'Aging 12V AGM or Li-ion auxiliary battery (> 36 months)',
      'Parasitic accessory draw while parked',
      'DC-DC buck converter output drop',
    ],
    recommendedAction: 'Replace 12V auxiliary battery proactively to avoid contactor lock-out.',
    estimatedRepairInr: '₹7,500 – ₹14,500',
  },
];

export function lookupDtcFault(code: string): DtcFaultDefinition | null {
  const normalized = code.trim().toUpperCase();
  return EV_DTC_CATALOG.find((d) => d.code === normalized) ?? null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wheelStatus(psi: number, targetPsi: number): WheelTelemetry['status'] {
  const ratio = psi / Math.max(1, targetPsi);
  if (ratio < 0.78) return 'critical';
  if (ratio < 0.89) return 'low_pressure';
  return 'nominal';
}

export function createInitialDigitalTwinTelemetry(params: {
  vehicle?: VehicleSpec | null;
  scenarioId?: DigitalTwinScenarioId;
  batteryPct?: number;
  batterySohPct?: number;
}): DigitalTwinTelemetry {
  const scenarioId = params.scenarioId ?? 'city_cruise';
  const preset = DIGITAL_TWIN_SCENARIOS[scenarioId];
  const batteryPct = clamp(params.batteryPct ?? 82, 5, 100);
  const batterySohPct = clamp(params.batterySohPct ?? 96, 60, 100);
  const batteryKwh = params.vehicle?.batteryKwh ?? 78.1;
  const baseWhPerKm = params.vehicle?.efficiencyWhPerKm ?? 148;
  const targetPsi = 38;

  const usableKwh = batteryKwh * (batterySohPct / 100) * (batteryPct / 100);
  const estimatedRangeKm = Math.round((usableKwh * 1000) / Math.max(100, baseWhPerKm));

  const buildWheel = (id: 'FL' | 'FR' | 'RL' | 'RR', label: string, psiOffset: number): WheelTelemetry => {
    const psi = Number((preset.tireOverridesPsi?.[id] ?? targetPsi + psiOffset).toFixed(1));
    return {
      id,
      label,
      pressurePsi: psi,
      targetPsi,
      brakeTempC: preset.brakeTempTargetC + (id.startsWith('F') ? 4 : -3),
      treadRemainingPct: 84,
      status: wheelStatus(psi, targetPsi),
    };
  };

  const nominalVoltage = (params.vehicle?.peakChargeKw ?? 175) >= 220 ? 400 : 355;

  return {
    timestampIso: new Date().toISOString(),
    sourceMode: 'simulated',
    scenarioId,
    speedKmh: preset.targetSpeedKmh,
    powerKw: preset.targetPowerKw,
    batteryPct,
    batterySohPct,
    batteryTempC: preset.batteryTempTargetC,
    packVoltageV: Number((nominalVoltage * (0.9 + (batteryPct / 100) * 0.14)).toFixed(1)),
    motorFrontTempC: Math.round(preset.motorTempTargetC * 0.88),
    motorRearTempC: preset.motorTempTargetC,
    inverterTempC: Math.round(preset.motorTempTargetC * 0.82),
    cabinTempC: 22.0,
    ambientTempC: preset.ambientTempC,
    estimatedRangeKm,
    efficiencyWhPerKm: baseWhPerKm,
    regenKw: scenarioId === 'city_cruise' ? 6.4 : scenarioId === 'dc_fast_charge' ? 0 : 2.2,
    coolantFlowLpm: preset.batteryTempTargetC > 38 ? 14.2 : 7.8,
    auxiliary12vVolts: 13.8,
    wheels: [
      buildWheel('FL', 'Front Left', 0.2),
      buildWheel('FR', 'Front Right', -0.1),
      buildWheel('RL', 'Rear Left', 0.0),
      buildWheel('RR', 'Rear Right', -0.3),
    ],
    activeFaultCodes: [...preset.defaultFaultCodes],
  };
}

/**
 * Advances simulated Digital Twin physics smoothly by `dtSec` seconds.
 * Pure, deterministic given `phaseSec` (no Math.random), making it 100% unit-testable.
 */
export function stepDigitalTwinTelemetry(
  prev: DigitalTwinTelemetry,
  params: {
    dtSec: number;
    phaseSec: number;
    vehicle?: VehicleSpec | null;
    ambientTempOverrideC?: number;
    acLoadOn?: boolean;
  }
): DigitalTwinTelemetry {
  const dt = clamp(params.dtSec, 0.1, 5);
  const preset = DIGITAL_TWIN_SCENARIOS[prev.scenarioId];
  const batteryKwh = params.vehicle?.batteryKwh ?? 78.1;
  const baseWhPerKm = params.vehicle?.efficiencyWhPerKm ?? 148;
  const ambientTempC = params.ambientTempOverrideC ?? prev.ambientTempC;
  const acLoadKw = params.acLoadOn === false ? 0.3 : 1.4;

  // Deterministic micro-oscillation mimicking real road undulations & BMS sampling jitter
  const wave = Math.sin(params.phaseSec * 0.7);
  const wave2 = Math.cos(params.phaseSec * 0.43);

  const speedTarget =
    prev.scenarioId === 'dc_fast_charge'
      ? 0
      : clamp(preset.targetSpeedKmh + wave * (prev.scenarioId === 'city_cruise' ? 8 : 4), 0, 210);
  const nextSpeed = Number((prev.speedKmh + (speedTarget - prev.speedKmh) * Math.min(1, dt * 0.55)).toFixed(1));

  // Under-inflated tyre increases rolling resistance power draw
  const lowTireCount = prev.wheels.filter((w) => w.status !== 'nominal').length;
  const rollingDragPenaltyKw = lowTireCount * 1.35;

  // Charging taper above 80% SoC during DC fast charging
  let targetPowerKw: number;
  if (prev.scenarioId === 'dc_fast_charge') {
    const peakCharge = Math.min(params.vehicle?.peakChargeKw ?? 150, 180);
    const taperFactor = prev.batteryPct > 80 ? Math.max(0.28, 1 - (prev.batteryPct - 80) * 0.036) : 1.0;
    targetPowerKw = -(peakCharge * taperFactor);
  } else {
    const waveAmp = prev.scenarioId === 'city_cruise' ? 0.85 : 2.1;
    targetPowerKw = Math.max(
      1.5,
      preset.targetPowerKw + acLoadKw + rollingDragPenaltyKw + wave * waveAmp
    );
  }
  const nextPowerKw = Number(
    (prev.powerKw + (targetPowerKw - prev.powerKw) * Math.min(1, dt * 0.5)).toFixed(1)
  );

  // Energy integration (accelerated slightly in simulation so user sees gradual % movement, bounded realistically)
  const effectivePackKwh = Math.max(20, batteryKwh * (prev.batterySohPct / 100));
  const deltaKwh = (nextPowerKw * dt) / 3600;
  const nextBatteryPct = Number(
    clamp(prev.batteryPct - (deltaKwh / effectivePackKwh) * 100, 4, 100).toFixed(2)
  );

  // Thermal dynamics: battery heats under high |kW| and ambient heat, cooled by glycol loop
  const thermalLoadC = Math.abs(nextPowerKw) * 0.09 + Math.max(0, ambientTempC - 26) * 0.35;
  const battTarget = clamp(preset.batteryTempTargetC + thermalLoadC * 0.35 + wave2 * 0.6, 12, 56);
  const nextBattTemp = Number(
    (prev.batteryTempC + (battTarget - prev.batteryTempC) * Math.min(1, dt * 0.22)).toFixed(1)
  );

  const motorLoadC = Math.max(0, nextPowerKw) * 0.42 + (nextSpeed > 90 ? 8 : 0);
  const motorRearTarget = clamp(
    (prev.scenarioId === 'dc_fast_charge' ? ambientTempC + 3 : preset.motorTempTargetC) +
      motorLoadC * 0.25 +
      wave * 1.4,
    22,
    118
  );
  const nextMotorRearTemp = Number(
    (prev.motorRearTempC + (motorRearTarget - prev.motorRearTempC) * Math.min(1, dt * 0.25)).toFixed(1)
  );
  const nextMotorFrontTemp = Number(
    (
      prev.motorFrontTempC +
      (motorRearTarget * 0.87 - prev.motorFrontTempC) * Math.min(1, dt * 0.25)
    ).toFixed(1)
  );
  const nextInverterTemp = Number(
    (
      prev.inverterTempC +
      (Math.max(nextBattTemp + 5, nextMotorRearTemp * 0.84) - prev.inverterTempC) *
        Math.min(1, dt * 0.25)
    ).toFixed(1)
  );

  const nextCoolantFlow = Number(
    clamp(5.5 + Math.max(0, nextBattTemp - 28) * 0.48 + Math.max(0, nextMotorRearTemp - 55) * 0.12, 4.5, 19.5).toFixed(1)
  );

  const nextWheels = prev.wheels.map((w, idx) => {
    // Tire pressure rises slightly (~0.1 PSI per °C) as speed warms carcass
    const thermalDeltaPsi = nextSpeed > 70 ? 0.35 : nextSpeed > 25 ? 0.15 : 0;
    const basePsi = preset.tireOverridesPsi?.[w.id] ?? w.targetPsi + (idx === 0 ? 0.2 : idx === 3 ? -0.3 : 0);
    const desiredPsi =
      prev.activeFaultCodes.includes('C1A67') && w.id === 'FL'
        ? Math.min(basePsi, 26.5)
        : basePsi + thermalDeltaPsi;
    const nextPsi = Number((w.pressurePsi + (desiredPsi - w.pressurePsi) * Math.min(1, dt * 0.35)).toFixed(1));
    const brakeTarget = clamp(
      preset.brakeTempTargetC + (w.id.startsWith('F') ? 5 : -2) + (nextSpeed > 80 ? 8 : 0),
      24,
      145
    );
    const nextBrakeTemp = Number(
      (w.brakeTempC + (brakeTarget - w.brakeTempC) * Math.min(1, dt * 0.2)).toFixed(1)
    );
    return {
      ...w,
      pressurePsi: nextPsi,
      brakeTempC: nextBrakeTemp,
      status: wheelStatus(nextPsi, w.targetPsi),
    };
  }) as [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];

  const instantWhPerKm =
    nextSpeed >= 12 && nextPowerKw > 0
      ? clamp(Math.round((nextPowerKw * 1000) / nextSpeed), 95, 360)
      : baseWhPerKm;
  const smoothWhPerKm = Math.round(prev.efficiencyWhPerKm * 0.72 + instantWhPerKm * 0.28);
  const usableKwhRemaining = effectivePackKwh * (nextBatteryPct / 100);
  const estimatedRangeKm = Math.max(0, Math.round((usableKwhRemaining * 1000) / Math.max(105, smoothWhPerKm)));

  const nominalVoltage = (params.vehicle?.peakChargeKw ?? 175) >= 220 ? 400 : 355;
  const packVoltageV = Number(
    (nominalVoltage * (0.9 + (nextBatteryPct / 100) * 0.14) - nextPowerKw * 0.08).toFixed(1)
  );

  const regenKw =
    prev.scenarioId === 'dc_fast_charge'
      ? 0
      : Number(clamp(wave < -0.25 ? Math.abs(wave) * 18 : 2.4 + Math.max(0, -wave2) * 3.2, 0, 48).toFixed(1));

  return {
    ...prev,
    timestampIso: new Date().toISOString(),
    speedKmh: nextSpeed,
    powerKw: nextPowerKw,
    batteryPct: nextBatteryPct,
    batteryTempC: nextBattTemp,
    packVoltageV,
    motorFrontTempC: nextMotorFrontTemp,
    motorRearTempC: nextMotorRearTemp,
    inverterTempC: nextInverterTemp,
    ambientTempC,
    estimatedRangeKm,
    efficiencyWhPerKm: smoothWhPerKm,
    regenKw,
    coolantFlowLpm: nextCoolantFlow,
    auxiliary12vVolts: prev.activeFaultCodes.includes('P0562') ? 11.4 : 13.8,
    wheels: nextWheels,
  };
}

// ============================================================================
// BATTERY HEALTH INTELLIGENCE (SOH & DEGRADATION ANALYTICS)
// ============================================================================

export type BatteryChemistry = 'LFP' | 'NMC';

export interface BatteryHealthInput {
  chemistry: BatteryChemistry;
  ratedCapacityKwh: number;
  odometerKm: number;
  vehicleAgeMonths: number;
  dcFastChargePct: number; // 0..100 % of sessions on DC fast charging
  chargeLimitPct: 80 | 90 | 100;
  avgAmbientTempC: number;
  efficiencyWhPerKm: number;
}

export interface BatteryDegradationPoint {
  year: number;
  odometerKm: number;
  currentHabitSohPct: number;
  optimizedHabitSohPct: number;
}

export interface BatteryHealthResult {
  estimatedSohPct: number;
  remainingCapacityKwh: number;
  lostCapacityKwh: number;
  estimatedFullCycles: number;
  calendarLossPct: number;
  cycleLossPct: number;
  thermalFastChargePenaltyPct: number;
  cellImbalanceMv: number;
  warrantyStatus: 'Within 8-Yr / 70% Warranty Band' | 'Approaching Warranty Threshold' | 'Below 70% Warranty Floor';
  healthTier: 'Excellent' | 'Healthy' | 'Monitor' | 'Degraded';
  projectedYearsTo70Pct: number;
  projectionCurve: BatteryDegradationPoint[];
  recommendations: string[];
  modelDisclaimer: string;
}

function computeSohAtState(input: {
  chemistry: BatteryChemistry;
  ratedCapacityKwh: number;
  odometerKm: number;
  ageYears: number;
  dcFastChargePct: number;
  chargeLimitPct: 80 | 90 | 100;
  avgAmbientTempC: number;
  efficiencyWhPerKm: number;
}): {
  sohPct: number;
  calendarLossPct: number;
  cycleLossPct: number;
  thermalFastChargePenaltyPct: number;
  cycles: number;
} {
  const {
    chemistry,
    ratedCapacityKwh,
    odometerKm,
    ageYears,
    dcFastChargePct,
    chargeLimitPct,
    avgAmbientTempC,
    efficiencyWhPerKm,
  } = input;

  const totalKwhThroughput = (odometerKm * efficiencyWhPerKm) / 1000;
  const cycles = totalKwhThroughput / Math.max(20, ratedCapacityKwh);

  // Empirical semi-physical EV degradation coefficients (square-root SEI calendar growth + cycle fatigue)
  const calCoeff = chemistry === 'LFP' ? 1.45 : 1.9;
  const cycPer1000 = chemistry === 'LFP' ? 4.4 : 7.6;

  // High-temp Arrhenius acceleration above 25°C
  const tempMultiplier = avgAmbientTempC > 25 ? 1 + (avgAmbientTempC - 25) * 0.022 : 1.0;

  // High-voltage charge ceiling stress (NMC much more sensitive to sitting at 100% SoC than LFP)
  const limitMultiplier =
    chargeLimitPct === 100
      ? chemistry === 'NMC'
        ? 1.24
        : 1.06
      : chargeLimitPct === 90
      ? chemistry === 'NMC'
        ? 1.09
        : 1.02
      : 0.94;

  const calendarLossPct = Number(
    (calCoeff * Math.sqrt(Math.max(0, ageYears)) * tempMultiplier * limitMultiplier).toFixed(2)
  );
  const cycleLossPct = Number(((cycles / 1000) * cycPer1000 * limitMultiplier).toFixed(2));
  const thermalFastChargePenaltyPct = Number(
    (
      (dcFastChargePct / 100) *
      (cycles / 1000) *
      (chemistry === 'LFP' ? 2.4 : 4.2) *
      tempMultiplier
    ).toFixed(2)
  );

  const totalLoss = calendarLossPct + cycleLossPct + thermalFastChargePenaltyPct;
  const sohPct = Number(clamp(100 - totalLoss, 58, 100).toFixed(1));
  return {
    sohPct,
    calendarLossPct,
    cycleLossPct,
    thermalFastChargePenaltyPct,
    cycles: Math.round(cycles),
  };
}

export function evaluateBatteryHealthIntelligence(input: BatteryHealthInput): BatteryHealthResult {
  const ageYears = Math.max(0.1, input.vehicleAgeMonths / 12);
  const annualKm = Math.max(6000, Math.min(45000, input.odometerKm / Math.max(0.5, ageYears)));

  const current = computeSohAtState({
    chemistry: input.chemistry,
    ratedCapacityKwh: input.ratedCapacityKwh,
    odometerKm: input.odometerKm,
    ageYears,
    dcFastChargePct: input.dcFastChargePct,
    chargeLimitPct: input.chargeLimitPct,
    avgAmbientTempC: input.avgAmbientTempC,
    efficiencyWhPerKm: input.efficiencyWhPerKm,
  });

  const remainingCapacityKwh = Number(
    ((input.ratedCapacityKwh * current.sohPct) / 100).toFixed(1)
  );
  const lostCapacityKwh = Number((input.ratedCapacityKwh - remainingCapacityKwh).toFixed(1));

  // Build 0..8 year projection comparing current habits vs optimized 80% / low-DC habit
  const projectionCurve: BatteryDegradationPoint[] = [];
  for (let yr = 0; yr <= 8; yr++) {
    const kmAtYear = Math.round(yr * annualKm);
    const curYr = computeSohAtState({
      chemistry: input.chemistry,
      ratedCapacityKwh: input.ratedCapacityKwh,
      odometerKm: kmAtYear,
      ageYears: yr,
      dcFastChargePct: input.dcFastChargePct,
      chargeLimitPct: input.chargeLimitPct,
      avgAmbientTempC: input.avgAmbientTempC,
      efficiencyWhPerKm: input.efficiencyWhPerKm,
    });
    const optYr = computeSohAtState({
      chemistry: input.chemistry,
      ratedCapacityKwh: input.ratedCapacityKwh,
      odometerKm: kmAtYear,
      ageYears: yr,
      dcFastChargePct: Math.min(input.dcFastChargePct, 15),
      chargeLimitPct: 80,
      avgAmbientTempC: Math.min(input.avgAmbientTempC, 28),
      efficiencyWhPerKm: input.efficiencyWhPerKm,
    });
    projectionCurve.push({
      year: yr,
      odometerKm: kmAtYear,
      currentHabitSohPct: curYr.sohPct,
      optimizedHabitSohPct: optYr.sohPct,
    });
  }

  const annualLossRate = Math.max(0.8, (100 - current.sohPct) / Math.max(0.5, ageYears));
  const projectedYearsTo70Pct = Number(
    clamp((current.sohPct - 70) / annualLossRate, 0, 22).toFixed(1)
  );

  const cellImbalanceMv = Math.round(
    clamp(8 + (100 - current.sohPct) * 2.1 + (input.dcFastChargePct > 50 ? 6 : 0), 6, 85)
  );

  const healthTier: BatteryHealthResult['healthTier'] =
    current.sohPct >= 92
      ? 'Excellent'
      : current.sohPct >= 84
      ? 'Healthy'
      : current.sohPct >= 75
      ? 'Monitor'
      : 'Degraded';

  const warrantyStatus: BatteryHealthResult['warrantyStatus'] =
    current.sohPct < 70
      ? 'Below 70% Warranty Floor'
      : current.sohPct < 76
      ? 'Approaching Warranty Threshold'
      : 'Within 8-Yr / 70% Warranty Band';

  const recommendations: string[] = [];
  if (input.chemistry === 'NMC' && input.chargeLimitPct === 100) {
    recommendations.push(
      'Set daily AC charge ceiling to 80% on NMC cells; reserve 100% strictly for long-distance departure.'
    );
  } else if (input.chemistry === 'LFP' && input.chargeLimitPct < 100) {
    recommendations.push(
      'LFP packs benefit from a 100% AC calibration charge once per week so the BMS stays accurately balanced.'
    );
  }
  if (input.dcFastChargePct > 35) {
    recommendations.push(
      `DC fast charging accounts for ${input.dcFastChargePct}% of sessions — shifting routine top-ups to 7.4 kW AC reduces thermal cathode stress.`
    );
  }
  if (input.avgAmbientTempC >= 34) {
    recommendations.push(
      'Park in shade during peak afternoon heat and pre-condition the pack before DC fast charging.'
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(
      'Charging and thermal habits are within optimal longevity bounds — projected to remain well above 80% SOH past 8 years.'
    );
  }

  return {
    estimatedSohPct: current.sohPct,
    remainingCapacityKwh,
    lostCapacityKwh,
    estimatedFullCycles: current.cycles,
    calendarLossPct: current.calendarLossPct,
    cycleLossPct: current.cycleLossPct,
    thermalFastChargePenaltyPct: current.thermalFastChargePenaltyPct,
    cellImbalanceMv,
    warrantyStatus,
    healthTier,
    projectedYearsTo70Pct,
    projectionCurve,
    recommendations,
    modelDisclaimer:
      'Semi-empirical electrochemical aging model (±3.5% SOH uncertainty). Connect OBD-II / BMS telemetry for cell-level ground truth.',
  };
}

// ============================================================================
// DRIVING BEHAVIOUR INTELLIGENCE
// ============================================================================

export interface DrivingBehaviourInput {
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  harshAccelEventsPer100Km: number;
  harshBrakeEventsPer100Km: number;
  regenSharePct: number; // % of braking energy captured by regen
  corneringPeakG: number;
  actualWhPerKm: number;
  ratedWhPerKm: number;
}

export interface DrivingBehaviourAnalysis {
  overallEfficiencyIndex: number; // 0..100 transparent weighted composite
  profileLabel: 'Eco Precision' | 'Balanced Touring' | 'Spirited Dynamic';
  accelerationScore: number;
  brakingRegenScore: number;
  corneringStabilityScore: number;
  aerodynamicSpeedScore: number;
  estimatedRangeGainPct: number;
  coachingTips: string[];
}

export function analyzeDrivingBehaviour(input: DrivingBehaviourInput): DrivingBehaviourAnalysis {
  const accelerationScore = Math.round(clamp(100 - input.harshAccelEventsPer100Km * 5.2, 25, 100));
  const brakingRegenScore = Math.round(
    clamp(input.regenSharePct * 0.72 + (100 - input.harshBrakeEventsPer100Km * 6.5) * 0.35, 25, 100)
  );
  const corneringStabilityScore = Math.round(
    clamp(100 - Math.max(0, input.corneringPeakG - 0.28) * 145, 30, 100)
  );
  const speedPenalty =
    Math.max(0, input.avgSpeedKmh - 82) * 0.75 + Math.max(0, input.maxSpeedKmh - 115) * 0.45;
  const aerodynamicSpeedScore = Math.round(clamp(100 - speedPenalty, 30, 100));

  const efficiencyRatio = input.ratedWhPerKm / Math.max(85, input.actualWhPerKm);
  const efficiencyBonus = clamp((efficiencyRatio - 1) * 35, -14, 14);

  const overallEfficiencyIndex = Math.round(
    clamp(
      accelerationScore * 0.28 +
        brakingRegenScore * 0.3 +
        corneringStabilityScore * 0.17 +
        aerodynamicSpeedScore * 0.25 +
        efficiencyBonus * 0.4,
      20,
      100
    )
  );

  const profileLabel: DrivingBehaviourAnalysis['profileLabel'] =
    overallEfficiencyIndex >= 82
      ? 'Eco Precision'
      : overallEfficiencyIndex >= 64
      ? 'Balanced Touring'
      : 'Spirited Dynamic';

  const estimatedRangeGainPct = Number(
    clamp((92 - overallEfficiencyIndex) * 0.35, 0, 22).toFixed(1)
  );

  const coachingTips: string[] = [];
  if (input.harshAccelEventsPer100Km > 5) {
    coachingTips.push(
      'Feather throttle launches below 40 km/h — smoothing peak torque transients saves 6–10% city energy.'
    );
  }
  if (input.regenSharePct < 70 || input.harshBrakeEventsPer100Km > 4) {
    coachingTips.push(
      'Lift off earlier approaching junctions so one-pedal regen recaptures kinetic energy instead of friction pads.'
    );
  }
  if (input.avgSpeedKmh > 92 || input.maxSpeedKmh > 120) {
    coachingTips.push(
      'Aerodynamic drag scales with speed squared — cruising at 90–95 km/h instead of 115 km/h extends highway range ~16%.'
    );
  }
  if (input.corneringPeakG > 0.48) {
    coachingTips.push(
      `Peak lateral load (${input.corneringPeakG.toFixed(2)}g) accelerates front-outer tyre shoulder wear on heavy EV packs.`
    );
  }
  if (coachingTips.length === 0) {
    coachingTips.push(
      'Smooth throttle modulation and strong regen recapture — driving efficiency is already near optimal.'
    );
  }

  return {
    overallEfficiencyIndex,
    profileLabel,
    accelerationScore,
    brakingRegenScore,
    corneringStabilityScore,
    aerodynamicSpeedScore,
    estimatedRangeGainPct,
    coachingTips,
  };
}

// ============================================================================
// PREDICTIVE COMPONENT FAILURE MATRIX (EXTENDED WITH THERMAL & INVERTER)
// ============================================================================

export interface PredictiveFailureItem {
  subsystem: TwinSubsystemId;
  component: string;
  rulPct: number;
  riskTier: 'Nominal' | 'Monitor' | 'Action Soon';
  confidenceBandPct: number;
  primaryDriver: string;
  nextAction: string;
}

export function evaluatePredictiveComponentFailures(params: {
  sohPct: number;
  telemetry: DigitalTwinTelemetry;
  odometerKm: number;
  regenSharePct: number;
}): PredictiveFailureItem[] {
  const { sohPct, telemetry, odometerKm, regenSharePct } = params;
  const hasFault = (sub: TwinSubsystemId) =>
    telemetry.activeFaultCodes.some((c) => lookupDtcFault(c)?.subsystem === sub);

  const minTirePsi = Math.min(...telemetry.wheels.map((w) => w.pressurePsi));
  const avgBrakeTemp =
    telemetry.wheels.reduce((sum, w) => sum + w.brakeTempC, 0) / telemetry.wheels.length;

  const battRul = clamp(Math.round(((sohPct - 70) / 30) * 100), 8, 100);
  const motorRul = clamp(
    Math.round(100 - odometerKm / 3200 - Math.max(0, telemetry.motorRearTempC - 75) * 0.6),
    18,
    100
  );
  const brakeRul = clamp(
    Math.round(100 - (odometerKm / (regenSharePct >= 70 ? 110000 : 70000)) * 100 - Math.max(0, avgBrakeTemp - 95) * 0.3),
    15,
    100
  );
  const tireRul = clamp(
    Math.round(100 - ((odometerKm % 42000) / 42000) * 100 - (minTirePsi < 31 ? 22 : 0)),
    12,
    100
  );
  const coolantRul = clamp(
    Math.round(100 - (odometerKm / 90000) * 100 - (telemetry.batteryTempC > 43 ? 12 : 0)),
    20,
    100
  );

  const tierOf = (rul: number, faulted: boolean): PredictiveFailureItem['riskTier'] => {
    if (faulted || rul < 30) return 'Action Soon';
    if (rul < 60) return 'Monitor';
    return 'Nominal';
  };

  return [
    {
      subsystem: 'battery_pack',
      component: 'HV Traction Battery Pack',
      rulPct: battRul,
      riskTier: tierOf(battRul, hasFault('battery_pack')),
      confidenceBandPct: 12,
      primaryDriver: `SOH ${sohPct}% · Pack ${telemetry.batteryTempC}°C`,
      nextAction: hasFault('battery_pack')
        ? 'Active HV DTC detected — run BMS cell-balance diagnostics.'
        : 'Continue routine thermal & 80% daily charge management.',
    },
    {
      subsystem: 'rear_motor',
      component: 'Traction Motor & Inverter',
      rulPct: motorRul,
      riskTier: tierOf(motorRul, hasFault('rear_motor') || hasFault('front_motor')),
      confidenceBandPct: 15,
      primaryDriver: `Stator ${telemetry.motorRearTempC}°C · Inverter ${telemetry.inverterTempC}°C`,
      nextAction:
        telemetry.motorRearTempC > 88
          ? 'Elevated stator heat under load — verify inverter coolant flow.'
          : 'Gearbox oil check at 80,000 km; bearings nominal.',
    },
    {
      subsystem: 'brakes_regen',
      component: 'Friction Brakes & Regen Actuator',
      rulPct: brakeRul,
      riskTier: tierOf(brakeRul, hasFault('brakes_regen')),
      confidenceBandPct: 18,
      primaryDriver: `Regen share ${regenSharePct}% · Avg rotor ${Math.round(avgBrakeTemp)}°C`,
      nextAction: hasFault('brakes_regen')
        ? 'Wheel speed / regen blending fault active — inspect hub sensor.'
        : 'Annual caliper slide-pin lubrication recommended in monsoon climates.',
    },
    {
      subsystem: 'tyres_tpms',
      component: 'EV Low-Rolling-Resistance Tyres',
      rulPct: tireRul,
      riskTier: tierOf(tireRul, hasFault('tyres_tpms') || minTirePsi < 31),
      confidenceBandPct: 14,
      primaryDriver: `Min TPMS ${minTirePsi.toFixed(1)} PSI · Odo ${odometerKm.toLocaleString()} km`,
      nextAction:
        minTirePsi < 31
          ? `Low pressure (${minTirePsi.toFixed(1)} PSI) detected — inspect for puncture & reinflate.`
          : 'Rotate tyres every 10,000 km for even EV torque wear.',
    },
    {
      subsystem: 'thermal_hvac',
      component: 'Battery Thermal & Coolant Loop',
      rulPct: coolantRul,
      riskTier: tierOf(coolantRul, hasFault('thermal_hvac')),
      confidenceBandPct: 16,
      primaryDriver: `Flow ${telemetry.coolantFlowLpm} L/min · 12V ${telemetry.auxiliary12vVolts.toFixed(1)}V`,
      nextAction:
        telemetry.auxiliary12vVolts < 12.2
          ? '12V auxiliary voltage low — test auxiliary battery before contactor lock-out.'
          : 'Check dielectric glycol coolant purity at next major service.',
    },
  ];
}
