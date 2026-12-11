import type {
  AnalyticsSnapshot,
  ApiDocsSnapshot,
  CanSecurityIncident,
  EvDriveLog,
  PlatformSettings,
  PlatformUser,
  SavedComparison,
  VehicleHealthReport,
  VehicleSpec,
} from '../types/platform';
import type { RoadDamageType, RoadQualityReport, TrafficVolumeTier } from '../utils/roadQualityEngine';

async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  authToken?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export const platformApi = {
  getVehicles(params?: { q?: string; bodyStyle?: string }) {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.bodyStyle && params.bodyStyle !== 'all') qs.set('bodyStyle', params.bodyStyle);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ vehicles: VehicleSpec[]; settings: PlatformSettings }>(`/api/vehicles${suffix}`);
  },

  trackVehicleView(vehicleId: string) {
    return apiFetch<{ ok: boolean }>(`/api/vehicles/${encodeURIComponent(vehicleId)}/view`, {
      method: 'POST',
    });
  },

  queryAdvisor(payload: {
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    context?: {
      selectedVehicleId?: string;
      currentBatteryPct?: number;
      currentSpeedKmh?: number;
      weather?: string;
      currentRoadName?: string | null;
      nearbyChargersCount?: number;
      dtcCode?: string;
      batteryTempC?: number;
      motorTempC?: number;
      odometerKm?: number;
    };
  }) {
    return apiFetch<{
      reply: string;
      engine: string;
      ruleCategory: string;
      matchedVehicleIds: string[];
      dtcCode?: string;
    }>('/api/advisor/query', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  register(payload: { name: string; email: string; password: string }) {
    return apiFetch<{ token: string; user: PlatformUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string }) {
    return apiFetch<{ token: string; user: PlatformUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  logout(token: string | null) {
    return apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token);
  },

  getAdminStatus() {
    return apiFetch<{ envConfigured: boolean; claimed: boolean; claimedByEmail: string | null }>(
      '/api/auth/admin-status'
    );
  },

  claimAdmin(payload: { name: string; email: string; passcode: string }) {
    return apiFetch<{ token: string; user: PlatformUser }>('/api/auth/admin-claim', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  adminLogin(passcode: string) {
    return apiFetch<{ token: string; user: PlatformUser }>('/api/auth/admin-login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
  },

  getFavorites(token: string) {
    return apiFetch<{ favoriteIds: string[] }>('/api/customer/favorites', {}, token);
  },

  addFavorite(vehicleId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      '/api/customer/favorites',
      { method: 'POST', body: JSON.stringify({ vehicleId }) },
      token
    );
  },

  removeFavorite(vehicleId: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/customer/favorites/${encodeURIComponent(vehicleId)}`,
      { method: 'DELETE' },
      token
    );
  },

  getComparisons(token: string) {
    return apiFetch<{ comparisons: SavedComparison[] }>('/api/customer/comparisons', {}, token);
  },

  saveComparison(payload: { title: string; vehicleIds: string[]; notes: string }, token: string) {
    return apiFetch<{ comparison: SavedComparison }>(
      '/api/customer/comparisons',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    );
  },

  deleteComparison(id: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/customer/comparisons/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    );
  },

  getDriveLogs(vehicleId?: string) {
    const suffix = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : '';
    return apiFetch<{ logs: EvDriveLog[] }>(`/api/telemetry/drive-logs${suffix}`);
  },

  createDriveLog(payload: {
    vehicleId: string;
    distanceKm: number;
    energyConsumedKwh: number;
    predictedWhPerKm: number;
    avgSpeedKmh: number;
    ambientTempC: number;
    terrain: 'flat' | 'city_traffic' | 'hilly' | 'highway';
    weather: 'clear' | 'monsoon' | 'fog' | 'night';
    hvacOn: boolean;
    notes?: string;
  }) {
    return apiFetch<{ log: EvDriveLog; recordToken?: string }>('/api/telemetry/drive-logs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteDriveLog(id: string, recordToken?: string | null, authToken?: string | null) {
    return apiFetch<{ ok: boolean }>(
      `/api/telemetry/drive-logs/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: recordToken ? { 'X-Record-Token': recordToken } : undefined,
      },
      authToken
    );
  },

  getHealthReports(vehicleId?: string) {
    const suffix = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : '';
    return apiFetch<{ reports: VehicleHealthReport[] }>(`/api/intelligence/reports${suffix}`);
  },

  createHealthReport(payload: {
    vehicleId: string;
    vehicleName: string;
    telemetrySource: 'simulated' | 'manual_override' | 'live_bridge';
    sohPct: number;
    batteryPct: number;
    batteryTempC: number;
    motorTempC: number;
    avgTirePsi: number;
    estimatedRangeKm: number;
    drivingEfficiencyIndex: number;
    activeFaultCodes: string[];
    summary?: string;
  }) {
    return apiFetch<{ report: VehicleHealthReport; recordToken?: string }>('/api/intelligence/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteHealthReport(id: string, recordToken?: string | null, authToken?: string | null) {
    return apiFetch<{ ok: boolean }>(
      `/api/intelligence/reports/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: recordToken ? { 'X-Record-Token': recordToken } : undefined,
      },
      authToken
    );
  },

  getRoadQualityReports() {
    return apiFetch<{ reports: RoadQualityReport[] }>('/api/road-quality/reports');
  },

  createRoadQualityReport(payload: {
    roadName: string;
    city?: string;
    lat: number;
    lng: number;
    damageType: RoadDamageType;
    depthCm: number;
    areaSqM: number;
    trafficVolume: TrafficVolumeTier;
    monsoonActive: boolean;
    source?: 'camera_cv' | 'field_survey' | 'simulated_sample';
    notes?: string;
  }) {
    return apiFetch<{ report: RoadQualityReport; recordToken?: string }>('/api/road-quality/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteRoadQualityReport(id: string, recordToken?: string | null, authToken?: string | null) {
    return apiFetch<{ ok: boolean }>(
      `/api/road-quality/reports/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: recordToken ? { 'X-Record-Token': recordToken } : undefined,
      },
      authToken
    );
  },

  getCanIncidents() {
    return apiFetch<{ incidents: CanSecurityIncident[] }>('/api/engineering-lab/can-incidents');
  },

  createCanIncident(payload: {
    scenarioId: string;
    attackLabel: string;
    threatScore: number;
    status: string;
    busLoadPct: number;
    flaggedFrameCount: number;
    alertsSummary: string;
  }) {
    return apiFetch<{ incident: CanSecurityIncident; recordToken?: string }>('/api/engineering-lab/can-incidents', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteCanIncident(id: string, recordToken?: string | null, authToken?: string | null) {
    return apiFetch<{ ok: boolean }>(
      `/api/engineering-lab/can-incidents/${encodeURIComponent(id)}`,
      {
        method: 'DELETE',
        headers: recordToken ? { 'X-Record-Token': recordToken } : undefined,
      },
      authToken
    );
  },

  getAnalytics() {
    return apiFetch<AnalyticsSnapshot>('/api/analytics');
  },

  getApiDocs() {
    return apiFetch<ApiDocsSnapshot>('/api/docs');
  },

  getHealth() {
    return apiFetch<{
      status: string;
      service: string;
      uptimeSeconds: number;
      database: { engine: string; vehicles: number; users: number };
      deterministicAdvisorReady: boolean;
      advisorEngine: string;
      timestamp: string;
    }>('/api/health');
  },

  getAdminOverview(token: string) {
    return apiFetch<{
      customers: Array<{
        id: string;
        email: string;
        name: string;
        role: string;
        created_at: string;
        favorites_count: number;
        comparisons_count: number;
      }>;
      settings: PlatformSettings;
    }>('/api/admin/overview', {}, token);
  },

  adminCreateVehicle(payload: Partial<VehicleSpec>, token: string) {
    return apiFetch<{ vehicle: VehicleSpec }>(
      '/api/admin/vehicles',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    );
  },

  adminUpdateVehicle(id: string, payload: Partial<VehicleSpec>, token: string) {
    return apiFetch<{ vehicle: VehicleSpec }>(
      `/api/admin/vehicles/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(payload) },
      token
    );
  },

  adminDeleteVehicle(id: string, token: string) {
    return apiFetch<{ ok: boolean }>(
      `/api/admin/vehicles/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    );
  },

  adminUpdateSettings(settings: PlatformSettings, token: string) {
    return apiFetch<{ settings: PlatformSettings }>(
      '/api/admin/settings',
      { method: 'PUT', body: JSON.stringify(settings) },
      token
    );
  },

  getExternalTraffic(lat: number, lng: number, provider: 'auto' | 'here' | 'tomtom' = 'auto') {
    const qs = new URLSearchParams({
      lat: lat.toFixed(5),
      lng: lng.toFixed(5),
      provider,
    });
    return apiFetch<{
      status: 'ok' | 'unavailable';
      provider: 'here' | 'tomtom' | 'none';
      fetchedAt: string;
      freshnessStatus?: 'live' | 'cached_fresh' | 'stale' | 'unavailable';
      ageSeconds?: number;
      currentSpeedKmh: number | null;
      freeFlowSpeedKmh: number | null;
      jamFactor: number | null;
      confidence: number | null;
      roadClosed: boolean | null;
      message: string;
      sourceDetail: string;
      configuredProviders: { here: boolean; tomtom: boolean };
    }>(`/api/traffic/live?${qs.toString()}`);
  },

  getGnssStatus() {
    return apiFetch<{
      connected: boolean;
      status: string;
      transport: string;
      device: string | null;
      fallbackMode: string;
      reason: string;
      checkedAt: string;
    }>('/api/gnss/status');
  },

  optimizeRouteGraph(payload: {
    corridorPreset?: 'adajan_pal_rto';
    algorithm?: 'astar' | 'dijkstra';
    startNodeId?: string;
    goalNodeId?: string;
    gauravPathCongestionMultiplier?: number;
    lpSavaniCongestionMultiplier?: number;
  }) {
    return apiFetch<{
      corridor: string;
      requiresDriverApproval: boolean;
      autoActuationAllowed: boolean;
      primary: {
        found: boolean;
        algorithm: 'astar' | 'dijkstra';
        roadNames: string[];
        totalDistanceMeters: number;
        staticTimeSeconds: number;
        trafficTimeSeconds: number;
        delaySeconds: number;
        path: Array<{ lat: number; lng: number }>;
      };
      alternative: {
        found: boolean;
        roadNames: string[];
        totalDistanceMeters: number;
        trafficTimeSeconds: number;
      } | null;
      proposal: {
        id: string;
        recommendedCorridorLabel: string;
        primaryTimeMin: number;
        alternateTimeMin: number;
        delaySavingsMin: number;
        distanceDeltaKm: number;
        reason: string;
        requiresDriverApproval: true;
        approved: boolean;
      } | null;
    }>('/api/navigation/optimize-route', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  tokenizeAnprPlate(payload: { plate: string; confidence?: number; cameraSlot?: string }) {
    return apiFetch<{
      privacyToken: string;
      maskedPlate: string;
      algorithm: 'hmac-sha256';
      keyMode: 'env-configured' | 'ephemeral-runtime';
      validFormat: boolean;
      formatType: 'standard_rto' | 'bh_series' | 'invalid';
      stateCode: string | null;
      reason: string;
      auditId: string | null;
    }>('/api/anpr/tokenize', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifyAnprToken(payload: { plate: string; privacyToken: string }) {
    return apiFetch<{
      valid: boolean;
      rotatedMatch: boolean;
      algorithm: 'hmac-sha256';
    }>('/api/anpr/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAnprAuditLogs(token: string, limit = 30) {
    return apiFetch<{
      logs: Array<{
        id: string;
        privacyToken: string;
        maskedPlate: string;
        stateCode: string | null;
        formatType: string;
        confidence: number;
        cameraSlot: string;
        createdAt: string;
      }>;
      rawPlatePersisted: false;
      retentionHours?: number;
    }>(`/api/anpr/audit-logs?limit=${encodeURIComponent(String(limit))}`, {}, token);
  },

  purgeAnprAuditLogs(token: string, all = false) {
    return apiFetch<{
      ok: boolean;
      mode: 'all' | 'expired';
      deletedCount: number;
      retentionHours: number;
    }>(`/api/anpr/purge?all=${all ? 'true' : 'false'}`, { method: 'DELETE' }, token);
  },

  getHardwareHal() {
    return apiFetch<{
      zeroExternalApiKeys: boolean;
      readOnlyEnforcement: boolean;
      autoActuationAllowed: boolean;
      checkedAt: string;
      subsystems: Array<{
        id: string;
        subsystem: string;
        label: string;
        status: string;
        devices: string[];
        reason: string;
      }>;
    }>('/api/hardware/hal');
  },

  predictMlRange(payload: {
    vehicleId?: string;
    avgSpeedKmh: number;
    ambientTempC: number;
    hvacOn: boolean;
    terrain: 'flat' | 'city_traffic' | 'hilly' | 'highway';
    weather: 'clear' | 'monsoon' | 'fog' | 'night';
    batteryKwh: number;
    batteryPct: number;
  }) {
    return apiFetch<{
      zeroExternalApiKeys: boolean;
      modelMode: string;
      sampleCount: number;
      predictedWhPerKm: number;
      predictedRangeKm: number;
      usableKwh: number;
      rSquared: number | null;
      rmseWhPerKm: number | null;
      weights: number[] | null;
      anomalies: Array<{
        metric: string;
        observed: number;
        baselineMean: number;
        zScore: number;
        anomalous: boolean;
        severity: string;
        message: string;
      }>;
      generatedAt: string;
    }>('/api/ml/predict-range', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getSystemDiagnostics() {
    return apiFetch<{
      service: string;
      status: string;
      uptimeSeconds: number;
      externalApiKeysRequired?: boolean;
      neuralAiModelsUsed: boolean;
      localAiRuntime?: {
        mode: string;
        externalApiKeysRequired: boolean;
        wasmAssetsLocal: boolean;
        pythonBridgeConnected: boolean;
        models: Array<{
          id: string;
          name: string;
          version: string;
          framework: string;
          license: string;
        }>;
      };
      database: { vehicles: number; users: number; driveLogs: number };
      perceptionBackend: { available: boolean; message: string };
      hardwareHal?: {
        cameraDevicesDetected: number;
        socketCanInterfacesDetected: number;
        readOnlyEnforcement: boolean;
      };
      trafficProviders: {
        hereConfigured: boolean;
        tomtomConfigured: boolean;
        mode: string;
        health?: {
          hereRequests: number;
          tomtomRequests: number;
          cacheHits: number;
          failures: number;
          lastError: string | null;
          lastSuccessAt: string | null;
        };
      };
      gnssHardware: { serialConfigured: boolean; tcpConfigured: boolean; browserGeolocationSupported: boolean };
      anprSecurity?: {
        algorithm: 'hmac-sha256';
        envSecretConfigured: boolean;
        rotationKeyConfigured: boolean;
        rawPlatePersistenceAllowed: false;
        retentionHours?: number;
      };
      security: Record<string, boolean>;
      timestamp: string;
    }>('/api/diagnostics/system');
  },
};
