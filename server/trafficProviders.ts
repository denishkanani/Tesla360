/**
 * Phase 6 External Real-Time Traffic Provider Adapters (HERE Traffic v7 & TomTom Flow Segment v4).
 *
 * Security & Honesty Contract:
 * - Reads `HERE_API_KEY` and `TOMTOM_API_KEY` ONLY from server-side `process.env`.
 * - Never exposes API keys in responses, errors, or frontend bundles.
 * - Never fabricates live traffic speeds, jams, or confidence scores when credentials
 *   are unconfigured or upstream APIs fail. Returns honest `status: 'unavailable'`.
 */

export interface ExternalTrafficResult {
  status: 'ok' | 'unavailable';
  provider: 'here' | 'tomtom' | 'none';
  fetchedAt: string;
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

export async function fetchTomTomFlow(params: {
  lat: number;
  lng: number;
  apiKey: string;
  fetchImpl?: typeof fetch;
}): Promise<ExternalTrafficResult> {
  const { lat, lng, apiKey, fetchImpl = fetch } = params;
  const fetchedAt = new Date().toISOString();
  const url = `https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json?point=${encodeURIComponent(
    `${lat},${lng}`
  )}&unit=KMPH&key=${encodeURIComponent(apiKey)}`;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetchImpl(url, { signal: ctrl.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        status: 'unavailable',
        provider: 'tomtom',
        fetchedAt,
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

    const seg = data.flowSegmentData;
    if (!seg || typeof seg.currentSpeed !== 'number') {
      return {
        status: 'unavailable',
        provider: 'tomtom',
        fetchedAt,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'TomTom response contained no road flow segment at these coordinates.',
        sourceDetail: 'TomTom Flow Segment v4 (empty)',
        configuredProviders: { here: Boolean(process.env.HERE_API_KEY), tomtom: true },
      };
    }

    const currentSpeed = Math.round(seg.currentSpeed);
    const freeFlow = typeof seg.freeFlowSpeed === 'number' ? Math.round(seg.freeFlowSpeed) : null;
    const jamFactor =
      freeFlow && freeFlow > 0
        ? Number(Math.max(0, Math.min(10, ((freeFlow - currentSpeed) / freeFlow) * 10)).toFixed(1))
        : null;

    return {
      status: 'ok',
      provider: 'tomtom',
      fetchedAt,
      currentSpeedKmh: currentSpeed,
      freeFlowSpeedKmh: freeFlow,
      jamFactor,
      confidence: typeof seg.confidence === 'number' ? seg.confidence : null,
      roadClosed: Boolean(seg.roadClosure),
      message: `Live TomTom traffic flow: ${currentSpeed} km/h`,
      sourceDetail: 'TomTom Flow Segment v4',
      configuredProviders: { here: Boolean(process.env.HERE_API_KEY), tomtom: true },
    };
  } catch (err) {
    return {
      status: 'unavailable',
      provider: 'tomtom',
      fetchedAt,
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
}): Promise<ExternalTrafficResult> {
  const { lat, lng, apiKey, fetchImpl = fetch } = params;
  const fetchedAt = new Date().toISOString();
  const radiusM = 350;
  const url = `https://data.traffic.hereapi.com/v7/flow?locationReferencing=shape&in=circle:${lat},${lng};r=${radiusM}&apiKey=${encodeURIComponent(
    apiKey
  )}`;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetchImpl(url, { signal: ctrl.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        status: 'unavailable',
        provider: 'here',
        fetchedAt,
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

    const flow = data.results?.[0]?.currentFlow;
    if (!flow || typeof flow.speed !== 'number') {
      return {
        status: 'unavailable',
        provider: 'here',
        fetchedAt,
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'HERE Traffic v7 returned no flow segment within 350m.',
        sourceDetail: 'HERE Traffic API v7 (empty)',
        configuredProviders: { here: true, tomtom: Boolean(process.env.TOMTOM_API_KEY) },
      };
    }

    const speedKmh = Math.round(flow.speed * 3.6);
    const freeFlowKmh = typeof flow.freeFlow === 'number' ? Math.round(flow.freeFlow * 3.6) : null;

    return {
      status: 'ok',
      provider: 'here',
      fetchedAt,
      currentSpeedKmh: speedKmh,
      freeFlowSpeedKmh: freeFlowKmh,
      jamFactor: typeof flow.jamFactor === 'number' ? flow.jamFactor : null,
      confidence: typeof flow.confidence === 'number' ? flow.confidence : null,
      roadClosed: flow.traversability === 'closed',
      message: `Live HERE Traffic v7 flow: ${speedKmh} km/h`,
      sourceDetail: 'HERE Traffic API v7',
      configuredProviders: { here: true, tomtom: Boolean(process.env.TOMTOM_API_KEY) },
    };
  } catch (err) {
    return {
      status: 'unavailable',
      provider: 'here',
      fetchedAt,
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
}): Promise<ExternalTrafficResult> {
  const {
    lat,
    lng,
    preferred = 'auto',
    hereApiKey = (process.env.HERE_API_KEY ?? '').trim(),
    tomtomApiKey = (process.env.TOMTOM_API_KEY ?? '').trim(),
    fetchImpl,
  } = params;

  const configuredProviders = {
    here: Boolean(hereApiKey),
    tomtom: Boolean(tomtomApiKey),
  };

  if (preferred === 'here' || (preferred === 'auto' && hereApiKey)) {
    if (!hereApiKey) {
      return {
        status: 'unavailable',
        provider: 'none',
        fetchedAt: new Date().toISOString(),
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
    return fetchHereTrafficFlow({ lat, lng, apiKey: hereApiKey, fetchImpl });
  }

  if (preferred === 'tomtom' || (preferred === 'auto' && tomtomApiKey)) {
    if (!tomtomApiKey) {
      return {
        status: 'unavailable',
        provider: 'none',
        fetchedAt: new Date().toISOString(),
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
    return fetchTomTomFlow({ lat, lng, apiKey: tomtomApiKey, fetchImpl });
  }

  return {
    status: 'unavailable',
    provider: 'none',
    fetchedAt: new Date().toISOString(),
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
