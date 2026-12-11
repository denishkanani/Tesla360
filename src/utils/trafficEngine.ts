import {
  DetectedPerceptionObject,
  PersonalizedPreferences,
  PredictiveTrafficOutlook,
  RoadConditionSummary,
  RouteSummary,
  SmartEtaSummary,
  SmartRouteRecommendation,
  TrafficDensityLevel,
  TrafficDensityStatus,
  WeatherCondition,
} from '../types/trip';

/**
 * Classifies live road & junction traffic density (Green Low / Yellow Medium / Red Heavy)
 * from real Google Routes traffic-to-static duration ratio and live detected crowd/vehicle counts.
 */
export function classifyTrafficDensity(params: {
  durationMillis: number | null | undefined;
  staticDurationMillis: number | null | undefined;
  objects: DetectedPerceptionObject[];
  hasProviderLiveTraffic?: boolean;
}): TrafficDensityStatus {
  const {
    durationMillis,
    staticDurationMillis,
    objects,
    hasProviderLiveTraffic = false,
  } = params;

  const nearbyVehiclesCount = objects.filter((o) =>
    ['car', 'motorcycle', 'scooter', 'bicycle', 'bus', 'truck'].includes(o.className)
  ).length;
  const nearbyPedestriansCount = objects.filter((o) =>
    ['pedestrian', 'animal'].includes(o.className)
  ).length;

  const crowdScore = nearbyVehiclesCount + nearbyPedestriansCount * 1.4;
  const crowdedAreaAlert = nearbyPedestriansCount >= 3 || crowdScore >= 7;

  let delayRatio = 1.0;
  if (
    typeof durationMillis === 'number' &&
    typeof staticDurationMillis === 'number' &&
    staticDurationMillis > 0
  ) {
    delayRatio = Math.max(0.85, durationMillis / staticDurationMillis);
  }

  let level: TrafficDensityLevel = 'low';
  if (delayRatio >= 1.42 || nearbyVehiclesCount >= 6 || crowdScore >= 8.5) {
    level = 'heavy';
  } else if (delayRatio >= 1.16 || nearbyVehiclesCount >= 3 || crowdScore >= 4.5) {
    level = 'medium';
  }

  const label =
    level === 'heavy'
      ? 'Heavy (Red)'
      : level === 'medium'
      ? 'Moderate (Yellow)'
      : 'Low (Green)';

  const provenance: TrafficDensityStatus['provenance'] = hasProviderLiveTraffic
    ? 'Provider Live'
    : objects.length > 0
    ? 'Camera-Estimated'
    : 'Traffic-Unverified';

  return {
    level,
    label,
    delayRatio: Number(delayRatio.toFixed(2)),
    nearbyVehiclesCount,
    nearbyPedestriansCount,
    crowdScore: Number(crowdScore.toFixed(1)),
    crowdedAreaAlert,
    provenance,
  };
}

/**
 * Computes Smart Journey ETA adjusted for real traffic density, weather, and detected road damage.
 */
export function computeSmartJourneyEta(params: {
  routeSummary: RouteSummary | null;
  weather: WeatherCondition;
  roadSummary: RoadConditionSummary;
  trafficDensity: TrafficDensityStatus;
  nowMs?: number;
}): SmartEtaSummary | null {
  const { routeSummary, weather, roadSummary, trafficDensity, nowMs = Date.now() } = params;
  if (!routeSummary || routeSummary.durationMillis <= 0) return null;

  const baseMinutes = Math.max(1, Math.round(routeSummary.durationMillis / 60000));
  let multiplier = 1.0;
  const factors: string[] = [];

  if (trafficDensity.level === 'heavy') {
    multiplier += 0.14;
    factors.push('Heavy Congestion');
  } else if (trafficDensity.level === 'medium') {
    multiplier += 0.06;
    factors.push('Moderate Traffic');
  }

  if (weather === 'monsoon') {
    multiplier += 0.18;
    factors.push('Monsoon Slowdown');
  } else if (weather === 'fog') {
    multiplier += 0.24;
    factors.push('Low-Visibility Fog');
  } else if (weather === 'night') {
    multiplier += 0.05;
    factors.push('Night Margin');
  }

  if (roadSummary.surfaceStatus === 'waterlogged') {
    multiplier += 0.16;
    factors.push('Waterlogging');
  } else if (roadSummary.surfaceStatus === 'pothole_risk') {
    multiplier += 0.08;
    factors.push('Damaged Asphalt / Potholes');
  } else if (roadSummary.surfaceStatus === 'speed_breaker') {
    multiplier += 0.04;
    factors.push('Speed Breakers');
  }

  if (factors.length === 0) {
    factors.push('Nominal Route Flow');
  }

  const adjustedMinutes = Math.max(baseMinutes, Math.round(baseMinutes * multiplier));
  const delayMinutes = Math.max(0, adjustedMinutes - baseMinutes);
  const etaDate = new Date(nowMs + adjustedMinutes * 60000);
  const etaClockText = `${String(etaDate.getHours()).padStart(2, '0')}:${String(
    etaDate.getMinutes()
  ).padStart(2, '0')}`;

  return {
    baseMinutes,
    adjustedMinutes,
    delayMinutes,
    etaClockText,
    factors,
  };
}

/**
 * Learns observed congestion ratios per route corridor & hour of day in localStorage preferences.
 */
export function recordCorridorCongestion(
  prefs: PersonalizedPreferences,
  params: { corridorKey: string; hourOfDay: number; delayRatio: number }
): PersonalizedPreferences {
  const { corridorKey, hourOfDay, delayRatio } = params;
  if (!corridorKey) return prefs;

  const history = { ...(prefs.corridorCongestionHistory ?? {}) };
  const byHour = { ...(history[corridorKey] ?? {}) };
  const existing = byHour[hourOfDay];
  const clamped = Math.max(0.85, Math.min(2.8, delayRatio));

  byHour[hourOfDay] = existing
    ? {
        avgRatio: Number(
          ((existing.avgRatio * existing.samples + clamped) / (existing.samples + 1)).toFixed(2)
        ),
        samples: existing.samples + 1,
      }
    : { avgRatio: Number(clamped.toFixed(2)), samples: 1 };

  history[corridorKey] = byHour;
  return {
    ...prefs,
    corridorCongestionHistory: history,
  };
}

function getIndianPeakBaselineRatio(hour: number): number {
  if ((hour >= 8 && hour <= 11) || (hour >= 17 && hour <= 21)) return 1.46;
  if (hour >= 12 && hour <= 16) return 1.22;
  return 1.04;
}

/**
 * Predicts upcoming congestion for the current or selected Indian road corridor
 * using learned corridor history (when available) plus Indian urban peak-hour profiles.
 */
export function predictTrafficOutlook(params: {
  prefs: PersonalizedPreferences;
  corridorKey: string | null;
  currentHour: number;
  liveDelayRatio: number;
}): PredictiveTrafficOutlook {
  const { prefs, corridorKey, currentHour, liveDelayRatio } = params;
  const nextHour = (currentHour + 1) % 24;
  const nextHourLabel = `${String(nextHour).padStart(2, '0')}:00`;

  const learnedNext =
    corridorKey && prefs.corridorCongestionHistory?.[corridorKey]?.[nextHour];

  const baselineRatio = getIndianPeakBaselineRatio(nextHour);
  const blendedRatio = learnedNext
    ? learnedNext.avgRatio * 0.7 + liveDelayRatio * 0.3
    : baselineRatio * 0.65 + liveDelayRatio * 0.35;

  const predictedLevel: TrafficDensityLevel =
    blendedRatio >= 1.4 ? 'heavy' : blendedRatio >= 1.16 ? 'medium' : 'low';

  const confidenceLabel = learnedNext
    ? `Learned Corridor Pattern (${learnedNext.samples} obs)`
    : 'Indian Peak-Hour + Live Flow';

  const summary =
    predictedLevel === 'heavy'
      ? `Heavy buildup likely around ${nextHourLabel} — allow extra buffer`
      : predictedLevel === 'medium'
      ? `Moderate steady traffic expected near ${nextHourLabel}`
      : `Clearer corridor flow expected toward ${nextHourLabel}`;

  return {
    currentHour,
    nextHourLabel,
    predictedLevel,
    confidenceLabel,
    summary,
  };
}

/**
 * Evaluates safest, smoothest, and fastest route recommendation from live route alternatives,
 * traffic congestion, and road hazard detections.
 */
export function evaluateSmartRouteRecommendation(params: {
  routeSummary: RouteSummary | null;
  roadSummary: RoadConditionSummary;
  trafficDensity: TrafficDensityStatus;
}): SmartRouteRecommendation {
  const { routeSummary, roadSummary, trafficDensity } = params;
  const provenance = trafficDensity.provenance ?? 'Traffic-Unverified';
  const hasVerifiedTraffic =
    provenance === 'Provider Live' || provenance === 'Camera-Estimated';

  const alternates = routeSummary?.alternates ?? [];
  const primaryMs = routeSummary?.durationMillis ?? 0;
  const fasterAlt = hasVerifiedTraffic
    ? alternates.find((a) => primaryMs - a.durationMillis >= 180000)
    : undefined;
  const alternateSavingsMin = fasterAlt
    ? Math.max(1, Math.round((primaryMs - fasterAlt.durationMillis) / 60000))
    : 0;

  if (fasterAlt) {
    return {
      badge: 'Alternate Faster/Clearer',
      headline: `${fasterAlt.description || 'Alternate Corridor'} saves ${alternateSavingsMin} min`,
      detail: 'Lower delay verified on alternate corridor — driver approval required to switch',
      hasAlternateSavings: true,
      alternateSavingsMin,
      provenance,
    };
  }

  if (roadSummary.surfaceStatus === 'pothole_risk' || roadSummary.surfaceStatus === 'waterlogged') {
    return {
      badge: 'Caution: Road Hazards',
      headline: 'Active Route · Reduce Speed for Surface Hazards',
      detail: `${roadSummary.surfaceStatus.replace('_', ' ')} detected ahead — smooth braking advised`,
      hasAlternateSavings: false,
      alternateSavingsMin: 0,
      provenance,
    };
  }

  if (trafficDensity.level === 'heavy') {
    return {
      badge: 'Heavy Congestion',
      headline: 'Heavy Corridor Density · Creep Mode Ready',
      detail: 'Hold wider safe gap; monitoring live traffic updates for faster bypasses',
      hasAlternateSavings: false,
      alternateSavingsMin: 0,
      provenance,
    };
  }

  return {
    badge: 'Safest & Smoothest',
    headline: 'Optimal Active Corridor',
    detail:
      provenance === 'Traffic-Unverified'
        ? 'Static OSRM road geometry active (real-time traffic feed unverified)'
        : 'Balanced live speed, clear surface readings, and steady traffic flow',
    hasAlternateSavings: false,
    alternateSavingsMin: 0,
    provenance,
  };
}
