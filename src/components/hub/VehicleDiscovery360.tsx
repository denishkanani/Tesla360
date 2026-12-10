import React, { useMemo, useState } from 'react';
import {
  BatteryCharging,
  ExternalLink,
  Gauge,
  GitCompare,
  Heart,
  MessageSquare,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { HubSectionTab, VehicleSpec } from '../../types/platform';
import { VehicleViewer360 } from '../VehicleViewer360';

interface VehicleDiscovery360Props {
  vehicles: VehicleSpec[];
  selectedVehicle: VehicleSpec | null;
  favoriteIds: string[];
  compareIds: string[];
  onSelectVehicle: (vehicle: VehicleSpec) => void;
  onToggleFavorite: (vehicleId: string) => void;
  onToggleCompare: (vehicleId: string) => void;
  onNavigateTab: (tab: HubSectionTab) => void;
}

export const VehicleDiscovery360: React.FC<VehicleDiscovery360Props> = ({
  vehicles,
  selectedVehicle,
  favoriteIds,
  compareIds,
  onSelectVehicle,
  onToggleFavorite,
  onToggleCompare,
  onNavigateTab,
}) => {
  const [query, setQuery] = useState('');
  const [bodyFilter, setBodyFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (bodyFilter !== 'all' && v.bodyStyle !== bodyFilter) return false;
      if (!q) return true;
      return `${v.make} ${v.model} ${v.trim} ${v.bodyStyle} ${v.drivetrain}`
        .toLowerCase()
        .includes(q);
    });
  }, [vehicles, query, bodyFilter]);

  const active = selectedVehicle ?? filtered[0] ?? vehicles[0] ?? null;

  return (
    <div className="space-y-6" data-testid="hub-discover-section">
      {active && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
          <div className="xl:col-span-7">
            <VehicleViewer360 vehicle={active} heightClass="h-[340px] sm:h-[420px]" />
          </div>

          <div className="xl:col-span-5 bg-[#111622] border border-[#222B3B] rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#38BDF8]">
                    {active.make} · {active.bodyStyle.toUpperCase()} · {active.drivetrain}
                  </div>
                  <h2 className="font-display text-2xl font-bold text-white mt-0.5">
                    {active.model}{' '}
                    <span className="text-slate-400 font-medium text-lg">{active.trim}</span>
                  </h2>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-display text-xl font-bold text-white font-mono-tabular">
                    ₹{active.priceInrLakhs.toFixed(1)}L
                  </div>
                  <div
                    className={`text-[10px] font-medium ${
                      active.priceStatus === 'official_india_ex_showroom'
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                    data-testid="active-vehicle-price-status"
                  >
                    {active.priceStatus === 'official_india_ex_showroom'
                      ? 'Official India Ex-Showroom'
                      : active.priceStatus === 'estimated_import_inr'
                      ? 'Est. Import · Not Launched in India'
                      : 'Illustrative Global Ref · Not in India'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    ${active.priceUsd.toLocaleString()} global ref
                  </div>
                </div>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed mt-3">{active.summary}</p>

              {/* Verified Manufacturer Source & Availability Strip */}
              <div
                className="mt-3 px-3 py-2 rounded-xl bg-[#0B1019] border border-[#1E2738] flex flex-wrap items-center justify-between gap-2 text-[11px]"
                data-testid="active-vehicle-provenance"
              >
                <div className="flex items-center gap-1.5 text-slate-300 min-w-0">
                  <ShieldCheck
                    className={`w-3.5 h-3.5 shrink-0 ${
                      active.availabilityIndia === 'available_india'
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {active.availabilityIndia === 'available_india'
                      ? 'Sold in India'
                      : 'Not Officially Launched in India'}{' '}
                    · Verified {active.verifiedDate}
                  </span>
                </div>
                {active.specSourceUrl ? (
                  <a
                    href={active.specSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#38BDF8] hover:text-sky-300 font-medium shrink-0"
                  >
                    <span>{active.specSourceName}</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="text-slate-400">{active.specSourceName}</span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2.5 mt-4">
                <div className="bg-[#0C1018] border border-[#1E2636] rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <BatteryCharging className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span>Real-World / {active.rangeTestCycle}</span>
                  </div>
                  <div className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                    {active.realWorldRangeKm} km{' '}
                    <span className="text-[11px] font-normal text-slate-400">
                      ({active.wltpRangeKm} {active.rangeTestCycle})
                    </span>
                  </div>
                </div>

                <div className="bg-[#0C1018] border border-[#1E2636] rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Gauge className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                    <span>0–100 km/h</span>
                  </div>
                  <div className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                    {active.zeroToHundredSec.toFixed(1)} s
                  </div>
                </div>

                <div className="bg-[#0C1018] border border-[#1E2636] rounded-xl p-3">
                  <div className="text-[10px] text-slate-400 flex items-center gap-1">
                    <Zap className="w-3 h-3 text-amber-400" aria-hidden="true" />
                    <span>DC Fast Charge</span>
                  </div>
                  <div className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                    {active.peakChargeKw} kW
                  </div>
                </div>

                <div className="bg-[#0C1018] border border-[#1E2636] rounded-xl p-3">
                  <div className="text-[10px] text-slate-400">Battery · Power</div>
                  <div className="font-mono-tabular text-lg font-bold text-white mt-0.5">
                    {active.batteryKwh} kWh · {active.powerHp} hp
                  </div>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[#1D2535]">
                <div className="text-[11px] font-medium text-slate-400 mb-1.5">
                  Autopilot & ADAS ({active.adasLevel})
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-200">
                  {active.autopilotFeatures.slice(0, 4).map((feat: string) => (
                    <li key={feat} className="truncate">
                      · {feat}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1D2535]">
              <button
                type="button"
                onClick={() => onToggleFavorite(active.id)}
                data-testid="active-vehicle-favorite-btn"
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                  favoriteIds.includes(active.id)
                    ? 'bg-rose-950/70 border-rose-500 text-rose-100'
                    : 'bg-[#161D2C] border-[#273145] text-slate-200 hover:text-white'
                }`}
              >
                <Heart
                  className={`w-3.5 h-3.5 ${
                    favoriteIds.includes(active.id) ? 'fill-rose-400 text-rose-400' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>{favoriteIds.includes(active.id) ? 'Saved' : 'Save Favourite'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onToggleCompare(active.id);
                  onNavigateTab('compare');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#161D2C] hover:bg-[#1E273B] border border-[#273145] text-slate-200 cursor-pointer whitespace-nowrap"
              >
                <GitCompare className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                <span>Compare</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('assistant')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white cursor-pointer whitespace-nowrap ml-auto"
              >
                <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ask AI About This EV</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Smart EV Discovery Catalog</span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Select any vehicle to inspect it in the 360° exterior & cabin showroom above.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search make, model, AWD..."
                aria-label="Search vehicles"
                className="bg-[#0B0F17] border border-[#232D3F] rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8] w-52"
              />
            </div>

            <select
              value={bodyFilter}
              onChange={(e) => setBodyFilter(e.target.value)}
              aria-label="Filter by body style"
              className="bg-[#0B0F17] border border-[#232D3F] rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#38BDF8]"
            >
              <option value="all">All Body Styles</option>
              <option value="sedan">Sedan</option>
              <option value="suv">SUV</option>
              <option value="coupe">Coupe</option>
              <option value="truck">Truck</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {filtered.map((v) => {
            const isSelected = active?.id === v.id;
            const isFav = favoriteIds.includes(v.id);
            const inCompare = compareIds.includes(v.id);
            return (
              <div
                key={v.id}
                onClick={() => onSelectVehicle(v)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectVehicle(v);
                  }
                }}
                data-testid={`vehicle-card-${v.id}`}
                className={`rounded-xl border p-4 transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'bg-[#131E33] border-[#38BDF8]'
                    : 'bg-[#0C1018] border-[#1F2737] hover:border-[#334155]'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] font-mono-tabular text-[#38BDF8] uppercase">
                        {v.make} · {v.drivetrain}
                      </div>
                      <div className="text-sm font-semibold text-white truncate mt-0.5">
                        {v.model}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{v.trim}</div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(v.id);
                      }}
                      aria-label={isFav ? `Remove ${v.model} from favourites` : `Save ${v.model} to favourites`}
                      className="p-1.5 rounded-lg bg-[#141A26] hover:bg-[#1E2738] text-slate-300 cursor-pointer shrink-0"
                    >
                      <Heart
                        className={`w-3.5 h-3.5 ${isFav ? 'fill-rose-500 text-rose-500' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-3 pt-3 border-t border-[#1A2232] text-[11px] font-mono-tabular">
                    <div>
                      <div className="text-[9px] text-slate-500">
                        {v.priceStatus === 'official_india_ex_showroom' ? 'EX-SHOWROOM' : 'EST. IMPORT'}
                      </div>
                      <div className="text-white font-semibold">₹{v.priceInrLakhs.toFixed(1)}L</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-500">RANGE</div>
                      <div className="text-emerald-300 font-semibold">{v.realWorldRangeKm} km</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-500">0–100</div>
                      <div className="text-sky-300 font-semibold">{v.zeroToHundredSec}s</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1A2232]">
                  <span
                    className={`text-[10px] truncate ${
                      v.availabilityIndia === 'available_india'
                        ? 'text-emerald-400'
                        : 'text-amber-300/90'
                    }`}
                  >
                    {v.availabilityIndia === 'available_india'
                      ? 'Official India EV'
                      : 'Global Ref · Not in India'}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCompare(v.id);
                    }}
                    className={`text-[10px] font-medium px-2 py-1 rounded border cursor-pointer whitespace-nowrap ${
                      inCompare
                        ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                        : 'bg-[#141A26] border-[#263044] text-slate-300 hover:text-white'
                    }`}
                  >
                    {inCompare ? 'In Compare' : '+ Compare'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {filtered.length === 0 && (
          <div className="text-center py-8 text-xs text-slate-400">
            No vehicles match your search filter.
          </div>
        )}
      </div>
    </div>
  );
};
