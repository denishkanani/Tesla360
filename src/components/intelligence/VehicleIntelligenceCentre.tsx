import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Cpu,
  FileText,
  Info,
  Pause,
  Play,
  RotateCcw,
  Route,
  Stethoscope,
  Terminal,
} from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import type { VehicleHealthReport, VehicleSpec } from '../../types/platform';
import type { TripComputerMetrics, WeatherCondition } from '../../types/trip';
import {
  analyzeDrivingBehaviour,
  createInitialDigitalTwinTelemetry,
  DIGITAL_TWIN_SCENARIOS,
  evaluateBatteryHealthIntelligence,
  evaluatePredictiveComponentFailures,
  lookupDtcFault,
  stepDigitalTwinTelemetry,
  type BatteryHealthInput,
  type DigitalTwinScenarioId,
  type DigitalTwinTelemetry,
  type DrivingBehaviourInput,
  type TwinSubsystemId,
} from '../../utils/vehicleIntelligenceEngine';
import { BatteryHealthPanel } from './BatteryHealthPanel';
import { BehaviourAndReportsPanel } from './BehaviourAndReportsPanel';
import { DiagnosticsFaultsPanel } from './DiagnosticsFaultsPanel';
import { DigitalTwinViewer3D } from './DigitalTwinViewer3D';
import { SmartJourneyPlannerPanel } from './SmartJourneyPlannerPanel';

type IntelligenceTab = 'twin' | 'battery' | 'diagnostics' | 'journey' | 'reports';

interface VehicleIntelligenceCentreProps {
  vehicles: VehicleSpec[];
  selectedVehicle: VehicleSpec | null;
  onSelectVehicle: (vehicle: VehicleSpec) => void;
  batteryPct: number;
  onChangeBatteryPct: (pct: number) => void;
  tripComputer: TripComputerMetrics;
  weather: WeatherCondition;
}

const SUBSYSTEM_META: Record<TwinSubsystemId, { label: string; short: string }> = {
  battery_pack: { label: 'HV Traction Battery Pack', short: 'Battery Pack' },
  front_motor: { label: 'Front Drive Unit', short: 'Front Motor' },
  rear_motor: { label: 'Rear Traction Motor & Inverter', short: 'Rear Motor' },
  tyres_tpms: { label: '4-Wheel TPMS & Tyres', short: 'Tyres & TPMS' },
  brakes_regen: { label: 'Brakes & Regenerative Blending', short: 'Brakes & Regen' },
  thermal_hvac: { label: 'Thermal Glycol & Cabin HVAC', short: 'Thermal Loop' },
};

export const VehicleIntelligenceCentre: React.FC<VehicleIntelligenceCentreProps> = ({
  vehicles,
  selectedVehicle,
  onSelectVehicle,
  batteryPct,
  onChangeBatteryPct,
  tripComputer,
  weather,
}) => {
  const [activeTab, setActiveTab] = useState<IntelligenceTab>('twin');
  const [selectedSubsystem, setSelectedSubsystem] = useState<TwinSubsystemId>('battery_pack');
  const [simPlaying, setSimPlaying] = useState<boolean>(true);
  const [acLoadOn, setAcLoadOn] = useState<boolean>(true);
  const [ambientOverrideC, setAmbientOverrideC] = useState<number | null>(null);

  const [batteryInput, setBatteryInput] = useState<BatteryHealthInput>(() => ({
    chemistry: 'NMC',
    ratedCapacityKwh: selectedVehicle?.batteryKwh ?? 78.1,
    odometerKm: 24500,
    vehicleAgeMonths: 18,
    dcFastChargePct: 24,
    chargeLimitPct: 80,
    avgAmbientTempC: 30,
    efficiencyWhPerKm: selectedVehicle?.efficiencyWhPerKm ?? 148,
  }));

  // Sync rated capacity and efficiency when user switches vehicle
  useEffect(() => {
    if (!selectedVehicle) return;
    setBatteryInput((prev) => ({
      ...prev,
      ratedCapacityKwh: selectedVehicle.batteryKwh,
      efficiencyWhPerKm: selectedVehicle.efficiencyWhPerKm,
    }));
  }, [selectedVehicle]);

  const batteryHealth = useMemo(
    () => evaluateBatteryHealthIntelligence(batteryInput),
    [batteryInput]
  );

  const [telemetry, setTelemetry] = useState<DigitalTwinTelemetry>(() =>
    createInitialDigitalTwinTelemetry({
      vehicle: selectedVehicle,
      scenarioId: 'city_cruise',
      batteryPct,
      batterySohPct: batteryHealth.estimatedSohPct,
    })
  );

  // Sync SOH changes into telemetry
  useEffect(() => {
    setTelemetry((prev) => {
      if (Math.abs(prev.batterySohPct - batteryHealth.estimatedSohPct) < 0.05) return prev;
      const packKwh = selectedVehicle?.batteryKwh ?? 78.1;
      const eff = Math.max(100, prev.efficiencyWhPerKm || 148);
      const estRange = Math.round(
        (packKwh * (batteryHealth.estimatedSohPct / 100) * (prev.batteryPct / 100) * 1000) / eff
      );
      return {
        ...prev,
        batterySohPct: batteryHealth.estimatedSohPct,
        estimatedRangeKm: estRange,
      };
    });
  }, [batteryHealth.estimatedSohPct, selectedVehicle]);

  // Live deterministic simulation heartbeat
  const phaseRef = useRef<number>(0);
  useEffect(() => {
    if (!simPlaying || telemetry.sourceMode === 'live_bridge') return;
    const interval = window.setInterval(() => {
      phaseRef.current += 1.5;
      setTelemetry((prev) =>
        stepDigitalTwinTelemetry(prev, {
          dtSec: 1.5,
          phaseSec: phaseRef.current,
          vehicle: selectedVehicle,
          ambientTempOverrideC: ambientOverrideC ?? undefined,
          acLoadOn,
        })
      );
    }, 1500);
    return () => window.clearInterval(interval);
  }, [simPlaying, telemetry.sourceMode, selectedVehicle, ambientOverrideC, acLoadOn]);

  // JSON Telemetry Bridge state
  const [bridgeOpen, setBridgeOpen] = useState<boolean>(false);
  const [bridgeJson, setBridgeJson] = useState<string>(
    JSON.stringify(
      {
        speedKmh: 72,
        batteryPct: 76,
        batteryTempC: 33.4,
        motorRearTempC: 61,
        tyrePsi: [37.5, 37.8, 37.2, 37.6],
      },
      null,
      2
    )
  );
  const [bridgeError, setBridgeError] = useState<string | null>(null);

  const handleSelectScenario = (scenarioId: DigitalTwinScenarioId) => {
    setAmbientOverrideC(null);
    const next = createInitialDigitalTwinTelemetry({
      vehicle: selectedVehicle,
      scenarioId,
      batteryPct: Math.round(telemetry.batteryPct),
      batterySohPct: batteryHealth.estimatedSohPct,
    });
    setTelemetry(next);
    if (scenarioId === 'low_tire_fault') {
      setSelectedSubsystem('tyres_tpms');
    } else if (scenarioId === 'ghat_climb') {
      setSelectedSubsystem('rear_motor');
    } else if (scenarioId === 'dc_fast_charge') {
      setSelectedSubsystem('battery_pack');
    }
  };

  const handleManualBatteryChange = (pct: number) => {
    const clamped = Math.max(5, Math.min(100, pct));
    onChangeBatteryPct(clamped);
    setTelemetry((prev) => {
      const packKwh = selectedVehicle?.batteryKwh ?? 78.1;
      const eff = Math.max(100, prev.efficiencyWhPerKm || 148);
      return {
        ...prev,
        sourceMode: prev.sourceMode === 'live_bridge' ? 'live_bridge' : 'manual_override',
        batteryPct: clamped,
        estimatedRangeKm: Math.round(
          (packKwh * (prev.batterySohPct / 100) * (clamped / 100) * 1000) / eff
        ),
      };
    });
  };

  const handleApplyBridgePayload = () => {
    setBridgeError(null);
    try {
      const parsed = JSON.parse(bridgeJson) as Record<string, unknown>;
      const num = (k: string, min: number, max: number, fallback: number): number => {
        const v = parsed[k];
        if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
        return Math.max(min, Math.min(max, v));
      };
      const nextBatteryPct = num('batteryPct', 4, 100, telemetry.batteryPct);
      const nextSpeed = num('speedKmh', 0, 240, telemetry.speedKmh);
      const nextBattTemp = num('batteryTempC', -10, 75, telemetry.batteryTempC);
      const nextMotorTemp = num('motorRearTempC', 10, 140, telemetry.motorRearTempC);
      const rawTyres = Array.isArray(parsed.tyrePsi) ? parsed.tyrePsi : null;

      setTelemetry((prev) => {
        const wheels = prev.wheels.map((w, idx) => {
          const val = rawTyres && typeof rawTyres[idx] === 'number' ? rawTyres[idx] : w.pressurePsi;
          const psi = Number(Math.max(15, Math.min(55, val)).toFixed(1));
          const ratio = psi / w.targetPsi;
          return {
            ...w,
            pressurePsi: psi,
            status: ratio < 0.78 ? 'critical' : ratio < 0.89 ? 'low_pressure' : 'nominal',
          };
        }) as DigitalTwinTelemetry['wheels'];

        const packKwh = selectedVehicle?.batteryKwh ?? 78.1;
        const estRange = Math.round(
          (packKwh * (prev.batterySohPct / 100) * (nextBatteryPct / 100) * 1000) /
            Math.max(100, prev.efficiencyWhPerKm)
        );
        return {
          ...prev,
          timestampIso: new Date().toISOString(),
          sourceMode: 'live_bridge',
          speedKmh: nextSpeed,
          batteryPct: nextBatteryPct,
          batteryTempC: nextBattTemp,
          motorRearTempC: nextMotorTemp,
          motorFrontTempC: Math.round(nextMotorTemp * 0.88),
          estimatedRangeKm: estRange,
          wheels,
        };
      });
      onChangeBatteryPct(Math.round(nextBatteryPct));
      setSimPlaying(false);
    } catch {
      setBridgeError('Invalid JSON payload. Provide valid numeric telemetry fields.');
    }
  };

  const handleToggleFaultCode = (code: string) => {
    setTelemetry((prev) => {
      const exists = prev.activeFaultCodes.includes(code);
      const activeFaultCodes = exists
        ? prev.activeFaultCodes.filter((c) => c !== code)
        : [...prev.activeFaultCodes, code];
      return { ...prev, activeFaultCodes };
    });
  };

  // Driving Behaviour state (bootstrapped from live trip computer when available)
  const [behaviourInput, setBehaviourInput] = useState<DrivingBehaviourInput>(() => ({
    avgSpeedKmh: tripComputer.avgSpeedKmh > 12 ? Math.round(tripComputer.avgSpeedKmh) : 64,
    maxSpeedKmh: tripComputer.maxSpeedKmh > 20 ? Math.round(tripComputer.maxSpeedKmh) : 98,
    harshAccelEventsPer100Km: 3,
    harshBrakeEventsPer100Km: 2,
    regenSharePct: 76,
    corneringPeakG: 0.34,
    actualWhPerKm: tripComputer.estimatedWhPerKm || 152,
    ratedWhPerKm: selectedVehicle?.efficiencyWhPerKm ?? 148,
  }));

  const behaviourAnalysis = useMemo(
    () => analyzeDrivingBehaviour(behaviourInput),
    [behaviourInput]
  );

  const predictiveFailures = useMemo(
    () =>
      evaluatePredictiveComponentFailures({
        sohPct: batteryHealth.estimatedSohPct,
        telemetry,
        odometerKm: batteryInput.odometerKm,
        regenSharePct: behaviourInput.regenSharePct,
      }),
    [batteryHealth.estimatedSohPct, telemetry, batteryInput.odometerKm, behaviourInput.regenSharePct]
  );

  // Persisted Vehicle Health Reports (SQLite)
  const [reports, setReports] = useState<VehicleHealthReport[]>([]);
  const [reportTokens, setReportTokens] = useState<Record<string, string>>({});
  const [reportsLoading, setReportsLoading] = useState<boolean>(false);
  const [savingReport, setSavingReport] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    setReportError(null);
    try {
      const res = await platformApi.getHealthReports();
      setReports(res.reports);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Unable to load saved health reports.');
    } finally {
      setReportsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleSaveReport = async (notes: string) => {
    setSavingReport(true);
    setReportError(null);
    try {
      const avgPsi = Number(
        (
          telemetry.wheels.reduce((sum, w) => sum + w.pressurePsi, 0) /
          telemetry.wheels.length
        ).toFixed(1)
      );
      const res = await platformApi.createHealthReport({
        vehicleId: selectedVehicle?.id ?? 'generic-ev',
        vehicleName: selectedVehicle
          ? `${selectedVehicle.make} ${selectedVehicle.model}`
          : 'Tesla360 Reference EV',
        telemetrySource: telemetry.sourceMode,
        sohPct: batteryHealth.estimatedSohPct,
        batteryPct: Math.round(telemetry.batteryPct),
        batteryTempC: telemetry.batteryTempC,
        motorTempC: telemetry.motorRearTempC,
        avgTirePsi: avgPsi,
        estimatedRangeKm: telemetry.estimatedRangeKm,
        drivingEfficiencyIndex: behaviourAnalysis.overallEfficiencyIndex,
        activeFaultCodes: telemetry.activeFaultCodes,
        summary:
          notes ||
          `${DIGITAL_TWIN_SCENARIOS[telemetry.scenarioId].label} snapshot (${weather} weather).`,
      });
      setReports((prev) => [res.report, ...prev]);
      if (res.recordToken) {
        setReportTokens((prev) => ({ ...prev, [res.report.id]: res.recordToken! }));
      }
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Failed to save vehicle health report.');
    } finally {
      setSavingReport(false);
    }
  };

  const handleDeleteReport = async (id: string) => {
    setReportError(null);
    try {
      await platformApi.deleteHealthReport(id, reportTokens[id]);
      setReports((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Failed to delete report.');
    }
  };

  const handleDownloadReport = (report: VehicleHealthReport) => {
    const payload = {
      platform: 'Tesla360 Vehicle Intelligence Centre',
      exportedAt: new Date().toISOString(),
      disclaimer:
        'Telemetry and predictive estimates are illustrative unless sourced from calibrated OEM/OBD-II hardware.',
      report,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tesla360-health-report-${report.id.slice(0, 8)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const minWheelPsi = Math.min(...telemetry.wheels.map((w) => w.pressurePsi));
  const avgWheelPsi =
    telemetry.wheels.reduce((s, w) => s + w.pressurePsi, 0) / telemetry.wheels.length;
  const hasTireAlert = telemetry.wheels.some((w) => w.status !== 'nominal');

  const TABS: Array<{ id: IntelligenceTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'twin', label: '3D Digital Twin', icon: <Cpu className="w-3.5 h-3.5" aria-hidden="true" /> },
    {
      id: 'battery',
      label: 'Battery Health',
      icon: <BatteryCharging className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'diagnostics',
      label: 'Diagnostics & DTC',
      icon: <Stethoscope className="w-3.5 h-3.5" aria-hidden="true" />,
      badge: telemetry.activeFaultCodes.length || undefined,
    },
    {
      id: 'journey',
      label: 'Smart EV Journey',
      icon: <Route className="w-3.5 h-3.5" aria-hidden="true" />,
    },
    {
      id: 'reports',
      label: 'Behaviour & Reports',
      icon: <FileText className="w-3.5 h-3.5" aria-hidden="true" />,
      badge: reports.length || undefined,
    },
  ];

  return (
    <main
      className="flex-1 min-h-0 overflow-y-auto bg-[#090C12] text-slate-100"
      data-testid="vehicle-intelligence-centre"
    >
      <div className="max-w-[1440px] mx-auto px-4 md:px-6 py-4 space-y-4">
        {/* Top Engineering Header + Vehicle Switcher */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-[#1E293B] pb-3.5">
          <div>
            <h1 className="font-display text-lg md:text-xl font-semibold tracking-tight text-white">
              Vehicle Intelligence Centre
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              3D Digital Twin telemetry, battery SOH analytics, OBD-II diagnostics, and elevation-aware EV journey planning.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {vehicles.length > 0 && (
              <div className="flex items-center gap-2">
                <label htmlFor="intel-vehicle-select" className="text-xs text-slate-400 shrink-0">
                  Vehicle
                </label>
                <select
                  id="intel-vehicle-select"
                  value={selectedVehicle?.id ?? ''}
                  onChange={(e) => {
                    const found = vehicles.find((v) => v.id === e.target.value);
                    if (found) onSelectVehicle(found);
                  }}
                  className="bg-[#101520] border border-[#263248] text-xs text-slate-100 rounded-lg px-2.5 py-1.5"
                >
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.make} {v.model} ({v.batteryKwh} kWh)
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Sub-Navigation Bar */}
        <nav
          aria-label="Vehicle Intelligence Sections"
          className="flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-pressed={active}
                data-testid={`intel-tab-${tab.id}`}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#101520] border-[#1E293B] text-slate-300 hover:text-white hover:border-[#334155]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`ml-1 px-1.5 py-0.2 rounded text-[10px] font-mono tabular-nums ${
                      tab.id === 'diagnostics'
                        ? 'bg-rose-500/25 text-rose-200'
                        : 'bg-[#1E293B] text-slate-300'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Honest Telemetry Provenance Disclosure */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#101520] border border-[#1E293B] text-xs text-slate-300"
          data-testid="telemetry-provenance-banner"
        >
          <div className="flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
            <span>
              <strong className="text-white font-medium">
                {telemetry.sourceMode === 'live_bridge'
                  ? 'JSON Telemetry Bridge Active'
                  : telemetry.sourceMode === 'manual_override'
                  ? 'Simulated Telemetry (Manual Override)'
                  : 'Simulated Telemetry (Illustrative)'}
              </strong>{' '}
              — Live physical EV telemetry requires supported OBD-II / CAN hardware or an OEM vehicle-data API.
            </span>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            Pack {telemetry.packVoltageV}V · 12V Aux {telemetry.auxiliary12vVolts.toFixed(1)}V ·{' '}
            {telemetry.activeFaultCodes.length} DTC
          </span>
        </div>

        {/* TAB 1: 3D DIGITAL TWIN */}
        {activeTab === 'twin' && (
          <div className="space-y-4" data-testid="digital-twin-tab">
            {/* 6-Parameter Live Telemetry Strip */}
            <div
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5"
              data-testid="twin-kpi-strip"
            >
              <button
                type="button"
                onClick={() => setSelectedSubsystem('battery_pack')}
                className="text-left bg-[#101520] hover:bg-[#141B29] border border-[#1E293B] rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">Battery State of Health</div>
                <div
                  className="mt-1 text-xl font-mono tabular-nums font-semibold text-emerald-400"
                  data-testid="kpi-soh"
                >
                  {telemetry.batterySohPct}%
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {batteryHealth.remainingCapacityKwh} kWh usable
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedSubsystem('thermal_hvac')}
                className="text-left bg-[#101520] hover:bg-[#141B29] border border-[#1E293B] rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">Battery Temperature</div>
                <div
                  className={`mt-1 text-xl font-mono tabular-nums font-semibold ${
                    telemetry.batteryTempC >= 42
                      ? 'text-rose-400'
                      : telemetry.batteryTempC >= 37
                      ? 'text-amber-400'
                      : 'text-cyan-400'
                  }`}
                  data-testid="kpi-batt-temp"
                >
                  {telemetry.batteryTempC.toFixed(1)}°C
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  Coolant {telemetry.coolantFlowLpm} L/min
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedSubsystem('battery_pack')}
                className="text-left bg-[#101520] hover:bg-[#141B29] border border-[#1E293B] rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">Battery Charge</div>
                <div
                  className="mt-1 text-xl font-mono tabular-nums font-semibold text-white"
                  data-testid="kpi-soc"
                >
                  {Math.round(telemetry.batteryPct)}%
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {telemetry.powerKw < 0
                    ? `Charging ${Math.abs(telemetry.powerKw).toFixed(0)} kW`
                    : `Draw ${telemetry.powerKw.toFixed(1)} kW`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedSubsystem('rear_motor')}
                className="text-left bg-[#101520] hover:bg-[#141B29] border border-[#1E293B] rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">Motor Temperature</div>
                <div
                  className={`mt-1 text-xl font-mono tabular-nums font-semibold ${
                    telemetry.motorRearTempC >= 88
                      ? 'text-rose-400'
                      : telemetry.motorRearTempC >= 68
                      ? 'text-amber-400'
                      : 'text-cyan-400'
                  }`}
                  data-testid="kpi-motor-temp"
                >
                  {Math.round(telemetry.motorRearTempC)}°C
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  Inverter {Math.round(telemetry.inverterTempC)}°C
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedSubsystem('tyres_tpms')}
                className="text-left bg-[#101520] hover:bg-[#141B29] border border-[#1E293B] rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">Tyre Pressure</div>
                <div
                  className={`mt-1 text-xl font-mono tabular-nums font-semibold ${
                    hasTireAlert ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                  data-testid="kpi-tpms"
                >
                  {hasTireAlert ? minWheelPsi.toFixed(1) : avgWheelPsi.toFixed(1)} PSI
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {hasTireAlert ? 'Low pressure alert' : 'All 4 wheels nominal'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('journey')}
                className="text-left bg-[#101520] hover:bg-[#141B29] border border-[#1E293B] rounded-xl p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] text-slate-400">Estimated Range</div>
                <div
                  className="mt-1 text-xl font-mono tabular-nums font-semibold text-white"
                  data-testid="kpi-range"
                >
                  {telemetry.estimatedRangeKm} km
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                  {telemetry.efficiencyWhPerKm} Wh/km · {Math.round(telemetry.speedKmh)} km/h
                </div>
              </button>
            </div>

            {/* 3D Digital Twin Stage + Right Engineering Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8">
                <DigitalTwinViewer3D
                  vehicle={selectedVehicle}
                  telemetry={telemetry}
                  selectedSubsystem={selectedSubsystem}
                  onSelectSubsystem={setSelectedSubsystem}
                  heightClass="h-[430px] lg:h-[540px]"
                />
              </div>

              <aside className="lg:col-span-4 space-y-4">
                {/* Scenario & Simulation Controls */}
                <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Telemetry Scenario
                    </h2>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSimPlaying((p) => !p)}
                        data-testid="twin-sim-toggle"
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                          simPlaying
                            ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                            : 'bg-[#161E2E] border-[#2B374E] text-slate-300'
                        }`}
                      >
                        {simPlaying ? (
                          <>
                            <Pause className="w-3 h-3" aria-hidden="true" />
                            <span>Live Sim</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" aria-hidden="true" />
                            <span>Paused</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectScenario('city_cruise')}
                        title="Reset Digital Twin telemetry"
                        className="p-1.5 bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B374E] text-slate-300 rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-1.5">
                    {Object.values(DIGITAL_TWIN_SCENARIOS).map((preset) => {
                      const active = telemetry.scenarioId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectScenario(preset.id)}
                          aria-pressed={active}
                          data-testid={`twin-scenario-${preset.id}`}
                          className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#162238] border-[#3B82F6] text-white'
                              : 'bg-[#0C1019] border-[#1E293B] text-slate-300 hover:border-[#334155]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs font-medium">
                            <span>{preset.label}</span>
                            <span className="font-mono tabular-nums text-[11px] text-slate-400">
                              {preset.targetSpeedKmh} km/h
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                            {preset.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Manual Telemetry Overrides */}
                  <div className="pt-2 border-t border-[#1E293B] space-y-2.5">
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Battery Charge Override</span>
                        <span className="font-mono tabular-nums text-white">
                          {Math.round(telemetry.batteryPct)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        step={1}
                        value={Math.round(telemetry.batteryPct)}
                        onChange={(e) => handleManualBatteryChange(Number(e.target.value))}
                        className="w-full accent-[#3B82F6]"
                      />
                    </label>

                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">Ambient Temperature</span>
                        <span className="font-mono tabular-nums text-white">
                          {ambientOverrideC ?? telemetry.ambientTempC}°C
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={48}
                        step={1}
                        value={ambientOverrideC ?? telemetry.ambientTempC}
                        onChange={(e) => setAmbientOverrideC(Number(e.target.value))}
                        className="w-full accent-[#3B82F6]"
                      />
                    </label>

                    <div className="flex items-center justify-between pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acLoadOn}
                          onChange={(e) => setAcLoadOn(e.target.checked)}
                          className="accent-[#3B82F6]"
                        />
                        <span>Cabin Climate HVAC Load</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => setBridgeOpen((o) => !o)}
                        className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                      >
                        <Terminal className="w-3 h-3" aria-hidden="true" />
                        <span>{bridgeOpen ? 'Hide JSON Bridge' : 'JSON Telemetry Bridge'}</span>
                      </button>
                    </div>

                    {bridgeOpen && (
                      <div className="space-y-2 pt-1">
                        <textarea
                          value={bridgeJson}
                          onChange={(e) => setBridgeJson(e.target.value)}
                          rows={5}
                          aria-label="JSON telemetry bridge payload"
                          className="w-full bg-[#090C12] border border-[#263248] rounded-lg p-2 text-[11px] font-mono text-slate-200"
                        />
                        {bridgeError && <div className="text-[11px] text-rose-400">{bridgeError}</div>}
                        <button
                          type="button"
                          onClick={handleApplyBridgePayload}
                          className="w-full py-1.5 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg cursor-pointer"
                        >
                          Apply Telemetry Snapshot
                        </button>
                      </div>
                    )}
                  </div>
                </section>

                {/* Subsystem Inspector */}
                <section
                  className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3"
                  data-testid="twin-subsystem-inspector"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {SUBSYSTEM_META[selectedSubsystem].label}
                    </h2>
                    <Activity className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                  </div>

                  {/* Quick Subsystem Selector */}
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(SUBSYSTEM_META) as TwinSubsystemId[]).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setSelectedSubsystem(sub)}
                        className={`px-2 py-1 text-[11px] rounded border cursor-pointer ${
                          selectedSubsystem === sub
                            ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                            : 'bg-[#0C1019] border-[#1E293B] text-slate-400 hover:text-white'
                        }`}
                      >
                        {SUBSYSTEM_META[sub].short}
                      </button>
                    ))}
                  </div>

                  {/* 4-Wheel TPMS Grid when tyres/brakes focused, or pack/motor metrics */}
                  {selectedSubsystem === 'tyres_tpms' || selectedSubsystem === 'brakes_regen' ? (
                    <div className="grid grid-cols-2 gap-2">
                      {telemetry.wheels.map((w) => (
                        <div
                          key={w.id}
                          className={`p-2.5 rounded-lg border ${
                            w.status === 'critical'
                              ? 'bg-rose-950/35 border-rose-500/50'
                              : w.status === 'low_pressure'
                              ? 'bg-amber-950/30 border-amber-500/40'
                              : 'bg-[#0C1019] border-[#1E293B]'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-slate-300 font-medium">{w.label}</span>
                            <span className="font-mono tabular-nums text-slate-500">{w.id}</span>
                          </div>
                          <div className="mt-1 text-sm font-mono tabular-nums font-semibold text-white">
                            {w.pressurePsi.toFixed(1)} PSI
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                            Rotor {Math.round(w.brakeTempC)}°C · Tread {w.treadRemainingPct}%
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-[#0C1019] border border-[#1E293B]">
                        <div className="text-[11px] text-slate-400">Pack Voltage</div>
                        <div className="mt-0.5 font-mono tabular-nums font-semibold text-white">
                          {telemetry.packVoltageV} V
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#0C1019] border border-[#1E293B]">
                        <div className="text-[11px] text-slate-400">Regen Capture</div>
                        <div className="mt-0.5 font-mono tabular-nums font-semibold text-emerald-400">
                          {telemetry.regenKw.toFixed(1)} kW
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#0C1019] border border-[#1E293B]">
                        <div className="text-[11px] text-slate-400">Front / Rear Motor</div>
                        <div className="mt-0.5 font-mono tabular-nums font-semibold text-white">
                          {Math.round(telemetry.motorFrontTempC)}° / {Math.round(telemetry.motorRearTempC)}°C
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#0C1019] border border-[#1E293B]">
                        <div className="text-[11px] text-slate-400">Cabin / Ambient</div>
                        <div className="mt-0.5 font-mono tabular-nums font-semibold text-white">
                          {telemetry.cabinTempC.toFixed(0)}° / {telemetry.ambientTempC.toFixed(0)}°C
                        </div>
                      </div>
                    </div>
                  )}

                  {telemetry.activeFaultCodes.length > 0 && (
                    <div className="pt-2 border-t border-[#1E293B] space-y-1.5">
                      <div className="text-[11px] font-medium text-rose-300">Active Fault Codes</div>
                      {telemetry.activeFaultCodes.map((code) => {
                        const def = lookupDtcFault(code);
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => setActiveTab('diagnostics')}
                            className="w-full text-left px-2.5 py-1.5 rounded-md bg-rose-950/35 border border-rose-500/40 text-xs text-rose-200 hover:bg-rose-950/55 cursor-pointer"
                          >
                            <span className="font-mono font-semibold">{code}</span>{' '}
                            <span className="text-slate-300">{def?.title ?? 'Diagnostic Alert'}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              </aside>
            </div>
          </div>
        )}

        {/* TAB 2: BATTERY HEALTH INTELLIGENCE */}
        {activeTab === 'battery' && (
          <BatteryHealthPanel
            vehicle={selectedVehicle}
            input={batteryInput}
            result={batteryHealth}
            onChangeInput={(patch) => setBatteryInput((prev) => ({ ...prev, ...patch }))}
          />
        )}

        {/* TAB 3: DIAGNOSTICS & PREDICTIVE FAILURE */}
        {activeTab === 'diagnostics' && (
          <DiagnosticsFaultsPanel
            vehicle={selectedVehicle}
            telemetry={telemetry}
            predictiveFailures={predictiveFailures}
            onToggleFaultCode={handleToggleFaultCode}
            onInspectSubsystemOnTwin={(sub) => {
              setSelectedSubsystem(sub);
              setActiveTab('twin');
            }}
          />
        )}

        {/* TAB 4: SMART EV JOURNEY PLANNER */}
        {activeTab === 'journey' && (
          <SmartJourneyPlannerPanel
            vehicle={selectedVehicle}
            startBatteryPct={Math.round(telemetry.batteryPct)}
            batterySohPct={batteryHealth.estimatedSohPct}
          />
        )}

        {/* TAB 5: DRIVING BEHAVIOUR & HEALTH REPORTS */}
        {activeTab === 'reports' && (
          <BehaviourAndReportsPanel
            behaviourInput={behaviourInput}
            behaviourAnalysis={behaviourAnalysis}
            onChangeBehaviourInput={(patch) => setBehaviourInput((prev) => ({ ...prev, ...patch }))}
            reports={reports}
            reportsLoading={reportsLoading}
            savingReport={savingReport}
            reportError={reportError}
            onSaveReport={handleSaveReport}
            onDeleteReport={handleDeleteReport}
            onDownloadReport={handleDownloadReport}
          />
        )}
      </div>
    </main>
  );
};
