import type {
  AnalyticsSnapshot,
  ApiDocsSnapshot,
  PlatformSettings,
  PlatformUser,
  SavedComparison,
  VehicleSpec,
} from '../types/platform';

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

  askAiAssistant(payload: {
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    context?: {
      selectedVehicleId?: string;
      currentBatteryPct?: number;
      currentSpeedKmh?: number;
      weather?: string;
      currentRoadName?: string | null;
      nearbyChargersCount?: number;
    };
  }) {
    return apiFetch<{ reply: string; model: string }>('/api/ai/assistant', {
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
      aiAssistantReady: boolean;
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
};
