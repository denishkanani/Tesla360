import {
  AccelerationTelemetry,
  DriveProfile,
  DrivingState,
  GearState,
  GpsReading,
  LatLngLiteral,
  PersonalizedPreferences,
  RealPlace,
  SpeedAdvisory,
  TripWaypoint,
  WeatherCondition,
} from '../types/trip';

const EARTH_RADIUS_M = 6371000;

export const DRIVING_ACTIVATION_SPEED_KMH = 5;
export const AUTO_RESUME_SPEED_KMH = 6;
export const WAYPOINT_ARRIVAL_RADIUS_M = 45;

const WEATHER_MULTIPLIER: Record<WeatherCondition, number> = {
  clear: 1.0,
  night: 0.9,
  monsoon: 0.72,
  fog: 0.62,
};

const PROFILE_OFFSET_KMH: Record<DriveProfile, number> = {
  chill: -5,
  standard: 0,
  hurry: 5,
};

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Calculates great-circle distance between two coordinates in meters. */
export function haversineMeters(a: LatLngLiteral, b: LatLngLiteral): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_M * c;
}

/** Computes compass bearing (0-360 degrees clockwise from North) from point a to b. */
export function computeBearingDegrees(a: LatLngLiteral, b: LatLngLiteral): number {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLng = toRad(b.lng - a.lng);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Derives realistic speed in km/h from browser Geolocation coordinates,
 * falling back to Haversine displacement when `coords.speed` is null.
 */
export function deriveGpsSpeedKmh(params: {
  prevReading: GpsReading | null;
  lat: number;
  lng: number;
  timestamp: number;
  reportedSpeedMps: number | null;
}): number {
  const { prevReading, lat, lng, timestamp, reportedSpeedMps } = params;

  if (
    typeof reportedSpeedMps === 'number' &&
    Number.isFinite(reportedSpeedMps) &&
    reportedSpeedMps >= 0
  ) {
    const kmh = reportedSpeedMps * 3.6;
    return kmh < 0.8 ? 0 : Math.min(220, Math.round(kmh));
  }

  if (!prevReading) return 0;
  const dtSec = (timestamp - prevReading.timestamp) / 1000;
  if (dtSec <= 0.25) return prevReading.speedKmh;

  const distM = haversineMeters(
    { lat: prevReading.lat, lng: prevReading.lng },
    { lat, lng }
  );
  // Filter GPS drift below 1.8m
  if (distM < 1.8) return 0;

  const kmh = (distM / dtSec) * 3.6;
  if (!Number.isFinite(kmh) || kmh > 220) return prevReading.speedKmh;
  return kmh < 0.8 ? 0 : Math.round(kmh);
}

/**
 * Evaluates automatic driving activation and Stop & Wait transitions
 * based on live speed and explicit driver wait-hold intent.
 */
export function evaluateDrivingTransition(params: {
  currentState: DrivingState;
  speedKmh: number;
  holdLocked: boolean;
  autoActivateOnMotion: boolean;
  autoResumeFromWait: boolean;
  hasActiveRoute: boolean;
  stationaryDurationSec?: number;
}): {
  nextState: DrivingState;
  nextHoldLocked: boolean;
  transitionReason: string | null;
} {
  const {
    currentState,
    speedKmh,
    holdLocked,
    autoActivateOnMotion,
    autoResumeFromWait,
    hasActiveRoute,
    stationaryDurationSec = 0,
  } = params;

  if (currentState === 'arrived') {
    if (autoActivateOnMotion && hasActiveRoute && speedKmh >= DRIVING_ACTIVATION_SPEED_KMH && !holdLocked) {
      return {
        nextState: 'driving_active',
        nextHoldLocked: false,
        transitionReason: `Driving activated (${speedKmh} km/h)`,
      };
    }
    return { nextState: 'arrived', nextHoldLocked: holdLocked, transitionReason: null };
  }

  if (currentState === 'stop_and_wait') {
    if (!holdLocked && autoResumeFromWait && speedKmh >= AUTO_RESUME_SPEED_KMH) {
      return {
        nextState: 'driving_active',
        nextHoldLocked: false,
        transitionReason: `Motion detected (${speedKmh} km/h) · Resumed driving`,
      };
    }
    if (holdLocked && autoResumeFromWait && speedKmh >= 14) {
      return {
        nextState: 'driving_active',
        nextHoldLocked: false,
        transitionReason: `Driving detected (${speedKmh} km/h) · Wait hold released`,
      };
    }
    return { nextState: 'stop_and_wait', nextHoldLocked: holdLocked, transitionReason: null };
  }

  if (currentState === 'standby') {
    if (autoActivateOnMotion && speedKmh >= DRIVING_ACTIVATION_SPEED_KMH) {
      return {
        nextState: 'driving_active',
        nextHoldLocked: false,
        transitionReason: `Live driving activated at ${speedKmh} km/h`,
      };
    }
    return { nextState: 'standby', nextHoldLocked: false, transitionReason: null };
  }

  // currentState === 'driving_active': auto-switch to standby when stopped stationary
  if (autoActivateOnMotion && speedKmh < 2 && stationaryDurationSec >= 8) {
    return {
      nextState: 'standby',
      nextHoldLocked: false,
      transitionReason: 'Movement stopped · Switched to Standby',
    };
  }

  return { nextState: 'driving_active', nextHoldLocked: false, transitionReason: null };
}

/**
 * Checks if the vehicle has arrived within radius of the active waypoint or final destination.
 */
export function checkWaypointArrival(params: {
  position: LatLngLiteral;
  waypoints: TripWaypoint[];
  arrivalRadiusMeters?: number;
}): {
  event: 'none' | 'reached_stop' | 'arrived_destination';
  reachedWaypoint: TripWaypoint | null;
  distanceToNextMeters: number | null;
} {
  const { position, waypoints, arrivalRadiusMeters = WAYPOINT_ARRIVAL_RADIUS_M } = params;
  const nextPending = waypoints.find((w) => !w.completed);
  if (!nextPending) {
    return { event: 'none', reachedWaypoint: null, distanceToNextMeters: null };
  }

  const dist = haversineMeters(position, nextPending.location);
  if (dist <= arrivalRadiusMeters) {
    return {
      event: nextPending.kind === 'destination' ? 'arrived_destination' : 'reached_stop',
      reachedWaypoint: nextPending,
      distanceToNextMeters: Math.round(dist),
    };
  }

  return {
    event: 'none',
    reachedWaypoint: null,
    distanceToNextMeters: Math.round(dist),
  };
}

export function deriveGearState(drivingState: DrivingState): GearState {
  if (drivingState === 'driving_active') return 'D';
  return 'P';
}

/**
 * Classifies live longitudinal acceleration/braking state from consecutive speed samples
 * so cockpit speed & gear indicators reflect active propulsion, steady cruise, or yield braking.
 */
export function computeAccelerationTelemetry(params: {
  prevSpeedKmh: number;
  currentSpeedKmh: number;
  dtSec: number;
  drivingState: DrivingState;
  hazardBraking?: boolean;
}): AccelerationTelemetry {
  const { prevSpeedKmh, currentSpeedKmh, dtSec, drivingState, hazardBraking = false } = params;

  if (drivingState === 'stop_and_wait') {
    return { state: 'braking', mps2: -1.2, label: 'Hold Brake' };
  }

  const safeDt = Math.max(0.15, Math.min(10, dtSec));
  const deltaMps = (currentSpeedKmh - prevSpeedKmh) / 3.6;
  const rawMps2 = Number((deltaMps / safeDt).toFixed(2));

  if (hazardBraking && (currentSpeedKmh >= 2 || rawMps2 <= 0)) {
    const brakeVal = rawMps2 < -0.35 ? rawMps2 : -1.6;
    return { state: 'braking', mps2: brakeVal, label: 'Yield Braking' };
  }

  if (currentSpeedKmh < 2 && prevSpeedKmh < 2) {
    return { state: 'idle', mps2: 0, label: 'Standby' };
  }

  if (rawMps2 >= 0.35) {
    return { state: 'accelerating', mps2: rawMps2, label: 'Accelerating' };
  }
  if (rawMps2 <= -0.35) {
    return { state: 'braking', mps2: rawMps2, label: 'Braking' };
  }
  return { state: 'cruising', mps2: rawMps2, label: 'Cruising' };
}

export function calculateAdvisorySpeed(params: {
  currentSpeedKmh: number;
  weather: WeatherCondition;
  driveProfile: DriveProfile;
  baseCapKmh?: number;
}): SpeedAdvisory {
  const { currentSpeedKmh, weather, driveProfile, baseCapKmh = 60 } = params;
  const factors: string[] = [];

  if (weather === 'monsoon') factors.push('Monsoon -28%');
  if (weather === 'fog') factors.push('Fog -38%');
  if (weather === 'night') factors.push('Night -10%');

  const weatherAdjusted = baseCapKmh * WEATHER_MULTIPLIER[weather];
  const advisoryMaxKmh = Math.max(
    20,
    Math.round(weatherAdjusted + PROFILE_OFFSET_KMH[driveProfile])
  );

  if (driveProfile !== 'standard') {
    factors.push(driveProfile === 'chill' ? 'Chill Margin' : 'Hurry Margin');
  }
  if (factors.length === 0) {
    factors.push('Clear Conditions');
  }

  let status: SpeedAdvisory['status'] = 'nominal';
  if (currentSpeedKmh > advisoryMaxKmh + 5) {
    status = 'over_advisory';
  } else if (currentSpeedKmh > advisoryMaxKmh - 2 && currentSpeedKmh > 0) {
    status = 'caution';
  }

  return {
    advisoryMaxKmh,
    baseUrbanCapKmh: baseCapKmh,
    factors,
    status,
  };
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatDistanceKm(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function createDefaultPreferences(): PersonalizedPreferences {
  return {
    driveProfile: 'standard',
    autoActivateOnMotion: true,
    autoResumeFromWait: true,
    showTrafficLayer: true,
    favoritePlaces: [],
    recentPlaces: [],
    homePlace: null,
    workPlace: null,
    placeVisitCounts: {},
  };
}

export function setSavedAnchorPlace(
  prefs: PersonalizedPreferences,
  kind: 'home' | 'work',
  place: RealPlace | null
): PersonalizedPreferences {
  return kind === 'home'
    ? { ...prefs, homePlace: place }
    : { ...prefs, workPlace: place };
}

export function recordPlaceVisit(
  prefs: PersonalizedPreferences,
  place: RealPlace
): PersonalizedPreferences {
  const nextCounts = {
    ...prefs.placeVisitCounts,
    [place.placeId]: (prefs.placeVisitCounts[place.placeId] ?? 0) + 1,
  };
  const nextRecent = [
    place,
    ...prefs.recentPlaces.filter((p) => p.placeId !== place.placeId),
  ].slice(0, 6);

  return {
    ...prefs,
    recentPlaces: nextRecent,
    placeVisitCounts: nextCounts,
  };
}

export function toggleFavoritePlace(
  prefs: PersonalizedPreferences,
  place: RealPlace
): PersonalizedPreferences {
  const exists = prefs.favoritePlaces.some((p) => p.placeId === place.placeId);
  const nextFavs = exists
    ? prefs.favoritePlaces.filter((p) => p.placeId !== place.placeId)
    : [place, ...prefs.favoritePlaces].slice(0, 8);

  return {
    ...prefs,
    favoritePlaces: nextFavs,
  };
}
