import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  BookOpen,
  Check,
  Database,
  KeyRound,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AnalyticsSnapshot,
  ApiDocsSnapshot,
  PlatformSettings,
  PlatformUser,
  VehicleSpec,
} from '../../types/platform';
import { platformApi } from '../../services/platformApi';

interface AnalyticsAdminDashboardProps {
  user: PlatformUser | null;
  authToken: string | null;
  vehicles: VehicleSpec[];
  onAuthSuccess: (user: PlatformUser, token: string) => void;
  onRefreshVehicles: () => Promise<void>;
}

export const AnalyticsAdminDashboard: React.FC<AnalyticsAdminDashboardProps> = ({
  user,
  authToken,
  vehicles,
  onAuthSuccess,
  onRefreshVehicles,
}) => {
  const [subTab, setSubTab] = useState<'analytics' | 'admin' | 'docs'>('analytics');
  const [analytics, setAnalytics] = useState<AnalyticsSnapshot | null>(null);
  const [apiDocs, setApiDocs] = useState<ApiDocsSnapshot | null>(null);
  const [claimStatus, setClaimStatus] = useState<{
    envConfigured: boolean;
    claimed: boolean;
    claimedByEmail: string | null;
  } | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Admin unlock state
  const [adminEmail, setAdminEmail] = useState('admin@tesla360.local');
  const [adminName, setAdminName] = useState('Platform Admin');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [adminAuthError, setAdminAuthError] = useState<string | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  // Admin Management State
  const [adminUsers, setAdminUsers] = useState<
    Array<{
      id: string;
      name: string;
      email: string;
      role: string;
      created_at: string;
      favorites_count: number;
      comparisons_count: number;
    }>
  >([]);
  const [settings, setSettings] = useState<PlatformSettings>({
    heroHeadline: 'Tesla360 AI Automotive Experience Platform',
    electricityRateInrPerKwh: 9.5,
    featuredVehicleId: 'tesla-model-3-highland-lr',
    announcement: 'Live 1:1 Map-Synced Real View, 360° EV Showroom & Gemini Car Advisor',
  });
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Add vehicle form
  const [newVehicle, setNewVehicle] = useState({
    make: 'Mahindra',
    model: 'BE 6e',
    trim: 'Pack Three 79 kWh',
    year: 2025,
    bodyStyle: 'suv' as VehicleSpec['bodyStyle'],
    priceInrLakhs: 26.9,
    priceUsd: 32500,
    wltpRangeKm: 682,
    realWorldRangeKm: 535,
    batteryKwh: 79,
    peakChargeKw: 175,
    zeroToHundredSec: 6.7,
    topSpeedKmh: 202,
    powerHp: 282,
    drivetrain: 'RWD' as VehicleSpec['drivetrain'],
    adasLevel: 'Level 2+ ADAS',
    efficiencyWhPerKm: 144,
    defaultColorHex: '#dc2626',
    summary:
      'Born-electric Indian performance SUV with 79 kWh battery pack and 175 kW DC fast charging.',
  });
  const [crudMessage, setCrudMessage] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin' && Boolean(authToken);

  const loadAnalytics = async () => {
    setLoadingAnalytics(true);
    try {
      const data = await platformApi.getAnalytics();
      setAnalytics(data);
    } catch {
      // ignore transient error
    } finally {
      setLoadingAnalytics(false);
    }
  };

  useEffect(() => {
    void loadAnalytics();
    platformApi
      .getAdminStatus()
      .then(setClaimStatus)
      .catch(() => {});
    platformApi
      .getApiDocs()
      .then(setApiDocs)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isAdmin && authToken) {
      platformApi
        .getAdminOverview(authToken)
        .then((res) => {
          setAdminUsers(res.customers);
          setSettings(res.settings);
        })
        .catch(() => {});
    }
  }, [isAdmin, authToken]);

  const handleAdminAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminBusy(true);
    setAdminAuthError(null);
    try {
      const isFirstClaim = claimStatus && !claimStatus.claimed && !claimStatus.envConfigured;
      const res = isFirstClaim
        ? await platformApi.claimAdmin({
            name: adminName,
            email: adminEmail,
            passcode: adminPasscode,
          })
        : await platformApi.adminLogin(adminPasscode);
      onAuthSuccess(res.user, res.token);
      setAdminPasscode('');
      const refreshedStatus = await platformApi.getAdminStatus();
      setClaimStatus(refreshedStatus);
    } catch (err) {
      setAdminAuthError(err instanceof Error ? err.message : 'Admin verification failed.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setCrudMessage(null);
    try {
      await platformApi.adminCreateVehicle(
        {
          ...newVehicle,
          autopilotFeatures: [
            '175 kW DC Fast Charge',
            'Panoramic Glass Roof',
            '360° Blind-Spot Vision',
          ],
          isFeatured: false,
        },
        authToken
      );
      await onRefreshVehicles();
      setCrudMessage(`Added ${newVehicle.make} ${newVehicle.model} to live SQLite catalog.`);
      void loadAnalytics();
    } catch (err) {
      setCrudMessage(err instanceof Error ? err.message : 'Could not create vehicle.');
    }
  };

  const handleDeleteVehicle = async (id: string) => {
    if (!authToken) return;
    setCrudMessage(null);
    try {
      await platformApi.adminDeleteVehicle(id, authToken);
      await onRefreshVehicles();
      setCrudMessage(`Removed vehicle ${id} from catalog.`);
      void loadAnalytics();
    } catch (err) {
      setCrudMessage(err instanceof Error ? err.message : 'Could not delete vehicle.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setSettingsSaved(false);
    try {
      const res = await platformApi.adminUpdateSettings(settings, authToken);
      setSettings(res.settings);
      setSettingsSaved(true);
    } catch {
      // ignore error
    }
  };

  return (
    <div className="space-y-5" data-testid="hub-analytics-admin-section">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#111622] border border-[#222B3B] rounded-2xl px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('analytics')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              subTab === 'analytics'
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-300 hover:text-white bg-[#0C1018]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Analytics Dashboard</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('admin')}
            data-testid="open-admin-subtab-btn"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              subTab === 'admin'
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-300 hover:text-white bg-[#0C1018]'
            }`}
          >
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Admin Console</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('docs')}
            data-testid="open-apidocs-subtab-btn"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
              subTab === 'docs'
                ? 'bg-[#2563EB] text-white'
                : 'text-slate-300 hover:text-white bg-[#0C1018]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>API Docs & Health</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAnalytics()}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0C1018] border border-[#232D3F] text-[11px] text-slate-300 hover:text-white cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingAnalytics ? 'animate-spin' : ''}`} />
          <span>Refresh Live Stats</span>
        </button>
      </div>

      {/* TAB 1: ANALYTICS DASHBOARD */}
      {subTab === 'analytics' && analytics && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            {[
              { label: 'Vehicles in Catalog', value: analytics.kpis.totalVehicles, tone: 'text-white' },
              { label: 'Total Vehicle Views', value: analytics.kpis.totalViews, tone: 'text-sky-300' },
              { label: 'Registered Users', value: analytics.kpis.totalUsers, tone: 'text-indigo-300' },
              { label: 'Saved Favourites', value: analytics.kpis.totalFavorites, tone: 'text-rose-300' },
              {
                label: 'Saved Comparisons',
                value: analytics.kpis.totalComparisons,
                tone: 'text-emerald-300',
              },
              {
                label: 'AI Advisor Queries',
                value: analytics.kpis.totalAiQuestions,
                tone: 'text-amber-300',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-[#111622] border border-[#222B3B] rounded-xl p-4"
              >
                <div className="text-[11px] text-slate-400">{kpi.label}</div>
                <div className={`font-display text-2xl font-bold font-mono-tabular mt-1 ${kpi.tone}`}>
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-white mb-1">
                Vehicle Interest & Engagement by Model
              </h3>
              <p className="text-[11px] text-slate-400 mb-4">
                Live SQLite telemetry combining customer views and saved favourites.
              </p>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.vehicleInterest}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2738" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#94A3B8', fontSize: 10 }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                      height={54}
                    />
                    <YAxis tick={{ fill: '#94A3B8', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0C1018',
                        borderColor: '#253147',
                        fontSize: 12,
                        color: '#F8FAFC',
                      }}
                    />
                    <Bar dataKey="views" name="Views" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="favorites" name="Favourites" fill="#10B981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
              <h3 className="font-display text-sm font-semibold text-white mb-1">
                Body Style Interest Breakdown
              </h3>
              <p className="text-[11px] text-slate-400 mb-4">
                Customer view distribution across EV body styles.
              </p>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.bodyStyleTrends} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E2738" />
                    <XAxis type="number" tick={{ fill: '#94A3B8', fontSize: 10 }} />
                    <YAxis
                      type="category"
                      dataKey="bodyStyle"
                      tick={{ fill: '#CBD5E1', fontSize: 11 }}
                      width={82}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0C1018',
                        borderColor: '#253147',
                        fontSize: 12,
                        color: '#F8FAFC',
                      }}
                    />
                    <Bar dataKey="views" name="Views" fill="#3B82F6" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
            <h3 className="font-display text-sm font-semibold text-white mb-3">
              Recent Platform Activity
            </h3>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {analytics.recentEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-3 text-xs py-2 px-3 rounded-lg bg-[#0C1018] border border-[#1B2332]"
                >
                  <span className="font-mono-tabular text-[#38BDF8]">{ev.event_type}</span>
                  <span className="text-slate-300 truncate flex-1">
                    {ev.detail || (ev.vehicle_id ? `Vehicle: ${ev.vehicle_id}` : 'Platform event')}
                  </span>
                  <span className="text-[10px] font-mono-tabular text-slate-500 shrink-0">
                    {ev.created_at}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ADMIN CONSOLE */}
      {subTab === 'admin' && (
        <div className="space-y-5">
          {!isAdmin ? (
            <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-6 max-w-xl">
              <div className="flex items-center gap-2.5 mb-2">
                <KeyRound className="w-5 h-5 text-[#38BDF8]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-white">
                  {claimStatus && !claimStatus.claimed && !claimStatus.envConfigured
                    ? 'First-Run Admin Setup (One-Time Claim)'
                    : 'Administrator Sign-In'}
                </h2>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed mb-4">
                {claimStatus && !claimStatus.claimed && !claimStatus.envConfigured
                  ? 'Set your private Admin passcode (at least 10 characters) to claim ownership of this Tesla360 deployment. You can also configure TESLA360_ADMIN_PASSCODE in environment settings.'
                  : 'Enter your administrator passcode to manage the vehicle database, customer directory, and platform content.'}
              </p>

              <form onSubmit={(e) => void handleAdminAuth(e)} className="space-y-3">
                {claimStatus && !claimStatus.claimed && !claimStatus.envConfigured && (
                  <>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Admin Name</label>
                      <input
                        type="text"
                        required
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Admin Email</label>
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        data-testid="admin-email-input"
                        className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Admin Passcode (min 10 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={adminPasscode}
                    onChange={(e) => setAdminPasscode(e.target.value)}
                    data-testid="admin-passcode-input"
                    placeholder="Enter strong admin passcode"
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white"
                  />
                </div>

                {adminAuthError && (
                  <div
                    role="alert"
                    className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/50 rounded-lg px-3 py-2"
                  >
                    {adminAuthError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={adminBusy}
                  data-testid="admin-unlock-btn"
                  className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
                >
                  {adminBusy
                    ? 'Verifying…'
                    : claimStatus && !claimStatus.claimed && !claimStatus.envConfigured
                    ? 'Claim Admin Ownership'
                    : 'Unlock Admin Console'}
                </button>
              </form>
            </div>
          ) : (
            <div className="space-y-6">
              {crudMessage && (
                <div className="px-4 py-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-xs text-emerald-200 flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>{crudMessage}</span>
                </div>
              )}

              <form
                onSubmit={(e) => void handleAddVehicle(e)}
                className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5"
              >
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2 mb-4">
                  <Plus className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                  <span>Add Vehicle to SQLite Catalog</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <input
                    type="text"
                    required
                    value={newVehicle.make}
                    onChange={(e) => setNewVehicle((p) => ({ ...p, make: e.target.value }))}
                    placeholder="Make"
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  />
                  <input
                    type="text"
                    required
                    value={newVehicle.model}
                    onChange={(e) => setNewVehicle((p) => ({ ...p, model: e.target.value }))}
                    placeholder="Model"
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  />
                  <input
                    type="text"
                    required
                    value={newVehicle.trim}
                    onChange={(e) => setNewVehicle((p) => ({ ...p, trim: e.target.value }))}
                    placeholder="Trim"
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  />
                  <select
                    value={newVehicle.bodyStyle}
                    onChange={(e) =>
                      setNewVehicle((p) => ({
                        ...p,
                        bodyStyle: e.target.value as VehicleSpec['bodyStyle'],
                      }))
                    }
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  >
                    <option value="sedan">Sedan</option>
                    <option value="suv">SUV</option>
                    <option value="coupe">Coupe</option>
                    <option value="truck">Truck</option>
                  </select>
                  <input
                    type="number"
                    step="0.1"
                    value={newVehicle.priceInrLakhs}
                    onChange={(e) =>
                      setNewVehicle((p) => ({ ...p, priceInrLakhs: Number(e.target.value) }))
                    }
                    placeholder="Price (Lakhs INR)"
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  />
                  <input
                    type="number"
                    value={newVehicle.realWorldRangeKm}
                    onChange={(e) =>
                      setNewVehicle((p) => ({ ...p, realWorldRangeKm: Number(e.target.value) }))
                    }
                    placeholder="Real-World Range (km)"
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  />
                  <input
                    type="number"
                    step="0.1"
                    value={newVehicle.batteryKwh}
                    onChange={(e) =>
                      setNewVehicle((p) => ({ ...p, batteryKwh: Number(e.target.value) }))
                    }
                    placeholder="Battery (kWh)"
                    className="bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-white"
                  />
                  <button
                    type="submit"
                    data-testid="admin-add-vehicle-btn"
                    className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-medium text-white cursor-pointer"
                  >
                    Add Vehicle to DB
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
                  <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2 mb-3">
                    <Database className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                    <span>Live Database Vehicles ({vehicles.length})</span>
                  </h3>
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {vehicles.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#0C1018] border border-[#1C2434] text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-white">
                            {v.make} {v.model}
                          </span>{' '}
                          <span className="text-slate-400">· {v.trim}</span>
                          <div className="text-[10px] font-mono-tabular text-slate-400">
                            ₹{v.priceInrLakhs}L · {v.realWorldRangeKm} km · {v.viewsCount} views
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteVehicle(v.id)}
                          aria-label={`Delete ${v.make} ${v.model}`}
                          className="p-1.5 rounded-lg bg-[#161E2E] hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-5">
                  <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
                    <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2 mb-3">
                      <Users className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      <span>Customers & Admins ({adminUsers.length})</span>
                    </h3>
                    <div className="space-y-2 max-h-40 overflow-y-auto">
                      {adminUsers.map((u) => (
                        <div
                          key={u.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0C1018] border border-[#1C2434] text-xs"
                        >
                          <div className="min-w-0">
                            <div className="text-white font-medium truncate">{u.name}</div>
                            <div className="text-[10px] text-slate-400 truncate">{u.email}</div>
                          </div>
                          <span className="text-[10px] font-mono-tabular uppercase text-[#38BDF8] shrink-0">
                            {u.role}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => void handleSaveSettings(e)}
                    className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5 space-y-3"
                  >
                    <h3 className="font-display text-sm font-semibold text-white">
                      Platform Content Settings
                    </h3>
                    <input
                      type="text"
                      value={settings.heroHeadline}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, heroHeadline: e.target.value }))
                      }
                      className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white"
                    />
                    <input
                      type="text"
                      value={settings.announcement}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, announcement: e.target.value }))
                      }
                      className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white"
                    />
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-emerald-400">
                        {settingsSaved ? 'Settings persisted to DB.' : ''}
                      </span>
                      <button
                        type="submit"
                        className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-medium text-white cursor-pointer"
                      >
                        Save Content
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: API DOCUMENTATION */}
      {subTab === 'docs' && apiDocs && (
        <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E2738]">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                {apiDocs.info.title} · v{apiDocs.info.version}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{apiDocs.info.description}</p>
            </div>
            <span className="text-[11px] font-mono-tabular text-emerald-300">
              OpenAPI {apiDocs.openapi} · GET /api/docs
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#222B3B] text-slate-400">
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 px-3">Path</th>
                  <th className="py-2 px-3">Access</th>
                  <th className="py-2 pl-3">Summary</th>
                </tr>
              </thead>
              <tbody>
                {apiDocs.endpoints.map((ep) => (
                  <tr
                    key={`${ep.method}-${ep.path}`}
                    className="border-b border-[#192130] font-mono-tabular"
                  >
                    <td className="py-2.5 pr-3 font-semibold text-[#38BDF8]">{ep.method}</td>
                    <td className="py-2.5 px-3 text-white">{ep.path}</td>
                    <td className="py-2.5 px-3 text-slate-400 font-sans">{ep.auth}</td>
                    <td className="py-2.5 pl-3 text-slate-300 font-sans">{ep.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
