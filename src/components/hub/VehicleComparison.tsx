import React, { useMemo, useState } from 'react';
import { Check, GitCompare, Save, Trophy } from 'lucide-react';
import type { VehicleSpec } from '../../types/platform';
import { computeVehicleComparisonWinners } from '../../utils/automotiveEngine';

interface VehicleComparisonProps {
  vehicles: VehicleSpec[];
  compareIds: string[];
  onChangeCompareIds: (ids: string[]) => void;
  onSaveComparison: (title: string, vehicleIds: string[]) => Promise<void>;
  isAuthenticated: boolean;
}

export const VehicleComparison: React.FC<VehicleComparisonProps> = ({
  vehicles,
  compareIds,
  onChangeCompareIds,
  onSaveComparison,
  isAuthenticated,
}) => {
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  const selectedVehicles = useMemo(() => {
    const map = new Map(vehicles.map((v) => [v.id, v]));
    const resolved = compareIds
      .map((id) => map.get(id))
      .filter((v): v is VehicleSpec => Boolean(v));
    if (resolved.length >= 2) return resolved.slice(0, 3);
    return vehicles.slice(0, Math.min(3, vehicles.length));
  }, [vehicles, compareIds]);

  const winnerList = useMemo(
    () => computeVehicleComparisonWinners(selectedVehicles),
    [selectedVehicles]
  );

  const winnerFor = (metricContains: string): string | null =>
    winnerList.find((w) => w.metric.toLowerCase().includes(metricContains))?.winnerId ?? null;

  const handleSlotChange = (slotIdx: number, nextId: string) => {
    const currentIds = selectedVehicles.map((v) => v.id);
    currentIds[slotIdx] = nextId;
    onChangeCompareIds(Array.from(new Set(currentIds)));
  };

  const handleSave = async () => {
    if (selectedVehicles.length < 2) return;
    setSaving(true);
    setSavedToast(null);
    try {
      const title = selectedVehicles.map((v) => `${v.make} ${v.model}`).join(' vs ');
      await onSaveComparison(
        title,
        selectedVehicles.map((v) => v.id)
      );
      setSavedToast(
        isAuthenticated
          ? 'Comparison saved to your Customer Dashboard.'
          : 'Comparison saved for this session. Sign in to persist in database.'
      );
    } finally {
      setSaving(false);
    }
  };

  const rows: Array<{
    label: string;
    key: string;
    winnerId?: string | null;
    render: (v: VehicleSpec) => string;
  }> = [
    {
      label: 'Price (INR) & Basis',
      key: 'price',
      winnerId: winnerFor('value'),
      render: (v) =>
        `₹${v.priceInrLakhs.toFixed(1)}L (${
          v.priceStatus === 'official_india_ex_showroom' ? 'Official Ex-Showroom' : 'Est. Import'
        })`,
    },
    {
      label: 'India Availability',
      key: 'availability',
      render: (v) =>
        v.availabilityIndia === 'available_india'
          ? 'Officially Sold in India'
          : 'Not Launched (Global Ref)',
    },
    {
      label: 'Real-World & Certified Range',
      key: 'range',
      winnerId: winnerFor('range'),
      render: (v) => `${v.realWorldRangeKm} km (${v.wltpRangeKm} ${v.rangeTestCycle})`,
    },
    {
      label: '0–100 km/h Acceleration',
      key: 'accel',
      winnerId: winnerFor('0–100'),
      render: (v) => `${v.zeroToHundredSec.toFixed(1)} s`,
    },
    {
      label: 'Peak DC Fast Charging',
      key: 'charge',
      winnerId: winnerFor('charging'),
      render: (v) => `${v.peakChargeKw} kW`,
    },
    {
      label: 'Energy Efficiency',
      key: 'eff',
      winnerId: winnerFor('efficiency'),
      render: (v) => `${v.efficiencyWhPerKm} Wh/km`,
    },
    {
      label: 'Battery Pack',
      key: 'battery',
      render: (v) => `${v.batteryKwh} kWh`,
    },
    {
      label: 'Power & Top Speed',
      key: 'power',
      render: (v) => `${v.powerHp} hp · ${v.topSpeedKmh} km/h`,
    },
    {
      label: 'Drivetrain & Body',
      key: 'drive',
      render: (v) => `${v.drivetrain} · ${v.bodyStyle.toUpperCase()}`,
    },
    {
      label: 'Autonomy Level',
      key: 'autonomy',
      render: (v) => v.adasLevel,
    },
    {
      label: 'Spec Verification',
      key: 'verified',
      render: (v) => `${v.specSourceName} (${v.verifiedDate})`,
    },
  ];

  return (
    <div className="space-y-5" data-testid="hub-compare-section">
      <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#1E2738]">
          <div>
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
              <span>Smart Vehicle Comparison Matrix</span>
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Compare up to 3 EVs side-by-side with automatic category winners highlighted.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || selectedVehicles.length < 2}
            data-testid="save-comparison-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{saving ? 'Saving…' : 'Save Comparison'}</span>
          </button>
        </div>

        {savedToast && (
          <div className="mt-3 px-3.5 py-2 rounded-lg bg-emerald-950/60 border border-emerald-500/50 text-xs text-emerald-200 flex items-center gap-2">
            <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{savedToast}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          {[0, 1, 2].map((slotIdx) => {
            const current = selectedVehicles[slotIdx];
            return (
              <div key={slotIdx} className="bg-[#0C1018] border border-[#1E2738] rounded-xl p-3">
                <label className="block text-[10px] font-mono-tabular uppercase text-slate-400 mb-1.5">
                  Vehicle Slot {slotIdx + 1}
                </label>
                <select
                  value={current?.id ?? ''}
                  onChange={(e) => handleSlotChange(slotIdx, e.target.value)}
                  aria-label={`Select vehicle ${slotIdx + 1} for comparison`}
                  className="w-full bg-[#111622] border border-[#263247] rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.make} {v.model} · {v.trim} (₹{v.priceInrLakhs}L)
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#222B3B]">
                <th className="py-3 pr-4 text-slate-400 font-medium w-48">Specification</th>
                {selectedVehicles.map((v) => (
                  <th key={v.id} className="py-3 px-4 text-white font-semibold min-w-[180px]">
                    <div className="text-[10px] font-mono-tabular text-[#38BDF8] uppercase">
                      {v.make}
                    </div>
                    <div className="text-sm font-bold">{v.model}</div>
                    <div className="text-[11px] font-normal text-slate-400">{v.trim}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-[#192130] hover:bg-[#141B29]/50">
                  <td className="py-3 pr-4 text-slate-400 font-medium">{row.label}</td>
                  {selectedVehicles.map((v) => {
                    const isWinner = row.winnerId === v.id;
                    return (
                      <td
                        key={v.id}
                        className={`py-3 px-4 font-mono-tabular ${
                          isWinner ? 'text-emerald-300 font-semibold' : 'text-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span>{row.render(v)}</span>
                          {isWinner && (
                            <Trophy
                              className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                              aria-label="Category leader"
                            />
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td className="py-3 pr-4 text-slate-400 font-medium align-top">Autopilot Features</td>
                {selectedVehicles.map((v) => (
                  <td key={v.id} className="py-3 px-4 text-slate-300 align-top">
                    <ul className="space-y-1 text-[11px]">
                      {v.autopilotFeatures.slice(0, 4).map((f: string) => (
                        <li key={f}>· {f}</li>
                      ))}
                    </ul>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
