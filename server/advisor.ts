import type { VehicleRecord } from './db.ts';
import type { WeatherCondition } from '../src/types/trip.ts';
import type { RangePredictionInput, VehicleSpec } from '../src/types/platform.ts';
import {
  computeVehicleComparisonWinners,
  predictEvRange,
  predictVehicleMaintenance,
} from '../src/utils/automotiveEngine.ts';
import { EV_DTC_CATALOG, lookupDtcFault, type DtcFaultDefinition } from '../src/utils/vehicleIntelligenceEngine.ts';

export interface AdvisorChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AdvisorContextPayload {
  selectedVehicleId?: string;
  currentBatteryPct?: number;
  currentSpeedKmh?: number;
  weather?: string;
  currentRoadName?: string | null;
  nearbyChargersCount?: number;
  dtcCode?: string;
  activeFaultCodes?: string[];
  batteryTempC?: number;
  motorTempC?: number;
  odometerKm?: number;
}

export interface DeterministicAdvisorResponse {
  reply: string;
  engine: string;
  ruleCategory:
    | 'dtc_diagnostics'
    | 'vehicle_comparison'
    | 'range_and_charging'
    | 'maintenance_forecast'
    | 'catalog_filter'
    | 'vehicle_overview';
  matchedVehicleIds: string[];
  dtcCode?: string;
}

function normalizeWeather(raw?: string): WeatherCondition {
  const lower = (raw ?? '').toLowerCase();
  if (lower.includes('monsoon') || lower.includes('rain')) return 'monsoon';
  if (lower.includes('fog') || lower.includes('mist')) return 'fog';
  if (lower.includes('night') || lower.includes('dark')) return 'night';
  return 'clear';
}

function findMentionedVehicles(text: string, vehicles: VehicleRecord[]): VehicleRecord[] {
  const q = text.toLowerCase();
  const scored: Array<{ vehicle: VehicleRecord; score: number }> = [];

  for (const v of vehicles) {
    let score = 0;
    const makeLower = v.make.toLowerCase();
    const modelLower = v.model.toLowerCase();
    const trimLower = v.trim.toLowerCase();
    const fullName = `${makeLower} ${modelLower} ${trimLower}`;

    if (q.includes(fullName)) score += 12;
    if (q.includes(`${makeLower} ${modelLower}`)) score += 8;
    if (q.includes(modelLower) && modelLower.length >= 3) score += 5;
    if (q.includes(trimLower) && trimLower.length >= 4) score += 3;

    const modelTokens = modelLower.split(/[\s-]+/).filter((t) => t.length >= 3);
    for (const token of modelTokens) {
      if (q.includes(token)) score += 2;
    }

    if (q.includes(makeLower) && score === 0) {
      score += 1;
    }

    if (score > 0) {
      scored.push({ vehicle: v, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .map((item) => item.vehicle)
    .filter((v, idx, arr) => arr.findIndex((x) => x.id === v.id) === idx);
}

function parseGenericSaeDtc(code: string): string {
  const upper = code.trim().toUpperCase();
  const prefix = upper[0];
  const systemMap: Record<string, string> = {
    P: 'Powertrain / High-Voltage Traction System',
    C: 'Chassis / Braking / TPMS / Suspension',
    B: 'Body / Cabin HVAC / Safety Restraints',
    U: 'Network / CAN-FD Gateway Communication',
  };
  const digit1 = upper[1] === '0' ? 'ISO/SAE Standardized Code' : 'Manufacturer-Defined EV Code';
  const systemLabel = systemMap[prefix] ?? 'Vehicle Electronic Control Unit';
  return [
    `DTC ${upper} (${systemLabel} — ${digit1}):`,
    `• Status: Not listed in the primary Tesla360 EV quick-catalog (${EV_DTC_CATALOG.map((d) => d.code).join(', ')}).`,
    `• Deterministic Triage: Capture freeze-frame battery pack voltage, coolant temperature, and CAN bus error counters via OBD-II adapter before clearing the code.`,
    `• Safe Guidance: Avoid high-power DC fast charging or aggressive acceleration until the relevant ECU (${systemLabel}) passes a stationary self-test.`,
  ].join('\n');
}

function matchDtcByKeyword(queryLower: string): DtcFaultDefinition | null {
  if (queryLower.includes('isolation') || queryLower.includes('ground fault')) {
    return lookupDtcFault('P0AA6');
  }
  if (queryLower.includes('cell') || queryLower.includes('deterioration') || queryLower.includes('soh')) {
    return lookupDtcFault('P0A80');
  }
  if (queryLower.includes('overtemp') || queryLower.includes('thermal') || queryLower.includes('derate')) {
    return lookupDtcFault('P0A7F');
  }
  if (queryLower.includes('can bus') || queryLower.includes('timeout') || queryLower.includes('communication')) {
    return lookupDtcFault('U0100');
  }
  if (queryLower.includes('wheel speed') || queryLower.includes('abs') || queryLower.includes('regen fault')) {
    return lookupDtcFault('C0035');
  }
  if (queryLower.includes('tpms') || queryLower.includes('tire pressure') || queryLower.includes('tyre pressure')) {
    return lookupDtcFault('C1A67');
  }
  if (queryLower.includes('12v') || queryLower.includes('auxiliary battery')) {
    return lookupDtcFault('P0562');
  }
  return null;
}

function extractNumbers(question: string): {
  speedKmh?: number;
  ambientTempC?: number;
  batteryPct?: number;
  odometerKm?: number;
  budgetLakhs?: number;
  hvacOn?: boolean;
} {
  const lower = question.toLowerCase();
  const speedMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:km\/h|kmh|kph)/i);
  const tempMatch = lower.match(/(-?\d+(?:\.\d+)?)\s*°?\s*c\b/i);
  const socMatch = lower.match(/(\d+(?:\.\d+)?)\s*%\s*(?:soc|battery|charge)?/i);
  const odoKMatch = lower.match(/(\d+(?:\.\d+)?)\s*k\s*km\b/i);
  const odoRawMatch = lower.match(/(\d[\d,]{2,6})\s*km\b/i);
  const budgetMatch = lower.match(/(?:under|below|max|<=?|within)\s*₹?\s*(\d+(?:\.\d+)?)\s*(?:l|lakh|lakhs)\b/i);

  let odometerKm: number | undefined;
  if (odoKMatch) {
    odometerKm = Math.round(Number(odoKMatch[1]) * 1000);
  } else if (odoRawMatch) {
    const parsed = Number(odoRawMatch[1].replace(/,/g, ''));
    if (parsed >= 500) odometerKm = parsed;
  }

  let hvacOn: boolean | undefined;
  if (/\b(?:ac\s+off|without\s+ac|no\s+ac|hvac\s+off)\b/i.test(lower)) {
    hvacOn = false;
  } else if (/\b(?:ac\s+on|with\s+ac|climate\s+on|cooling|heater|hvac)\b/i.test(lower)) {
    hvacOn = true;
  }

  return {
    speedKmh: speedMatch ? Number(speedMatch[1]) : undefined,
    ambientTempC: tempMatch ? Number(tempMatch[1]) : undefined,
    batteryPct: socMatch ? Number(socMatch[1]) : undefined,
    odometerKm,
    budgetLakhs: budgetMatch ? Number(budgetMatch[1]) : undefined,
    hvacOn,
  };
}

function formatFastChargeEstimate(vehicle: VehicleRecord): string {
  // 20% -> 80% = 60% of pack energy at realistic ~0.72 average taper factor of peak kW
  const kwhNeeded = vehicle.batteryKwh * 0.6;
  const effectiveKw = Math.max(18, vehicle.peakChargeKw * 0.72);
  const minutes = Math.round((kwhNeeded / effectiveKw) * 60);
  return `${minutes} min (at ${vehicle.peakChargeKw} kW peak DC, ~${Math.round(effectiveKw)} kW avg taper)`;
}

export function generateDeterministicAdvisorReply(params: {
  question: string;
  history: AdvisorChatTurn[];
  vehicles: VehicleRecord[];
  context?: AdvisorContextPayload;
  electricityRateInrPerKwh?: number;
}): DeterministicAdvisorResponse {
  const question = params.question.trim();
  const lower = question.toLowerCase();
  const vehicles = params.vehicles;
  const rateInr = params.electricityRateInrPerKwh ?? 9.5;
  const ctx = params.context ?? {};

  const primaryVehicle =
    findMentionedVehicles(question, vehicles)[0] ??
    vehicles.find((v) => v.id === ctx.selectedVehicleId) ??
    vehicles[0];

  const telemetryLine = [
    primaryVehicle ? `${primaryVehicle.make} ${primaryVehicle.model} ${primaryVehicle.trim}` : null,
    typeof ctx.currentBatteryPct === 'number' ? `SOC ${Math.round(ctx.currentBatteryPct)}%` : null,
    typeof ctx.currentSpeedKmh === 'number' ? `Speed ${Math.round(ctx.currentSpeedKmh)} km/h` : null,
    ctx.weather ? `Weather ${ctx.weather}` : null,
    ctx.currentRoadName ? `Road: ${ctx.currentRoadName}` : null,
    typeof ctx.nearbyChargersCount === 'number'
      ? `Nearby chargers: ${ctx.nearbyChargersCount}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // 1. OBD-II / EV DTC Diagnostic Rule Engine
  const explicitDtcMatch = question.toUpperCase().match(/\b([PCBU][0-9A-F]{4})\b/);
  const explicitContextDtc = ctx.dtcCode?.trim().toUpperCase();
  const resolvedDtcCode = explicitDtcMatch?.[1] ?? explicitContextDtc;
  const keywordFault = !resolvedDtcCode ? matchDtcByKeyword(lower) : null;
  const isDtcIntent =
    Boolean(resolvedDtcCode) ||
    Boolean(keywordFault) ||
    /\b(dtc|fault|obd|error code|diagnostic|check engine|warning light)\b/i.test(lower);

  if (isDtcIntent) {
    const fault = resolvedDtcCode ? lookupDtcFault(resolvedDtcCode) : keywordFault;
    if (fault) {
      const notes: string[] = [
        `DTC ${fault.code} — ${fault.title} [${fault.severity.toUpperCase()} · ${fault.drivability}]`,
        `• Subsystem: ${fault.subsystem.replace('_', ' ')}`,
        `• Engineering Assessment: ${fault.description}`,
        `• Primary Root Causes: ${fault.possibleCauses.join('; ')}.`,
        `• Deterministic Action: ${fault.recommendedAction}`,
        `• Estimated India Service Cost: ${fault.estimatedRepairInr}`,
      ];
      if (typeof ctx.batteryTempC === 'number' && ctx.batteryTempC > 43) {
        notes.push(
          `• Live Telemetry Flag: Pack temperature is elevated (${ctx.batteryTempC}°C > 43°C threshold); verify coolant pump flow before fast charging.`
        );
      }
      if (typeof ctx.motorTempC === 'number' && ctx.motorTempC > 90) {
        notes.push(
          `• Live Telemetry Flag: Motor temperature (${ctx.motorTempC}°C) requires thermal cooldown and torque limiting.`
        );
      }
      if (telemetryLine) {
        notes.push(`• Active Context: ${telemetryLine}`);
      }
      return {
        reply: notes.join('\n'),
        engine: 'deterministic_rule_based_v1 (OBD-II Static Catalog)',
        ruleCategory: 'dtc_diagnostics',
        matchedVehicleIds: primaryVehicle ? [primaryVehicle.id] : [],
        dtcCode: fault.code,
      };
    }

    if (resolvedDtcCode) {
      return {
        reply: parseGenericSaeDtc(resolvedDtcCode),
        engine: 'deterministic_rule_based_v1 (SAE DTC Decoder)',
        ruleCategory: 'dtc_diagnostics',
        matchedVehicleIds: primaryVehicle ? [primaryVehicle.id] : [],
        dtcCode: resolvedDtcCode,
      };
    }
  }

  // 2. Side-by-Side Comparison Rule Engine
  const mentioned = findMentionedVehicles(question, vehicles);
  const isComparisonIntent =
    mentioned.length >= 2 || /\b(compare|vs\.?|versus|difference between|better than)\b/i.test(lower);

  if (isComparisonIntent && vehicles.length >= 2) {
    const compareList: VehicleSpec[] =
      mentioned.length >= 2
        ? mentioned.slice(0, 3)
        : [
            primaryVehicle,
            ...vehicles.filter((v) => v.id !== primaryVehicle?.id).slice(0, 2),
          ].filter(Boolean);

    const winners = computeVehicleComparisonWinners(compareList);
    const specRows = compareList.map(
      (v) =>
        `• ${v.make} ${v.model} ${v.trim}: ₹${v.priceInrLakhs}L · ${v.realWorldRangeKm} km real range · ${v.batteryKwh} kWh · ${v.peakChargeKw} kW DC · 0–100 km/h ${v.zeroToHundredSec}s · ${v.efficiencyWhPerKm} Wh/km`
    );
    const winnerRows = winners.map((w) => `• ${w.metric}: ${w.winnerLabel} (${w.bestValueLabel})`);

    return {
      reply: [
        `Deterministic Comparison (${compareList.map((v) => `${v.make} ${v.model}`).join(' vs ')}):`,
        ...specRows,
        '',
        'Objective Category Winners:',
        ...winnerRows,
      ].join('\n'),
      engine: 'deterministic_rule_based_v1 (Vehicle Comparison Matrix)',
      ruleCategory: 'vehicle_comparison',
      matchedVehicleIds: compareList.map((v) => v.id),
    };
  }

  // 3. Maintenance & Component Wear Forecast Rule Engine
  const parsed = extractNumbers(question);
  const isMaintenanceIntent =
    Boolean(parsed.odometerKm) ||
    /\b(maintenance|service|brake|tires?|tyres?|hepa|coolant|12v|wear|alignment|interval|schedule)\b/i.test(
      lower
    );

  if (isMaintenanceIntent && primaryVehicle) {
    const odo = parsed.odometerKm ?? ctx.odometerKm ?? 36_000;
    const climate = lower.includes('monsoon') || lower.includes('dust')
      ? 'monsoon_dusty'
      : lower.includes('cold') || lower.includes('winter')
      ? 'cold'
      : lower.includes('hot') || lower.includes('summer') || lower.includes('humid')
      ? 'hot_humid'
      : 'temperate';
    const drivingStyle = lower.includes('spirited') || lower.includes('aggressive')
      ? 'spirited'
      : lower.includes('chill') || lower.includes('eco')
      ? 'chill'
      : 'standard';

    const forecast = predictVehicleMaintenance({
      odometerKm: odo,
      vehicleAgeMonths: Math.max(6, Math.round(odo / 1100)),
      drivingStyle,
      climate,
      batterySohPct: 95,
      regenBrakingLevel: 'high',
      lastServiceKm: Math.max(0, odo - (odo % 18000)),
    });

    const dueItems = forecast.components
      .filter((c) => c.status !== 'healthy')
      .map(
        (c) =>
          `• ${c.component} [${c.status.replace('_', ' ').toUpperCase()} — ${c.remainingLifePct}% life, ~${c.remainingKm.toLocaleString('en-IN')} km left]: ${c.recommendation} (~₹${c.estimatedCostInr.toLocaleString('en-IN')})`
      );

    return {
      reply: [
        `Rule-Based Maintenance Forecast for ${primaryVehicle.make} ${primaryVehicle.model} @ ${odo.toLocaleString('en-IN')} km (${climate.replace('_', ' ')}, ${drivingStyle} style):`,
        `• Health Score: ${forecast.healthScore}/100 · Status: ${forecast.riskTier} · Next Service: ${forecast.nextServiceInKm.toLocaleString('en-IN')} km · Est. Cost: ₹${forecast.estimatedNextServiceCostInr.toLocaleString('en-IN')}`,
        ...(dueItems.length > 0
          ? dueItems
          : forecast.components.slice(0, 3).map((c) => `• ${c.component}: ${c.remainingLifePct}% life remaining — ${c.recommendation}`)),
        `• Basis: ${forecast.modelBasis}`,
      ].join('\n'),
      engine: 'deterministic_rule_based_v1 (Maintenance Interval Engine)',
      ruleCategory: 'maintenance_forecast',
      matchedVehicleIds: [primaryVehicle.id],
    };
  }

  // 4. Budget / Ranking / Availability Catalog Filter
  const isCatalogFilterIntent =
    Boolean(parsed.budgetLakhs) ||
    /\b(under|below|budget|cheapest|affordable|longest range|best range|fastest charging|most efficient|india|recommend|which ev)\b/i.test(
      lower
    );

  if (isCatalogFilterIntent && vehicles.length > 0) {
    let filtered = [...vehicles];
    if (lower.includes('india') || lower.includes('available')) {
      const indiaOnly = filtered.filter((v) => v.availabilityIndia === 'available_india');
      if (indiaOnly.length > 0) filtered = indiaOnly;
    }
    if (parsed.budgetLakhs) {
      filtered = filtered.filter((v) => v.priceInrLakhs <= parsed.budgetLakhs!);
    }

    if (lower.includes('fast') && lower.includes('charg')) {
      filtered.sort((a, b) => b.peakChargeKw - a.peakChargeKw);
    } else if (lower.includes('efficien')) {
      filtered.sort((a, b) => a.efficiencyWhPerKm - b.efficiencyWhPerKm);
    } else if (lower.includes('cheap') || lower.includes('value') || lower.includes('budget')) {
      filtered.sort((a, b) => a.priceInrLakhs - b.priceInrLakhs);
    } else {
      filtered.sort((a, b) => b.realWorldRangeKm - a.realWorldRangeKm);
    }

    if (filtered.length === 0 && parsed.budgetLakhs) {
      const lowest = [...vehicles].sort((a, b) => a.priceInrLakhs - b.priceInrLakhs)[0];
      return {
        reply: `No EV in the current SQLite catalog is priced at or below ₹${parsed.budgetLakhs}L. Lowest-priced entry is the ${lowest.make} ${lowest.model} ${lowest.trim} at ₹${lowest.priceInrLakhs}L (${lowest.realWorldRangeKm} km real range).`,
        engine: 'deterministic_rule_based_v1 (SQLite Catalog Filter)',
        ruleCategory: 'catalog_filter',
        matchedVehicleIds: [lowest.id],
      };
    }

    const top = filtered.slice(0, 4);
    return {
      reply: [
        `SQLite Catalog Matches${parsed.budgetLakhs ? ` (≤ ₹${parsed.budgetLakhs}L)` : ''}:`,
        ...top.map(
          (v, idx) =>
            `${idx + 1}. ${v.make} ${v.model} ${v.trim} — ₹${v.priceInrLakhs}L · ${v.realWorldRangeKm} km real range · ${v.batteryKwh} kWh · ${v.peakChargeKw} kW DC (${v.availabilityIndia === 'available_india' ? 'Available in India' : 'Import / Global Ref'})`
        ),
      ].join('\n'),
      engine: 'deterministic_rule_based_v1 (SQLite Catalog Filter)',
      ruleCategory: 'catalog_filter',
      matchedVehicleIds: top.map((v) => v.id),
    };
  }

  // 5. Physics-Based Range & DC Fast Charging Advisor
  const isRangeOrChargeIntent =
    Boolean(parsed.speedKmh || parsed.ambientTempC || parsed.batteryPct) ||
    /\b(range|km|charge|charging|fast charge|battery|efficiency|wh\/km|speed|ac|hvac|highway|expressway|hill|ghat|trip)\b/i.test(
      lower
    );

  if (isRangeOrChargeIntent && primaryVehicle) {
    const speedKmh = parsed.speedKmh ?? (typeof ctx.currentSpeedKmh === 'number' && ctx.currentSpeedKmh > 10 ? ctx.currentSpeedKmh : lower.includes('highway') || lower.includes('expressway') ? 100 : 65);
    const ambientTempC = parsed.ambientTempC ?? (typeof ctx.batteryTempC === 'number' ? ctx.batteryTempC : 30);
    const batteryPct = parsed.batteryPct ?? (typeof ctx.currentBatteryPct === 'number' ? ctx.currentBatteryPct : 80);
    const terrain: RangePredictionInput['terrain'] =
      lower.includes('hill') || lower.includes('ghat')
        ? 'hilly'
        : lower.includes('city') || lower.includes('traffic')
        ? 'city_traffic'
        : lower.includes('highway') || lower.includes('expressway') || speedKmh >= 85
        ? 'highway'
        : 'flat';
    const weather = normalizeWeather(
      /\b(monsoon|rain|fog|night)\b/i.test(lower) ? lower : ctx.weather
    );
    const hvacOn = parsed.hvacOn ?? true;

    const sim = predictEvRange(
      {
        batteryKwh: primaryVehicle.batteryKwh,
        efficiencyWhPerKm: primaryVehicle.efficiencyWhPerKm,
        batteryPct,
        speedKmh,
        weather,
        ambientTempC,
        hvacOn,
        terrain,
        payloadKg: 160,
      },
      rateInr,
      []
    );

    const factors = sim.factorBreakdown
      .map((f) => `${f.label}: ${f.deltaKm >= 0 ? '+' : ''}${f.deltaKm} km`)
      .join(' · ');

    return {
      reply: [
        `Physics Range & Charging Brief — ${primaryVehicle.make} ${primaryVehicle.model} ${primaryVehicle.trim} (${batteryPct}% SOC, ${speedKmh} km/h, ${ambientTempC}°C, AC ${hvacOn ? 'ON' : 'OFF'}, ${terrain.replace('_', ' ')}, ${weather}):`,
        `• Estimated Range: ${sim.estimatedRangeKm} km (90% band: ${sim.rangeLowKm}–${sim.rangeHighKm} km · Safe arrival buffer: ${sim.safeArrivalRangeKm} km)`,
        `• Effective Consumption: ${sim.effectiveWhPerKm} Wh/km (${sim.efficiencyRating}) using ${sim.usableKwh} kWh usable`,
        `• 20%→80% DC Fast Charge: ${formatFastChargeEstimate(primaryVehicle)} · Full Home AC Charge Est: ₹${sim.estimatedChargeCostInr}`,
        factors ? `• Factor Deltas: ${factors}` : null,
        `• Guidance: ${sim.chargingAdvice}`,
      ]
        .filter(Boolean)
        .join('\n'),
      engine: 'deterministic_rule_based_v1 (Physics Range Model)',
      ruleCategory: 'range_and_charging',
      matchedVehicleIds: [primaryVehicle.id],
    };
  }

  // 6. Default Vehicle Overview + Deterministic Capabilities Summary
  if (primaryVehicle) {
    return {
      reply: [
        `${primaryVehicle.year} ${primaryVehicle.make} ${primaryVehicle.model} ${primaryVehicle.trim} (${primaryVehicle.drivetrain} · ${primaryVehicle.bodyStyle.toUpperCase()}):`,
        `• Price: ₹${primaryVehicle.priceInrLakhs}L ($${primaryVehicle.priceUsd.toLocaleString('en-US')}) · Real-World Range: ${primaryVehicle.realWorldRangeKm} km (${primaryVehicle.rangeTestCycle}: ${primaryVehicle.wltpRangeKm} km)`,
        `• Battery & Charging: ${primaryVehicle.batteryKwh} kWh · ${primaryVehicle.efficiencyWhPerKm} Wh/km · 20%→80% DC: ${formatFastChargeEstimate(primaryVehicle)}`,
        `• Performance & ADAS: ${primaryVehicle.powerHp} hp · 0–100 km/h in ${primaryVehicle.zeroToHundredSec}s · ${primaryVehicle.adasLevel}`,
        telemetryLine ? `• Live Context: ${telemetryLine}` : null,
        `• Tip: Ask about range at a specific speed/temp (e.g. "100 km/h, 38°C, AC on"), side-by-side EV comparisons, service at X km, or any OBD-II DTC code like P0A80 / P0AA6.`,
      ]
        .filter(Boolean)
        .join('\n'),
      engine: 'deterministic_rule_based_v1 (Catalog Overview)',
      ruleCategory: 'vehicle_overview',
      matchedVehicleIds: [primaryVehicle.id],
    };
  }

  return {
    reply:
      'Tesla360 Deterministic Engineering Advisor is ready. Ask about EV range physics, DC charging estimates, vehicle comparisons, maintenance intervals, or OBD-II fault codes (P0A80, P0AA6, P0A7F, U0100, C0035, C1A67, P0562).',
    engine: 'deterministic_rule_based_v1',
    ruleCategory: 'vehicle_overview',
    matchedVehicleIds: [],
  };
}
