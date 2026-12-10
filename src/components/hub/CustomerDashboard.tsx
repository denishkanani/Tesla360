import React, { useState } from 'react';
import {
  GitCompare,
  Heart,
  LogIn,
  LogOut,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type {
  HubSectionTab,
  PlatformUser,
  SavedComparison,
  VehicleSpec,
} from '../../types/platform';
import { platformApi } from '../../services/platformApi';

interface CustomerDashboardProps {
  user: PlatformUser | null;
  vehicles: VehicleSpec[];
  favoriteIds: string[];
  comparisons: SavedComparison[];
  onAuthSuccess: (user: PlatformUser, token: string) => void;
  onLogout: () => Promise<void>;
  onSelectVehicle: (v: VehicleSpec) => void;
  onToggleFavorite: (vehicleId: string) => void;
  onLoadComparison: (vehicleIds: string[]) => void;
  onDeleteComparison: (id: string) => Promise<void>;
  onNavigateTab: (tab: HubSectionTab) => void;
}

export const CustomerDashboard: React.FC<CustomerDashboardProps> = ({
  user,
  vehicles,
  favoriteIds,
  comparisons,
  onAuthSuccess,
  onLogout,
  onSelectVehicle,
  onToggleFavorite,
  onLoadComparison,
  onDeleteComparison,
  onNavigateTab,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const favVehicles = vehicles.filter((v) => favoriteIds.includes(v.id));
  const vehicleById = new Map(vehicles.map((v) => [v.id, v]));

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        authMode === 'register'
          ? await platformApi.register({ name, email, password })
          : await platformApi.login({ email, password });
      onAuthSuccess(res.user, res.token);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="hub-customer-section">
      <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
        {user ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#162742] border border-[#2C4B7E] flex items-center justify-center text-[#38BDF8] shrink-0">
                <UserCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white flex items-center gap-2">
                  <span>{user.name}</span>
                  <span className="text-[10px] font-mono-tabular uppercase text-[#38BDF8]">
                    · {user.role}
                  </span>
                </div>
                <div className="text-xs text-slate-400">{user.email}</div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('analytics_admin')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#162238] border border-[#38BDF8]/60 text-xs font-medium text-[#38BDF8] cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Admin Console</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void onLogout()}
                data-testid="customer-logout-btn"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#171E2D] hover:bg-[#20293D] border border-[#2A354D] text-xs font-medium text-slate-200 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-5">
              <h2 className="font-display text-base font-semibold text-white">
                Customer Account & Synced Garage
              </h2>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                Create a free customer account or sign in to store your favourite EVs and
                side-by-side comparison history in the Tesla360 database.
              </p>
              <div className="flex items-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    authMode === 'register'
                      ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                      : 'bg-[#0C1018] border-[#232D3F] text-slate-300'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Create Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    authMode === 'login'
                      ? 'bg-[#2563EB] border-[#3B82F6] text-white'
                      : 'bg-[#0C1018] border-[#232D3F] text-slate-300'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Sign In</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAuthSubmit(e)}
              className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              {authMode === 'register' && (
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    data-testid="auth-name-input"
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="driver@example.com"
                  data-testid="auth-email-input"
                  className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  data-testid="auth-password-input"
                  className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="sm:col-span-2 text-xs text-rose-300 bg-rose-950/50 border border-rose-500/50 rounded-lg px-3 py-2"
                >
                  {error}
                </div>
              )}

              <div className="sm:col-span-2 flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="auth-submit-btn"
                  className="px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
                >
                  {busy
                    ? 'Please wait…'
                    : authMode === 'register'
                    ? 'Create Customer Account'
                    : 'Sign In'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
              <Heart className="w-4 h-4 text-rose-400" aria-hidden="true" />
              <span>Saved Favourite Vehicles ({favVehicles.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('discover')}
              className="text-[11px] text-[#38BDF8] hover:underline cursor-pointer"
            >
              Browse Catalog
            </button>
          </div>

          {favVehicles.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center bg-[#0C1018] border border-[#1C2434] rounded-xl">
              No saved favourites yet. Click the heart icon on any vehicle in Discover & 360°.
            </div>
          ) : (
            <div className="space-y-2.5">
              {favVehicles.map((v) => (
                <div
                  key={v.id}
                  className="bg-[#0C1018] border border-[#1E2738] rounded-xl p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {v.make} {v.model}{' '}
                      <span className="text-slate-400 font-normal">· {v.trim}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono-tabular mt-0.5">
                      ₹{v.priceInrLakhs.toFixed(1)}L · {v.realWorldRangeKm} km · {v.zeroToHundredSec}s
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectVehicle(v);
                        onNavigateTab('discover');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#161E2E] hover:bg-[#1E283D] border border-[#263247] text-[11px] text-white cursor-pointer"
                    >
                      360° View
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(v.id)}
                      aria-label={`Remove ${v.model} from favourites`}
                      className="p-1.5 rounded-lg bg-[#161E2E] hover:bg-rose-950/60 border border-[#263247] text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Comparison History ({comparisons.length})</span>
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('compare')}
              className="text-[11px] text-[#38BDF8] hover:underline cursor-pointer"
            >
              New Comparison
            </button>
          </div>

          {comparisons.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center bg-[#0C1018] border border-[#1C2434] rounded-xl">
              No saved comparisons yet. Use Smart Vehicle Comparison and click Save Comparison.
            </div>
          ) : (
            <div className="space-y-2.5">
              {comparisons.map((cmp) => (
                <div
                  key={cmp.id}
                  className="bg-[#0C1018] border border-[#1E2738] rounded-xl p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{cmp.title}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      {cmp.vehicleIds
                        .map((id) => {
                          const v = vehicleById.get(id);
                          return v ? `${v.make} ${v.model}` : id;
                        })
                        .join(' · ')}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onLoadComparison(cmp.vehicleIds);
                        onNavigateTab('compare');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-[11px] text-white cursor-pointer"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteComparison(cmp.id)}
                      aria-label="Delete comparison"
                      className="p-1.5 rounded-lg bg-[#161E2E] hover:bg-rose-950/60 border border-[#263247] text-slate-400 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
