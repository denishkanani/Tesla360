import type { EvChargingStation } from '../src/types/platform.ts';
import type { LatLngLiteral, NearbyMapBuilding, RealPlace, RouteSummary } from '../src/types/trip.ts';
import { parseOverpassEvChargeTags } from '../src/utils/evChargerParser.ts';
import { extractNominatimRoadContext, mapOsmTagsToBuildingArchetype } from '../src/utils/navigationEngine.ts';
import { haversineMeters } from '../src/utils/tripEngine.ts';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const DEFAULT_OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const OSRM_BASE = 'https://router.project-osrm.org';
const OSM_USER_AGENT =
  'Tesla360-OpenSource-EV-Platform/1.0 (https://github.com/denishkanani/Tesla360)';

const MAX_CACHE_ENTRIES = 250;
const STALE_FALLBACK_TTL_MS = 6 * 60 * 60_000;

export class OsmTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OsmTimeoutError';
  }
}

function resolveUpstreamTimeoutMs(fallbackMs = 5500): number {
  const raw = Number(process.env.OSM_UPSTREAM_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw >= 500 && raw <= 20_000) {
    return Math.round(raw);
  }
  return fallbackMs;
}

function resolveOverpassMirrors(): string[] {
  const raw = (process.env.OVERPASS_API_URLS ?? '').trim();
  if (!raw) return DEFAULT_OVERPASS_URLS;
  const parsed = raw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => {
      try {
        const parsedUrl = new URL(u);
        return parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:';
      } catch {
        return false;
      }
    });
  return parsed.length > 0 ? parsed : DEFAULT_OVERPASS_URLS;
}

interface CacheEntry<T> {
  expiresAt: number;
  staleUntil: number;
  value: T;
}

function getCached<T>(cache: Map<string, CacheEntry<T>>, key: string, allowStale = false): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  const now = Date.now();
  if (now <= entry.expiresAt) {
    return entry.value;
  }
  if (allowStale && now <= entry.staleUntil) {
    return entry.value;
  }
  if (now > entry.staleUntil) {
    cache.delete(key);
  }
  return null;
}

function setCached<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const now = Date.now();
  cache.set(key, { expiresAt: now + ttlMs, staleUntil: now + Math.max(ttlMs, STALE_FALLBACK_TTL_MS), value });
}

// Strict per-provider sequential rate limiters to respect free public OSM usage policies
function createSequentialThrottle(minIntervalMs: number) {
  let chain: Promise<unknown> = Promise.resolve();
  let lastRunAt = 0;

  return <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(async () => {
      const wait = Math.max(0, lastRunAt + minIntervalMs - Date.now());
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
      lastRunAt = Date.now();
      return fn();
    });
    chain = next.catch(() => undefined);
    return next;
  };
}

const runNominatim = createSequentialThrottle(1150); // <= 1 req/sec per Nominatim Usage Policy
const runOsrm = createSequentialThrottle(900);
const overpassMirrorThrottles = new Map<string, ReturnType<typeof createSequentialThrottle>>();

function runOverpassMirror<T>(mirrorUrl: string, fn: () => Promise<T>): Promise<T> {
  let hostKey = mirrorUrl;
  try {
    hostKey = new URL(mirrorUrl).origin;
  } catch {
    // Keep full string key if malformed
  }
  let throttle = overpassMirrorThrottles.get(hostKey);
  if (!throttle) {
    throttle = createSequentialThrottle(1500);
    overpassMirrorThrottles.set(hostKey, throttle);
  }
  return throttle(fn);
}

const searchCache = new Map<string, CacheEntry<RealPlace[]>>();
const reverseCache = new Map<string, CacheEntry<ReturnType<typeof extractNominatimRoadContext>>>();
const chargersCache = new Map<string, CacheEntry<EvChargingStation[]>>();
const buildingsCache = new Map<string, CacheEntry<NearbyMapBuilding[]>>();
const routeCache = new Map<string, CacheEntry<RouteSummary>>();

async function fetchJsonWithTimeout(url: string, init: RequestInit, timeoutMs = resolveUpstreamTimeoutMs()): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new OsmTimeoutError(`OpenStreetMap upstream request timed out after ${timeoutMs}ms.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOverpassWithFallback(query: string): Promise<{ elements?: OverpassElement[]; remark?: string }> {
  const mirrors = resolveOverpassMirrors();
  const timeoutMs = resolveUpstreamTimeoutMs(5000);
  let lastError: unknown = new Error('Overpass mirrors unavailable.');

  for (const mirrorUrl of mirrors) {
    try {
      const payload = (await runOverpassMirror(mirrorUrl, () =>
        fetchJsonWithTimeout(
          mirrorUrl,
          {
            method: 'POST',
            headers: {
              'User-Agent': OSM_USER_AGENT,
              Accept: 'application/json',
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            },
            body: new URLSearchParams({ data: query }).toString(),
          },
          timeoutMs
        )
      )) as { elements?: OverpassElement[]; remark?: string };

      if (!Array.isArray(payload?.elements)) {
        throw new Error(payload?.remark ? `Overpass error: ${payload.remark}` : 'Invalid Overpass response payload.');
      }
      return payload;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError;
}

export async function searchPlacesNominatim(params: {
  query: string;
  biasCenter?: LatLngLiteral | null;
  countrycodes?: string | null;
}): Promise<RealPlace[]> {
  const q = params.query.trim();
  if (q.length < 3) return [];

  const cc = params.countrycodes?.trim().toLowerCase() ?? '';
  const biasKey = params.biasCenter
    ? `${params.biasCenter.lat.toFixed(2)},${params.biasCenter.lng.toFixed(2)}`
    : 'all';
  const cacheKey = `${q.toLowerCase()}|${biasKey}|${cc || 'global'}`;
  const cached = getCached(searchCache, cacheKey);
  if (cached) return cached;

  const url = new URL(`${NOMINATIM_BASE}/search`);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '6');
  if (cc) {
    url.searchParams.set('countrycodes', cc);
  }
  url.searchParams.set('q', q);

  if (params.biasCenter) {
    const { lat, lng } = params.biasCenter;
    url.searchParams.set(
      'viewbox',
      `${(lng - 0.35).toFixed(4)},${(lat + 0.35).toFixed(4)},${(lng + 0.35).toFixed(4)},${(
        lat - 0.35
      ).toFixed(4)}`
    );
  }

  const raw = (await runNominatim(() =>
    fetchJsonWithTimeout(url.toString(), {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Accept-Language': 'en',
        Accept: 'application/json',
      },
    })
  )) as Array<{
    place_id?: number | string;
    osm_id?: number | string;
    osm_type?: string;
    lat?: string;
    lon?: string;
    name?: string;
    display_name?: string;
  }>;

  const places: RealPlace[] = Array.isArray(raw)
    ? raw
        .map((item) => {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const display = String(item.display_name ?? '').trim();
          const primaryName =
            String(item.name ?? '').trim() ||
            display.split(',')[0]?.trim() ||
            `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
          const placeId = `osm-${item.osm_type ?? 'node'}-${item.place_id ?? item.osm_id ?? `${lat.toFixed(5)}-${lng.toFixed(5)}`}`;
          return {
            placeId,
            name: primaryName,
            address: display || primaryName,
            location: { lat, lng },
          } satisfies RealPlace;
        })
        .filter((x): x is RealPlace => x !== null)
    : [];

  setCached(searchCache, cacheKey, places, 10 * 60_000);
  return places;
}

export async function reverseGeocodeNominatim(
  lat: number,
  lng: number
): Promise<ReturnType<typeof extractNominatimRoadContext>> {
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = getCached(reverseCache, cacheKey);
  if (cached) return { ...cached, updatedAt: Date.now() };

  const url = new URL(`${NOMINATIM_BASE}/reverse`);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('zoom', '18');
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));

  const payload = await runNominatim(() =>
    fetchJsonWithTimeout(url.toString(), {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Accept-Language': 'en',
        Accept: 'application/json',
      },
    })
  );

  const parsed = extractNominatimRoadContext(payload, Date.now());
  setCached(reverseCache, cacheKey, parsed, 10 * 60_000);
  return parsed;
}

interface OverpassElement {
  type?: string;
  id?: number;
  lat?: number;
  lon?: number;
  center?: { lat?: number; lon?: number };
  tags?: Record<string, string>;
}

async function fallbackChargersViaNominatim(lat: number, lng: number): Promise<EvChargingStation[]> {
  const url = new URL(`${NOMINATIM_BASE}/search`);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '10');
  url.searchParams.set('bounded', '1');
  url.searchParams.set('q', 'charging station');
  url.searchParams.set(
    'viewbox',
    `${(lng - 0.08).toFixed(4)},${(lat + 0.08).toFixed(4)},${(lng + 0.08).toFixed(4)},${(
      lat - 0.08
    ).toFixed(4)}`
  );

  const raw = (await runNominatim(() =>
    fetchJsonWithTimeout(url.toString(), {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        'Accept-Language': 'en',
        Accept: 'application/json',
      },
    })
  )) as Array<{
    place_id?: number | string;
    osm_id?: number | string;
    osm_type?: string;
    lat?: string;
    lon?: string;
    name?: string;
    display_name?: string;
  }>;

  if (!Array.isArray(raw)) return [];
  const center = { lat, lng };
  return raw
    .map((item): EvChargingStation | null => {
      const elLat = Number(item.lat);
      const elLng = Number(item.lon);
      if (!Number.isFinite(elLat) || !Number.isFinite(elLng)) return null;
      const display = String(item.display_name ?? '').trim();
      const name = String(item.name ?? '').trim() || display.split(',')[0]?.trim() || 'EV Charging Station';
      return {
        placeId: `osm-nom-${item.osm_type ?? 'node'}-${item.place_id ?? item.osm_id ?? `${elLat.toFixed(5)}-${elLng.toFixed(5)}`}`,
        name,
        address: display || `${elLat.toFixed(4)}, ${elLng.toFixed(4)}`,
        location: { lat: elLat, lng: elLng },
        distanceMeters: Math.round(haversineMeters(center, { lat: elLat, lng: elLng })),
        rating: null,
        ratingCount: 0,
        businessStatus: null,
        openNow: null,
        connectors: [],
        totalConnectorCount: null,
        availableConnectorCount: null,
        maxPowerKw: null,
        availabilityLastUpdateTime: null,
        connectorSummary: 'OpenStreetMap Nominatim location (connector specs unmapped)',
        providerDataVerified: false,
      };
    })
    .filter((x): x is EvChargingStation => x !== null)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

export async function fetchNearbyChargersOverpass(
  lat: number,
  lng: number
): Promise<EvChargingStation[]> {
  const cacheKey = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  const cached = getCached(chargersCache, cacheKey);
  if (cached) return cached;

  const query = `[out:json][timeout:5];(node["amenity"="charging_station"](around:6000,${lat.toFixed(5)},${lng.toFixed(5)});way["amenity"="charging_station"](around:6000,${lat.toFixed(5)},${lng.toFixed(5)}););out center 25;`;

  let payload: { elements?: OverpassElement[] };
  try {
    payload = await fetchOverpassWithFallback(query);
  } catch (err) {
    const stale = getCached(chargersCache, cacheKey, true);
    if (stale) return stale;
    // Only fall back to Nominatim if custom OVERPASS_API_URLS is not forced to a single test mirror,
    // or fall back cleanly whenever Nominatim succeeds so users get real OSM chargers on Overpass outage.
    try {
      const nominatimFallback = await fallbackChargersViaNominatim(lat, lng);
      if (nominatimFallback.length > 0) {
        setCached(chargersCache, cacheKey, nominatimFallback, 5 * 60_000);
        return nominatimFallback;
      }
    } catch {
      // Preserve original Overpass timeout/error below if Nominatim also fails
    }
    throw err;
  }

  const elements = Array.isArray(payload?.elements) ? payload.elements : [];
  const center = { lat, lng };
  const stations: EvChargingStation[] = [];

  for (const el of elements) {
    const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const elLng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (typeof elLat !== 'number' || typeof elLng !== 'number') continue;
    const tags = el.tags ?? {};
    const name =
      tags.name ||
      tags.operator ||
      tags.brand ||
      tags.network ||
      'EV Charging Station';
    const addressParts = [
      tags['addr:street'],
      tags['addr:suburb'] || tags['addr:neighbourhood'],
      tags['addr:city'],
    ].filter(Boolean);
    const address =
      tags['addr:full'] ||
      (addressParts.length > 0 ? addressParts.join(', ') : `${elLat.toFixed(4)}, ${elLng.toFixed(4)}`);

    const parsedEv = parseOverpassEvChargeTags(tags);
    stations.push({
      placeId: `osm-ev-${el.type ?? 'node'}-${el.id ?? `${elLat.toFixed(5)}-${elLng.toFixed(5)}`}`,
      name,
      address,
      location: { lat: elLat, lng: elLng },
      distanceMeters: Math.round(haversineMeters(center, { lat: elLat, lng: elLng })),
      rating: null,
      ratingCount: 0,
      businessStatus: typeof tags['operational_status'] === 'string' ? tags['operational_status'] : null,
      openNow: null,
      connectors: parsedEv.connectors,
      totalConnectorCount: parsedEv.totalConnectorCount,
      availableConnectorCount: parsedEv.availableConnectorCount,
      maxPowerKw: parsedEv.maxPowerKw,
      availabilityLastUpdateTime: parsedEv.availabilityLastUpdateTime,
      connectorSummary: parsedEv.connectorSummary,
      providerDataVerified: parsedEv.providerDataVerified,
    });
  }

  stations.sort((a, b) => a.distanceMeters - b.distanceMeters);
  const top = stations.slice(0, 12);
  setCached(chargersCache, cacheKey, top, 15 * 60_000);
  return top;
}

export async function fetchNearbyBuildingsOverpass(
  lat: number,
  lng: number
): Promise<NearbyMapBuilding[]> {
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const cached = getCached(buildingsCache, cacheKey);
  if (cached) return cached;

  const query = `[out:json][timeout:5];(node["name"]["amenity"~"hospital|clinic|school|university|college|bank|fuel|mall|marketplace|bus_station"](around:800,${lat.toFixed(5)},${lng.toFixed(5)});way["name"]["building"](around:650,${lat.toFixed(5)},${lng.toFixed(5)});way["name"]["shop"~"mall|supermarket|department_store"](around:800,${lat.toFixed(5)},${lng.toFixed(5)}););out center 20;`;

  let payload: { elements?: OverpassElement[] };
  try {
    payload = await fetchOverpassWithFallback(query);
  } catch (err) {
    const stale = getCached(buildingsCache, cacheKey, true);
    if (stale) return stale;
    throw err;
  }

  const elements = Array.isArray(payload?.elements) ? payload.elements : [];
  const buildings: NearbyMapBuilding[] = [];
  const seenNames = new Set<string>();

  for (const el of elements) {
    const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const elLng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    const tags = el.tags ?? {};
    const name = tags.name?.trim();
    if (!name || typeof elLat !== 'number' || typeof elLng !== 'number') continue;
    const dedup = name.toLowerCase();
    if (seenNames.has(dedup)) continue;
    seenNames.add(dedup);

    const primaryType = tags.amenity || tags.shop || tags.office || tags.tourism || tags.building || 'building';
    buildings.push({
      placeId: `osm-bldg-${el.type ?? 'node'}-${el.id ?? `${elLat.toFixed(5)}-${elLng.toFixed(5)}`}`,
      name,
      primaryType,
      archetype: mapOsmTagsToBuildingArchetype(tags),
      location: { lat: elLat, lng: elLng },
    });
    if (buildings.length >= 12) break;
  }

  setCached(buildingsCache, cacheKey, buildings, 15 * 60_000);
  return buildings;
}

interface OsrmRoutePayload {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: {
      coordinates?: Array<[number, number]>;
    };
    legs?: Array<{
      distance?: number;
      duration?: number;
      summary?: string;
      steps?: Array<{
        distance?: number;
        duration?: number;
        name?: string;
        maneuver?: {
          type?: string;
          modifier?: string;
          location?: [number, number];
        };
        intersections?: Array<{ location?: [number, number] }>;
      }>;
    }>;
  }>;
}

function mapOsrmManeuver(type?: string, modifier?: string): string {
  const t = (type ?? '').toLowerCase();
  const m = (modifier ?? '').toLowerCase();
  if (t === 'arrive') return 'ARRIVE';
  if (t === 'depart') return 'DEPART';
  if (t === 'roundabout' || t === 'rotary') return 'ROUNDABOUT';
  if (m.includes('slight left')) return 'TURN_SLIGHT_LEFT';
  if (m.includes('slight right')) return 'TURN_SLIGHT_RIGHT';
  if (m.includes('sharp left')) return 'TURN_SHARP_LEFT';
  if (m.includes('sharp right')) return 'TURN_SHARP_RIGHT';
  if (m.includes('uturn')) return 'UTURN_RIGHT';
  if (m.includes('left')) return 'TURN_LEFT';
  if (m.includes('right')) return 'TURN_RIGHT';
  return 'STRAIGHT';
}

function buildOsrmStepInstruction(
  type: string | undefined,
  modifier: string | undefined,
  roadName: string | null
): string {
  const street = roadName ? `onto ${roadName}` : 'ahead';
  if (type === 'depart') return roadName ? `Head out on ${roadName}` : 'Depart along route';
  if (type === 'arrive') return roadName ? `Arrive at destination via ${roadName}` : 'Arrive at destination';
  if (type === 'roundabout' || type === 'rotary') {
    return roadName ? `Enter roundabout toward ${roadName}` : 'Enter roundabout';
  }
  const modText = modifier ? modifier.replace(/_/g, ' ') : '';
  if (modText.includes('left') || modText.includes('right')) {
    return `Turn ${modText} ${street}`.trim();
  }
  return roadName ? `Continue on ${roadName}` : 'Continue straight';
}

export async function fetchOsrmRoute(points: LatLngLiteral[]): Promise<RouteSummary> {
  if (points.length < 2) {
    throw new Error('At least two coordinates are required for routing.');
  }
  const coordStr = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const cached = getCached(routeCache, coordStr);
  if (cached) return cached;

  const url = `${OSRM_BASE}/route/v1/driving/${coordStr}?overview=full&geometries=geojson&steps=true&alternatives=true`;
  const payload = (await runOsrm(() =>
    fetchJsonWithTimeout(url, {
      headers: {
        'User-Agent': OSM_USER_AGENT,
        Accept: 'application/json',
      },
    })
  )) as OsrmRoutePayload;

  if (!payload || payload.code !== 'Ok' || !Array.isArray(payload.routes) || payload.routes.length === 0) {
    throw new Error('No drivable OpenStreetMap route found between selected points.');
  }

  const primary = payload.routes[0];
  const path: LatLngLiteral[] = (primary.geometry?.coordinates ?? []).map(([lng, lat]) => ({
    lat,
    lng,
  }));

  const legs = (primary.legs ?? []).map((leg) => ({
    distanceMeters: Math.round(leg.distance ?? 0),
    durationMillis: Math.round((leg.duration ?? 0) * 1000),
  }));

  const steps: NonNullable<RouteSummary['steps']> = [];
  (primary.legs ?? []).forEach((leg, legIdx) => {
    (leg.steps ?? []).forEach((st, stIdx) => {
      const mLoc = st.maneuver?.location;
      const startLoc: LatLngLiteral =
        Array.isArray(mLoc) && mLoc.length === 2
          ? { lat: mLoc[1], lng: mLoc[0] }
          : path[0] ?? points[0];
      const lastInter = st.intersections?.[st.intersections.length - 1]?.location;
      const endLoc: LatLngLiteral =
        Array.isArray(lastInter) && lastInter.length === 2
          ? { lat: lastInter[1], lng: lastInter[0] }
          : startLoc;
      const roadName = st.name && st.name.trim() ? st.name.trim() : null;
      const durMs = Math.round((st.duration ?? 0) * 1000);
      steps.push({
        id: `osrm-step-${legIdx}-${stIdx}`,
        instruction: buildOsrmStepInstruction(st.maneuver?.type, st.maneuver?.modifier, roadName),
        roadName,
        maneuver: mapOsrmManeuver(st.maneuver?.type, st.maneuver?.modifier),
        distanceMeters: Math.round(st.distance ?? 0),
        staticDurationMillis: durMs,
        startLocation: startLoc,
        endLocation: endLoc,
        trafficLevel: 'unknown',
      });
    });
  });

  const alternates: NonNullable<RouteSummary['alternates']> = payload.routes
    .slice(1, 3)
    .map((alt, idx) => ({
      index: idx + 1,
      description: alt.legs?.[0]?.summary || `Alternate Corridor ${idx + 1}`,
      distanceMeters: Math.round(alt.distance ?? 0),
      durationMillis: Math.round((alt.duration ?? 0) * 1000),
      staticDurationMillis: Math.round((alt.duration ?? 0) * 1000),
      path: (alt.geometry?.coordinates ?? []).map(([lng, lat]) => ({ lat, lng })),
    }));

  const summary: RouteSummary = {
    distanceMeters: Math.round(primary.distance ?? 0),
    durationMillis: Math.round((primary.duration ?? 0) * 1000),
    staticDurationMillis: Math.round((primary.duration ?? 0) * 1000),
    description: primary.legs?.[0]?.summary || 'OpenStreetMap Route',
    path,
    legs,
    steps,
    alternates,
  };

  setCached(routeCache, coordStr, summary, 5 * 60_000);
  return summary;
}
