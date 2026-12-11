import React, { useMemo, useState } from 'react';
import { Bot, Search, ShieldAlert, Wrench } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import type { VehicleSpec } from '../../types/platform';
import {
  EV_DTC_CATALOG,
  type DigitalTwinTelemetry,
  type DtcFaultDefinition,
  type PredictiveFailureItem,
  type TwinSubsystemId,
} from '../../utils/vehicleIntelligenceEngine';

interface DiagnosticsFaultsPanelProps {
  vehicle: VehicleSpec | null;
  telemetry: DigitalTwinTelemetry;
  predictiveFailures: PredictiveFailureItem[];
  onToggleFaultCode: (code: string) => void;
  onInspectSubsystemOnTwin: (sub: TwinSubsystemId) => void;
}

export const DiagnosticsFaultsPanel: React.FC<DiagnosticsFaultsPanelProps> = ({
  vehicle,
  telemetry,
  predictiveFailures,
  onToggleFaultCode,
  onInspectSubsystemOnTwin,
}) => {
  const [query, setQuery] = useState('');
  const [explainingCode, setExplainingCode] = useState<string | null>(null);
  const [ruleExplanation, setRuleExplanation] = useState<{ code: string; text: string } | null>(null);
  const [diagError, setDiagError] = useState<string | null>(null);

  const filteredDtcs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return EV_DTC_CATALOG;
    return EV_DTC_CATALOG.filter((d) =>
      `${d.code} ${d.title} ${d.description} ${d.subsystem}`.toLowerCase().includes(q)
    );
  }, [query]);

  const handleExplainDtc = async (dtc: DtcFaultDefinition) => {
    setExplainingCode(dtc.code);
    setDiagError(null);
    try {
      const res = await platformApi.queryAdvisor({
        question: `Diagnose EV OBD-II fault code ${dtc.code} (${dtc.title})`,
        history: [],
        context: {
          selectedVehicleId: vehicle?.id,
          currentBatteryPct: Math.round(telemetry.batteryPct),
          currentSpeedKmh: Math.round(telemetry.speedKmh),
          dtcCode: dtc.code,
          batteryTempC: telemetry.batteryTempC,
          motorTempC: telemetry.motorRearTempC,
        },
      });
      setRuleExplanation({ code: dtc.code, text: res.reply });
    } catch {
      // Deterministic local static fallback if API server is unreachable
      setRuleExplanation({
        code: dtc.code,
        text: [
          `DTC ${dtc.code} — ${dtc.title} [${dtc.severity.toUpperCase()} · ${dtc.drivability}]`,
          `• Description: ${dtc.description}`,
          `• Causes: ${dtc.possibleCauses.join('; ')}.`,
          `• Action: ${dtc.recommendedAction}`,
          `• Est. Service Cost: ${dtc.estimatedRepairInr}`,
        ].join('\n'),
      });
    } finally {
      setExplainingCode(null);
    }
  };

  return (
    <div className="space-y-5" data-testid="diagnostics-faults-panel">
      {/* Predictive Component Failure Matrix */}
      <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Predictive Component Failure & Remaining Useful Life
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Combines live Digital Twin thermal/TPMS sensors, SOH, regen braking share, and active fault codes.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-400">
            Active DTCs: {telemetry.activeFaultCodes.length}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E293B] text-slate-400">
                <th className="py-2 pr-4 font-medium">Subsystem Component</th>
                <th className="py-2 pr-4 font-medium">Remaining Life</th>
                <th className="py-2 pr-4 font-medium">Risk Tier</th>
                <th className="py-2 pr-4 font-medium">Telemetry Driver</th>
                <th className="py-2 pr-4 font-medium">Recommended Action</th>
                <th className="py-2 font-medium text-right">3D Twin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#182132]">
              {predictiveFailures.map((item) => {
                const riskText =
                  item.riskTier === 'Action Soon'
                    ? 'text-rose-400'
                    : item.riskTier === 'Monitor'
                    ? 'text-amber-400'
                    : 'text-emerald-400';
                const barBg =
                  item.riskTier === 'Action Soon'
                    ? 'bg-rose-500'
                    : item.riskTier === 'Monitor'
                    ? 'bg-amber-400'
                    : 'bg-cyan-500';
                return (
                  <tr key={item.subsystem} className="align-top">
                    <td className="py-3 pr-4 font-medium text-white whitespace-nowrap">
                      {item.component}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="text-white w-10">{item.rulPct}%</span>
                        <div className="w-24 h-1.5 bg-[#1B2435] rounded-full overflow-hidden">
                          <div className={`h-full ${barBg}`} style={{ width: `${item.rulPct}%` }} />
                        </div>
                        <span className="text-[10px] text-slate-500">±{item.confidenceBandPct}%</span>
                      </div>
                    </td>
                    <td className={`py-3 pr-4 font-medium whitespace-nowrap ${riskText}`}>
                      {item.riskTier === 'Action Soon' ? '✖ ' : item.riskTier === 'Monitor' ? '▲ ' : '● '}
                      {item.riskTier}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-slate-300">
                      {item.primaryDriver}
                    </td>
                    <td className="py-3 pr-4 text-slate-300 max-w-[300px]">{item.nextAction}</td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => onInspectSubsystemOnTwin(item.subsystem)}
                        className="px-2.5 py-1 text-[11px] font-medium text-cyan-300 hover:text-white bg-[#131C2D] border border-[#24344D] rounded-md cursor-pointer whitespace-nowrap"
                      >
                        Inspect 3D
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* EV OBD-II / DTC Fault Code Analyzer */}
      <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Vehicle Fault Diagnosis (OBD-II / EV DTC Analyzer)
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Search EV diagnostic trouble codes, simulate fault injection onto the 3D Digital Twin, or run rule-based telemetry troubleshooting.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search code (e.g. P0A80, TPMS)..."
              aria-label="Search EV diagnostic trouble codes"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#0B0F18] border border-[#232F43] rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        {ruleExplanation && (
          <div className="bg-[#0C1422] border border-cyan-500/40 rounded-lg p-3.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-cyan-300">
              <span className="inline-flex items-center gap-1.5">
                <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                Rule-Based Diagnostic Brief · {ruleExplanation.code}
              </span>
              <button
                type="button"
                onClick={() => setRuleExplanation(null)}
                className="text-slate-400 hover:text-white text-[11px] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
            <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">
              {ruleExplanation.text}
            </p>
          </div>
        )}

        {diagError && (
          <div className="text-xs text-amber-300 bg-amber-950/35 border border-amber-500/30 rounded-lg px-3 py-2">
            {diagError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredDtcs.map((dtc) => {
            const isActive = telemetry.activeFaultCodes.includes(dtc.code);
            return (
              <div
                key={dtc.code}
                data-testid={`dtc-card-${dtc.code}`}
                className={`rounded-xl border p-4 space-y-2.5 transition-colors ${
                  isActive
                    ? 'bg-[#1A1318] border-rose-500/55'
                    : 'bg-[#0C1019] border-[#1E293B]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-white">{dtc.code}</span>
                      <span className="text-slate-500">·</span>
                      <span
                        className={
                          dtc.severity === 'critical'
                            ? 'text-rose-400 font-medium'
                            : 'text-amber-300 font-medium'
                        }
                      >
                        {dtc.drivability}
                      </span>
                    </div>
                    <h3 className="text-xs font-semibold text-slate-100 mt-1">{dtc.title}</h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleFaultCode(dtc.code)}
                    aria-pressed={isActive}
                    data-testid={`toggle-dtc-${dtc.code}`}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-[#141B29] border-[#26334A] text-slate-300 hover:text-white'
                    }`}
                  >
                    {isActive ? 'Clear Fault' : 'Inject Fault'}
                  </button>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed">{dtc.description}</p>

                <div className="text-[11px] text-slate-300 space-y-1">
                  <div>
                    <span className="text-slate-400">Likely causes: </span>
                    {dtc.possibleCauses.join(' · ')}
                  </div>
                  <div>
                    <span className="text-slate-400">Action: </span>
                    {dtc.recommendedAction}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#1C2536] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-400 font-mono tabular-nums inline-flex items-center gap-1">
                    <Wrench className="w-3 h-3" aria-hidden="true" />
                    Est. {dtc.estimatedRepairInr}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onInspectSubsystemOnTwin(dtc.subsystem)}
                      className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                    >
                      View on 3D Twin
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExplainDtc(dtc)}
                      disabled={explainingCode === dtc.code}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#142033] border border-[#243B5E] text-sky-300 hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                      <span>{explainingCode === dtc.code ? 'Evaluating...' : 'Explain Fault'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
