import type { WeatherCondition } from '../types/trip';

export type TrafficConditionLevel = 'free_flow' | 'moderate' | 'heavy_urban';

export interface EvJourneyPlanInput {
  vehicleName: string;
  batteryKwh: number;
  batterySohPct: number;
  baseEfficiencyWhPerKm: number;
  peakChargeKw: number;
  startBatteryPct: number;
  minArrivalReservePct: number;
  tripDistanceKm: number;
  avgSpeedKmh: number;
  elevationGainMeters: number;
  elevationLossMeters: number;
  weather: WeatherCondition;
  traffic: TrafficConditionLevel;
  ambientTempC: number;
  hvacOn: boolean;
  vehicleMassKg?: number;
}

export interface PlannedChargingStop {
  stopIndex: number;
  atDistanceKm: number;
  arrivalSocPct: number;
  chargeToSocPct: number;
  energyAddedKwh: number;
  estimatedChargeMin: number;
  avgChargePowerKw: number;
  estimatedCostInr: number;
  reason: string;
}

export interface JourneyElevationSocPoint {
  distanceKm: number;
  elevationM: number;
  socPct: number;
  isChargeStop?: boolean;
}

export interface ChargingProviderCostOption {
  provider: string;
  tariffInrPerKwh: number;
  totalTripCostInr: number;
  sessionType: 'Home AC' | 'Public DC Fast' | 'Ultra-Fast Hub';
  offPeakSavingsNote: string;
}

export interface SmartChargingWindow {
  windowLabel: string;
  tariffInrPerKwh: number;
  estimatedCostInr: number;
  recommended: boolean;
  savingsVsPeakInr: number;
}

export interface EvJourneyPlanResult {
  feasibleWithoutStops: boolean;
  totalEnergyRequiredKwh: number;
  effectiveWhPerKm: number;
  usablePackKwh: number;
  startEnergyKwh: number;
  finalArrivalSocPct: number;
  totalDrivingMinutes: number;
  totalChargingMinutes: number;
  totalJourneyMinutes: number;
  energyBreakdown: {
    baseDrivingKwh: number;
    elevationNetKwh: number;
    weatherAndTrafficKwh: number;
    hvacAuxiliaryKwh: number;
  };
  stops: PlannedChargingStop[];
  profilePoints: JourneyElevationSocPoint[];
  providerCostComparison: ChargingProviderCostOption[];
  smartChargingWindows: SmartChargingWindow[];
  summaryHeadline: string;
  engineeringNote: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes an energy-aware EV journey plan accounting for battery SOH, speed aero drag,
 * elevation climb potential energy + downhill regen recapture, traffic, weather, HVAC,
 * DC fast-charging taper above 80% SoC, Indian CPO cost comparison, and off-peak tariffs.
 */
export function computeEvJourneyPlan(input: EvJourneyPlanInput): EvJourneyPlanResult {
  const distanceKm = clamp(input.tripDistanceKm, 10, 2500);
  const startSoc = clamp(input.startBatteryPct, 10, 100);
  const reserveSoc = clamp(input.minArrivalReservePct, 8, 30);
  const sohFactor = clamp(input.batterySohPct, 60, 100) / 100;
  const usablePackKwh = Number((input.batteryKwh * sohFactor).toFixed(1));
  const startEnergyKwh = Number(((usablePackKwh * startSoc) / 100).toFixed(2));
  const massKg = input.vehicleMassKg ?? 1980;

  // 1. Speed aerodynamic factor relative to 70 km/h baseline
  const speedKmh = clamp(input.avgSpeedKmh, 25, 140);
  const aeroMultiplier =
    speedKmh <= 65
      ? 0.94
      : 1 + Math.pow((speedKmh - 65) / 55, 1.55) * 0.28;

  // 2. Traffic & Weather multipliers
  const trafficPenaltyPct =
    input.traffic === 'heavy_urban' ? 0.14 : input.traffic === 'moderate' ? 0.06 : 0;
  const weatherPenaltyPct =
    input.weather === 'monsoon'
      ? 0.12
      : input.weather === 'fog'
      ? 0.07
      : input.weather === 'night'
      ? 0.04
      : 0;
  const coldTempPenaltyPct =
    input.ambientTempC < 15 ? (15 - input.ambientTempC) * 0.009 : input.ambientTempC > 38 ? 0.04 : 0;

  const baseDrivingKwh = (distanceKm * input.baseEfficiencyWhPerKm * aeroMultiplier) / 1000;

  // 3. Elevation physics: climb E = m*g*h / eta_drive, descent regen E = m*g*h * eta_regen
  const g = 9.81;
  const gainM = clamp(input.elevationGainMeters, 0, 5000);
  const lossM = clamp(input.elevationLossMeters, 0, 5000);
  const climbKwh = (massKg * g * gainM) / (3_600_000 * 0.86);
  const regenDescentKwh = (massKg * g * lossM * 0.62) / 3_600_000;
  const elevationNetKwh = Number((climbKwh - regenDescentKwh).toFixed(2));

  // 4. Driving time & HVAC auxiliary energy
  const trafficSpeedFactor =
    input.traffic === 'heavy_urban' ? 0.68 : input.traffic === 'moderate' ? 0.84 : 1.0;
  const effectiveSpeedKmh = Math.max(18, speedKmh * trafficSpeedFactor);
  const driveHours = distanceKm / effectiveSpeedKmh;
  const totalDrivingMinutes = Math.round(driveHours * 60);

  const hvacKw = input.hvacOn
    ? input.ambientTempC > 32
      ? 1.85
      : input.ambientTempC < 12
      ? 2.2
      : 1.1
    : 0.25;
  const hvacAuxiliaryKwh = Number((hvacKw * driveHours).toFixed(2));
  const weatherAndTrafficKwh = Number(
    (baseDrivingKwh * (trafficPenaltyPct + weatherPenaltyPct + coldTempPenaltyPct)).toFixed(2)
  );

  const totalEnergyRequiredKwh = Number(
    Math.max(
      1.2,
      baseDrivingKwh + elevationNetKwh + weatherAndTrafficKwh + hvacAuxiliaryKwh
    ).toFixed(2)
  );
  const effectiveWhPerKm = Math.round((totalEnergyRequiredKwh * 1000) / distanceKm);

  // 5. Simulate route leg-by-leg to schedule DC fast-charging stops cleanly
  const stops: PlannedChargingStop[] = [];
  const profilePoints: JourneyElevationSocPoint[] = [];
  const segments = 24;
  const segKm = distanceKm / segments;
  const kwhPerKm = totalEnergyRequiredKwh / distanceKm;
  const maxSafeChargePct = 82; // optimal fast-charge sweet spot before steep taper

  let currentSoc = startSoc;
  let currentElevation = 180; // baseline meters ASL
  const netElevPerSeg = (gainM - lossM) / segments;
  const climbPeakAmp = Math.min(gainM, 650) * 0.45;

  profilePoints.push({
    distanceKm: 0,
    elevationM: Math.round(currentElevation),
    socPct: Math.round(currentSoc),
  });

  for (let i = 1; i <= segments; i++) {
    const distAtI = Number((i * segKm).toFixed(1));
    const remainingKm = Math.max(0, distanceKm - distAtI);
    const segEnergyKwh = segKm * kwhPerKm;
    const socDropPct = (segEnergyKwh / Math.max(15, usablePackKwh)) * 100;
    currentSoc = currentSoc - socDropPct;

    // Smooth elevation profile reflecting gain/loss
    const frac = i / segments;
    currentElevation = 180 + netElevPerSeg * i + Math.sin(frac * Math.PI) * climbPeakAmp;

    // If next segment would dip below reserveSoc and we haven't arrived yet, insert a DC charging stop
    const nextSegSocDrop = ((segKm * kwhPerKm) / Math.max(15, usablePackKwh)) * 100;
    const isLastSegment = i === segments;
    if (!isLastSegment && currentSoc - nextSegSocDrop < reserveSoc && stops.length < 8) {
      const arrivalSocPct = Math.round(clamp(currentSoc, 5, 95));
      const energyNeededForRemainder = remainingKm * kwhPerKm;
      const socNeededForRemainder =
        (energyNeededForRemainder / Math.max(15, usablePackKwh)) * 100 + reserveSoc + 4;
      const targetChargeSoc = Math.round(
        clamp(Math.min(maxSafeChargePct, Math.max(arrivalSocPct + 35, socNeededForRemainder)), arrivalSocPct + 15, 90)
      );

      const addedSocPct = Math.max(10, targetChargeSoc - arrivalSocPct);
      const energyAddedKwh = Number(((usablePackKwh * addedSocPct) / 100).toFixed(1));

      // Realistic DC fast-charge average power (with taper penalty if charging > 80%)
      const taperScale = targetChargeSoc > 80 ? 0.64 : 0.74;
      const avgChargePowerKw = Math.round(clamp(input.peakChargeKw * taperScale, 35, 220));
      const estimatedChargeMin = Math.max(8, Math.round((energyAddedKwh / avgChargePowerKw) * 60) + 3);
      const estimatedCostInr = Math.round(energyAddedKwh * 20.5);

      profilePoints.push({
        distanceKm: distAtI,
        elevationM: Math.round(currentElevation),
        socPct: arrivalSocPct,
        isChargeStop: true,
      });

      stops.push({
        stopIndex: stops.length + 1,
        atDistanceKm: Math.round(distAtI),
        arrivalSocPct,
        chargeToSocPct: targetChargeSoc,
        energyAddedKwh,
        estimatedChargeMin,
        avgChargePowerKw,
        estimatedCostInr,
        reason: `Keep reserve above ${reserveSoc}% SoC for remaining ${Math.round(remainingKm)} km`,
      });

      currentSoc = targetChargeSoc;
      profilePoints.push({
        distanceKm: distAtI,
        elevationM: Math.round(currentElevation),
        socPct: Math.round(currentSoc),
      });
    } else {
      profilePoints.push({
        distanceKm: distAtI,
        elevationM: Math.round(currentElevation),
        socPct: Math.round(clamp(currentSoc, 0, 100)),
      });
    }
  }

  const finalArrivalSocPct = Math.round(clamp(currentSoc, 0, 100));
  const totalChargingMinutes = stops.reduce((acc, s) => acc + s.estimatedChargeMin, 0);
  const totalJourneyMinutes = totalDrivingMinutes + totalChargingMinutes;
  const feasibleWithoutStops = stops.length === 0 && finalArrivalSocPct >= reserveSoc;

  // 6. Charging Cost Calculator across India EV tariff tiers
  const providerCostComparison: ChargingProviderCostOption[] = [
    {
      provider: 'Home AC Wallbox (7.4 kW)',
      tariffInrPerKwh: 8.5,
      totalTripCostInr: Math.round(totalEnergyRequiredKwh * 8.5),
      sessionType: 'Home AC',
      offPeakSavingsNote: 'Lowest cost per km — ideal for pre-departure 100% fill',
    },
    {
      provider: 'Tata Power EZ Charge (DC 60 kW)',
      tariffInrPerKwh: 18.5,
      totalTripCostInr: Math.round(totalEnergyRequiredKwh * 18.5),
      sessionType: 'Public DC Fast',
      offPeakSavingsNote: 'Widest highway coverage across Indian corridors',
    },
    {
      provider: 'Statiq / Zeon Highway DC (120 kW)',
      tariffInrPerKwh: 21.0,
      totalTripCostInr: Math.round(totalEnergyRequiredKwh * 21.0),
      sessionType: 'Public DC Fast',
      offPeakSavingsNote: 'Faster corridor turnaround on 400V/800V packs',
    },
    {
      provider: 'Ultra-Fast Express Hub (180–250 kW)',
      tariffInrPerKwh: 24.5,
      totalTripCostInr: Math.round(totalEnergyRequiredKwh * 24.5),
      sessionType: 'Ultra-Fast Hub',
      offPeakSavingsNote: 'Minimum dwell time during long expressway legs',
    },
  ];

  // 7. Smart Time-of-Day Charging Planner (for replenishing trip energy at home/depot)
  const replenishKwh = Math.min(usablePackKwh * 0.85, totalEnergyRequiredKwh);
  const peakCost = Math.round(replenishKwh * 12.2);
  const smartChargingWindows: SmartChargingWindow[] = [
    {
      windowLabel: 'Off-Peak Night (23:00 – 06:00)',
      tariffInrPerKwh: 6.8,
      estimatedCostInr: Math.round(replenishKwh * 6.8),
      recommended: true,
      savingsVsPeakInr: Math.max(0, peakCost - Math.round(replenishKwh * 6.8)),
    },
    {
      windowLabel: 'Solar Mid-Day (11:00 – 16:00)',
      tariffInrPerKwh: 8.2,
      estimatedCostInr: Math.round(replenishKwh * 8.2),
      recommended: false,
      savingsVsPeakInr: Math.max(0, peakCost - Math.round(replenishKwh * 8.2)),
    },
    {
      windowLabel: 'Evening Peak (18:00 – 22:30)',
      tariffInrPerKwh: 12.2,
      estimatedCostInr: peakCost,
      recommended: false,
      savingsVsPeakInr: 0,
    },
  ];

  const summaryHeadline = feasibleWithoutStops
    ? `Non-stop feasible · Arrive with ${finalArrivalSocPct}% SoC (${totalEnergyRequiredKwh.toFixed(1)} kWh)`
    : `${stops.length} DC fast-charge ${stops.length === 1 ? 'stop' : 'stops'} recommended · +${totalChargingMinutes} min dwell · Arrive at ${finalArrivalSocPct}% SoC`;

  return {
    feasibleWithoutStops,
    totalEnergyRequiredKwh,
    effectiveWhPerKm,
    usablePackKwh,
    startEnergyKwh,
    finalArrivalSocPct,
    totalDrivingMinutes,
    totalChargingMinutes,
    totalJourneyMinutes,
    energyBreakdown: {
      baseDrivingKwh: Number(baseDrivingKwh.toFixed(2)),
      elevationNetKwh,
      weatherAndTrafficKwh,
      hvacAuxiliaryKwh,
    },
    stops,
    profilePoints,
    providerCostComparison,
    smartChargingWindows,
    summaryHeadline,
    engineeringNote:
      'Physics-based EV route model incorporating speed aero drag, elevation climb/regen recovery, HVAC draw, and DC taper above 80% SoC.',
  };
}
