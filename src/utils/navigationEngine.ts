import {
  LatLngLiteral,
  LiveNavigationProgress,
  LiveRoadContext,
  RouteStepItem,
  RouteSummary,
  TrafficDensityLevel,
} from '../types/trip';
import { haversineMeters } from './tripEngine';

const COMPASS_SECTORS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function formatCompassDirection(headingDeg: number | null | undefined): string | null {
  if (typeof headingDeg !== 'number' || !Number.isFinite(headingDeg)) return null;
  const normalized = ((headingDeg % 360) + 360) % 360;
  const idx = Math.round(normalized / 45) % 8;
  return `${COMPASS_SECTORS[idx]} (${Math.round(normalized)}°)`;
}

export function extractRoadNameFromInstruction(instruction: string | null | undefined): string | null {
  if (!instruction) return null;
  const clean = instruction.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;

  const patterns = [
    /(?:Head\s+[a-z]+\s+on|onto|along|via|on)\s+([A-Za-z0-9\s.'/-]{2,48}?)(?:\s+(?:toward|towards|Pass|Keep|Continue|Turn|Take|Exit|At)\b|,|\(|$)/i,
    /(?:toward|towards)\s+([A-Za-z0-9\s.'/-]{2,48}?)(?:Pass|Keep|Continue|Turn|,|\(|$)/i,
  ];

  for (const rx of patterns) {
    const m = clean.match(rx);
    if (m && m[1]) {
      const candidate = m[1].trim().replace(/[.,;:\-]+$/, '');
      if (candidate.length >= 2) return candidate;
    }
  }
  return null;
}

export function mapGoogleSpeedToTrafficLevel(speed: string | null | undefined): TrafficDensityLevel {
  if (speed === 'TRAFFIC_JAM') return 'heavy';
  if (speed === 'SLOW') return 'medium';
  return 'low';
}

export function formatManeuverLabel(maneuver: string | null | undefined): string {
  if (!maneuver) return 'Continue';
  return maneuver
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * Parses Google Maps Geocoder results into real current road, neighborhood, city, and nearby landmarks.
 * Never fabricates names when fields are missing.
 */
export function extractGeocoderRoadContext(
  results: Array<{
    formatted_address?: string;
    types?: string[];
    address_components?: Array<{ long_name: string; short_name: string; types: string[] }>;
  }> | null | undefined,
  timestampMs: number = Date.now()
): LiveRoadContext {
  if (!results || results.length === 0) {
    return {
      roadName: null,
      neighborhood: null,
      city: null,
      formattedAddress: null,
      nearbyLandmarks: [],
      source: 'unavailable',
      updatedAt: null,
    };
  }

  let roadName: string | null = null;
  let neighborhood: string | null = null;
  let city: string | null = null;
  const landmarkSet = new Set<string>();

  for (const res of results) {
    const comps = res.address_components ?? [];
    for (const c of comps) {
      if (!roadName && c.types.includes('route') && c.long_name && c.long_name !== 'Unnamed Road') {
        roadName = c.long_name;
      }
      if (
        !neighborhood &&
        (c.types.includes('sublocality_level_1') ||
          c.types.includes('sublocality') ||
          c.types.includes('neighborhood')) &&
        c.long_name
      ) {
        neighborhood = c.long_name;
      }
      if (!city && c.types.includes('locality') && c.long_name) {
        city = c.long_name;
      }
      if (
        (c.types.includes('point_of_interest') ||
          c.types.includes('establishment') ||
          c.types.includes('premise')) &&
        c.long_name &&
        c.long_name !== roadName
      ) {
        landmarkSet.add(c.long_name);
      }
    }

    if (
      res.types?.some((t) =>
        ['point_of_interest', 'establishment', 'transit_station', 'shopping_mall', 'park'].includes(t)
      ) &&
      res.formatted_address
    ) {
      const firstSegment = res.formatted_address.split(',')[0]?.trim();
      if (firstSegment && firstSegment !== roadName) {
        landmarkSet.add(firstSegment);
      }
    }
  }

  return {
    roadName,
    neighborhood,
    city,
    formattedAddress: results[0]?.formatted_address ?? null,
    nearbyLandmarks: Array.from(landmarkSet).slice(0, 4),
    source: 'google_geocoder',
    updatedAt: timestampMs,
  };
}

/**
 * Computes genuine remaining route distance, duration, current road, next intersection turn,
 * and upcoming roads with live traffic density from the active Google route polyline & steps.
 */
export function computeLiveNavigationProgress(params: {
  vehiclePosition: LatLngLiteral | null;
  headingDeg: number | null | undefined;
  routeSummary: RouteSummary | null;
}): LiveNavigationProgress {
  const { vehiclePosition, headingDeg, routeSummary } = params;
  const compassDirection = formatCompassDirection(headingDeg);

  if (!routeSummary || routeSummary.path.length === 0) {
    return {
      remainingDistanceMeters: null,
      remainingDurationMillis: null,
      currentRoadFromRoute: null,
      nextStep: null,
      upcomingSteps: [],
      distanceToNextTurnMeters: null,
      compassDirection,
      routeProgressRatio: 0,
    };
  }

  const path = routeSummary.path;
  const steps: RouteStepItem[] = routeSummary.steps ?? [];

  if (!vehiclePosition) {
    return {
      remainingDistanceMeters: routeSummary.distanceMeters,
      remainingDurationMillis: routeSummary.durationMillis,
      currentRoadFromRoute: steps[0]?.roadName ?? routeSummary.description ?? null,
      nextStep: steps[0] ?? null,
      upcomingSteps: steps.slice(0, 4),
      distanceToNextTurnMeters: steps[0]?.distanceMeters ?? null,
      compassDirection,
      routeProgressRatio: 0,
    };
  }

  // Find closest vertex on route polyline
  let closestIdx = 0;
  let minDist = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = haversineMeters(vehiclePosition, path[i]);
    if (d < minDist) {
      minDist = d;
      closestIdx = i;
    }
  }

  // Sum remaining polyline distance from closestIdx to destination
  let remainingDistanceMeters = 0;
  if (closestIdx < path.length - 1) {
    for (let i = closestIdx; i < path.length - 1; i++) {
      remainingDistanceMeters += haversineMeters(path[i], path[i + 1]);
    }
  } else {
    remainingDistanceMeters = Math.round(minDist);
  }
  remainingDistanceMeters = Math.round(remainingDistanceMeters);

  const totalDist = Math.max(1, routeSummary.distanceMeters || 1);
  const ratioRemaining = Math.min(1, Math.max(0, remainingDistanceMeters / totalDist));
  const routeProgressRatio = Number((1 - ratioRemaining).toFixed(3));
  const remainingDurationMillis = Math.round(routeSummary.durationMillis * ratioRemaining);

  // Locate closest/active step along route
  let currentStepIdx = 0;
  if (steps.length > 0) {
    let bestStepDist = Infinity;
    for (let i = 0; i < steps.length; i++) {
      const anchor = steps[i].startLocation ?? steps[i].endLocation;
      if (!anchor) continue;
      const d = haversineMeters(vehiclePosition, anchor);
      if (d < bestStepDist) {
        bestStepDist = d;
        currentStepIdx = i;
      }
    }
  }

  const currentStep = steps[currentStepIdx] ?? null;
  const nextStep = steps[currentStepIdx + 1] ?? currentStep ?? null;
  const upcomingSteps = steps.slice(currentStepIdx, currentStepIdx + 4);
  const nextTurnAnchor = nextStep?.startLocation ?? nextStep?.endLocation ?? null;
  const distanceToNextTurnMeters = nextTurnAnchor
    ? Math.round(haversineMeters(vehiclePosition, nextTurnAnchor))
    : nextStep?.distanceMeters ?? null;

  return {
    remainingDistanceMeters,
    remainingDurationMillis,
    currentRoadFromRoute: currentStep?.roadName ?? routeSummary.description ?? null,
    nextStep,
    upcomingSteps,
    distanceToNextTurnMeters,
    compassDirection,
    routeProgressRatio,
  };
}
