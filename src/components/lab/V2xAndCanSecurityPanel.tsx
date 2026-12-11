import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Radio, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import type { CanSecurityIncident } from '../../types/platform';
import {
  CAN_ATTACK_SCENARIOS,
  generateAndAnalyzeSyntheticCan,
  simulateV2xScenario,
  type CanAttackScenarioId,
} from '../../utils/engineeringLabEngine';

export const V2xAndCanSecurityPanel: React.FC = () => {
  // V2X Simulator state
  const [egoSpeedKmh, setEgoSpeedKmh] = useState(64);
  const [congestion, setCongestion] = useState<'low' | 'medium' | 'high'>('medium');
  const [weatherDeg, setWeatherDeg] = useState<'clear' | 'monsoon'>('clear');
  const [tick, setTick] = useState(1);

  // Synthetic CAN Bus Cybersecurity Monitor state
  const [canScenarioId, setCanScenarioId] = useState<CanAttackScenarioId>('normal_traffic');
  const [incidents, setIncidents] = useState<CanSecurityIncident[]>([]);
  const [savingIncident, setSavingIncident] = useState(false);
  const [incidentError, setIncidentError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 2000);
    return () => window.clearInterval(timer);
  }, []);

  const loadIncidents = useCallback(async () => {
    try {
      const res = await platformApi.getCanIncidents();
      setIncidents(res.incidents);
    } catch {
      // ignore initial load hiccup
    }
  }, []);

  useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);

  const v2x = useMemo(
    () =>
      simulateV2xScenario({
        egoSpeedKmh,
        congestionDensity: congestion,
        weatherDegradation: weatherDeg,
        phaseSec: tick * 2,
      }),
    [egoSpeedKmh, congestion, weatherDeg, tick]
  );

  const canResult = useMemo(
    () => generateAndAnalyzeSyntheticCan(canScenarioId, tick),
    [canScenarioId, tick]
  );

  const handleSaveIncident = async () => {
    setSavingIncident(true);
    setIncidentError(null);
    try {
      const scenarioMeta = CAN_ATTACK_SCENARIOS[canScenarioId];
      const alertsSummary =
        canResult.alerts.length > 0
          ? canResult.alerts.map((a) => `${a.arbId}: ${a.ruleName}`).join(' | ')
          : 'Baseline clean bus verification snapshot';
      const res = await platformApi.createCanIncident({
        scenarioId: canScenarioId,
        attackLabel: scenarioMeta.label,
        threatScore: canResult.threatScore,
        status: canResult.status,
        busLoadPct: canResult.busLoadPct,
        flaggedFrameCount: canResult.flaggedFrameCount,
        alertsSummary,
      });
      setIncidents((prev) => [res.incident, ...prev]);
      if (res.recordToken) {
        setIncidentTokens((prev) => ({ ...prev, [res.incident.id]: res.recordToken! }));
      }
    } catch (err) {
      setIncidentError(err instanceof Error ? err.message : 'Unable to save incident report.');
    } finally {
      setSavingIncident(false);
    }
  };

  const [incidentTokens, setIncidentTokens] = useState<Record<string, string>>({});

  const handleDeleteIncident = async (id: string) => {
    try {
      await platformApi.deleteCanIncident(id, incidentTokens[id]);
      setIncidents((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      setIncidentError(err instanceof Error ? err.message : 'Unable to delete incident.');
    }
  };

  const handleExportCanReport = () => {
    const payload = {
      platform: 'Tesla360 Vehicle Cybersecurity Centre (Synthetic Lab)',
      exportedAt: new Date().toISOString(),
      disclaimer: canResult.disclaimer,
      analysis: canResult,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tesla360-synthetic-can-ids-${canScenarioId}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start" data-testid="v2x-security-panel">
      {/* LEFT: V2X Communication Simulator (V2V / V2I / V2P / V2N) */}
      <section className="xl:col-span-6 bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-cyan-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-white">V2X Communication Simulator</h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Simulated C-V2X PC5 & 5G NR message exchange across V2V, V2I, V2P, and V2N channels.
            </p>
          </div>
          <div className="text-right font-mono tabular-nums text-xs">
            <div className="text-emerald-400 font-semibold">PDR {v2x.packetDeliveryRatioPct}%</div>
            <div className="text-slate-400">Avg {v2x.avgLatencyMs} ms</div>
          </div>
        </div>

        {/* V2X Channel Condition Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-[#0B0F18] border border-[#1E293B] rounded-lg p-3 text-xs">
          <label className="space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">Ego Speed</span>
              <span className="font-mono text-white">{egoSpeedKmh} km/h</span>
            </div>
            <input
              type="range"
              min={20}
              max={110}
              step={2}
              value={egoSpeedKmh}
              onChange={(e) => setEgoSpeedKmh(Number(e.target.value))}
              className="w-full accent-[#38BDF8]"
            />
          </label>
          <label className="space-y-1">
            <span className="text-slate-400 block">RF Congestion</span>
            <select
              value={congestion}
              onChange={(e) => setCongestion(e.target.value as 'low' | 'medium' | 'high')}
              className="w-full bg-[#101520] border border-[#263248] rounded px-2 py-1 text-xs text-white"
            >
              <option value="low">Low Density</option>
              <option value="medium">Urban Medium</option>
              <option value="high">Heavy RF Jam</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-slate-400 block">Weather Attenuation</span>
            <select
              value={weatherDeg}
              onChange={(e) => setWeatherDeg(e.target.value as 'clear' | 'monsoon')}
              className="w-full bg-[#101520] border border-[#263248] rounded px-2 py-1 text-xs text-white"
            >
              <option value="clear">Clear Line-of-Sight</option>
              <option value="monsoon">Heavy Monsoon Fade</option>
            </select>
          </label>
        </div>

        {/* 4 V2X Channel Cards */}
        <div className="space-y-2.5">
          {v2x.packets.map((pkt) => (
            <div
              key={pkt.id}
              className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                pkt.severity === 'critical'
                  ? 'bg-rose-950/25 border-rose-500/45'
                  : pkt.severity === 'caution'
                  ? 'bg-amber-950/20 border-amber-500/35'
                  : 'bg-[#0B0F18] border-[#1E293B]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-cyan-300">{pkt.channel}</span>
                  <span className="font-semibold text-white">{pkt.messageType}</span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  {pkt.distanceMeters}m · {pkt.latencyMs}ms · {pkt.signalStrengthDbm} dBm
                </span>
              </div>
              <div className="text-[11px] text-slate-400">{pkt.sender}</div>
              <div className="text-slate-200">{pkt.payloadSummary}</div>
              <div className="text-[11px] text-emerald-300 font-medium">
                Advisory: {pkt.recommendedAction}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* RIGHT: Synthetic CAN Bus Cybersecurity Centre */}
      <section
        className="xl:col-span-6 bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-4"
        data-testid="can-cybersecurity-section"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {canResult.threatScore >= 80 ? (
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              )}
              <h2 className="text-sm font-semibold text-white truncate">
                Vehicle Cybersecurity Monitor (Synthetic CAN)
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Rule & inter-arrival-time IDS inspecting synthetic CAN frames — zero connection to real vehicle hardware.
            </p>
          </div>
          <div className="text-right font-mono tabular-nums shrink-0 whitespace-nowrap">
            <div
              className={`text-xs sm:text-sm font-bold ${
                canResult.threatScore >= 80
                  ? 'text-rose-400'
                  : canResult.threatScore >= 40
                  ? 'text-amber-300'
                  : 'text-emerald-400'
              }`}
              data-testid="can-status-label"
            >
              {canResult.status} ({canResult.threatScore}/100)
            </div>
            <div className="text-[11px] text-slate-400">
              Bus Load {canResult.busLoadPct}% · {canResult.flaggedFrameCount} anomalous
            </div>
          </div>
        </div>

        {/* Attack Injection Scenario Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {Object.values(CAN_ATTACK_SCENARIOS).map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => setCanScenarioId(sc.id)}
              aria-pressed={canScenarioId === sc.id}
              data-testid={`can-scenario-${sc.id}`}
              className={`text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                canScenarioId === sc.id
                  ? sc.id === 'normal_traffic'
                    ? 'bg-emerald-950/40 border-emerald-500/60 text-white'
                    : 'bg-rose-950/45 border-rose-500/60 text-white'
                  : 'bg-[#0B0F18] border-[#1E293B] text-slate-300 hover:border-[#334155]'
              }`}
            >
              <div className="font-medium">{sc.label}</div>
              <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">{sc.description}</div>
            </button>
          ))}
        </div>

        {/* Active IDS Security Alerts */}
        {canResult.alerts.length > 0 ? (
          <div className="space-y-2">
            {canResult.alerts.map((al) => (
              <div
                key={al.id}
                className="p-3 rounded-lg bg-rose-950/35 border border-rose-500/50 text-xs space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-rose-200">{al.ruleName}</span>
                  <span className="font-mono text-rose-300">{al.arbId}</span>
                </div>
                <div className="text-slate-300">{al.detail}</div>
                <div className="text-[11px] text-amber-200">Mitigation: {al.mitigation}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-2.5 rounded-lg bg-emerald-950/25 border border-emerald-500/30 text-xs text-emerald-200">
            All periodic synthetic CAN IDs (0x118, 0x257, 0x129, 0x214, 0x352) within expected timing and plausibility bounds.
          </div>
        )}

        {/* Synthetic CAN Frame Hex Monitor */}
        <div className="bg-[#080B12] border border-[#1E293B] rounded-lg overflow-hidden">
          <div className="px-3 py-1.5 bg-[#0F1522] border-b border-[#1E293B] flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>SYNTHETIC CAN BUS STREAM (LATEST FRAMES)</span>
            <span>ID · Δt · DATA HEX</span>
          </div>
          <div className="max-h-[168px] overflow-y-auto divide-y divide-[#141B29] font-mono tabular-nums text-[11px]">
            {canResult.frames.slice(-8).map((fr) => (
              <div
                key={fr.seq}
                className={`px-3 py-1.5 flex items-center justify-between gap-2 ${
                  fr.injectedAnomaly ? 'bg-rose-950/45 text-rose-200' : 'text-slate-300'
                }`}
              >
                <span className="font-semibold w-12 shrink-0">{fr.arbId}</span>
                <span className="text-slate-400 w-10 shrink-0">{fr.intervalMs}ms</span>
                <span className="truncate flex-1">{fr.dataHex}</span>
                <span className="text-[10px] text-slate-400 hidden sm:inline truncate max-w-[140px]">
                  {fr.ecuSource}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Save / Export Incident Report Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handleSaveIncident()}
            disabled={savingIncident}
            data-testid="can-save-incident-btn"
            className="px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white rounded-lg cursor-pointer"
          >
            {savingIncident ? 'Logging...' : 'Log Security Incident to SQLite'}
          </button>
          <button
            type="button"
            onClick={handleExportCanReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B374E] text-slate-200 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export JSON Forensic Log</span>
          </button>
        </div>
        {incidentError && <div className="text-xs text-rose-400">{incidentError}</div>}

        {/* Persisted Incident History */}
        {incidents.length > 0 && (
          <div className="pt-2 border-t border-[#1E293B] space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">
              Logged Synthetic Security Incidents ({incidents.length})
            </div>
            <div className="space-y-1.5 max-h-[120px] overflow-y-auto">
              {incidents.slice(0, 5).map((inc) => (
                <div
                  key={inc.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#0B0F18] border border-[#1E293B] text-[11px]"
                >
                  <div className="min-w-0">
                    <div className="text-white font-medium truncate">
                      {inc.attackLabel}{' '}
                      <span className="font-mono text-rose-300">({inc.threatScore}/100)</span>
                    </div>
                    <div className="text-slate-400 truncate">{inc.alertsSummary}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteIncident(inc.id)}
                    aria-label={`Delete incident ${inc.attackLabel}`}
                    className="p-1 text-slate-400 hover:text-rose-400 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
