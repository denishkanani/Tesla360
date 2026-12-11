import type {
  ComparisonCategoryWinner,
  EvDriveLog,
  MaintenanceComponentForecast,
  MaintenanceInput,
  MaintenancePredictionResult,
  RangeCalibrationMetrics,
  RangeFactorDelta,
  RangePredictionInput,
  RangePredictionResult,
  VehicleSpec,
} from '../types/platform';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/**
 * Evaluates historical real-world EV trip logs against physics baseline predictions,
 * computing MAE, RMSE, MAPE, empirical residual std-dev, and a bounded online
 * calibration bias multiplier.
 */
export function calibrateRangeModelFromLogs(
  logs: EvDriveLog[]
): RangeCalibrationMetrics | null {
  const valid = logs.filter(
    (l) =>
      Number.isFinite(l.actualWhPerKm) &&
      Number.isFinite(l.predictedWhPerKm) &&
      l.actualWhPerKm > 40 &&
      l.predictedWhPerKm > 40 &&
      l.distanceKm > 0
  );
  if (valid.length === 0) return null;

  let sumAbsErr = 0;
  let sumSqErr = 0;
  let sumApe = 0;
  let weightedActual = 0;
  let weightedPred = 0;

  for (const log of valid) {
    const err = log.actualWhPerKm - log.predictedWhPerKm;
    sumAbsErr += Math.abs(err);
    sumSqErr += err * err;
    sumApe += Math.abs(err) / Math.max(1, log.actualWhPerKm);
    const weight = Math.max(1, Math.min(400, log.distanceKm));
    weightedActual += log.actualWhPerKm * weight;
    weightedPred += log.predictedWhPerKm * weight;
  }

  const n = valid.length;
  const maeWhPerKm = sumAbsErr / n;
  const rmseWhPerKm = Math.sqrt(sumSqErr / n);
  const mapePct = (sumApe / n) * 100;

  // Online empirical bias multiplier (shrinks toward 1.0 when sample count is small)
  const rawRatio = weightedActual / Math.max(1, weightedPred);
  const shrinkage = n / (n + 3); // Bayesian shrinkage toward physics prior
  const biasMultiplier = clamp(1 + shrinkage * (rawRatio - 1), 0.72, 1.38);

  // Post-calibration residual standard deviation for empirical confidence interval width
  let sumCalSqErr = 0;
  for (const log of valid) {
    const calPred = log.predictedWhPerKm * biasMultiplier;
    const diff = log.actualWhPerKm - calPred;
    sumCalSqErr += diff * diff;
  }
  const dof = Math.max(1, n - 1);
  const residualStdWhPerKm = Math.sqrt(sumCalSqErr / dof);

  return {
    sampleCount: n,
    maeWhPerKm: Number(maeWhPerKm.toFixed(1)),
    rmseWhPerKm: Number(rmseWhPerKm.toFixed(1)),
    mapePct: Number(mapePct.toFixed(1)),
    residualStdWhPerKm: Number(residualStdWhPerKm.toFixed(1)),
    biasMultiplier: Number(biasMultiplier.toFixed(3)),
  };
}

/**
 * Physics-grounded EV Range Prediction model with optional online telemetry calibration
 * from recorded real-world trips, reporting explicit 90% confidence intervals and error metrics.
 */
export function predictEvRange(
  input: RangePredictionInput,
  electricityRateInrPerKwh = 9.5,
  historicalLogs: EvDriveLog[] = []
): RangePredictionResult {
  const batteryKwh = clamp(input.batteryKwh, 15, 250);
  const baseWhPerKm = clamp(input.efficiencyWhPerKm, 95, 360);
  const batteryPct = clamp(input.batteryPct, 2, 100);
  const speedKmh = clamp(input.speedKmh, 15, 180);
  const ambientTempC = clamp(input.ambientTempC, -15, 52);
  const payloadKg = clamp(input.payloadKg, 60, 600);

  // 94% usable pack window (buffer protection)
  const usablePackKwh = batteryKwh * 0.94;
  const availableKwh = usablePackKwh * (batteryPct / 100);
  const baselineKm = (availableKwh * 1000) / baseWhPerKm;

  // 1. Speed aerodynamic drag factor (optimal sweet spot ~62 km/h)
  let speedFactor = 1.0;
  if (speedKmh > 70) {
    const excess = (speedKmh - 70) / 100;
    speedFactor = 1 + excess * 0.34 + excess * excess * 0.42;
  } else if (speedKmh < 40) {
    speedFactor = 0.94; // low aero drag
  }

  // 2. Ambient temperature battery chemistry & air density penalty
  let tempFactor = 1.0;
  if (ambientTempC < 10) {
    tempFactor = 1 + ((10 - ambientTempC) / 25) * 0.22;
  } else if (ambientTempC > 34) {
    tempFactor = 1 + ((ambientTempC - 34) / 20) * 0.11;
  }

  // 3. HVAC draw (cooling above 26°C or heating below 15°C)
  let hvacFactor = 1.0;
  if (input.hvacOn) {
    if (ambientTempC > 32 || ambientTempC < 8) {
      hvacFactor = 1.11;
    } else {
      hvacFactor = 1.055;
    }
  }

  // 4. Weather rolling resistance & auxiliary lights/wipers
  const weatherFactor =
    input.weather === 'monsoon'
      ? 1.09
      : input.weather === 'fog'
      ? 1.04
      : input.weather === 'night'
      ? 1.02
      : 1.0;

  // 5. Terrain & regen recovery
  const terrainFactor =
    input.terrain === 'hilly'
      ? 1.16
      : input.terrain === 'highway'
      ? 1.06
      : input.terrain === 'city_traffic'
      ? 0.93
      : 1.0;

  // 6. Payload mass impact
  const payloadFactor = 1 + Math.max(0, payloadKg - 85) * 0.00022;

  const totalMultiplier =
    speedFactor * tempFactor * hvacFactor * weatherFactor * terrainFactor * payloadFactor;

  const physicsWhPerKm = baseWhPerKm * totalMultiplier;
  const calibrationMetrics = calibrateRangeModelFromLogs(historicalLogs);
  const isCalibrated = Boolean(calibrationMetrics && calibrationMetrics.sampleCount >= 2);
  const calibratedWhPerKm = isCalibrated
    ? physicsWhPerKm * (calibrationMetrics?.biasMultiplier ?? 1)
    : physicsWhPerKm;

  const effectiveWhPerKm = Math.round(calibratedWhPerKm);
  const estimatedRangeKm = Math.max(4, Math.round((availableKwh * 1000) / effectiveWhPerKm));

  // 90% confidence interval (1.645 * sigma):
  // - Rule-based physics prior without vehicle drive logs uses conservative ±12% relative spread
  // - Telemetry-calibrated mode blends empirical post-calibration residual std-dev with minimum 4.5% road variance
  const relSpread =
    isCalibrated && calibrationMetrics
      ? clamp(
          (1.645 * Math.max(calibrationMetrics.residualStdWhPerKm, effectiveWhPerKm * 0.045)) /
            Math.max(50, effectiveWhPerKm),
          0.06,
          0.22
        )
      : 0.12;

  const whLowBound = Math.max(55, effectiveWhPerKm * (1 - relSpread));
  const whHighBound = effectiveWhPerKm * (1 + relSpread);
  const rangeLowKm = Math.max(3, Math.round((availableKwh * 1000) / whHighBound));
  const rangeHighKm = Math.max(
    estimatedRangeKm + 1,
    Math.round((availableKwh * 1000) / whLowBound)
  );
  const safeArrivalRangeKm = Math.max(0, Math.min(rangeLowKm, Math.round(estimatedRangeKm * 0.88)));

  const deltaFromFactor = (factor: number): number => {
    const soloRange = (availableKwh * 1000) / (baseWhPerKm * factor);
    return Math.round(soloRange - baselineKm);
  };

  const makeDelta = (label: string, factor: number): RangeFactorDelta => {
    const d = deltaFromFactor(factor);
    return {
      label,
      deltaKm: d,
      impact: d > 3 ? 'positive' : d < -3 ? 'negative' : 'neutral',
    };
  };

  const factorBreakdown: RangeFactorDelta[] = [
    makeDelta(`Cruise Speed (${Math.round(speedKmh)} km/h)`, speedFactor),
    makeDelta(`Climate & Temp (${Math.round(ambientTempC)}°C)`, tempFactor * hvacFactor),
    makeDelta(`Terrain (${input.terrain.replace('_', ' ')})`, terrainFactor),
    makeDelta(`Road Weather (${input.weather})`, weatherFactor),
  ];

  const ratio = effectiveWhPerKm / baseWhPerKm;
  const efficiencyRating: RangePredictionResult['efficiencyRating'] =
    ratio <= 1.04 ? 'Optimal' : ratio <= 1.2 ? 'Balanced' : 'High Draw';

  const kwhToTopUp = Math.max(0, usablePackKwh * 0.8 - availableKwh);
  const estimatedChargeCostInr = Math.round(kwhToTopUp * electricityRateInrPerKwh);

  let chargingAdvice = 'Battery reserve is comfortable for urban and intercity travel.';
  if (batteryPct <= 20) {
    chargingAdvice =
      'Low state of charge: route to the nearest DC fast charger immediately to preserve battery health.';
  } else if (estimatedRangeKm < 90) {
    chargingAdvice =
      'Plan a 20-minute DC top-up within the next 60 km for comfortable reserve margin.';
  } else if (speedKmh > 105) {
    chargingAdvice =
      'Reducing highway cruise speed by 15 km/h will recover roughly 12–16% additional driving range.';
  }

  return {
    estimatedRangeKm,
    rangeLowKm,
    rangeHighKm,
    confidenceLevelPct: 90,
    safeArrivalRangeKm,
    effectiveWhPerKm,
    usableKwh: Number(availableKwh.toFixed(1)),
    estimatedChargeCostInr,
    efficiencyRating,
    modelMode: isCalibrated ? 'telemetry_calibrated' : 'rule_based_physics',
    modelDisclaimer: isCalibrated
      ? `Calibrated from ${calibrationMetrics?.sampleCount} recorded trip logs (MAE ${calibrationMetrics?.maeWhPerKm} Wh/km, RMSE ${calibrationMetrics?.rmseWhPerKm} Wh/km).`
      : 'Rule-based physics baseline (not yet trained on your vehicle telemetry). Log 2+ real trips below to calibrate and track prediction error.',
    calibrationMetrics,
    factorBreakdown,
    chargingAdvice,
  };
}

/**
 * Rule-based EV Maintenance Estimator based on manufacturer service intervals
 * adjusted for driving style, climate stress, battery SOH, and regenerative braking.
 */
export function predictVehicleMaintenance(
  input: MaintenanceInput
): MaintenancePredictionResult {
  const odo = clamp(input.odometerKm, 0, 500_000);
  const ageMonths = clamp(input.vehicleAgeMonths, 0, 180);
  const soh = clamp(input.batterySohPct, 65, 100);
  const lastService = clamp(input.lastServiceKm, 0, odo);

  const styleWear =
    input.drivingStyle === 'spirited' ? 1.32 : input.drivingStyle === 'chill' ? 0.85 : 1.0;
  const climateStress =
    input.climate === 'monsoon_dusty'
      ? 1.28
      : input.climate === 'hot_humid'
      ? 1.15
      : input.climate === 'cold'
      ? 1.12
      : 1.0;
  const regenBrakeRelief = input.regenBrakingLevel === 'high' ? 0.62 : 0.88;

  const buildComponent = (
    component: string,
    intervalKm: number,
    usedSinceResetKm: number,
    wearMultiplier: number,
    estimatedCostInr: number,
    adviceDue: string,
    adviceOk: string
  ): MaintenanceComponentForecast => {
    const effectiveInterval = Math.max(4000, Math.round(intervalKm / wearMultiplier));
    const cycleUsed = usedSinceResetKm % effectiveInterval;
    const remainingKm = Math.max(0, effectiveInterval - cycleUsed);
    const remainingLifePct = Math.round(clamp((remainingKm / effectiveInterval) * 100, 5, 100));
    const status: MaintenanceComponentForecast['status'] =
      remainingLifePct <= 22 ? 'service_due' : remainingLifePct <= 45 ? 'monitor' : 'healthy';

    return {
      component,
      remainingLifePct,
      remainingKm,
      status,
      recommendation: status === 'healthy' ? adviceOk : adviceDue,
      estimatedCostInr,
    };
  };

  const kmSinceService = Math.max(0, odo - lastService);

  const tires = buildComponent(
    'EV Tires & Wheel Alignment',
    38000,
    odo,
    styleWear * (input.climate === 'monsoon_dusty' ? 1.1 : 1.0),
    18500,
    'Schedule tire rotation, tread depth check (<3mm), and 4-wheel laser alignment.',
    'Tread wear nominal. Rotate every 10,000 km to balance high EV torque.'
  );

  const brakes = buildComponent(
    'Brake Pads, Calipers & Fluid',
    75000,
    odo,
    styleWear * regenBrakeRelief * (input.climate === 'monsoon_dusty' ? 1.15 : 1.0),
    7200,
    'Inspect pads, lubricate caliper pins against monsoon corrosion, and flush DOT-4 fluid.',
    'Regenerative braking is preserving friction pads effectively.'
  );

  const cabinFilter = buildComponent(
    'Cabin HEPA & Bioweapon Filter',
    18000,
    kmSinceService,
    climateStress,
    3400,
    'Replace dual activated-carbon HEPA cabin filter for optimal air quality & HVAC efficiency.',
    'Airflow and filtration efficiency remain within nominal range.'
  );

  const coolant = buildComponent(
    'Battery Thermal & Coolant Loop',
    60000,
    odo,
    input.climate === 'hot_humid' ? 1.18 : 1.0,
    6500,
    'Pressure-test battery coolant loop and inspect radiator louvres for debris.',
    'Battery thermal management loop operating cleanly.'
  );

  const auxMonthsLeft = Math.max(0, 42 - (ageMonths % 42));
  const auxPct = Math.round(clamp((auxMonthsLeft / 42) * 100, 8, 100));
  const aux12v: MaintenanceComponentForecast = {
    component: '12V / Low-Voltage Aux Battery',
    remainingLifePct: auxPct,
    remainingKm: Math.round(auxMonthsLeft * 1100),
    status: auxPct <= 25 ? 'service_due' : auxPct <= 48 ? 'monitor' : 'healthy',
    recommendation:
      auxPct <= 48
        ? 'Run load-voltage check on low-voltage battery to prevent sudden lockout.'
        : 'Low-voltage system voltage stable.',
    estimatedCostInr: 8900,
  };

  const hvStatus: MaintenanceComponentForecast['status'] =
    soh < 82 ? 'service_due' : soh < 90 ? 'monitor' : 'healthy';
  const hvBattery: MaintenanceComponentForecast = {
    component: 'HV Traction Battery Pack (SOH)',
    remainingLifePct: Math.round(soh),
    remainingKm: Math.max(15000, Math.round((soh - 70) * 9500)),
    status: hvStatus,
    recommendation:
      hvStatus === 'healthy'
        ? `Strong cell balance (${soh}% SOH). Keep daily charging between 20% and 80%.`
        : 'Run cell balancing AC charge to 100% once monthly and schedule HV diagnostics.',
    estimatedCostInr: hvStatus === 'service_due' ? 12000 : 0,
  };

  const components = [tires, brakes, cabinFilter, coolant, aux12v, hvBattery];

  const avgLife =
    components.reduce((acc, c) => acc + c.remainingLifePct, 0) / components.length;
  const dueCount = components.filter((c) => c.status === 'service_due').length;
  const healthScore = Math.round(clamp(avgLife - dueCount * 4, 25, 100));

  const riskTier: MaintenancePredictionResult['riskTier'] =
    dueCount >= 2 || healthScore < 55
      ? 'Action Required'
      : dueCount === 1 || healthScore < 76
      ? 'Service Soon'
      : 'Healthy';

  const nextServiceInKm = Math.min(...components.map((c) => c.remainingKm));
  const estimatedNextServiceCostInr =
    components
      .filter((c) => c.status !== 'healthy')
      .reduce((acc, c) => acc + c.estimatedCostInr, 0) || 3400;

  return {
    healthScore,
    riskTier,
    nextServiceInKm,
    estimatedNextServiceCostInr,
    modelBasis: 'Rule-Based Interval Estimator (OEM schedule + climate/style wear factors)',
    varianceNote:
      'Estimates carry ±20% real-world wear variance and do not replace physical OBD-II / service-center inspection.',
    components,
  };
}

/**
 * Computes objective category winners across 2–3 compared vehicles.
 */
export function computeVehicleComparisonWinners(
  vehicles: VehicleSpec[]
): ComparisonCategoryWinner[] {
  if (vehicles.length < 2) return [];

  const bestRange = [...vehicles].sort((a, b) => b.realWorldRangeKm - a.realWorldRangeKm)[0];
  const fastest = [...vehicles].sort((a, b) => a.zeroToHundredSec - b.zeroToHundredSec)[0];
  const bestValue = [...vehicles].sort((a, b) => a.priceInrLakhs - b.priceInrLakhs)[0];
  const fastestCharge = [...vehicles].sort((a, b) => b.peakChargeKw - a.peakChargeKw)[0];
  const mostEfficient = [...vehicles].sort((a, b) => a.efficiencyWhPerKm - b.efficiencyWhPerKm)[0];

  return [
    {
      metric: 'Longest Real-World Range',
      winnerId: bestRange.id,
      winnerLabel: `${bestRange.make} ${bestRange.model}`,
      bestValueLabel: `${bestRange.realWorldRangeKm} km`,
    },
    {
      metric: 'Fastest 0–100 km/h',
      winnerId: fastest.id,
      winnerLabel: `${fastest.make} ${fastest.model}`,
      bestValueLabel: `${fastest.zeroToHundredSec}s`,
    },
    {
      metric: 'Best Value Entry Price',
      winnerId: bestValue.id,
      winnerLabel: `${bestValue.make} ${bestValue.model}`,
      bestValueLabel: `₹${bestValue.priceInrLakhs}L`,
    },
    {
      metric: 'Fastest Peak DC Charging',
      winnerId: fastestCharge.id,
      winnerLabel: `${fastestCharge.make} ${fastestCharge.model}`,
      bestValueLabel: `${fastestCharge.peakChargeKw} kW`,
    },
    {
      metric: 'Highest Energy Efficiency',
      winnerId: mostEfficient.id,
      winnerLabel: `${mostEfficient.make} ${mostEfficient.model}`,
      bestValueLabel: `${mostEfficient.efficiencyWhPerKm} Wh/km`,
    },
  ];
}

export interface RidgeEvModelResult {
  weights: number[]; // [bias, speedDelta, tempStress, hvacOn, hillyOrHighway, monsoonOrFog]
  lambda: number;
  sampleCount: number;
  rSquared: number;
  rmseWhPerKm: number;
  predictWhPerKm: (features: {
    avgSpeedKmh: number;
    ambientTempC: number;
    hvacOn: boolean;
    terrain: EvDriveLog['terrain'];
    weather: EvDriveLog['weather'];
  }) => number;
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row, idx) => [...row, rhs[idx]]);
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivotRow][col])) {
        pivotRow = r;
      }
    }
    if (Math.abs(a[pivotRow][col]) < 1e-8) return null;
    [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
    const div = a[col][col];
    for (let c = col; c <= n; c++) a[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let c = col; c <= n; c++) {
        a[r][c] -= factor * a[col][c];
      }
    }
  }
  return a.map((row) => row[n]);
}

function encodeEvFeatureVector(f: {
  avgSpeedKmh: number;
  ambientTempC: number;
  hvacOn: boolean;
  terrain: EvDriveLog['terrain'];
  weather: EvDriveLog['weather'];
}): number[] {
  const speedStress = Math.max(-0.5, (f.avgSpeedKmh - 60) / 50);
  const tempStress = Math.abs(f.ambientTempC - 24) / 25;
  const terrainVal = f.terrain === 'hilly' ? 1.0 : f.terrain === 'highway' ? 0.5 : 0;
  const weatherVal = f.weather === 'monsoon' ? 1.0 : f.weather === 'fog' ? 0.6 : 0;
  return [1, speedStress, tempStress, f.hvacOn ? 1 : 0, terrainVal, weatherVal];
}

/**
 * Fits an on-device L2-regularized multivariate Ridge Regression model over historical EV trip logs.
 */
export function fitOnlineRidgeEvModel(
  logs: EvDriveLog[],
  lambda = 0.25
): RidgeEvModelResult | null {
  const valid = logs.filter(
    (l) => Number.isFinite(l.actualWhPerKm) && l.actualWhPerKm > 40 && l.distanceKm > 0
  );
  if (valid.length < 3) return null;

  const d = 6;
  const xtx: number[][] = Array.from({ length: d }, () => Array(d).fill(0));
  const xty: number[] = Array(d).fill(0);

  for (const log of valid) {
    const x = encodeEvFeatureVector(log);
    const y = log.actualWhPerKm;
    for (let i = 0; i < d; i++) {
      xty[i] += x[i] * y;
      for (let j = 0; j < d; j++) {
        xtx[i][j] += x[i] * x[j];
      }
    }
  }
  for (let i = 1; i < d; i++) {
    xtx[i][i] += lambda;
  }

  const weights = solveLinearSystem(xtx, xty);
  if (!weights) return null;

  const predictWhPerKm = (features: Parameters<typeof encodeEvFeatureVector>[0]) => {
    const vec = encodeEvFeatureVector(features);
    const raw = vec.reduce((acc, v, idx) => acc + v * weights[idx], 0);
    return Math.round(clamp(raw, 70, 420));
  };

  const meanY = valid.reduce((s, l) => s + l.actualWhPerKm, 0) / valid.length;
  let ssRes = 0;
  let ssTot = 0;
  for (const log of valid) {
    const pred = predictWhPerKm(log);
    ssRes += (log.actualWhPerKm - pred) ** 2;
    ssTot += (log.actualWhPerKm - meanY) ** 2;
  }
  const rmse = Math.sqrt(ssRes / valid.length);
  const r2 = ssTot > 1 ? Math.max(0, 1 - ssRes / ssTot) : 0;

  return {
    weights: weights.map((w) => Number(w.toFixed(3))),
    lambda,
    sampleCount: valid.length,
    rSquared: Number(r2.toFixed(3)),
    rmseWhPerKm: Number(rmse.toFixed(1)),
    predictWhPerKm,
  };
}

export interface HealthAnomalyResult {
  metric: string;
  observed: number;
  baselineMean: number;
  zScore: number;
  anomalous: boolean;
  severity: 'nominal' | 'warning' | 'critical';
  message: string;
}

/**
 * Statistical Z-score anomaly detector for EV powertrain & battery telemetry.
 */
export function detectVehicleHealthAnomalies(params: {
  batteryTempC: number;
  motorTempC: number;
  avgTirePsi: number;
  sohPct: number;
}): HealthAnomalyResult[] {
  const checks: Array<{ metric: string; observed: number; mean: number; std: number; unit: string }> = [
    { metric: 'HV Battery Pack Temp', observed: params.batteryTempC, mean: 31, std: 5.5, unit: '°C' },
    { metric: 'Drive Inverter / Motor Temp', observed: params.motorTempC, mean: 56, std: 10.0, unit: '°C' },
    { metric: 'Average Tire Pressure', observed: params.avgTirePsi, mean: 41.5, std: 2.2, unit: 'PSI' },
    { metric: 'Battery SOH', observed: params.sohPct, mean: 95, std: 3.5, unit: '%' },
  ];

  return checks.map((c) => {
    const z = (c.observed - c.mean) / Math.max(0.1, c.std);
    const absZ = Math.abs(z);
    const severity: HealthAnomalyResult['severity'] =
      absZ >= 3.0 ? 'critical' : absZ >= 2.0 ? 'warning' : 'nominal';
    const anomalous = absZ >= 2.0;
    return {
      metric: c.metric,
      observed: Number(c.observed.toFixed(1)),
      baselineMean: c.mean,
      zScore: Number(z.toFixed(2)),
      anomalous,
      severity,
      message: anomalous
        ? `${c.metric} statistical outlier (${c.observed}${c.unit}, z=${z.toFixed(2)})`
        : `${c.metric} within 2σ fleet envelope`,
    };
  });
}

