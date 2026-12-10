import React from 'react';
import {
  BatteryCharging,
  Clock,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldCheck,
  Star,
  Zap,
} from 'lucide-react';
import type { EvChargingStation } from '../../types/platform';

interface EvChargingPanelProps {
  chargers: EvChargingStation[];
  loading: boolean;
  error: string | null;
  predictedRangeKm: number;
  batteryPct: number;
  activeLocationLabel: string;
  onRescan: () => void;
  onRouteToCharger: (charger: EvChargingStation) => void;
}

function formatUpdatedTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const EvChargingPanel: React.FC<EvChargingPanelProps> = ({
  chargers,
  loading,
  error,
  predictedRangeKm,
  batteryPct,
  activeLocationLabel,
  onRescan,
  onRouteToCharger,
}) => {
  return (
    <div className="space-y-5" data-testid="hub-charging-section">
      <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
            <Zap className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <span>EV Charging Locator</span>
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Nearby charging stations via Google Maps Places around{' '}
            <span className="text-slate-200 font-medium">{activeLocationLabel}</span>. Connector power
            & port availability are shown strictly when verified by the data provider.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="bg-[#0C1018] border border-[#1E2738] rounded-xl px-3.5 py-2 text-right">
            <div className="text-[10px] text-slate-400 flex items-center justify-end gap-1">
              <BatteryCharging className="w-3 h-3 text-emerald-400" aria-hidden="true" />
              <span>Current Reach</span>
            </div>
            <div className="font-mono-tabular text-sm font-bold text-emerald-300">
              {predictedRangeKm} km ({batteryPct}%)
            </div>
          </div>

          <button
            type="button"
            onClick={onRescan}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#161E2E] hover:bg-[#1E283D] border border-[#29354D] text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{loading ? 'Scanning…' : 'Rescan Area'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-amber-950/50 border border-amber-500/60 rounded-xl px-4 py-3 text-xs text-amber-200"
        >
          {error}
        </div>
      )}

      {!loading && chargers.length === 0 ? (
        <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-8 text-center">
          <Zap className="w-7 h-7 text-slate-500 mx-auto mb-2" aria-hidden="true" />
          <div className="text-sm font-medium text-white">No nearby EV charging stations scanned yet</div>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Click Rescan Area or pick a road in the Live Cockpit map to load nearby charging hubs.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {chargers.map((ch) => {
            const distKm = ch.distanceMeters / 1000;
            const reachable = distKm <= predictedRangeKm * 0.9;
            const updatedClock = formatUpdatedTimestamp(ch.availabilityLastUpdateTime);
            return (
              <div
                key={ch.placeId}
                className="bg-[#111622] border border-[#222B3B] rounded-2xl p-4 flex flex-col justify-between gap-3"
                data-testid="ev-charger-card"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white leading-snug">{ch.name}</h3>
                    <span className="font-mono-tabular text-xs font-semibold text-emerald-300 shrink-0">
                      {distKm.toFixed(1)} km
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-400 mt-1 flex items-start gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{ch.address}</span>
                  </p>

                  {/* Verified vs Unverified Connector & Power Details */}
                  <div className="mt-3 pt-2.5 border-t border-[#1C2434] space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          ch.providerDataVerified ? 'text-sky-300' : 'text-amber-300/90'
                        }`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>{ch.connectorSummary}</span>
                      </span>
                      {ch.rating !== null && (
                        <span className="inline-flex items-center gap-1 text-amber-300 font-mono-tabular shrink-0">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                          {ch.rating} ({ch.ratingCount})
                        </span>
                      )}
                    </div>

                    {ch.providerDataVerified ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono-tabular text-slate-300">
                        <span>
                          {ch.availableConnectorCount !== null && ch.totalConnectorCount !== null
                            ? `${ch.availableConnectorCount}/${ch.totalConnectorCount} ports available`
                            : ch.totalConnectorCount !== null
                            ? `${ch.totalConnectorCount} total ports · live occupancy unavailable`
                            : 'Live occupancy unavailable'}
                          {ch.maxPowerKw ? ` · up to ${ch.maxPowerKw} kW` : ''}
                        </span>
                        {updatedClock && (
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            Updated {updatedClock}
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="text-[10px] text-slate-400">
                        Google Places did not return live connector specs for this station; verify plug
                        compatibility before arrival.
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1C2434]">
                  <span
                    className={`text-[11px] font-medium ${
                      reachable ? 'text-emerald-400' : 'text-amber-300'
                    }`}
                  >
                    {reachable ? 'Comfortably Reachable' : 'Low Battery Margin'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRouteToCharger(ch)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Navigate</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
