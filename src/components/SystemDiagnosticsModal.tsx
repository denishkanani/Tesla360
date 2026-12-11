import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Camera, Database, RefreshCw, Satellite, ShieldCheck, TrafficCone, X } from 'lucide-react';
import { platformApi } from '../services/platformApi';
import type { CameraConnectionStatus, GpsPermissionStatus } from '../types/trip';
import { CAMERA_STATUS_LABELS, GPS_STATUS_LABELS } from '../utils/gpsPrecision';

interface SystemDiagnosticsModalProps {
  open: boolean;
  onClose: () => void;
  gpsStatus: GpsPermissionStatus;
  gpsAccuracyMeters: number | null;
  cameraStatus: CameraConnectionStatus;
}

type DiagnosticsSnapshot = Awaited<ReturnType<typeof platformApi.getSystemDiagnostics>>;
type GnssSnapshot = Awaited<ReturnType<typeof platformApi.getGnssStatus>>;

export const SystemDiagnosticsModal: React.FC<SystemDiagnosticsModalProps> = ({
  open,
  onClose,
  gpsStatus,
  gpsAccuracyMeters,
  cameraStatus,
}) => {
  const [diag, setDiag] = useState<DiagnosticsSnapshot | null>(null);
  const [gnss, setGnss] = useState<GnssSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sysRes, gnssRes] = await Promise.all([
        platformApi.getSystemDiagnostics(),
        platformApi.getGnssStatus(),
      ]);
      setDiag(sysRes);
      setGnss(gnssRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadDiagnostics();
    }
  }, [open, loadDiagnostics]);

  if (!open) return null;

  const gpsTone =
    gpsStatus === 'active'
      ? 'text-emerald-400'
      : gpsStatus === 'poor_accuracy' || gpsStatus === 'stale' || gpsStatus === 'initializing'
      ? 'text-amber-300'
      : gpsStatus === 'permission_required'
      ? 'text-zinc-400'
      : 'text-rose-400';

  const camTone =
    cameraStatus === 'live'
      ? 'text-emerald-400'
      : cameraStatus === 'requesting'
      ? 'text-amber-300'
      : cameraStatus === 'standby'
      ? 'text-zinc-400'
      : 'text-rose-400';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="System Diagnostics and Hardware Readiness"
      data-testid="system-diagnostics-modal"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#0B0F17] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-white tracking-wide">
              System Diagnostics &amp; Hardware Readiness
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadDiagnostics()}
              disabled={loading}
              data-testid="diagnostics-refresh-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-zinc-200 rounded-lg cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close diagnostics"
              data-testid="diagnostics-close-btn"
              className="p-1.5 text-zinc-400 hover:text-white rounded-lg hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {error && (
            <div className="rounded-lg bg-rose-950/40 border border-rose-500/35 px-3 py-2 text-rose-200">
              {error}
            </div>
          )}

          {/* Live Sensor States */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Browser Multi-Camera</span>
                </span>
                <span className={`font-mono-tabular font-semibold ${camTone}`}>
                  {CAMERA_STATUS_LABELS[cameraStatus]}
                </span>
              </div>
              <div className="text-[11px] text-zinc-500">
                9-position calibration matrix &amp; bounded frame synchronization ready.
              </div>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-1.5">
              <div className="flex items-center justify-between text-zinc-400">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Satellite className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Live Positioning &amp; GNSS</span>
                </span>
                <span className={`font-mono-tabular font-semibold ${gpsTone}`}>
                  {GPS_STATUS_LABELS[gpsStatus]}
                  {gpsAccuracyMeters != null ? ` (±${gpsAccuracyMeters}m)` : ''}
                </span>
              </div>
              <div className="text-[11px] text-zinc-500">
                Hardware GNSS: {gnss?.connected ? `Connected (${gnss.transport})` : 'Disconnected / Standby'}
              </div>
            </div>
          </div>

          {/* Backend, CV & Database */}
          {diag && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
                      <Database className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      <span>SQLite WAL Storage</span>
                    </span>
                    <span className="text-emerald-400 font-semibold">Operational</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] font-mono-tabular text-zinc-300">
                    <div>EVs: {diag.database.vehicles}</div>
                    <div>Users: {diag.database.users}</div>
                    <div>Logs: {diag.database.driveLogs}</div>
                  </div>
                </div>

                <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-medium text-zinc-300">
                      <TrafficCone className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                      <span>External Traffic Providers</span>
                    </span>
                    <span
                      className={
                        diag.trafficProviders.hereConfigured || diag.trafficProviders.tomtomConfigured
                          ? 'text-emerald-400 font-semibold'
                          : 'text-zinc-400'
                      }
                    >
                      {diag.trafficProviders.hereConfigured || diag.trafficProviders.tomtomConfigured
                        ? diag.trafficProviders.mode.toUpperCase()
                        : 'Not Configured'}
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    HERE: {diag.trafficProviders.hereConfigured ? 'Configured' : 'Unconfigured'} · TomTom:{' '}
                    {diag.trafficProviders.tomtomConfigured ? 'Configured' : 'Unconfigured'}
                    {diag.trafficProviders.health
                      ? ` · Cache Hits: ${diag.trafficProviders.health.cacheHits}`
                      : ''}
                  </div>
                </div>
              </div>

              {/* Security & Architecture Safeguards */}
              <div className="rounded-xl bg-white/[0.03] border border-white/[0.08] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-medium text-zinc-200">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    <span>Deterministic CV, Safety &amp; Privacy Guardrails</span>
                  </span>
                  <span className="font-mono-tabular text-[11px] text-zinc-400">
                    Uptime {diag.uptimeSeconds}s
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                  <div className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-1.5">
                    <span className="text-zinc-400">External API Keys</span>
                    <span className={!diag.externalApiKeysRequired ? 'text-emerald-400 font-semibold' : 'text-rose-400'}>
                      {!diag.externalApiKeysRequired ? '0 Required' : 'Required'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-1.5">
                    <span className="text-zinc-400">Neural / ML Runtimes</span>
                    <span className={!diag.neuralAiModelsUsed ? 'text-emerald-400 font-semibold' : 'text-rose-400'}>
                      {!diag.neuralAiModelsUsed ? '0 Active (Classical CV)' : 'Enabled'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-1.5">
                    <span className="text-zinc-400">ANPR Token &amp; TTL</span>
                    <span className="text-emerald-400 font-semibold">
                      HMAC ({diag.anprSecurity?.retentionHours ?? 24}h)
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-1.5">
                    <span className="text-zinc-400">Raw Plate Storage</span>
                    <span className="text-emerald-400 font-semibold">Disabled</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-1.5">
                    <span className="text-zinc-400">Auto-Actuation</span>
                    <span className="text-emerald-400 font-semibold">Blocked</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-black/30 px-2.5 py-1.5">
                    <span className="text-zinc-400">Python Perception</span>
                    <span className={diag.perceptionBackend.available ? 'text-emerald-400 font-semibold' : 'text-amber-300'}>
                      {diag.perceptionBackend.available ? 'Connected' : 'Standby'}
                    </span>
                  </div>
                </div>
                {diag.classicalCvRuntime?.modules && (
                  <div className="text-[11px] text-zinc-500 pt-1 border-t border-white/[0.06]">
                    Pipeline: {diag.classicalCvRuntime.modules.map((m) => `${m.name} (${m.method})`).join(' · ')}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
