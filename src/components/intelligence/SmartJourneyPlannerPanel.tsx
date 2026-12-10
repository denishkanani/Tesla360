import React, { useMemo, useState } from 'react';
import { Clock, Mountain, Zap } from 'lucide-react';
import type { VehicleSpec } from '../../types/platform';
import type { WeatherCondition } from '../../types/trip';
import {
  computeEvJourneyPlan,
  type TrafficConditionLevel,
} from '../../utils/journeyPlannerEngine';

interface SmartJourneyPlannerPanelProps {
  vehicle: VehicleSpec | null;
  startBatteryPct: number;
  batterySohPct: number;
}

const CORRIDOR_PRESETS = [
  {
    id: 'blr_mysore',
    label: 'Bengaluru → Mysuru (145 km)',
    distanceKm: 145,
    avgSpeedKmh: 92,
    gainM: 340,
    lossM: 510,
    traffic: 'moderate' as TrafficConditionLevel,
  },
  {
    id: 'mum_pune_ghat',
    label: 'Mumbai → Lonavala → Pune (165 km Ghat)',
    distanceKm: 165,
    avgSpeedKmh: 78,
    gainM: 940,
    lossM: 380,
    traffic: 'moderate' as TrafficConditionLevel,
  },
  {
    id: 'blr_chennai',
    label: 'Bengaluru → Chennai Expressway (345 km)',
    distanceKm: 345,
    avgSpeedKmh: 96,
    gainM: 420,
    lossM: 1280,
    traffic: 'free_flow' as TrafficConditionLevel,
  },
  {
    id: 'del_jaipur_udaipur',
    label: 'Delhi → Jaipur → Udaipur (660 km)',
    distanceKm: 660,
    avgSpeedKmh: 102,
    gainM: 1250,
    lossM: 880,
    traffic: 'free_flow' as TrafficConditionLevel,
  },
];

export const SmartJourneyPlannerPanel: React.FC<SmartJourneyPlannerPanelProps> = ({
  vehicle,
  startBatteryPct,
  batterySohPct,
}) => {
  const [distanceKm, setDistanceKm] = useState(380);
  const [startSoc, setStartSoc] = useState(startBatteryPct);
  const [minReservePct, setMinReservePct] = useState(15);
  const [avgSpeedKmh, setAvgSpeedKmh] = useState(94);
  const [elevationGainM, setElevationGainM] = useState(720);
  const [elevationLossM, setElevationLossM] = useState(310);
  const [weather, setWeather] = useState<WeatherCondition>('clear');
  const [traffic, setTraffic] = useState<TrafficConditionLevel>('moderate');
  const [ambientTempC, setAmbientTempC] = useState(31);
  const [hvacOn, setHvacOn] = useState(true);

  const plan = useMemo(
    () =>
      computeEvJourneyPlan({
        vehicleName: vehicle ? `${vehicle.make} ${vehicle.model}` : 'Reference EV',
        batteryKwh: vehicle?.batteryKwh ?? 78.1,
        batterySohPct,
        baseEfficiencyWhPerKm: vehicle?.efficiencyWhPerKm ?? 148,
        peakChargeKw: vehicle?.peakChargeKw ?? 175,
        startBatteryPct: startSoc,
        minArrivalReservePct: minReservePct,
        tripDistanceKm: distanceKm,
        avgSpeedKmh,
        elevationGainMeters: elevationGainM,
        elevationLossMeters: elevationLossM,
        weather,
        traffic,
        ambientTempC,
        hvacOn,
      }),
    [
      vehicle,
      batterySohPct,
      startSoc,
      minReservePct,
      distanceKm,
      avgSpeedKmh,
      elevationGainM,
      elevationLossM,
      weather,
      traffic,
      ambientTempC,
      hvacOn,
    ]
  );

  // SVG SoC + Elevation dual profile
  const chartW = 580;
  const chartH = 200;
  const padL = 40;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;
  const maxDist = Math.max(10, distanceKm);
  const maxElev = Math.max(400, ...plan.profilePoints.map((p) => p.elevationM));

  const xDist = (d: number) => padL + (d / maxDist) * innerW;
  const ySoc = (soc: number) => padT + ((100 - soc) / 100) * innerH;
  const yElev = (el: number) => padT + innerH - (el / maxElev) * (innerH * 0.65);

  const socPath = plan.profilePoints
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xDist(pt.distanceKm).toFixed(1)} ${ySoc(pt.socPct).toFixed(1)}`)
    .join(' ');
  const elevAreaPath = [
    `M ${xDist(0).toFixed(1)} ${(padT + innerH).toFixed(1)}`,
    ...plan.profilePoints.map(
      (pt) => `L ${xDist(pt.distanceKm).toFixed(1)} ${yElev(pt.elevationM).toFixed(1)}`
    ),
    `L ${xDist(maxDist).toFixed(1)} ${(padT + innerH).toFixed(1)} Z`,
  ].join(' ');

  const formatHm = (mins: number) => {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m} min`;
  };

  return (
    <div className="space-y-5" data-testid="smart-journey-planner-panel">
      {/* Top Corridor Presets + Headline */}
      <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Smart EV Journey & Charging Planner
            </h2>
            <p className="text-xs text-cyan-300 font-mono tabular-nums mt-0.5" data-testid="journey-summary-headline">
              {plan.summaryHeadline}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {CORRIDOR_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setDistanceKm(p.distanceKm);
                  setAvgSpeedKmh(p.avgSpeedKmh);
                  setElevationGainM(p.gainM);
                  setElevationLossM(p.lossM);
                  setTraffic(p.traffic);
                }}
                className="px-2.5 py-1 text-[11px] font-medium bg-[#141C2C] hover:bg-[#1C2840] border border-[#24324A] text-slate-200 rounded-md cursor-pointer whitespace-nowrap"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* 4 Summary Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Trip Energy Needed</div>
            <div className="text-xl font-mono tabular-nums font-semibold text-white mt-0.5">
              {plan.totalEnergyRequiredKwh.toFixed(1)} <span className="text-xs text-slate-400">kWh</span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              {plan.effectiveWhPerKm} Wh/km effective
            </div>
          </div>
          <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Total Journey Time</div>
            <div className="text-xl font-mono tabular-nums font-semibold text-white mt-0.5">
              {formatHm(plan.totalJourneyMinutes)}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Drive {formatHm(plan.totalDrivingMinutes)} · Charge {formatHm(plan.totalChargingMinutes)}
            </div>
          </div>
          <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Planned Charging Stops</div>
            <div className="text-xl font-mono tabular-nums font-semibold text-cyan-400 mt-0.5" data-testid="journey-stops-count">
              {plan.stops.length}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Final arrival: {plan.finalArrivalSocPct}% SoC
            </div>
          </div>
          <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-3">
            <div className="text-[11px] text-slate-400">Usable Pack (at {batterySohPct}% SOH)</div>
            <div className="text-xl font-mono tabular-nums font-semibold text-white mt-0.5">
              {plan.usablePackKwh.toFixed(1)} <span className="text-xs text-slate-400">kWh</span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              Start energy: {plan.startEnergyKwh.toFixed(1)} kWh
            </div>
          </div>
        </div>
      </div>

      {/* Main Split: Route & Environmental Controls + Elevation/SoC Chart & Stops */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-[#101520] border border-[#1E293B] rounded-xl p-5 space-y-3.5">
          <h3 className="text-xs font-semibold text-white">Journey, Weather & Elevation Inputs</h3>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="jp-distance" className="text-slate-300">Trip Distance</label>
              <span className="font-mono tabular-nums text-white">{distanceKm} km</span>
            </div>
            <input
              id="jp-distance"
              type="range"
              min={30}
              max={1200}
              step={10}
              value={distanceKm}
              onChange={(e) => setDistanceKm(Number(e.target.value))}
              className="w-full accent-cyan-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="jp-start-soc" className="text-slate-300">Start SoC</label>
                <span className="font-mono tabular-nums text-white">{startSoc}%</span>
              </div>
              <input
                id="jp-start-soc"
                type="range"
                min={20}
                max={100}
                step={2}
                value={startSoc}
                onChange={(e) => setStartSoc(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="jp-reserve" className="text-slate-300">Min Reserve</label>
                <span className="font-mono tabular-nums text-white">{minReservePct}%</span>
              </div>
              <input
                id="jp-reserve"
                type="range"
                min={10}
                max={25}
                step={1}
                value={minReservePct}
                onChange={(e) => setMinReservePct(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="jp-speed" className="text-slate-300">Cruise Speed</label>
                <span className="font-mono tabular-nums text-white">{avgSpeedKmh} km/h</span>
              </div>
              <input
                id="jp-speed"
                type="range"
                min={40}
                max={130}
                step={2}
                value={avgSpeedKmh}
                onChange={(e) => setAvgSpeedKmh(Number(e.target.value))}
                className="w-full accent-cyan-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="jp-ambient" className="text-slate-300">Ambient Temp</label>
                <span className="font-mono tabular-nums text-white">{ambientTempC}°C</span>
              </div>
              <input
                id="jp-ambient"
                type="range"
                min={0}
                max={45}
                step={1}
                value={ambientTempC}
                onChange={(e) => setAmbientTempC(Number(e.target.value))}
                className="w-full accent-cyan-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="jp-gain" className="text-slate-300">Elevation Climb</label>
                <span className="font-mono tabular-nums text-white">+{elevationGainM} m</span>
              </div>
              <input
                id="jp-gain"
                type="range"
                min={0}
                max={2800}
                step={50}
                value={elevationGainM}
                onChange={(e) => setElevationGainM(Number(e.target.value))}
                className="w-full accent-amber-500"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="jp-loss" className="text-slate-300">Descent Regen</label>
                <span className="font-mono tabular-nums text-white">-{elevationLossM} m</span>
              </div>
              <input
                id="jp-loss"
                type="range"
                min={0}
                max={2800}
                step={50}
                value={elevationLossM}
                onChange={(e) => setElevationLossM(Number(e.target.value))}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <label htmlFor="jp-weather" className="block text-xs text-slate-300 mb-1">Weather</label>
              <select
                id="jp-weather"
                value={weather}
                onChange={(e) => setWeather(e.target.value as WeatherCondition)}
                className="w-full bg-[#0B0F18] border border-[#232F43] rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="clear">Clear Dry</option>
                <option value="monsoon">Monsoon Rain</option>
                <option value="fog">Winter Fog</option>
                <option value="night">Night Highway</option>
              </select>
            </div>
            <div>
              <label htmlFor="jp-traffic" className="block text-xs text-slate-300 mb-1">Traffic Load</label>
              <select
                id="jp-traffic"
                value={traffic}
                onChange={(e) => setTraffic(e.target.value as TrafficConditionLevel)}
                className="w-full bg-[#0B0F18] border border-[#232F43] rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="free_flow">Free Flow</option>
                <option value="moderate">Moderate Traffic</option>
                <option value="heavy_urban">Heavy Congestion</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={hvacOn}
              onChange={(e) => setHvacOn(e.target.checked)}
              className="accent-cyan-500"
            />
            <span>Climate Control (HVAC) active during journey</span>
          </label>

          {/* Energy Physics Breakdown */}
          <div className="pt-3 border-t border-[#1E293B] space-y-1.5 text-xs">
            <div className="font-medium text-slate-300">Energy Attribution</div>
            <div className="flex justify-between text-slate-400">
              <span>Aero & rolling base</span>
              <span className="font-mono tabular-nums text-white">{plan.energyBreakdown.baseDrivingKwh} kWh</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Net elevation (climb − regen)</span>
              <span className={`font-mono tabular-nums ${plan.energyBreakdown.elevationNetKwh >= 0 ? 'text-amber-300' : 'text-emerald-400'}`}>
                {plan.energyBreakdown.elevationNetKwh >= 0 ? '+' : ''}
                {plan.energyBreakdown.elevationNetKwh} kWh
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Weather & traffic penalty</span>
              <span className="font-mono tabular-nums text-white">+{plan.energyBreakdown.weatherAndTrafficKwh} kWh</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>HVAC auxiliary draw</span>
              <span className="font-mono tabular-nums text-white">+{plan.energyBreakdown.hvacAuxiliaryKwh} kWh</span>
            </div>
          </div>
        </div>

        {/* Right: Elevation & SoC Chart + Charging Stops + Tariff Comparison */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                <Mountain className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                Route State-of-Charge & Elevation Profile
              </h3>
              <div className="flex items-center gap-4 text-[11px] font-mono text-slate-400">
                <span className="text-cyan-400">— Battery SoC (%)</span>
                <span className="text-slate-400">▮ Terrain Elevation</span>
              </div>
            </div>

            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-auto"
              role="img"
              aria-label="Route battery state of charge and elevation profile chart"
            >
              {[100, 75, 50, 25, 0].map((tick) => (
                <g key={tick}>
                  <line
                    x1={padL}
                    x2={chartW - padR}
                    y1={ySoc(tick)}
                    y2={ySoc(tick)}
                    stroke="#1E293B"
                    strokeWidth={1}
                  />
                  <text x={padL - 8} y={ySoc(tick) + 3.5} textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
                    {tick}%
                  </text>
                </g>
              ))}
              {/* Reserve floor */}
              <line
                x1={padL}
                x2={chartW - padR}
                y1={ySoc(minReservePct)}
                y2={ySoc(minReservePct)}
                stroke="#F59E0B"
                strokeDasharray="4 4"
                strokeWidth={1}
              />
              <path d={elevAreaPath} fill="rgba(148, 163, 184, 0.14)" />
              <path d={socPath} fill="none" stroke="#06B6D4" strokeWidth={2.5} />

              {plan.stops.map((st) => (
                <g key={st.stopIndex}>
                  <circle
                    cx={xDist(st.atDistanceKm)}
                    cy={ySoc(st.arrivalSocPct)}
                    r={4.5}
                    fill="#F59E0B"
                  />
                  <text
                    x={xDist(st.atDistanceKm)}
                    y={Math.max(14, ySoc(st.chargeToSocPct) - 6)}
                    textAnchor="middle"
                    className="fill-amber-300 text-[9.5px] font-mono"
                  >
                    DC #{st.stopIndex} ({st.atDistanceKm}km)
                  </text>
                </g>
              ))}

              {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                <text
                  key={f}
                  x={xDist(maxDist * f)}
                  y={chartH - 8}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px] font-mono"
                >
                  {Math.round(maxDist * f)} km
                </text>
              ))}
            </svg>

            {/* Charging Stop Cards */}
            {plan.stops.length > 0 ? (
              <div className="mt-4 pt-4 border-t border-[#1E293B] space-y-2">
                <div className="text-xs font-semibold text-white">Optimized DC Charging Stops</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {plan.stops.map((st) => (
                    <div
                      key={st.stopIndex}
                      className="bg-[#0B0F18] border border-[#1E293B] rounded-lg p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-medium text-white">
                        <span className="inline-flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          Stop #{st.stopIndex} at {st.atDistanceKm} km
                        </span>
                        <span className="font-mono tabular-nums text-cyan-400">
                          {st.estimatedChargeMin} min
                        </span>
                      </div>
                      <div className="font-mono tabular-nums text-slate-300">
                        {st.arrivalSocPct}% → {st.chargeToSocPct}% (+{st.energyAddedKwh} kWh @ ~{st.avgChargePowerKw} kW)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Est. ₹{st.estimatedCostInr.toLocaleString()} · {st.reason}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-[#1E293B] text-xs text-emerald-400">
                No charging stop required — vehicle arrives with {plan.finalArrivalSocPct}% SoC above your {minReservePct}% reserve floor.
              </div>
            )}
          </div>

          {/* Charging Cost Calculator & Smart Off-Peak Planner */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-white">Charging Cost Calculator (India Tariffs)</h3>
              <div className="divide-y divide-[#1A2232] text-xs">
                {plan.providerCostComparison.map((opt) => (
                  <div key={opt.provider} className="py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-slate-200 font-medium truncate">{opt.provider}</div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        ₹{opt.tariffInrPerKwh.toFixed(1)}/kWh · {opt.sessionType}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-white shrink-0">
                      ₹{opt.totalTripCostInr.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                Smart Time-of-Day Charging Planner
              </h3>
              <div className="space-y-2 text-xs">
                {plan.smartChargingWindows.map((win) => (
                  <div
                    key={win.windowLabel}
                    className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                      win.recommended
                        ? 'bg-[#0D1F29] border-cyan-500/45'
                        : 'bg-[#0B0F18] border-[#1A2232]'
                    }`}
                  >
                    <div>
                      <div className="font-medium text-white">
                        {win.windowLabel}
                        {win.recommended && (
                          <span className="ml-2 text-[10px] font-mono text-cyan-300">Recommended</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        ₹{win.tariffInrPerKwh.toFixed(1)}/kWh
                        {win.savingsVsPeakInr > 0 ? ` · Save ₹${win.savingsVsPeakInr} vs peak` : ' · Peak tariff'}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums font-semibold text-white shrink-0">
                      ₹{win.estimatedCostInr.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
