import type { LatLngLiteral, RouteSummary } from '../types/trip';

export interface OsmTileProviderConfig {
  url: string;
  attribution: string;
  maxZoom: number;
  isDefaultPublicOsm: boolean;
  usagePolicyNote: string;
}

export const DEFAULT_OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const DEFAULT_OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

/**
 * Resolves a configurable OpenStreetMap-compatible tile provider URL & attribution.
 * Defaults to OpenStreetMap Standard Tiles with required attribution and fair-use guidance.
 */
export function resolveOsmTileConfig(env?: {
  VITE_OSM_TILE_URL?: string | null;
  VITE_OSM_TILE_ATTRIBUTION?: string | null;
}): OsmTileProviderConfig {
  const rawUrl = (env?.VITE_OSM_TILE_URL ?? '').trim();
  const rawAttribution = (env?.VITE_OSM_TILE_ATTRIBUTION ?? '').trim();

  let validUrl = DEFAULT_OSM_TILE_URL;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl.replace(/\{[zxy]\}/g, '0'));
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        validUrl = rawUrl;
      }
    } catch {
      validUrl = DEFAULT_OSM_TILE_URL;
    }
  }

  const isDefaultPublicOsm = validUrl.includes('tile.openstreetmap.org');
  return {
    url: validUrl,
    attribution: rawAttribution || DEFAULT_OSM_ATTRIBUTION,
    maxZoom: 19,
    isDefaultPublicOsm,
    usagePolicyNote: isDefaultPublicOsm
      ? 'Uses OpenStreetMap public tiles for development/demo; configure VITE_OSM_TILE_URL for dedicated tile hosting.'
      : 'Using environment-configured OpenStreetMap-compatible tile provider.',
  };
}

/**
 * Parses and validates user-entered numeric latitude/longitude coordinates for manual GPS fallback.
 */
export function parseManualCoordinates(
  latInput: string | number,
  lngInput: string | number
): { valid: true; location: LatLngLiteral } | { valid: false; error: string } {
  const latStr = String(latInput ?? '').trim();
  const lngStr = String(lngInput ?? '').trim();
  if (!latStr || !lngStr) {
    return { valid: false, error: 'Enter both latitude and longitude.' };
  }
  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!Number.isFinite(lat) || lat < -85 || lat > 85) {
    return { valid: false, error: 'Latitude must be between -85 and 85.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { valid: false, error: 'Longitude must be between -180 and 180.' };
  }
  return {
    valid: true,
    location: {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
    },
  };
}

/**
 * Converts a viewport pointer coordinate inside a rotated inner map wrapper back into
 * the inner unrotated container point so Leaflet click coordinates remain exact at any rotation angle.
 */
export function computeRotatedLocalPoint(params: {
  clientX: number;
  clientY: number;
  outerCenterX: number;
  outerCenterY: number;
  innerWidth: number;
  innerHeight: number;
  rotationDeg: number;
}): { x: number; y: number } {
  const dx = params.clientX - params.outerCenterX;
  const dy = params.clientY - params.outerCenterY;
  const rad = (params.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Wrapper is rotated visually by -rotationDeg (CSS clockwise negative = counter-clockwise).
  // Inverse mapping rotates pointer vector by +rotationDeg.
  return {
    x: params.innerWidth / 2 + dx * cos - dy * sin,
    y: params.innerHeight / 2 + dx * sin + dy * cos,
  };
}

/**
 * Resolves the active route corridor summary when a user picks one of the available OSRM alternates.
 * Never fabricates route metrics; falls back cleanly to primary route.
 */
export function selectActiveRouteCorridor(
  routeSummary: RouteSummary | null,
  selectedAlternateIndex: number | null
): RouteSummary | null {
  if (!routeSummary) return null;
  if (selectedAlternateIndex === null) return routeSummary;
  const alt = routeSummary.alternates?.find((a) => a.index === selectedAlternateIndex);
  if (!alt || !alt.path || alt.path.length < 2) return routeSummary;
  return {
    ...routeSummary,
    distanceMeters: alt.distanceMeters,
    durationMillis: alt.durationMillis,
    staticDurationMillis: alt.staticDurationMillis ?? alt.durationMillis,
    description: alt.description || routeSummary.description,
    path: alt.path,
  };
}
