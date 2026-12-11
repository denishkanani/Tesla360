import {
  BuildingArchetype,
  BuildingPassStatus,
  LatLngLiteral,
  LiveNavigationProgress,
  LiveRoadContext,
  NearbyMapBuilding,
  PassByTrackerState,
  PassedBuildingRecord,
  PassedRoadRecord,
  RouteStepItem,
  RouteSummary,
  TrackedMapBuilding,
  TrafficDensityLevel,
} from '../types/trip';
import { computeBearingDegrees, haversineMeters } from './tripEngine';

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
 * Parses OpenStreetMap Nominatim `/reverse?format=jsonv2&addressdetails=1` payloads
 * into real current road, neighborhood, city, and nearby landmarks without fabrication.
 */
export function extractNominatimRoadContext(
  payload: unknown,
  timestampMs: number = Date.now()
): LiveRoadContext {
  if (!payload || typeof payload !== 'object') {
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

  const raw = payload as {
    name?: string;
    display_name?: string;
    address?: Record<string, string | undefined>;
  };

  if (typeof raw.display_name !== 'string' && !raw.address) {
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

  const addr = raw.address ?? {};
  const roadName =
    addr.road ||
    addr.pedestrian ||
    addr.highway ||
    addr.footway ||
    addr.residential ||
    null;

  const neighborhood =
    addr.suburb ||
    addr.neighbourhood ||
    addr.quarter ||
    addr.city_district ||
    addr.town ||
    null;

  const city =
    addr.city ||
    addr.town ||
    addr.state_district ||
    addr.county ||
    addr.state ||
    null;

  const landmark =
    raw.name && raw.name.trim() && raw.name.trim() !== roadName ? raw.name.trim() : null;

  return {
    roadName: roadName ? roadName.trim() : null,
    neighborhood: neighborhood ? neighborhood.trim() : null,
    city: city ? city.trim() : null,
    formattedAddress: raw.display_name ? raw.display_name.trim() : null,
    nearbyLandmarks: landmark ? [landmark] : [],
    source: 'nominatim_osm',
    updatedAt: timestampMs,
  };
}

/**
 * Maps OpenStreetMap Overpass tags to our 3D Reality building archetype cleanly.
 */
export function mapOsmTagsToBuildingArchetype(
  tags: Record<string, string | undefined>
): BuildingArchetype {
  const joined = [
    tags.amenity,
    tags.shop,
    tags.building,
    tags.office,
    tags.tourism,
    tags.historic,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/hospital|clinic|university|school|college|police|townhall|civic|public/.test(joined)) {
    return 'hospital_civic';
  }
  if (/mall|department_store|supermarket|marketplace|commercial/.test(joined)) {
    return 'mall_plaza';
  }
  if (/office|it|tech|company|bank/.test(joined)) {
    return 'it_tower';
  }
  if (/historic|museum|monument|temple|heritage|attraction/.test(joined)) {
    return 'heritage';
  }
  if (/apartments|residential|house|hotel/.test(joined)) {
    return 'apartment';
  }
  return 'shop_complex';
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
      offRouteMeters: null,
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
      offRouteMeters: null,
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
    offRouteMeters: Math.round(minDist),
  };
}

/**
 * Converts a Google Places primaryType + archetype into a crisp readable building label.
 */
export function formatBuildingCategory(
  primaryType: string | null | undefined,
  archetype: BuildingArchetype
): string {
  const clean = (primaryType ?? '').replace(/_/g, ' ').trim();
  if (clean && clean !== 'establishment' && clean !== 'point of interest') {
    return clean
      .split(' ')
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  const fallback: Record<BuildingArchetype, string> = {
    hospital_civic: 'Hospital / Civic',
    mall_plaza: 'Mall & Plaza',
    it_tower: 'Tech / Office',
    heritage: 'Landmark',
    shop_complex: 'Commercial',
    apartment: 'Building',
  };
  return fallback[archetype];
}

/**
 * Projects a real map building into the moving vehicle's local frame (along-track & lateral meters).
 * Positive alongTrackMeters = ahead of car; negative = behind/passed by car.
 * Positive lateralMeters = right side of car; negative = left side of car.
 */
export function computeBuildingRelativeGeometry(params: {
  vehiclePos: LatLngLiteral;
  headingDeg: number;
  buildingPos: LatLngLiteral;
}): {
  distanceMeters: number;
  alongTrackMeters: number;
  lateralMeters: number;
  side: 'left' | 'right';
} {
  const { vehiclePos, headingDeg, buildingPos } = params;
  const latRad = (vehiclePos.lat * Math.PI) / 180;
  const dNorth = (buildingPos.lat - vehiclePos.lat) * 111320;
  const dEast = (buildingPos.lng - vehiclePos.lng) * 111320 * Math.cos(latRad);

  const headingRad = (headingDeg * Math.PI) / 180;
  const fwdEast = Math.sin(headingRad);
  const fwdNorth = Math.cos(headingRad);
  const rightEast = Math.cos(headingRad);
  const rightNorth = -Math.sin(headingRad);

  const alongTrackMeters = Math.round(dEast * fwdEast + dNorth * fwdNorth);
  const lateralMeters = Math.round(dEast * rightEast + dNorth * rightNorth);
  const distanceMeters = Math.round(Math.hypot(dEast, dNorth));
  const side: 'left' | 'right' = lateralMeters < 0 ? 'left' : 'right';

  return {
    distanceMeters,
    alongTrackMeters,
    lateralMeters,
    side,
  };
}

export function createInitialPassByState(): PassByTrackerState {
  return {
    currentRoadName: null,
    justPassedRoad: null,
    passedRoads: [],
    trackedBuildings: [],
    passingNowBuilding: null,
    justPassedBuilding: null,
    passedBuildings: [],
    seenAheadIds: [],
  };
}

function formatShortTime(tsMs: number): string {
  return new Date(tsMs).toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Canonicalizes road abbreviations (e.g. "Mahatma Gandhi Rd" === "Mahatma Gandhi Road")
 * so Geocoder vs Google Routes wording differences never trigger false road-passed events.
 */
export function normalizeRoadNameForCompare(name: string): string {
  return name
    .toLowerCase()
    .replace(/[.,/\\-]+/g, ' ')
    .replace(/\brd\b/g, 'road')
    .replace(/\bst\b/g, 'street')
    .replace(/\bave\b/g, 'avenue')
    .replace(/\bhwy\b/g, 'highway')
    .replace(/\bexpy\b/g, 'expressway')
    .replace(/\bblvd\b/g, 'boulevard')
    .replace(/\bjn\b/g, 'junction')
    .replace(/\bcir\b/g, 'circle')
    .replace(/\bmg\b/g, 'mahatma gandhi')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure state transition engine that tracks:
 * 1) Which road the vehicle is currently on and which roads it has passed.
 * 2) Which real nearby buildings are approaching, currently passing beside the car (Left/Right),
 *    or have been passed out of view.
 */
export function updateRoadAndBuildingPassTracker(
  prev: PassByTrackerState,
  params: {
    vehiclePos: LatLngLiteral | null;
    headingDeg: number | null | undefined;
    activeRoadName: string | null;
    neighborhood: string | null;
    city: string | null;
    nearbyBuildings: NearbyMapBuilding[];
    nowMs?: number;
  }
): PassByTrackerState {
  const {
    vehiclePos,
    headingDeg,
    activeRoadName,
    neighborhood,
    city,
    nearbyBuildings,
    nowMs = Date.now(),
  } = params;

  const cleanRoad = activeRoadName?.trim() || null;
  let currentRoadName = prev.currentRoadName;
  let passedRoads = prev.passedRoads;
  let justPassedRoad = prev.justPassedRoad;

  if (cleanRoad) {
    if (
      prev.currentRoadName &&
      normalizeRoadNameForCompare(prev.currentRoadName) !==
        normalizeRoadNameForCompare(cleanRoad)
    ) {
      const record: PassedRoadRecord = {
        id: `road-${nowMs}-${normalizeRoadNameForCompare(prev.currentRoadName).replace(/[^a-z0-9]/g, '')}`,
        roadName: prev.currentRoadName,
        neighborhood,
        city,
        passedAt: nowMs,
        passedTimeLabel: formatShortTime(nowMs),
      };
      justPassedRoad = record;
      passedRoads = [
        record,
        ...prev.passedRoads.filter(
          (r) =>
            normalizeRoadNameForCompare(r.roadName) !==
            normalizeRoadNameForCompare(record.roadName)
        ),
      ].slice(0, 12);
    }
    currentRoadName = cleanRoad;
  }

  if (!vehiclePos || nearbyBuildings.length === 0) {
    return {
      ...prev,
      currentRoadName,
      justPassedRoad,
      passedRoads,
      trackedBuildings: [],
      passingNowBuilding: null,
    };
  }

  const effectiveHeading =
    typeof headingDeg === 'number' && Number.isFinite(headingDeg) ? headingDeg : 0;

  const alreadyPassedIds = new Set(prev.passedBuildings.map((b) => b.placeId));
  const seenAheadSet = new Set(prev.seenAheadIds);
  const newlyPassed: PassedBuildingRecord[] = [];

  const trackedBuildings: TrackedMapBuilding[] = nearbyBuildings
    .map((b) => {
      const geom = computeBuildingRelativeGeometry({
        vehiclePos,
        headingDeg: effectiveHeading,
        buildingPos: b.location,
      });
      const categoryLabel = formatBuildingCategory(b.primaryType, b.archetype);

      if (geom.alongTrackMeters > -10 && geom.distanceMeters <= 450) {
        seenAheadSet.add(b.placeId);
      }

      let status: BuildingPassStatus = 'approaching';
      const inPassingZone =
        geom.alongTrackMeters >= -32 &&
        geom.alongTrackMeters <= 45 &&
        Math.abs(geom.lateralMeters) <= 220;

      if (alreadyPassedIds.has(b.placeId)) {
        status = 'passed';
      } else if (inPassingZone) {
        status = 'passing';
      } else if (geom.alongTrackMeters < -32 && Math.abs(geom.lateralMeters) <= 260) {
        status = 'passed';
        // Record as newly passed if we either saw it ahead/passing earlier OR drove closely past it
        if (seenAheadSet.has(b.placeId) || geom.distanceMeters <= 170) {
          newlyPassed.push({
            placeId: b.placeId,
            name: b.name,
            categoryLabel,
            archetype: b.archetype,
            side: geom.side,
            distanceMeters: geom.distanceMeters,
            roadName: currentRoadName,
            passedAt: nowMs,
            passedTimeLabel: formatShortTime(nowMs),
          });
          alreadyPassedIds.add(b.placeId);
        }
      }

      return {
        ...b,
        categoryLabel,
        side: geom.side,
        distanceMeters: geom.distanceMeters,
        alongTrackMeters: geom.alongTrackMeters,
        lateralMeters: geom.lateralMeters,
        status,
      };
    })
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  const passingCandidates = trackedBuildings.filter((b) => b.status === 'passing');
  const passingNowBuilding = passingCandidates[0] ?? null;

  const passedBuildings =
    newlyPassed.length > 0
      ? [
          ...newlyPassed,
          ...prev.passedBuildings.filter(
            (existing) => !newlyPassed.some((n) => n.placeId === existing.placeId)
          ),
        ].slice(0, 20)
      : prev.passedBuildings;

  const justPassedBuilding = passedBuildings[0] ?? prev.justPassedBuilding;

  return {
    currentRoadName,
    justPassedRoad,
    passedRoads,
    trackedBuildings,
    passingNowBuilding,
    justPassedBuilding,
    passedBuildings,
    seenAheadIds: Array.from(seenAheadSet).slice(-60),
  };
}

/**
 * Smoothly samples a point & compass heading at an exact distance (in meters) along a route polyline.
 */
export function sampleRoutePointAtDistance(
  path: LatLngLiteral[],
  distanceMeters: number
): {
  position: LatLngLiteral;
  headingDeg: number;
  reachedEnd: boolean;
  totalLengthMeters: number;
} {
  if (path.length === 0) {
    return {
      position: { lat: 0, lng: 0 },
      headingDeg: 0,
      reachedEnd: true,
      totalLengthMeters: 0,
    };
  }
  if (path.length === 1) {
    return {
      position: path[0],
      headingDeg: 0,
      reachedEnd: true,
      totalLengthMeters: 0,
    };
  }

  let totalLengthMeters = 0;
  const segLengths: number[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const segLen = haversineMeters(path[i], path[i + 1]);
    segLengths.push(segLen);
    totalLengthMeters += segLen;
  }

  const clampedDist = Math.max(0, Math.min(distanceMeters, totalLengthMeters));
  let walked = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (walked + segLen >= clampedDist || i === segLengths.length - 1) {
      const t = segLen > 0.01 ? Math.max(0, Math.min(1, (clampedDist - walked) / segLen)) : 0;
      const a = path[i];
      const b = path[i + 1];
      return {
        position: {
          lat: a.lat + (b.lat - a.lat) * t,
          lng: a.lng + (b.lng - a.lng) * t,
        },
        headingDeg: computeBearingDegrees(a, b),
        reachedEnd: distanceMeters >= totalLengthMeters - 1,
        totalLengthMeters,
      };
    }
    walked += segLen;
  }

  const lastIdx = path.length - 1;
  return {
    position: path[lastIdx],
    headingDeg: computeBearingDegrees(path[lastIdx - 1], path[lastIdx]),
    reachedEnd: true,
    totalLengthMeters,
  };
}
