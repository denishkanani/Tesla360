// ============================================================================
// TESLA360 ENGINEERING LAB — PURE PHYSICS, V2X & SYNTHETIC CAN IDS ENGINES
// ============================================================================

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

// ----------------------------------------------------------------------------
// 1. EV MOTOR TORQUE-SPEED & POWER ENVELOPE SIMULATION
// ----------------------------------------------------------------------------

export interface MotorSimInput {
  peakPowerKw: number;
  peakTorqueNm: number;
  maxRpm: number;
  gearRatio: number;
  wheelRadiusM: number;
  ambientTempC: number;
}

export interface MotorCurvePoint {
  rpm: number;
  speedKmh: number;
  torqueNm: number;
  powerKw: number;
  wheelForceN: number;
  efficiencyPct: number;
}

export interface MotorPerformanceResult {
  baseSpeedRpm: number;
  topSpeedKmh: number;
  peakWheelForceN: number;
  peakEfficiencyPct: number;
  thermalDeratingPct: number;
  curve: MotorCurvePoint[];
}

export function computeMotorPerformanceCurve(input: MotorSimInput): MotorPerformanceResult {
  const peakPowerKw = clamp(input.peakPowerKw, 40, 800);
  const peakTorqueNm = clamp(input.peakTorqueNm, 140, 1400);
  const maxRpm = clamp(input.maxRpm, 8000, 22000);
  const gearRatio = clamp(input.gearRatio, 5, 14);
  const wheelRadiusM = clamp(input.wheelRadiusM, 0.28, 0.42);

  // Thermal derating above 40°C ambient
  const thermalDeratingPct =
    input.ambientTempC > 40 ? Number(clamp((input.ambientTempC - 40) * 1.1, 0, 15).toFixed(1)) : 0;
  const effPeakPowerKw = peakPowerKw * (1 - thermalDeratingPct / 100);

  // Base speed where constant-torque meets constant-power: omega = P / T
  const baseOmegaRadS = (effPeakPowerKw * 1000) / peakTorqueNm;
  const baseSpeedRpm = Math.round(clamp((baseOmegaRadS * 60) / (2 * Math.PI), 1500, maxRpm * 0.65));

  const curve: MotorCurvePoint[] = [];
  const steps = 16;
  let peakEfficiencyPct = 0;

  for (let i = 0; i <= steps; i++) {
    const rpm = Math.round((i / steps) * maxRpm);
    const omega = (rpm * 2 * Math.PI) / 60;
    const speedMps = (omega / gearRatio) * wheelRadiusM;
    const speedKmh = Number((speedMps * 3.6).toFixed(1));

    // Constant torque up to baseSpeedRpm, then field weakening P = T * omega
    let torqueNm = peakTorqueNm;
    if (rpm > baseSpeedRpm && omega > 0) {
      // High-speed iron-loss roll-off near max RPM
      const highSpeedRollOff = rpm > maxRpm * 0.85 ? 1 - ((rpm - maxRpm * 0.85) / (maxRpm * 0.15)) * 0.1 : 1;
      torqueNm = Math.min(peakTorqueNm, ((effPeakPowerKw * 1000) / omega) * highSpeedRollOff);
    }

    const powerKw = Number(((torqueNm * omega) / 1000).toFixed(1));
    const wheelForceN = Math.round((torqueNm * gearRatio * 0.96) / wheelRadiusM);

    // PMSM / IPM efficiency map: peaks ~95–96.5% around 35–65% RPM
    const normRpm = rpm / maxRpm;
    const efficiencyPct = Number(
      clamp(
        rpm === 0
          ? 0
          : 96.2 - Math.abs(normRpm - 0.45) * 11.5 - (normRpm < 0.08 ? (0.08 - normRpm) * 140 : 0),
        74,
        96.5
      ).toFixed(1)
    );
    if (efficiencyPct > peakEfficiencyPct) peakEfficiencyPct = efficiencyPct;

    curve.push({
      rpm,
      speedKmh,
      torqueNm: Math.round(torqueNm),
      powerKw,
      wheelForceN,
      efficiencyPct,
    });
  }

  return {
    baseSpeedRpm,
    topSpeedKmh: curve[curve.length - 1]?.speedKmh ?? 0,
    peakWheelForceN: Math.round((peakTorqueNm * gearRatio * 0.96) / wheelRadiusM),
    peakEfficiencyPct,
    thermalDeratingPct,
    curve,
  };
}

// ----------------------------------------------------------------------------
// 2. QUARTER-CAR SUSPENSION SPRING-DAMPER SIMULATION
// ----------------------------------------------------------------------------

export type RoadBumpProfileId = 'speed_breaker' | 'deep_pothole' | 'corrugated_asphalt';

export interface SuspensionSimInput {
  sprungMassKg: number; // quarter-car sprung mass (e.g., 460 kg)
  springStiffnessKNm: number; // kN/m (e.g., 28 kN/m)
  dampingCoeffNsM: number; // N*s/m (e.g., 2600 N*s/m)
  vehicleSpeedKmh: number;
  profile: RoadBumpProfileId;
}

export interface SuspensionSample {
  timeSec: number;
  roadHeightCm: number;
  bodyDisplacementCm: number;
  verticalAccelG: number;
}

export interface SuspensionSimResult {
  naturalFreqHz: number;
  dampingRatio: number;
  dampingClassification: 'Underdamped (Soft/Bouncy)' | 'Balanced Touring' | 'Sport Firm' | 'Overdamped (Harsh)';
  peakBodyDisplacementCm: number;
  peakAccelG: number;
  rmsAccelG: number;
  comfortScore: number; // 0..100
  samples: SuspensionSample[];
}

function roadInputHeightM(t: number, speedMps: number, profile: RoadBumpProfileId): number {
  const x = t * speedMps; // distance traveled (m)
  if (profile === 'speed_breaker') {
    // Smooth C1-continuous raised Indian municipal speed hump (0.11m high, 1.8m wide, starting at x = 2.0m)
    if (x >= 2.0 && x <= 3.8) {
      const u = (x - 2.0) / 1.8;
      return 0.11 * 0.5 * (1 - Math.cos(2 * Math.PI * u));
    }
    return 0;
  }
  if (profile === 'deep_pothole') {
    // Smooth C1-continuous depression (-0.12m deep, 1.15m wide)
    if (x >= 2.0 && x <= 3.15) {
      const u = (x - 2.0) / 1.15;
      return -0.12 * 0.5 * (1 - Math.cos(2 * Math.PI * u));
    }
    return 0;
  }
  // Corrugated asphalt washboard (x = 1.5m to 9.5m) with smooth entry/exit envelope
  if (x >= 1.5 && x <= 9.5) {
    const u = (x - 1.5) / 8.0;
    const env = Math.sin(u * Math.PI);
    return 0.032 * env * Math.sin((x - 1.5) * 4.2);
  }
  return 0;
}

export function simulateQuarterCarSuspension(input: SuspensionSimInput): SuspensionSimResult {
  const m = clamp(input.sprungMassKg, 250, 850);
  const k = clamp(input.springStiffnessKNm, 14, 75) * 1000; // N/m
  const c = clamp(input.dampingCoeffNsM, 600, 7500); // N*s/m
  const speedMps = clamp(input.vehicleSpeedKmh, 10, 120) / 3.6;

  const omegaN = Math.sqrt(k / m);
  const naturalFreqHz = Number((omegaN / (2 * Math.PI)).toFixed(2));
  const dampingRatio = Number((c / (2 * Math.sqrt(k * m))).toFixed(2));

  const dampingClassification: SuspensionSimResult['dampingClassification'] =
    dampingRatio < 0.24
      ? 'Underdamped (Soft/Bouncy)'
      : dampingRatio <= 0.48
      ? 'Balanced Touring'
      : dampingRatio <= 0.78
      ? 'Sport Firm'
      : 'Overdamped (Harsh)';

  const dt = 0.001; // 1 kHz integration step for stiff pneumatic tire stability
  const totalSec = 2.4;
  const totalSteps = Math.round(totalSec / dt);
  const mu = 44; // unsprung wheel/hub/brake mass (kg)
  const kt = 210000; // pneumatic tire vertical stiffness (N/m)
  const ct = 120; // tire sidewall damping (N*s/m)

  let zs = 0; // sprung body displacement (m)
  let vzs = 0; // sprung body velocity (m/s)
  let zu = 0; // unsprung wheel displacement (m)
  let vzu = 0; // unsprung wheel velocity (m/s)
  let prevRoad = 0;

  let peakBodyDisp = 0;
  let peakAccelG = 0;
  let sumAccelSq = 0;
  let tailDispSumSq = 0;
  let tailCount = 0;
  const samples: SuspensionSample[] = [];

  for (let i = 0; i <= totalSteps; i++) {
    const t = i * dt;
    const road = roadInputHeightM(t, speedMps, input.profile);
    const vRoad = i === 0 ? 0 : (road - prevRoad) / dt;
    prevRoad = road;

    // 2-DOF Quarter-Car Equations of Motion (body + wheel/tire):
    const suspForce = k * (zu - zs) + c * (vzu - vzs);
    const tireForce = kt * (road - zu) + ct * (vRoad - vzu);

    const azs = suspForce / m;
    const azu = (tireForce - suspForce) / mu;

    vzs += azs * dt;
    zs += vzs * dt;
    vzu += azu * dt;
    zu += vzu * dt;

    const absDispCm = Math.abs(zs * 100);
    const accelG = azs / 9.81;
    if (absDispCm > peakBodyDisp) peakBodyDisp = absDispCm;
    if (Math.abs(accelG) > peakAccelG) peakAccelG = Math.abs(accelG);
    sumAccelSq += accelG * accelG;
    if (t >= 0.85) {
      tailDispSumSq += absDispCm * absDispCm;
      tailCount++;
    }

    // Downsample to ~80 clean chart points (every 0.03s)
    if (i % 30 === 0) {
      samples.push({
        timeSec: Number(t.toFixed(3)),
        roadHeightCm: Number((road * 100).toFixed(2)),
        bodyDisplacementCm: Number((zs * 100).toFixed(2)),
        verticalAccelG: Number(accelG.toFixed(2)),
      });
    }
  }

  const rmsAccelG = Number(Math.sqrt(sumAccelSq / (totalSteps + 1)).toFixed(2));
  const tailRmsDispCm = tailCount > 0 ? Math.sqrt(tailDispSumSq / tailCount) : 0;
  const comfortScore = Math.round(
    clamp(
      100 -
        rmsAccelG * 90 -
        Math.max(0, peakAccelG - 0.55) * 12 -
        tailRmsDispCm * 6.5 -
        Math.max(0, peakBodyDisp - 10) * 2.0,
      12,
      99
    )
  );

  return {
    naturalFreqHz,
    dampingRatio,
    dampingClassification,
    peakBodyDisplacementCm: Number(peakBodyDisp.toFixed(1)),
    peakAccelG: Number(peakAccelG.toFixed(2)),
    rmsAccelG,
    comfortScore,
    samples,
  };
}

// ----------------------------------------------------------------------------
// 3. VEHICLE AERODYNAMICS & ROLLING DRAG CURVE
// ----------------------------------------------------------------------------

export interface AeroSimInput {
  dragCoeffCd: number; // e.g., 0.219 for Model 3 Highland
  frontalAreaM2: number; // e.g., 2.22 m²
  vehicleMassKg: number; // e.g., 1840 kg
  rollingCoeffCrr: number; // e.g., 0.0085
  airDensityKgM3?: number; // default 1.18 kg/m³ (warm Indian plains)
}

export interface AeroSpeedPoint {
  speedKmh: number;
  aeroDragN: number;
  rollingDragN: number;
  aeroPowerKw: number;
  rollingPowerKw: number;
  totalPowerKw: number;
  consumptionWhPerKm: number;
}

export interface AeroSimResult {
  crossoverSpeedKmh: number;
  powerAt100KmhKw: number;
  whPerKmAt100Kmh: number;
  powerAt130KmhKw: number;
  whPerKmAt130Kmh: number;
  points: AeroSpeedPoint[];
}

export function computeAerodynamicsProfile(input: AeroSimInput): AeroSimResult {
  const cd = clamp(input.dragCoeffCd, 0.16, 0.55);
  const area = clamp(input.frontalAreaM2, 1.8, 3.8);
  const mass = clamp(input.vehicleMassKg, 1100, 3400);
  const crr = clamp(input.rollingCoeffCrr, 0.0055, 0.018);
  const rho = input.airDensityKgM3 ?? 1.18;
  const g = 9.81;
  const drivetrainEff = 0.89;
  const auxKw = 1.1;

  const rollingDragN = crr * mass * g;
  // Crossover speed where 0.5*rho*Cd*A*v^2 = Crr*m*g
  const vCrossMps = Math.sqrt((2 * rollingDragN) / (rho * cd * area));
  const crossoverSpeedKmh = Math.round(vCrossMps * 3.6);

  const points: AeroSpeedPoint[] = [];
  for (let speedKmh = 20; speedKmh <= 180; speedKmh += 10) {
    const v = speedKmh / 3.6;
    const aeroDragN = 0.5 * rho * cd * area * v * v;
    const aeroPowerKw = (aeroDragN * v) / 1000 / drivetrainEff;
    const rollingPowerKw = (rollingDragN * v) / 1000 / drivetrainEff;
    const totalPowerKw = aeroPowerKw + rollingPowerKw + auxKw;
    const consumptionWhPerKm = Math.round((totalPowerKw * 1000) / speedKmh);

    points.push({
      speedKmh,
      aeroDragN: Math.round(aeroDragN),
      rollingDragN: Math.round(rollingDragN),
      aeroPowerKw: Number(aeroPowerKw.toFixed(1)),
      rollingPowerKw: Number(rollingPowerKw.toFixed(1)),
      totalPowerKw: Number(totalPowerKw.toFixed(1)),
      consumptionWhPerKm,
    });
  }

  const pt100 = points.find((p) => p.speedKmh === 100) ?? points[8];
  const pt130 = points.find((p) => p.speedKmh === 130) ?? points[11];

  return {
    crossoverSpeedKmh,
    powerAt100KmhKw: pt100.totalPowerKw,
    whPerKmAt100Kmh: pt100.consumptionWhPerKm,
    powerAt130KmhKw: pt130.totalPowerKw,
    whPerKmAt130Kmh: pt130.consumptionWhPerKm,
    points,
  };
}

// ----------------------------------------------------------------------------
// 4. V2X COMMUNICATION SIMULATOR (V2V / V2I / V2P / V2N)
// ----------------------------------------------------------------------------

export type V2xChannelType = 'V2V' | 'V2I' | 'V2P' | 'V2N';

export interface V2xPacket {
  id: string;
  channel: V2xChannelType;
  sender: string;
  messageType: string;
  distanceMeters: number;
  latencyMs: number;
  signalStrengthDbm: number;
  severity: 'info' | 'caution' | 'critical';
  payloadSummary: string;
  recommendedAction: string;
}

export interface V2xSimulationSnapshot {
  networkProtocol: 'C-V2X PC5 (5.9 GHz) + 5G NR' | 'DSRC 802.11p (Simulated)';
  packetDeliveryRatioPct: number;
  avgLatencyMs: number;
  activeLinks: number;
  glosaRecommendedSpeedKmh: number;
  packets: V2xPacket[];
}

export function simulateV2xScenario(params: {
  egoSpeedKmh: number;
  congestionDensity: 'low' | 'medium' | 'high';
  weatherDegradation: 'clear' | 'monsoon';
  phaseSec: number;
}): V2xSimulationSnapshot {
  const { egoSpeedKmh, congestionDensity, weatherDegradation, phaseSec } = params;
  const densityLatency = congestionDensity === 'high' ? 24 : congestionDensity === 'medium' ? 11 : 4;
  const weatherLatency = weatherDegradation === 'monsoon' ? 9 : 0;

  const pdr = Number(
    clamp(
      99.4 -
        (congestionDensity === 'high' ? 4.8 : congestionDensity === 'medium' ? 1.6 : 0.2) -
        (weatherDegradation === 'monsoon' ? 1.9 : 0),
      88,
      99.8
    ).toFixed(1)
  );

  const signalCountdown = Math.max(3, 18 - (Math.floor(phaseSec) % 16));
  const distToSignalM = 210;
  // GLOSA: target speed to clear green wave comfortably
  const glosaRecommendedSpeedKmh = Math.round(
    clamp(((distToSignalM / Math.max(6, signalCountdown)) * 3.6) * 0.85, 28, 65)
  );

  const v2vLat = 12 + densityLatency + weatherLatency;
  const v2iLat = 16 + densityLatency + weatherLatency;
  const v2pLat = 19 + densityLatency + weatherLatency;
  const v2nLat = 48 + densityLatency * 2 + weatherLatency;

  const leadBrakeCritical = egoSpeedKmh > 55;

  const packets: V2xPacket[] = [
    {
      id: 'v2v-eebl',
      channel: 'V2V',
      sender: 'Vehicle #KA01-EV-409 (2 cars ahead)',
      messageType: 'BSM / EEBL Hard-Braking Broadcast',
      distanceMeters: 64,
      latencyMs: v2vLat,
      signalStrengthDbm: weatherDegradation === 'monsoon' ? -74 : -66,
      severity: leadBrakeCritical ? 'critical' : 'caution',
      payloadSummary: 'Deceleration -6.2 m/s² detected beyond line-of-sight lead SUV',
      recommendedAction: leadBrakeCritical
        ? 'Pre-charge brakes & widen headway immediately (+1.8s reaction margin)'
        : 'Coast regen early to match slowing queue ahead',
    },
    {
      id: 'v2i-spat',
      channel: 'V2I',
      sender: 'RSU-BLR-MG04 · Smart Traffic Signal',
      messageType: 'SPaT / MAP Green-Wave Advisory',
      distanceMeters: distToSignalM,
      latencyMs: v2iLat,
      signalStrengthDbm: -61,
      severity: 'info',
      payloadSummary: `Green phase remaining: ${signalCountdown}s · Intersection clear`,
      recommendedAction: `Hold ${glosaRecommendedSpeedKmh} km/h (GLOSA) to clear junction without stopping`,
    },
    {
      id: 'v2p-vru',
      channel: 'V2P',
      sender: 'VRU Smartphone Beacon · Crosswalk #2',
      messageType: 'PSM Pedestrian Entering Occluded Crosswalk',
      distanceMeters: 38,
      latencyMs: v2pLat,
      signalStrengthDbm: -79,
      severity: 'critical',
      payloadSummary: 'Pedestrian walking 1.4 m/s perpendicular to ego lane behind parked bus',
      recommendedAction: 'Alert driver & cap approach speed to ≤ 25 km/h until visual clearance',
    },
    {
      id: 'v2n-cloud',
      channel: 'V2N',
      sender: 'Tesla360 Cloud Road-Hazard Mesh (5G)',
      messageType: 'DENM Surface Waterlogging Ahead',
      distanceMeters: 1450,
      latencyMs: v2nLat,
      signalStrengthDbm: -69,
      severity: weatherDegradation === 'monsoon' ? 'caution' : 'info',
      payloadSummary: '3 connected vehicles reported standing water & traction slip 1.45 km ahead',
      recommendedAction: 'Reduce highway speed & evaluate alternate elevated flyover lane',
    },
  ];

  const avgLatencyMs = Math.round((v2vLat + v2iLat + v2pLat + v2nLat) / 4);

  return {
    networkProtocol: 'C-V2X PC5 (5.9 GHz) + 5G NR',
    packetDeliveryRatioPct: pdr,
    avgLatencyMs,
    activeLinks: packets.length,
    glosaRecommendedSpeedKmh,
    packets,
  };
}

// ----------------------------------------------------------------------------
// 5. SYNTHETIC CAN BUS CYBERSECURITY MONITOR & INTRUSION DETECTION (IDS)
// ----------------------------------------------------------------------------

export type CanAttackScenarioId =
  | 'normal_traffic'
  | 'dos_bus_flood'
  | 'speed_spoof_injection'
  | 'unauthorized_brake_cmd'
  | 'steering_replay_burst';

export interface SyntheticCanFrame {
  seq: number;
  timestampMs: number;
  arbId: string; // e.g., '0x257'
  ecuSource: string;
  dlc: number;
  dataHex: string;
  intervalMs: number;
  syntheticTag: 'SYNTHETIC_LAB_FRAME';
  injectedAnomaly: boolean;
}

export interface CanSecurityAlert {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  arbId: string;
  ruleName: string;
  detail: string;
  mitigation: string;
}

export interface CanSecurityAnalysisResult {
  scenarioId: CanAttackScenarioId;
  threatScore: number; // 0..100
  status: 'Normal Bus Health' | 'Suspicious Activity' | 'Intrusion Detected';
  busLoadPct: number;
  flaggedFrameCount: number;
  frames: SyntheticCanFrame[];
  alerts: CanSecurityAlert[];
  disclaimer: string;
}

export const CAN_ATTACK_SCENARIOS: Record<
  CanAttackScenarioId,
  { id: CanAttackScenarioId; label: string; description: string }
> = {
  normal_traffic: {
    id: 'normal_traffic',
    label: 'Nominal Baseline Bus',
    description: 'Clean periodic synthetic CAN frames across Powertrain, ABS, EPS, and BMS.',
  },
  dos_bus_flood: {
    id: 'dos_bus_flood',
    label: 'DoS Priority-0x000 Bus Flood',
    description: 'High-frequency dominant arbitration ID 0x000 flooding bus to starve safety ECUs.',
  },
  speed_spoof_injection: {
    id: 'speed_spoof_injection',
    label: 'Wheel-Speed Spoofing (0x257)',
    description: 'Rogue node injects impossible speed jump (42 -> 198 km/h in 10ms) on ID 0x257.',
  },
  unauthorized_brake_cmd: {
    id: 'unauthorized_brake_cmd',
    label: 'Unauthorized Brake Override (0x214)',
    description: 'Unauthenticated ADAS deceleration command injected without matching rolling counter.',
  },
  steering_replay_burst: {
    id: 'steering_replay_burst',
    label: 'Steering Torque Replay Attack (0x129)',
    description: 'Captured EPS steering frames replayed out-of-sequence with duplicated checksums.',
  },
};

export function generateAndAnalyzeSyntheticCan(
  scenarioId: CanAttackScenarioId,
  seedTick = 1
): CanSecurityAnalysisResult {
  const baseTs = 10000 + seedTick * 250;
  const frames: SyntheticCanFrame[] = [];

  const baselineTemplates = [
    { arbId: '0x118', ecu: 'VCFRONT / Powertrain', interval: 20, payload: '4A 12 00 3F 80 01 1C 9B' },
    { arbId: '0x257', ecu: 'ESP / Wheel Speed', interval: 20, payload: '00 2A 00 2A 00 29 01 7E' },
    { arbId: '0x129', ecu: 'EPAS / Steering', interval: 20, payload: '10 04 FF 02 00 00 03 A1' },
    { arbId: '0x214', ecu: 'iBooster / Brakes', interval: 25, payload: '00 00 08 10 00 04 02 55' },
    { arbId: '0x352', ecu: 'BMS / HV Battery', interval: 100, payload: '52 1D 0F C8 00 96 04 C2' },
  ];

  // Generate 14 baseline synthetic frames
  let t = baseTs;
  for (let i = 0; i < 14; i++) {
    const tpl = baselineTemplates[i % baselineTemplates.length];
    t += tpl.interval;
    frames.push({
      seq: i + 1,
      timestampMs: t,
      arbId: tpl.arbId,
      ecuSource: tpl.ecu,
      dlc: 8,
      dataHex: tpl.payload,
      intervalMs: tpl.interval,
      syntheticTag: 'SYNTHETIC_LAB_FRAME',
      injectedAnomaly: false,
    });
  }

  // Inject synthetic attack frames for non-normal scenarios
  if (scenarioId === 'dos_bus_flood') {
    for (let k = 0; k < 6; k++) {
      t += 1;
      frames.push({
        seq: frames.length + 1,
        timestampMs: t,
        arbId: '0x000',
        ecuSource: 'UNKNOWN_NODE (Spoofed Priority 0)',
        dlc: 8,
        dataHex: '00 00 00 00 00 00 00 00',
        intervalMs: 1,
        syntheticTag: 'SYNTHETIC_LAB_FRAME',
        injectedAnomaly: true,
      });
    }
  } else if (scenarioId === 'speed_spoof_injection') {
    t += 4;
    frames.push({
      seq: frames.length + 1,
      timestampMs: t,
      arbId: '0x257',
      ecuSource: 'ESP / Wheel Speed (Anomalous)',
      dlc: 8,
      dataHex: '00 C6 00 C6 00 C6 FF 00',
      intervalMs: 4,
      syntheticTag: 'SYNTHETIC_LAB_FRAME',
      injectedAnomaly: true,
    });
    t += 4;
    frames.push({
      seq: frames.length + 1,
      timestampMs: t,
      arbId: '0x257',
      ecuSource: 'ESP / Wheel Speed (Anomalous)',
      dlc: 8,
      dataHex: '00 C7 00 C7 00 C7 FF 01',
      intervalMs: 4,
      syntheticTag: 'SYNTHETIC_LAB_FRAME',
      injectedAnomaly: true,
    });
  } else if (scenarioId === 'unauthorized_brake_cmd') {
    t += 6;
    frames.push({
      seq: frames.length + 1,
      timestampMs: t,
      arbId: '0x214',
      ecuSource: 'UNAUTH_OBD_GATEWAY',
      dlc: 8,
      dataHex: 'FF E0 99 00 00 00 00 DE',
      intervalMs: 6,
      syntheticTag: 'SYNTHETIC_LAB_FRAME',
      injectedAnomaly: true,
    });
  } else if (scenarioId === 'steering_replay_burst') {
    for (let k = 0; k < 3; k++) {
      t += 5;
      frames.push({
        seq: frames.length + 1,
        timestampMs: t,
        arbId: '0x129',
        ecuSource: 'REPLAY_SOURCE (Duplicate Counter)',
        dlc: 8,
        dataHex: '10 04 FF 02 00 00 03 A1',
        intervalMs: 5,
        syntheticTag: 'SYNTHETIC_LAB_FRAME',
        injectedAnomaly: true,
      });
    }
  }

  return analyzeCanBusAnomalies(scenarioId, frames);
}

export function analyzeCanBusAnomalies(
  scenarioId: CanAttackScenarioId,
  frames: SyntheticCanFrame[]
): CanSecurityAnalysisResult {
  const alerts: CanSecurityAlert[] = [];
  let threatScore = 4;

  // Rule 1: Priority 0x000 flood / bus starvation
  const zeroIdFrames = frames.filter((f) => f.arbId === '0x000' || f.intervalMs <= 2);
  if (zeroIdFrames.length >= 3) {
    threatScore = Math.max(threatScore, 94);
    alerts.push({
      id: 'ids-dos-0x000',
      severity: 'critical',
      arbId: '0x000',
      ruleName: 'CAN Bus DoS Arbitration Starvation',
      detail: `${zeroIdFrames.length} dominant 0x000 frames arrived at 1ms interval (< 5ms floor).`,
      mitigation: 'Isolate OBD-II gateway segment and switch safety-critical ECUs to limp-safe fallback.',
    });
  }

  // Rule 2: Wheel-speed plausibility / rapid IAT violation on 0x257
  const speedFastFrames = frames.filter(
    (f) => f.arbId === '0x257' && (f.intervalMs < 10 || f.dataHex.startsWith('00 C6') || f.dataHex.startsWith('00 C7'))
  );
  if (speedFastFrames.length > 0) {
    threatScore = Math.max(threatScore, 86);
    alerts.push({
      id: 'ids-spoof-0x257',
      severity: 'critical',
      arbId: '0x257',
      ruleName: 'Kinematic Plausibility Violation (Wheel Speed Spoof)',
      detail: '0x257 reported non-physical acceleration delta alongside sub-10ms inter-arrival timing.',
      mitigation: 'Reject unauthenticated speed frames; cross-check against GPS & motor resolver RPM.',
    });
  }

  // Rule 3: Unauthorized brake actuation command on 0x214
  const brakeRogue = frames.filter(
    (f) => f.arbId === '0x214' && (f.intervalMs < 12 || f.dataHex.startsWith('FF E0'))
  );
  if (brakeRogue.length > 0) {
    threatScore = Math.max(threatScore, 92);
    alerts.push({
      id: 'ids-unauth-0x214',
      severity: 'critical',
      arbId: '0x214',
      ruleName: 'Unauthorized Brake Actuator Command (SecOC MAC Mismatch)',
      detail: 'High-deceleration payload 0xFFE0 received on 0x214 with invalid rolling counter.',
      mitigation: 'Drop unsigned actuator command at Central Security Gateway and log forensic snapshot.',
    });
  }

  // Rule 4: Steering replay burst (identical payload + short interval on 0x129)
  const steeringFrames = frames.filter((f) => f.arbId === '0x129' && f.intervalMs < 10);
  if (steeringFrames.length >= 2) {
    threatScore = Math.max(threatScore, 78);
    alerts.push({
      id: 'ids-replay-0x129',
      severity: 'warning',
      arbId: '0x129',
      ruleName: 'Duplicate Counter Replay Burst on EPAS (0x129)',
      detail: `${steeringFrames.length} identical steering frames replayed at 5ms spacing without counter increment.`,
      mitigation: 'Enforce strict monotonic freshness counter verification on steering bus.',
    });
  }

  const flaggedFrameCount = frames.filter((f) => f.injectedAnomaly).length;
  const busLoadPct = Math.round(
    clamp(26 + flaggedFrameCount * 9 + (zeroIdFrames.length > 0 ? 28 : 0), 18, 96)
  );

  const status: CanSecurityAnalysisResult['status'] =
    threatScore >= 80
      ? 'Intrusion Detected'
      : threatScore >= 40
      ? 'Suspicious Activity'
      : 'Normal Bus Health';

  return {
    scenarioId,
    threatScore,
    status,
    busLoadPct,
    flaggedFrameCount,
    frames,
    alerts,
    disclaimer:
      'Synthetic CAN bus simulation for automotive cybersecurity education — not connected to a physical vehicle network.',
  };
}
