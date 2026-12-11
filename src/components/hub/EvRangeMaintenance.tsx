import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  CloudRain,
  Gauge,
  Plus,
  Thermometer,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {
  EvDriveLog,
  MaintenanceInput,
  RangePredictionInput,
  VehicleSpec,
} from '../../types/platform';
import {
  predictEvRange,
  predictVehicleMaintenance,
} from '../../utils/automotiveEngine';
import { platformApi } from '../../services/platformApi';

interface EvRangeMaintenanceProps {
  vehicles: VehicleSpec[];
  selectedVehicle: VehicleSpec | null;
  batteryPct: number;
  onChangeBatteryPct: (pct: number) => void;
  onSelectVehicle: (v: VehicleSpec) => void;
  onPredictedRangeChange?: (rangeKm: number) => void;
}

export const EvRangeMaintenance: React.FC<EvRangeMaintenanceProps> = ({
  vehicles,
  selectedVehicle,
  batteryPct,
  onChangeBatteryPct,
  onSelectVehicle,
  onPredictedRangeChange,
}) => {
  const active = selectedVehicle ?? vehicles[0] ?? null;

  const [speedKmh, setSpeedKmh] = useState(72);
  const [ambientTempC, setAmbientTempC] = useState(32);
  const [weather, setWeather] = useState<RangePredictionInput['weather']>('clear');
  const [hvacOn, setHvacOn] = useState(true);
  const [terrain, setTerrain] = useState<RangePredictionInput['terrain']>('flat');
  const [payloadKg, setPayloadKg] = useState(140);

  const [odometerKm, setOdometerKm] = useState(34500);
  const [vehicleAgeMonths, setVehicleAgeMonths] = useState(26);
  const [drivingStyle, setDrivingStyle] = useState<MaintenanceInput['drivingStyle']>('standard');
  const [climate, setClimate] = useState<MaintenanceInput['climate']>('hot_humid');
  const [batterySohPct, setBatterySohPct] = useState(96);
  const [regenBrakingLevel, setRegenBrakingLevel] =
    useState<MaintenanceInput['regenBrakingLevel']>('high');

  const [driveLogs, setDriveLogs] = useState<EvDriveLog[]>([]);
  const [driveLogTokens, setDriveLogTokens] = useState<Record<string, string>>({});
  const [tripDistanceKm, setTripDistanceKm] = useState('85');
  const [tripEnergyKwh, setTripEnergyKwh] = useState('14.2');
  const [tripNotes, setTripNotes] = useState('');
  const [logSaving, setLogSaving] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    platformApi
      .getDriveLogs(active.id)
      .then((res) => {
        if (!cancelled) setDriveLogs(res.logs);
      })
      .catch(() => {
        if (!cancelled) setDriveLogs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [active?.id]);

  // Baseline physics prediction (used as predictedWhPerKm reference when logging a real trip)
  const physicsBaseline = useMemo(() => {
    if (!active) return null;
    return predictEvRange({
      batteryKwh: active.batteryKwh,
      efficiencyWhPerKm: active.efficiencyWhPerKm,
      batteryPct,
      speedKmh,
      ambientTempC,
      weather,
      hvacOn,
      terrain,
      payloadKg,
    });
  }, [active, batteryPct, speedKmh, ambientTempC, weather, hvacOn, terrain, payloadKg]);

  const rangeResult = useMemo(() => {
    if (!active) return null;
    return predictEvRange(
      {
        batteryKwh: active.batteryKwh,
        efficiencyWhPerKm: active.efficiencyWhPerKm,
        batteryPct,
        speedKmh,
        ambientTempC,
        weather,
        hvacOn,
        terrain,
        payloadKg,
      },
      9.5,
      driveLogs
    );
  }, [active, batteryPct, speedKmh, ambientTempC, weather, hvacOn, terrain, payloadKg, driveLogs]);

  const handleLogRealTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !physicsBaseline) return;
    setLogError(null);
    setLogSaving(true);
    try {
      const res = await platformApi.createDriveLog({
        vehicleId: active.id,
        distanceKm: Number(tripDistanceKm),
        energyConsumedKwh: Number(tripEnergyKwh),
        predictedWhPerKm: physicsBaseline.effectiveWhPerKm,
        avgSpeedKmh: speedKmh,
        ambientTempC,
        terrain,
        weather,
        hvacOn,
        notes: tripNotes,
      });
      setDriveLogs((prev) => [res.log, ...prev]);
      if (res.recordToken) {
        setDriveLogTokens((prev) => ({ ...prev, [res.log.id]: res.recordToken! }));
      }
      setTripNotes('');
    } catch (err: unknown) {
      setLogError(err instanceof Error ? err.message : 'Unable to save drive log.');
    } finally {
      setLogSaving(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    try {
      await platformApi.deleteDriveLog(id, driveLogTokens[id]);
      setDriveLogs((prev) => prev.filter((item) => item.id !== id));
    } catch (err: unknown) {
      setLogError(err instanceof Error ? err.message : 'Delete requires sign-in or record ownership.');
    }
  };

  useEffect(() => {
    if (rangeResult) {
      onPredictedRangeChange?.(rangeResult.estimatedRangeKm);
    }
  }, [rangeResult?.estimatedRangeKm, onPredictedRangeChange]);

  const maintResult = useMemo(
    () =>
      predictVehicleMaintenance({
        odometerKm,
        vehicleAgeMonths,
        drivingStyle,
        climate,
        batterySohPct,
        regenBrakingLevel,
        lastServiceKm: Math.max(0, odometerKm - 12000),
      }),
    [odometerKm, vehicleAgeMonths, drivingStyle, climate, batterySohPct, regenBrakingLevel]
  );

  if (!active || !rangeResult) {
    return (
      <div className="bg-[#111622] border border-[#222B3B] rounded-2xl p-6 text-xs text-slate-400">
        Loading EV catalog for range and maintenance calculations…
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="hub-range-maintenance-section">
      <div className="bg-[#111622] border border-[#222B3B] rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-white">Active Vehicle Profile</div>
          <div className="text-[11px] text-slate-400">
            Calculations adapt to battery capacity, aerodynamic efficiency, and powertrain rating.
          </div>
        </div>
        <select
          value={active.id}
          onChange={(e) => {
            const found = vehicles.find((v) => v.id === e.target.value);
            if (found) onSelectVehicle(found);
          }}
          aria-label="Select EV model for predictions"
          className="bg-[#0B0F17] border border-[#263247] rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
        >
          {vehicles.map((v) => (
            <option key={v.id} value={v.id}>
              {v.make} {v.model} ({v.trim}) · {v.realWorldRangeKm} km real-world
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* LEFT: EV Range Prediction */}
        <section className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                  <BatteryCharging className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>EV Range Prediction</span>
                </h2>
                <p
                  className="text-[11px] text-slate-400 mt-0.5"
                  data-testid="range-model-mode-label"
                >
                  {rangeResult.modelMode === 'telemetry_calibrated'
                    ? `Telemetry-Calibrated Model (n=${rangeResult.calibrationMetrics?.sampleCount ?? 0} real trips)`
                    : 'Rule-Based Physics Baseline (Log 2+ trips to calibrate)'}
                </p>
              </div>
              <div className="text-right">
                <div
                  className="font-display text-3xl font-bold text-emerald-300 font-mono-tabular leading-none"
                  data-testid="predicted-range-km"
                >
                  {rangeResult.estimatedRangeKm} km
                </div>
                <div
                  className="text-[11px] text-sky-300 font-mono-tabular mt-1"
                  data-testid="predicted-range-ci"
                >
                  {rangeResult.confidenceLevelPct}% CI: {rangeResult.rangeLowKm}–{rangeResult.rangeHighKm} km
                </div>
                <div className="text-[10px] text-slate-400 font-mono-tabular mt-0.5">
                  Safe reserve: {rangeResult.safeArrivalRangeKm} km · {rangeResult.effectiveWhPerKm} Wh/km
                </div>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="soc-slider" className="text-slate-300">
                    Battery State of Charge
                  </label>
                  <span className="font-mono-tabular text-emerald-300 font-semibold">
                    {batteryPct}% ({rangeResult.usableKwh} kWh)
                  </span>
                </div>
                <input
                  id="soc-slider"
                  type="range"
                  min={5}
                  max={100}
                  value={batteryPct}
                  onChange={(e) => onChangeBatteryPct(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="speed-slider" className="text-slate-300 flex items-center gap-1">
                    <Gauge className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                    <span>Average Cruise Speed</span>
                  </label>
                  <span className="font-mono-tabular text-sky-300 font-semibold">
                    {speedKmh} km/h
                  </span>
                </div>
                <input
                  id="speed-slider"
                  type="range"
                  min={20}
                  max={140}
                  step={2}
                  value={speedKmh}
                  onChange={(e) => setSpeedKmh(Number(e.target.value))}
                  className="w-full accent-[#38BDF8] cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="temp-slider" className="text-slate-300 flex items-center gap-1">
                      <Thermometer className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                      <span>Ambient Temp</span>
                    </label>
                    <span className="font-mono-tabular text-amber-300">{ambientTempC}°C</span>
                  </div>
                  <input
                    id="temp-slider"
                    type="range"
                    min={0}
                    max={48}
                    value={ambientTempC}
                    onChange={(e) => setAmbientTempC(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <label htmlFor="payload-slider" className="text-slate-300">
                      Passengers & Cargo
                    </label>
                    <span className="font-mono-tabular text-slate-200">{payloadKg} kg</span>
                  </div>
                  <input
                    id="payload-slider"
                    type="range"
                    min={60}
                    max={450}
                    step={10}
                    value={payloadKg}
                    onChange={(e) => setPayloadKg(Number(e.target.value))}
                    className="w-full accent-slate-300 cursor-pointer"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1 flex items-center gap-1">
                    <CloudRain className="w-3 h-3" aria-hidden="true" />
                    Weather
                  </label>
                  <select
                    value={weather}
                    onChange={(e) =>
                      setWeather(e.target.value as RangePredictionInput['weather'])
                    }
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-2 py-1.5 text-xs text-white"
                  >
                    <option value="clear">Clear</option>
                    <option value="monsoon">Monsoon</option>
                    <option value="fog">Fog</option>
                    <option value="night">Night</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Terrain</label>
                  <select
                    value={terrain}
                    onChange={(e) =>
                      setTerrain(e.target.value as RangePredictionInput['terrain'])
                    }
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-2 py-1.5 text-xs text-white"
                  >
                    <option value="flat">Flat</option>
                    <option value="city_traffic">City Regen</option>
                    <option value="highway">Expressway</option>
                    <option value="hilly">Ghat / Hilly</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end">
                  <button
                    type="button"
                    onClick={() => setHvacOn((v) => !v)}
                    aria-pressed={hvacOn}
                    className={`w-full py-1.5 px-2.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                      hvacOn
                        ? 'bg-[#122638] border-[#38BDF8] text-[#38BDF8]'
                        : 'bg-[#0C1018] border-[#242F44] text-slate-400'
                    }`}
                  >
                    Cabin AC: {hvacOn ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#1E2738] space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">Range Impact Breakdown</span>
              <span className="font-mono-tabular text-slate-400">
                {rangeResult.efficiencyRating} · Top-up to 80%: ₹{rangeResult.estimatedChargeCostInr}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {rangeResult.factorBreakdown.map((f) => (
                <div
                  key={f.label}
                  className="bg-[#0C1018] border border-[#1E2738] rounded-lg px-2.5 py-2 flex items-center justify-between text-[11px]"
                >
                  <span className="text-slate-400 truncate">{f.label}</span>
                  <span
                    className={`font-mono-tabular font-semibold ${
                      f.impact === 'positive'
                        ? 'text-emerald-400'
                        : f.impact === 'negative'
                        ? 'text-amber-300'
                        : 'text-slate-200'
                    }`}
                  >
                    {f.deltaKm > 0 ? `+${f.deltaKm} km` : `${f.deltaKm} km`}
                  </span>
                </div>
              ))}
            </div>
            <div className="text-[11px] text-slate-300 bg-[#0C1018] border border-[#1E2738] rounded-lg px-3 py-2">
              {rangeResult.chargingAdvice}
            </div>
            <div className="text-[10.5px] text-slate-400 bg-[#0A0E16] border border-[#1B2333] rounded-lg px-3 py-2">
              {rangeResult.modelDisclaimer}
            </div>

            {/* Real-World Trip Consumption Logger & Error Evaluation */}
            <div className="pt-3 border-t border-[#1E2738] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-white flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span>Calibrate With Real Trip Data</span>
                </div>
                {rangeResult.calibrationMetrics && (
                  <div
                    className="text-[10px] font-mono-tabular text-emerald-300"
                    data-testid="range-calibration-metrics"
                  >
                    MAE {rangeResult.calibrationMetrics.maeWhPerKm} · RMSE{' '}
                    {rangeResult.calibrationMetrics.rmseWhPerKm} Wh/km · MAPE{' '}
                    {rangeResult.calibrationMetrics.mapePct}%
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => void handleLogRealTrip(e)}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                data-testid="log-real-trip-form"
              >
                <div className="sm:col-span-3">
                  <label htmlFor="trip-dist-input" className="block text-[10px] text-slate-400 mb-1">
                    Distance (km)
                  </label>
                  <input
                    id="trip-dist-input"
                    type="number"
                    min={2}
                    max={2000}
                    step="0.1"
                    required
                    value={tripDistanceKm}
                    onChange={(e) => setTripDistanceKm(e.target.value)}
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono-tabular"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="trip-kwh-input" className="block text-[10px] text-slate-400 mb-1">
                    Energy Used (kWh)
                  </label>
                  <input
                    id="trip-kwh-input"
                    type="number"
                    min={0.3}
                    max={350}
                    step="0.1"
                    required
                    value={tripEnergyKwh}
                    onChange={(e) => setTripEnergyKwh(e.target.value)}
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-2.5 py-1.5 text-xs text-white font-mono-tabular"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="trip-notes-input" className="block text-[10px] text-slate-400 mb-1">
                    Route Note (Optional)
                  </label>
                  <input
                    id="trip-notes-input"
                    type="text"
                    placeholder="e.g. Mumbai–Pune Expressway"
                    value={tripNotes}
                    onChange={(e) => setTripNotes(e.target.value)}
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={logSaving}
                    data-testid="log-real-trip-submit"
                    className="w-full inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-xs font-medium text-white cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{logSaving ? 'Saving' : 'Log'}</span>
                  </button>
                </div>
              </form>

              {logError && <div className="text-[11px] text-rose-400">{logError}</div>}

              {driveLogs.length > 0 && (
                <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                  {driveLogs.slice(0, 5).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 text-[10.5px] bg-[#0C1018] border border-[#1E2738] rounded-lg px-2.5 py-1.5"
                    >
                      <span className="text-slate-300 truncate">
                        {log.distanceKm} km · {log.energyConsumedKwh} kWh{' '}
                        <span className="font-mono-tabular text-sky-300">
                          ({log.actualWhPerKm} vs {log.predictedWhPerKm} Wh/km)
                        </span>
                        {log.notes ? ` · ${log.notes}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteLog(log.id)}
                        aria-label="Delete trip log"
                        className="text-slate-500 hover:text-rose-400 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* RIGHT: Predictive Maintenance */}
        <section className="bg-[#111622] border border-[#222B3B] rounded-2xl p-5 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                  <Wrench className="w-4 h-4 text-[#38BDF8]" aria-hidden="true" />
                  <span>Maintenance Prediction</span>
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Subsystem life forecast using odometer, climate, battery SOH & regen braking.
                </p>
              </div>
              <div className="text-right">
                <div
                  className={`font-display text-3xl font-bold font-mono-tabular leading-none ${
                    maintResult.healthScore >= 80
                      ? 'text-emerald-300'
                      : maintResult.healthScore >= 60
                      ? 'text-amber-300'
                      : 'text-rose-400'
                  }`}
                  data-testid="maintenance-health-score"
                >
                  {maintResult.healthScore}/100
                </div>
                <div className="text-[10px] text-slate-400 font-mono-tabular mt-1">
                  {maintResult.riskTier} · Next in {maintResult.nextServiceInKm.toLocaleString()} km
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="odo-slider" className="text-slate-300">
                    Odometer
                  </label>
                  <span className="font-mono-tabular text-white">
                    {odometerKm.toLocaleString()} km
                  </span>
                </div>
                <input
                  id="odo-slider"
                  type="range"
                  min={1000}
                  max={160000}
                  step={1000}
                  value={odometerKm}
                  onChange={(e) => setOdometerKm(Number(e.target.value))}
                  className="w-full accent-[#38BDF8] cursor-pointer"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <label htmlFor="soh-slider" className="text-slate-300">
                    Battery Health (SOH)
                  </label>
                  <span className="font-mono-tabular text-emerald-300">{batterySohPct}%</span>
                </div>
                <input
                  id="soh-slider"
                  type="range"
                  min={72}
                  max={100}
                  value={batterySohPct}
                  onChange={(e) => setBatterySohPct(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[10px] text-slate-400 mb-1">
                  Vehicle Age ({vehicleAgeMonths} months)
                </label>
                <input
                  type="range"
                  min={1}
                  max={96}
                  value={vehicleAgeMonths}
                  onChange={(e) => setVehicleAgeMonths(Number(e.target.value))}
                  className="w-full accent-slate-300 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Style</label>
                  <select
                    value={drivingStyle}
                    onChange={(e) =>
                      setDrivingStyle(e.target.value as MaintenanceInput['drivingStyle'])
                    }
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-1.5 py-1.5 text-[11px] text-white"
                  >
                    <option value="chill">Chill</option>
                    <option value="standard">Standard</option>
                    <option value="spirited">Spirited</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Climate</label>
                  <select
                    value={climate}
                    onChange={(e) => setClimate(e.target.value as MaintenanceInput['climate'])}
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-1.5 py-1.5 text-[11px] text-white"
                  >
                    <option value="temperate">Temperate</option>
                    <option value="hot_humid">Hot/Humid</option>
                    <option value="monsoon_dusty">Monsoon</option>
                    <option value="cold">Cold</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Regen</label>
                  <select
                    value={regenBrakingLevel}
                    onChange={(e) =>
                      setRegenBrakingLevel(
                        e.target.value as MaintenanceInput['regenBrakingLevel']
                      )
                    }
                    className="w-full bg-[#0C1018] border border-[#242F44] rounded-lg px-1.5 py-1.5 text-[11px] text-white"
                  >
                    <option value="high">High</option>
                    <option value="standard">Standard</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              {maintResult.components.map((item) => {
                const barColor =
                  item.status === 'service_due'
                    ? 'bg-rose-500'
                    : item.status === 'monitor'
                    ? 'bg-amber-400'
                    : 'bg-emerald-400';
                return (
                  <div
                    key={item.component}
                    className="bg-[#0C1018] border border-[#1E2738] rounded-xl p-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="font-medium text-white flex items-center gap-1.5">
                        {item.status === 'healthy' ? (
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              item.status === 'service_due' ? 'text-rose-400' : 'text-amber-400'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        <span>{item.component}</span>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-slate-300">
                        {item.remainingLifePct}% life · ~₹{item.estimatedCostInr.toLocaleString()}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#192131] rounded-full overflow-hidden mt-2">
                      <div
                        className={`h-full ${barColor} transition-all`}
                        style={{ width: `${Math.min(100, Math.max(4, item.remainingLifePct))}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400 mt-1.5">
                      <span>{item.recommendation}</span>
                      <span className="font-mono-tabular shrink-0">
                        {item.remainingKm.toLocaleString()} km left
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-[#1E2738] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">Est. Next Service Budget</span>
              <span className="font-mono-tabular font-semibold text-white">
                ₹{maintResult.estimatedNextServiceCostInr.toLocaleString()}
              </span>
            </div>
            <div className="text-[10.5px] text-slate-400 bg-[#0A0E16] border border-[#1B2333] rounded-lg px-3 py-2">
              <span className="text-slate-300 font-medium">{maintResult.modelBasis}.</span>{' '}
              {maintResult.varianceNote}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
