/**
 * Phase 6 External Real-Time Traffic Provider Adapters (HERE Traffic v7 & TomTom Flow Segment v4).
 *
 * Security & Honesty Contract:
 * - Reads `HERE_API_KEY` and `TOMTOM_API_KEY` ONLY from server-side `process.env`.
 * - Never exposes API keys in responses, errors, or frontend bundles.
 * - Never fabricates live traffic speeds, jams, or confidence scores when credentials
 *   are unconfigured or upstream APIs fail. Returns honest `status: 'unavailable'`.
 */

export type TrafficFreshnessStatus = 'live' | 'cached_fresh' | 'stale' | 'unavailable';

export interface ExternalTrafficResult {
  status: 'ok' | 'unavailable';
  provider: 'here' | 'tomtom' | 'none';
  fetchedAt: string;
  freshnessStatus?: TrafficFreshnessStatus;
  ageSeconds?: number;
  currentSpeedKmh: number | null;
  freeFlowSpeedKmh: number | null;
  jamFactor: number | null;
  confidence: number | null;
  roadClosed: boolean | null;
  message: string;
  sourceDetail: string;
  configuredProviders: {
    here: boolean;
    tomtom: boolean;
  };
}

export interface TrafficProviderHealth {
  hereRequests: number;
  tomtomRequests: number;
  cacheHits: number;
  failures: number;
  lastError: string | null;
  lastSuccessAt: string | null;
}

const CACHE_FRESH_TTL_MS = 45_000;
const CACHE_STALE_MAX_MS = 180_000;
const MAX_CACHE_ENTRIES = 200;

interface CachedTrafficEntry {
  storedAtMs: number;
  result: ExternalTrafficResult;
}

const trafficCache = new Map<string, CachedTrafficEntry>();

const providerHealth: TrafficProviderHealth = {
  hereRequests: 0,
  tomtomRequests: 0,
  cacheHits: 0,
  failures: 0,
  lastError: null,
  lastSuccessAt: null,
};

export function getTrafficProviderHealth(): TrafficProviderHealth {
  return { ...providerHealth };
}

export function clearTrafficProviderCache(): void {
  trafficCache.clear();
  providerHealth.hereRequests = 0;
  providerHealth.tomtomRequests = 0;
  providerHealth.cacheHits = 0;
  providerHealth.failures = 0;
  providerHealth.lastError = null;
  providerHealth.lastSuccessAt = null;
}

function buildCacheKey(lat: number, lng: number, preferred: 'auto' | 'here' | 'tomtom'): string {
  return `${preferred}:${lat.toFixed(3)},${lng.toFixed(3)}`;
}

function setCachedTraffic(key: string, result: ExternalTrafficResult, nowMs: number): void {
  if (trafficCache.has(key)) {
    trafficCache.delete(key);
  }
  while (trafficCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = trafficCache.keys().next().value;
    if (!oldest) break;
    trafficCache.delete(oldest);
  }
  trafficCache.set(key, { storedAtMs: nowMs, result });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithBoundedRetry(params: {
  url: string;
  fetchImpl: typeof fetch;
  maxRetries?: number;
  baseDelayMs?: number;
}): Promise<Response> {
  const { url, fetchImpl, maxRetries = 2, baseDelayMs = 120 } = params;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetchImpl(url, { signal: ctrl.signal });
      clearTimeout(timer);

      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        const retryAfterRaw = res.headers?.get?.('retry-after');
        const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
        const delayMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(2000, Math.round(retryAfterSec * 1000))
            : Math.min(1500, baseDelayMs * 2 ** attempt);
        await sleep(delayMs);
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < maxRetries) {
        await sleep(Math.min(1500, baseDelayMs * 2 ** attempt));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream traffic request failed');
}

export async function fetchTomTomFlow(params: {
  lat: number;
  lng: number;
  apiKey: string;
  fetchImpl?: typeof fetch;
  retryDelayMs?: number;
}): Promise<ExternalTrafficResult> {
  const { lat, lng, apiKey, fetchImpl = fetch, retryDelayMs = 120 } = params;
  const fetchedAt = new Date().toISOString();
  providerHealth.tomtomRequests += 1;
  const url = `https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=${encodeURIComponent(
    `${lat},${lng}`
  )}&unit=KMPH&key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetchWithBoundedRetry({ url, fetchImpl, maxRetries: 2, baseDelayMs: retryDelayMs });

    if (!res.ok) {
      providerHealth.failures += 1;
      providerHealth.lastError = `TomTom HTTP ${res.status}`;
      return {
        status: 'unavailable',
        provider: 'tomtom',
        fetchedAt,
        freshnessStatus: 'unavailable',
        ageSeconds: 0,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: `TomTom Traffic API returned HTTP ${res.status}. Live traffic data unavailable.`,
        sourceDetail: 'TomTom Flow Segment v4 (error)',
        configuredProviders: { here: Boolean(process.env.HERE_API_KEY), tomtom: true },
      };
    }

    const data = (await res.json()) as {
      flowSegmentData?: {
        currentSpeed?: number;
        freeFlowSpeed?: number;
        confidence?: number;
        roadClosure?: boolean;
      };
    };

    const seg = data?.flowSegmentData;
    if (
      !seg ||
      typeof seg.currentSpeed !== 'number' ||
      !Number.isFinite(seg.currentSpeed) ||
      seg.currentSpeed < 0 ||
      seg.currentSpeed > 220
    ) {
      providerHealth.failures += 1;
      providerHealth.lastError = 'TomTom returned missing or out-of-range speed segment';
      return {
        status: 'unavailable',
        provider: 'tomtom',
        fetchedAt,
        freshnessStatus: 'unavailable',
        ageSeconds: 0,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'TomTom response contained no valid road flow segment at these coordinates.',
        sourceDetail: 'TomTom Flow Segment v4 (empty)',
        configuredProviders: { here: Boolean(process.env.HERE_API_KEY), tomtom: true },
      };
    }

    const currentSpeed = Math.round(seg.currentSpeed);
    const freeFlow =
      typeof seg.freeFlowSpeed === 'number' &&
      Number.isFinite(seg.freeFlowSpeed) &&
      seg.freeFlowSpeed >= 0 &&
      seg.freeFlowSpeed <= 220
        ? Math.round(seg.freeFlowSpeed)
        : null;
    const jamFactor =
      freeFlow && freeFlow > 0
        ? Number(Math.max(0, Math.min(10, ((freeFlow - currentSpeed) / freeFlow) * 10)).toFixed(1))
        : null;
    const confidence =
      typeof seg.confidence === 'number' &&
      Number.isFinite(seg.confidence) &&
      seg.confidence >= 0 &&
      seg.confidence <= 1
        ? seg.confidence
        : null;

    providerHealth.lastError = null;
    providerHealth.lastSuccessAt = fetchedAt;

    return {
      status: 'ok',
      provider: 'tomtom',
      fetchedAt,
      freshnessStatus: 'live',
      ageSeconds: 0,
      currentSpeedKmh: currentSpeed,
      freeFlowSpeedKmh: freeFlow,
      jamFactor,
      confidence,
      roadClosed: Boolean(seg.roadClosure),
      message: `Live TomTom traffic flow: ${currentSpeed} km/h`,
      sourceDetail: 'TomTom Flow Segment v4',
      configuredProviders: { here: Boolean(process.env.HERE_API_KEY), tomtom: true },
    };
  } catch (err) {
    providerHealth.failures += 1;
    providerHealth.lastError = err instanceof Error ? err.message : 'TomTom network error';
    return {
      status: 'unavailable',
      provider: 'tomtom',
      fetchedAt,
      freshnessStatus: 'unavailable',
      ageSeconds: 0,
      currentSpeedKmh: null,
      freeFlowSpeedKmh: null,
      jamFactor: null,
      confidence: null,
      roadClosed: null,
      message:
        err instanceof Error
          ? `TomTom request failed (${err.name}): live traffic unavailable.`
          : 'TomTom request failed: live traffic unavailable.',
      sourceDetail: 'TomTom Flow Segment v4 (network error)',
      configuredProviders: { here: Boolean(process.env.HERE_API_KEY), tomtom: true },
    };
  }
}

export async function fetchHereTrafficFlow(params: {
  lat: number;
  lng: number;
  apiKey: string;
  fetchImpl?: typeof fetch;
  retryDelayMs?: number;
}): Promise<ExternalTrafficResult> {
  const { lat, lng, apiKey, fetchImpl = fetch, retryDelayMs = 120 } = params;
  const fetchedAt = new Date().toISOString();
  providerHealth.hereRequests += 1;
  const radiusM = 350;
  const url = `https://data.traffic.hereapi.com/v7/flow?locationReferencing=shape&in=circle:${lat},${lng};r=${radiusM}&apiKey=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const res = await fetchWithBoundedRetry({ url, fetchImpl, maxRetries: 2, baseDelayMs: retryDelayMs });

    if (!res.ok) {
      providerHealth.failures += 1;
      providerHealth.lastError = `HERE HTTP ${res.status}`;
      return {
        status: 'unavailable',
        provider: 'here',
        fetchedAt,
        freshnessStatus: 'unavailable',
        ageSeconds: 0,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: `HERE Traffic API v7 returned HTTP ${res.status}. Live traffic data unavailable.`,
        sourceDetail: 'HERE Traffic API v7 (error)',
        configuredProviders: { here: true, tomtom: Boolean(process.env.TOMTOM_API_KEY) },
      };
    }

    const data = (await res.json()) as {
      results?: Array<{
        currentFlow?: {
          speed?: number; // m/s in HERE v7
          freeFlow?: number; // m/s in HERE v7
          jamFactor?: number;
          confidence?: number;
          traversability?: string;
        };
      }>;
    };

    const flow = data?.results?.[0]?.currentFlow;
    if (
      !flow ||
      typeof flow.speed !== 'number' ||
      !Number.isFinite(flow.speed) ||
      flow.speed < 0 ||
      flow.speed > 65
    ) {
      providerHealth.failures += 1;
      providerHealth.lastError = 'HERE returned missing or out-of-range flow speed';
      return {
        status: 'unavailable',
        provider: 'here',
        fetchedAt,
        freshnessStatus: 'unavailable',
        ageSeconds: 0,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'HERE Traffic v7 returned no valid flow segment within 350m.',
        sourceDetail: 'HERE Traffic API v7 (empty)',
        configuredProviders: { here: true, tomtom: Boolean(process.env.TOMTOM_API_KEY) },
      };
    }

    const speedKmh = Math.round(flow.speed * 3.6);
    const freeFlowKmh =
      typeof flow.freeFlow === 'number' &&
      Number.isFinite(flow.freeFlow) &&
      flow.freeFlow >= 0 &&
      flow.freeFlow <= 65
        ? Math.round(flow.freeFlow * 3.6)
        : null;
    const jamFactor =
      typeof flow.jamFactor === 'number' &&
      Number.isFinite(flow.jamFactor) &&
      flow.jamFactor >= 0 &&
      flow.jamFactor <= 10
        ? flow.jamFactor
        : null;
    const confidence =
      typeof flow.confidence === 'number' &&
      Number.isFinite(flow.confidence) &&
      flow.confidence >= 0 &&
      flow.confidence <= 1
        ? flow.confidence
        : null;

    providerHealth.lastError = null;
    providerHealth.lastSuccessAt = fetchedAt;

    return {
      status: 'ok',
      provider: 'here',
      fetchedAt,
      freshnessStatus: 'live',
      ageSeconds: 0,
      currentSpeedKmh: speedKmh,
      freeFlowSpeedKmh: freeFlowKmh,
      jamFactor,
      confidence,
      roadClosed: flow.traversability === 'closed',
      message: `Live HERE Traffic v7 flow: ${speedKmh} km/h`,
      sourceDetail: 'HERE Traffic API v7',
      configuredProviders: { here: true, tomtom: Boolean(process.env.TOMTOM_API_KEY) },
    };
  } catch (err) {
    providerHealth.failures += 1;
    providerHealth.lastError = err instanceof Error ? err.message : 'HERE network error';
    return {
      status: 'unavailable',
      provider: 'here',
      fetchedAt,
      freshnessStatus: 'unavailable',
      ageSeconds: 0,
      currentSpeedKmh: null,
      freeFlowSpeedKmh: null,
      jamFactor: null,
      confidence: null,
      roadClosed: null,
      message:
        err instanceof Error
          ? `HERE request failed (${err.name}): live traffic unavailable.`
          : 'HERE request failed: live traffic unavailable.',
      sourceDetail: 'HERE Traffic API v7 (network error)',
      configuredProviders: { here: true, tomtom: Boolean(process.env.TOMTOM_API_KEY) },
    };
  }
}

export async function queryExternalTrafficProvider(params: {
  lat: number;
  lng: number;
  preferred?: 'auto' | 'here' | 'tomtom';
  hereApiKey?: string;
  tomtomApiKey?: string;
  fetchImpl?: typeof fetch;
  useCache?: boolean;
  nowMs?: number;
  retryDelayMs?: number;
}): Promise<ExternalTrafficResult> {
  const {
    lat,
    lng,
    preferred = 'auto',
    hereApiKey = (process.env.HERE_API_KEY ?? '').trim(),
    tomtomApiKey = (process.env.TOMTOM_API_KEY ?? '').trim(),
    fetchImpl,
    useCache = true,
    nowMs = Date.now(),
    retryDelayMs = 120,
  } = params;

  const configuredProviders = {
    here: Boolean(hereApiKey),
    tomtom: Boolean(tomtomApiKey),
  };

  if (!hereApiKey && !tomtomApiKey) {
    return {
      status: 'unavailable',
      provider: 'none',
      fetchedAt: new Date(nowMs).toISOString(),
      freshnessStatus: 'unavailable',
      ageSeconds: 0,
      currentSpeedKmh: null,
      freeFlowSpeedKmh: null,
      jamFactor: null,
      confidence: null,
      roadClosed: null,
      message:
        'External traffic provider unavailable — configure HERE_API_KEY or TOMTOM_API_KEY on the server.',
      sourceDetail: 'No External Credentials Configured',
      configuredProviders,
    };
  }

  const cacheKey = buildCacheKey(lat, lng, preferred);
  const cached = useCache ? trafficCache.get(cacheKey) : undefined;
  if (cached) {
    const ageMs = Math.max(0, nowMs - cached.storedAtMs);
    if (ageMs <= CACHE_FRESH_TTL_MS) {
      providerHealth.cacheHits += 1;
      return {
        ...cached.result,
        freshnessStatus: 'cached_fresh',
        ageSeconds: Math.round(ageMs / 1000),
      };
    }
  }

  let liveResult: ExternalTrafficResult | null = null;

  if (preferred === 'here') {
    if (!hereApiKey) {
      return {
        status: 'unavailable',
        provider: 'none',
        fetchedAt: new Date(nowMs).toISOString(),
        freshnessStatus: 'unavailable',
        ageSeconds: 0,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'HERE_API_KEY is not configured on the server; external live traffic unavailable.',
        sourceDetail: 'No External Credentials Configured',
        configuredProviders,
      };
    }
    liveResult = await fetchHereTrafficFlow({
      lat,
      lng,
      apiKey: hereApiKey,
      fetchImpl,
      retryDelayMs,
    });
  } else if (preferred === 'tomtom') {
    if (!tomtomApiKey) {
      return {
        status: 'unavailable',
        provider: 'none',
        fetchedAt: new Date(nowMs).toISOString(),
        freshnessStatus: 'unavailable',
        ageSeconds: 0,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'TOMTOM_API_KEY is not configured on the server; external live traffic unavailable.',
        sourceDetail: 'No External Credentials Configured',
        configuredProviders,
      };
    }
    liveResult = await fetchTomTomFlow({
      lat,
      lng,
      apiKey: tomtomApiKey,
      fetchImpl,
      retryDelayMs,
    });
  } else {
    // Auto mode: try HERE first if configured, then automatically fall back to TomTom
    if (hereApiKey) {
      liveResult = await fetchHereTrafficFlow({
        lat,
        lng,
        apiKey: hereApiKey,
        fetchImpl,
        retryDelayMs,
      });
    }
    if ((!liveResult || liveResult.status !== 'ok') && tomtomApiKey) {
      const tomtomResult = await fetchTomTomFlow({
        lat,
        lng,
        apiKey: tomtomApiKey,
        fetchImpl,
        retryDelayMs,
      });
      if (tomtomResult.status === 'ok' || !liveResult) {
        liveResult = tomtomResult;
      }
    }
  }

  if (liveResult && liveResult.status === 'ok') {
    liveResult = {
      ...liveResult,
      configuredProviders,
      freshnessStatus: 'live',
      ageSeconds: 0,
    };
    if (useCache) {
      setCachedTraffic(cacheKey, liveResult, nowMs);
    }
    return liveResult;
  }

  // Fallback to bounded stale cache entry if fresh call failed and stale entry is <= 180s
  if (cached) {
    const ageMs = Math.max(0, nowMs - cached.storedAtMs);
    if (ageMs <= CACHE_STALE_MAX_MS) {
      providerHealth.cacheHits += 1;
      return {
        ...cached.result,
        freshnessStatus: 'stale',
        ageSeconds: Math.round(ageMs / 1000),
        message: `${cached.result.message} (cached ${Math.round(ageMs / 1000)}s ago; live refresh failed)`,
      };
    }
    trafficCache.delete(cacheKey);
  }

  return (
    liveResult ?? {
      status: 'unavailable',
      provider: 'none',
      fetchedAt: new Date(nowMs).toISOString(),
      freshnessStatus: 'unavailable',
      ageSeconds: 0,
      currentSpeedKmh: null,
      freeFlowSpeedKmh: null,
      jamFactor: null,
      confidence: null,
      roadClosed: null,
      message: 'External live traffic providers returned no data.',
      sourceDetail: 'No External Credentials Configured',
      configuredProviders,
    }
  );
}
