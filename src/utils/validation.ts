import {
  DriveProfile,
  IncidentSnapshot,
  LatLngLiteral,
  PersonalizedPreferences,
  RealPlace,
} from '../types/trip';
import { createDefaultPreferences } from './tripEngine';

const VALID_DRIVE_PROFILES: ReadonlySet<DriveProfile> = new Set([
  'chill',
  'standard',
  'hurry',
]);

/**
 * Strips control characters and unsafe markup characters from user search queries
 * while preserving natural Indian place names, punctuation, and numbers.
 */
export function sanitizePlaceQuery(input: string, maxLength = 120): string {
  return input
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates finite WGS84 coordinates within valid Earth bounds.
 */
export function isValidLatLng(loc: unknown): loc is LatLngLiteral {
  if (!loc || typeof loc !== 'object') return false;
  const candidate = loc as Record<string, unknown>;
  const lat = candidate.lat;
  const lng = candidate.lng;
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Clamps CV detection confidence floor to safe operational bounds (0.25 .. 0.95).
 */
export function validateConfidenceFloor(val: number): number {
  if (!Number.isFinite(val)) return 0.45;
  return Math.max(0.25, Math.min(0.95, Number(val.toFixed(2))));
}

function sanitizeRealPlace(raw: unknown): RealPlace | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.placeId !== 'string' || typeof obj.name !== 'string') return null;
  if (!isValidLatLng(obj.location)) return null;
  const placeId = sanitizePlaceQuery(obj.placeId, 160);
  const name = sanitizePlaceQuery(obj.name, 140);
  const address = typeof obj.address === 'string' ? sanitizePlaceQuery(obj.address, 240) : '';
  if (!placeId || !name) return null;
  return { placeId, name, address, location: { lat: obj.location.lat, lng: obj.location.lng } };
}

/**
 * Safely hydrates persisted localStorage preferences, rejecting corrupted shapes
 * or invalid types rather than trusting arbitrary JSON.
 */
export function sanitizeStoredPreferences(raw: unknown): PersonalizedPreferences {
  const defaults = createDefaultPreferences();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const driveProfile: DriveProfile =
    typeof obj.driveProfile === 'string' && VALID_DRIVE_PROFILES.has(obj.driveProfile as DriveProfile)
      ? (obj.driveProfile as DriveProfile)
      : defaults.driveProfile;

  const favoritePlaces = Array.isArray(obj.favoritePlaces)
    ? obj.favoritePlaces.map(sanitizeRealPlace).filter((p): p is RealPlace => p !== null).slice(0, 20)
    : [];

  const recentPlaces = Array.isArray(obj.recentPlaces)
    ? obj.recentPlaces.map(sanitizeRealPlace).filter((p): p is RealPlace => p !== null).slice(0, 20)
    : [];

  const placeVisitCounts: Record<string, number> = {};
  if (obj.placeVisitCounts && typeof obj.placeVisitCounts === 'object') {
    for (const [k, v] of Object.entries(obj.placeVisitCounts as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 100000) {
        placeVisitCounts[sanitizePlaceQuery(k, 160)] = Math.floor(v);
      }
    }
  }

  return {
    driveProfile,
    autoActivateOnMotion:
      typeof obj.autoActivateOnMotion === 'boolean'
        ? obj.autoActivateOnMotion
        : defaults.autoActivateOnMotion,
    autoResumeFromWait:
      typeof obj.autoResumeFromWait === 'boolean'
        ? obj.autoResumeFromWait
        : defaults.autoResumeFromWait,
    showTrafficLayer:
      typeof obj.showTrafficLayer === 'boolean'
        ? obj.showTrafficLayer
        : defaults.showTrafficLayer,
    favoritePlaces,
    recentPlaces,
    homePlace: sanitizeRealPlace(obj.homePlace),
    workPlace: sanitizeRealPlace(obj.workPlace),
    placeVisitCounts,
    corridorCongestionHistory:
      obj.corridorCongestionHistory && typeof obj.corridorCongestionHistory === 'object'
        ? (obj.corridorCongestionHistory as PersonalizedPreferences['corridorCongestionHistory'])
        : undefined,
  };
}

/**
 * Validates and clamps an incident snapshot payload before storing locally or syncing.
 */
export function sanitizeIncidentSnapshot(raw: unknown): IncidentSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.capturedAt !== 'string') return null;

  const imageDataUrl =
    typeof obj.imageDataUrl === 'string' &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(obj.imageDataUrl) &&
    obj.imageDataUrl.length <= 800_000
      ? obj.imageDataUrl
      : null;

  return {
    id: sanitizePlaceQuery(obj.id, 64),
    capturedAt: sanitizePlaceQuery(obj.capturedAt, 32),
    timestampMs: typeof obj.timestampMs === 'number' && Number.isFinite(obj.timestampMs) ? obj.timestampMs : Date.now(),
    roadName: typeof obj.roadName === 'string' ? sanitizePlaceQuery(obj.roadName, 120) : 'Active Corridor',
    speedKmh:
      typeof obj.speedKmh === 'number' && Number.isFinite(obj.speedKmh)
        ? Math.max(0, Math.min(260, Math.round(obj.speedKmh)))
        : 0,
    visionSource:
      obj.visionSource === 'browser_cv' || obj.visionSource === 'fastapi_cv'
        ? obj.visionSource
        : 'standby',
    summary: typeof obj.summary === 'string' ? sanitizePlaceQuery(obj.summary, 200) : 'Snapshot captured',
    objectsCount:
      typeof obj.objectsCount === 'number' && Number.isFinite(obj.objectsCount)
        ? Math.max(0, Math.min(200, Math.floor(obj.objectsCount)))
        : 0,
    imageDataUrl,
  };
}
