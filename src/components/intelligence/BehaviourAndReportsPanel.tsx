import React, { useState } from 'react';
import { Download, FileCheck2, Trash2 } from 'lucide-react';
import type { VehicleHealthReport } from '../../types/platform';
import type {
  DrivingBehaviourAnalysis,
  DrivingBehaviourInput,
} from '../../utils/vehicleIntelligenceEngine';

interface BehaviourAndReportsPanelProps {
  behaviourInput: DrivingBehaviourInput;
  behaviourAnalysis: DrivingBehaviourAnalysis;
  onChangeBehaviourInput: (patch: Partial<DrivingBehaviourInput>) => void;
  reports: VehicleHealthReport[];
  reportsLoading: boolean;
  savingReport: boolean;
  reportError: string | null;
  onSaveReport: (notes: string) => Promise<void>;
  onDeleteReport: (id: string) => Promise<void>;
  onDownloadReport: (report: VehicleHealthReport) => void;
}

export const BehaviourAndReportsPanel: React.FC<BehaviourAndReportsPanelProps> = ({
  behaviourInput,
  behaviourAnalysis,
  onChangeBehaviourInput,
  reports,
  reportsLoading,
  savingReport,
  reportError,
  onSaveReport,
  onDeleteReport,
  onDownloadReport,
}) => {
  const [summaryNote, setSummaryNote] = useState('');

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveReport(summaryNote.trim());
    setSummaryNote('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5" data-testid="behaviour-reports-panel">
      {/* Left: Driving Behaviour Intelligence */}
      <section className="lg:col-span-5 bg-[#101520] border border-[#1E293B] rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Driving Behaviour Intelligence</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Transparent efficiency breakdown across acceleration, regen braking, cornering, and cruise speed.
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-2xl font-mono tabular-nums font-semibold text-cyan-400">
              {behaviourAnalysis.overallEfficiencyIndex}
              <span className="text-xs text-slate-400">/100</span>
            </div>
            <div className="text-[11px] text-slate-300">{behaviourAnalysis.profileLabel}</div>
          </div>
        </div>

        {/* Sub-metric bars */}
        <div className="space-y-2.5 text-xs">
          {[
            { label: 'Acceleration Smoothness', val: behaviourAnalysis.accelerationScore },
            { label: 'Regenerative Braking Capture', val: behaviourAnalysis.brakingRegenScore },
            { label: 'Cornering Lateral Stability', val: behaviourAnalysis.corneringStabilityScore },
            { label: 'Aerodynamic Speed Discipline', val: behaviourAnalysis.aerodynamicSpeedScore },
          ].map((m) => (
            <div key={m.label}>
              <div className="flex justify-between mb-1">
                <span className="text-slate-300">{m.label}</span>
                <span className="font-mono tabular-nums text-white">{m.val}%</span>
              </div>
              <div className="h-1.5 bg-[#192233] rounded-full overflow-hidden">
                <div
                  className={`h-full ${
                    m.val >= 80 ? 'bg-emerald-400' : m.val >= 60 ? 'bg-cyan-400' : 'bg-amber-400'
                  }`}
                  style={{ width: `${m.val}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Interactive Driving Telemetry Sliders */}
        <div className="pt-3 border-t border-[#1E293B] space-y-3 text-xs">
          <div>
            <div className="flex justify-between mb-1">
              <label htmlFor="beh-regen" className="text-slate-300">Regen Braking Share</label>
              <span className="font-mono tabular-nums text-white">{behaviourInput.regenSharePct}%</span>
            </div>
            <input
              id="beh-regen"
              type="range"
              min={20}
              max={95}
              step={1}
              value={behaviourInput.regenSharePct}
              onChange={(e) => onChangeBehaviourInput({ regenSharePct: Number(e.target.value) })}
              className="w-full accent-emerald-500"
            />
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <label htmlFor="beh-accel" className="text-slate-300">Harsh Acceleration Events / 100 km</label>
              <span className="font-mono tabular-nums text-white">{behaviourInput.harshAccelEventsPer100Km}</span>
            </div>
            <input
              id="beh-accel"
              type="range"
              min={0}
              max={15}
              step={1}
              value={behaviourInput.harshAccelEventsPer100Km}
              onChange={(e) =>
                onChangeBehaviourInput({ harshAccelEventsPer100Km: Number(e.target.value) })
              }
              className="w-full accent-amber-500"
            />
          </div>

          <div>
            <div className="flex justify-between mb-1">
              <label htmlFor="beh-corner" className="text-slate-300">Peak Cornering Lateral Load</label>
              <span className="font-mono tabular-nums text-white">{behaviourInput.corneringPeakG.toFixed(2)} g</span>
            </div>
            <input
              id="beh-corner"
              type="range"
              min={0.15}
              max={0.75}
              step={0.05}
              value={behaviourInput.corneringPeakG}
              onChange={(e) => onChangeBehaviourInput({ corneringPeakG: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#1E293B] space-y-1.5 text-xs">
          <div className="text-slate-200 font-medium">
            Coaching Insights
            {behaviourAnalysis.estimatedRangeGainPct > 0 && (
              <span className="ml-2 font-mono text-emerald-400">
                +{behaviourAnalysis.estimatedRangeGainPct}% potential range
              </span>
            )}
          </div>
          <ul className="space-y-1 text-slate-400">
            {behaviourAnalysis.coachingTips.map((tip, idx) => (
              <li key={idx}>• {tip}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Right: Persistent Historical Vehicle Health Reports (SQLite + Downloadable JSON) */}
      <section className="lg:col-span-7 bg-[#101520] border border-[#1E293B] rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Historical Vehicle Health Reports (SQLite Persisted)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Capture a timestamped Digital Twin condition snapshot (SOH, temperatures, TPMS, DTCs, efficiency) to the database and export as JSON.
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmitReport(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={summaryNote}
            onChange={(e) => setSummaryNote(e.target.value)}
            maxLength={220}
            placeholder="Optional inspection note (e.g. Pre-monsoon thermal check)..."
            aria-label="Vehicle health report inspection note"
            className="flex-1 bg-[#0B0F18] border border-[#232F43] rounded-lg px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            disabled={savingReport}
            data-testid="save-health-report-btn"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0891B2] hover:bg-[#0E7490] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{savingReport ? 'Saving...' : 'Save Health Report'}</span>
          </button>
        </form>

        {reportError && (
          <div className="text-xs text-rose-300 bg-rose-950/35 border border-rose-500/35 rounded-lg px-3 py-2">
            {reportError}
          </div>
        )}

        {reportsLoading ? (
          <div className="text-xs text-slate-400 py-8 text-center">Loading saved health reports...</div>
        ) : reports.length === 0 ? (
          <div className="text-xs text-slate-400 py-8 text-center border border-dashed border-[#1E293B] rounded-lg">
            No historical vehicle health reports saved yet. Click “Save Health Report” above to archive the current Digital Twin snapshot.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1" data-testid="health-reports-list">
            {reports.map((rep) => (
              <div
                key={rep.id}
                data-testid={`health-report-item-${rep.id}`}
                className="bg-[#0B0F18] border border-[#1E293B] rounded-lg p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white">
                      {rep.vehicleName}
                      <span className="text-slate-500 mx-1.5">·</span>
                      <span className="font-mono text-cyan-400">SOH {rep.sohPct}%</span>
                      <span className="text-slate-500 mx-1.5">·</span>
                      <span className="font-mono text-slate-300">{rep.estimatedRangeKm} km est.</span>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                      {new Date(rep.createdAt).toLocaleString()} · Source: {rep.telemetrySource}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onDownloadReport(rep)}
                      aria-label={`Download JSON report for ${rep.vehicleName}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#131C2D] hover:bg-[#1A263C] border border-[#24344D] text-slate-200 rounded-md cursor-pointer"
                    >
                      <Download className="w-3 h-3" aria-hidden="true" />
                      <span>Export JSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteReport(rep.id)}
                      aria-label={`Delete health report ${rep.id}`}
                      className="p-1.5 text-slate-400 hover:text-rose-400 bg-[#131C2D] border border-[#24344D] rounded-md cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono tabular-nums text-slate-300">
                  <div>Charge: {rep.batteryPct}%</div>
                  <div>Batt: {rep.batteryTempC}°C</div>
                  <div>Motor: {rep.motorTempC}°C</div>
                  <div>Tyres: {rep.avgTirePsi} PSI</div>
                  <div>
                    DTCs:{' '}
                    <span className={rep.activeFaultCodes.length > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                      {rep.activeFaultCodes.length > 0 ? rep.activeFaultCodes.join(', ') : 'None'}
                    </span>
                  </div>
                </div>

                {rep.summary && <div className="text-xs text-slate-400">{rep.summary}</div>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
