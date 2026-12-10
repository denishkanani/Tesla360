import React from 'react';
import type { VehicleSpec } from '../../types/platform';
import type {
  BatteryChemistry,
  BatteryHealthInput,
  BatteryHealthResult,
} from '../../utils/vehicleIntelligenceEngine';

interface BatteryHealthPanelProps {
  vehicle: VehicleSpec | null;
  input: BatteryHealthInput;
  result: BatteryHealthResult;
  onChangeInput: (patch: Partial<BatteryHealthInput>) => void;
}

export const BatteryHealthPanel: React.FC<BatteryHealthPanelProps> = ({
  vehicle,
  input,
  result,
  onChangeInput,
}) => {
  const chartW = 560;
  const chartH = 210;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = chartW - padL - padR;
  const innerH = chartH - padT - padB;

  const minSoh = 65;
  const maxSoh = 100;
  const xForYear = (yr: number) => padL + (yr / 8) * innerW;
  const yForSoh = (soh: number) =>
    padT + ((maxSoh - Math.max(minSoh, Math.min(maxSoh, soh))) / (maxSoh - minSoh)) * innerH;

  const currentPath = result.projectionCurve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xForYear(pt.year).toFixed(1)} ${yForSoh(pt.currentHabitSohPct).toFixed(1)}`)
    .join(' ');
  const optimizedPath = result.projectionCurve
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xForYear(pt.year).toFixed(1)} ${yForSoh(pt.optimizedHabitSohPct).toFixed(1)}`)
    .join(' ');
  const warrantyY = yForSoh(70);

  const tierTone =
    result.healthTier === 'Excellent'
      ? 'text-emerald-400'
      : result.healthTier === 'Healthy'
      ? 'text-cyan-400'
      : result.healthTier === 'Monitor'
      ? 'text-amber-400'
      : 'text-rose-400';

  return (
    <div className="space-y-5" data-testid="battery-health-panel">
      {/* Top Engineering KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Estimated State of Health</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className={`text-3xl font-mono tabular-nums font-semibold ${tierTone}`} data-testid="soh-readout-pct">
              {result.estimatedSohPct.toFixed(1)}
            </span>
            <span className="text-xs font-mono text-slate-400">%</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {result.healthTier} · {result.estimatedFullCycles} eq. cycles
          </div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Remaining Usable Capacity</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-mono tabular-nums font-semibold text-white">
              {result.remainingCapacityKwh.toFixed(1)}
            </span>
            <span className="text-xs font-mono text-slate-400">/ {input.ratedCapacityKwh} kWh</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Capacity lost: {result.lostCapacityKwh.toFixed(1)} kWh
          </div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Projected Time to 70% Floor</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-mono tabular-nums font-semibold text-white">
              {result.projectedYearsTo70Pct.toFixed(1)}
            </span>
            <span className="text-xs font-mono text-slate-400">years</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">{result.warrantyStatus}</div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-4">
          <div className="text-xs text-slate-400">Cell Balance & Chemistry</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-3xl font-mono tabular-nums font-semibold text-white">
              {result.cellImbalanceMv}
            </span>
            <span className="text-xs font-mono text-slate-400">mV spread</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {input.chemistry} pack · {vehicle ? `${vehicle.make} ${vehicle.model}` : 'EV Pack'}
          </div>
        </div>
      </div>

      {/* Main Split: Parameters Column + 8-Year Degradation Curve */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-[#101520] border border-[#1E293B] rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-white">Battery Pack Usage Parameters</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Adjust chemistry, mileage, DC fast-charging ratio, and charge ceiling to model SOH degradation.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="block text-xs text-slate-300 mb-1.5">Cell Chemistry</span>
              <div className="flex items-center gap-1 bg-[#0B0F18] border border-[#1E293B] p-1 rounded-lg">
                {(['LFP', 'NMC'] as BatteryChemistry[]).map((chem) => (
                  <button
                    key={chem}
                    type="button"
                    onClick={() => onChangeInput({ chemistry: chem })}
                    aria-pressed={input.chemistry === chem}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      input.chemistry === chem
                        ? 'bg-[#0891B2] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {chem}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs text-slate-300 mb-1.5">Daily Charge Limit</span>
              <div className="flex items-center gap-1 bg-[#0B0F18] border border-[#1E293B] p-1 rounded-lg">
                {([80, 90, 100] as const).map((lim) => (
                  <button
                    key={lim}
                    type="button"
                    onClick={() => onChangeInput({ chargeLimitPct: lim })}
                    aria-pressed={input.chargeLimitPct === lim}
                    className={`flex-1 py-1.5 text-xs font-mono tabular-nums font-medium rounded-md transition-colors cursor-pointer ${
                      input.chargeLimitPct === lim
                        ? 'bg-[#1D4ED8] text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {lim}%
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="soh-odometer" className="text-slate-300">
                Odometer Reading
              </label>
              <span className="font-mono tabular-nums text-white">
                {input.odometerKm.toLocaleString()} km
              </span>
            </div>
            <input
              id="soh-odometer"
              type="range"
              min={1000}
              max={240000}
              step={1000}
              value={input.odometerKm}
              onChange={(e) => onChangeInput({ odometerKm: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="soh-age" className="text-slate-300">
                Battery Pack Age
              </label>
              <span className="font-mono tabular-nums text-white">
                {input.vehicleAgeMonths} months ({(input.vehicleAgeMonths / 12).toFixed(1)} yr)
              </span>
            </div>
            <input
              id="soh-age"
              type="range"
              min={3}
              max={120}
              step={3}
              value={input.vehicleAgeMonths}
              onChange={(e) => onChangeInput({ vehicleAgeMonths: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="soh-dc-ratio" className="text-slate-300">
                DC Fast-Charging Share
              </label>
              <span className="font-mono tabular-nums text-white">{input.dcFastChargePct}%</span>
            </div>
            <input
              id="soh-dc-ratio"
              type="range"
              min={0}
              max={100}
              step={5}
              value={input.dcFastChargePct}
              onChange={(e) => onChangeInput({ dcFastChargePct: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="soh-ambient" className="text-slate-300">
                Average Climate Temperature
              </label>
              <span className="font-mono tabular-nums text-white">{input.avgAmbientTempC}°C</span>
            </div>
            <input
              id="soh-ambient"
              type="range"
              min={5}
              max={44}
              step={1}
              value={input.avgAmbientTempC}
              onChange={(e) => onChangeInput({ avgAmbientTempC: Number(e.target.value) })}
              className="w-full accent-cyan-500"
            />
          </div>

          {/* Loss Attribution Breakdown */}
          <div className="pt-3 border-t border-[#1E293B] space-y-2">
            <div className="text-xs font-medium text-slate-300">Capacity Loss Attribution</div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-2.5">
                <div className="text-slate-400">Calendar SEI</div>
                <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                  -{result.calendarLossPct.toFixed(1)}%
                </div>
              </div>
              <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-2.5">
                <div className="text-slate-400">Cycle Fatigue</div>
                <div className="font-mono tabular-nums text-white font-semibold mt-0.5">
                  -{result.cycleLossPct.toFixed(1)}%
                </div>
              </div>
              <div className="bg-[#0B0F18] border border-[#1A2232] rounded-lg p-2.5">
                <div className="text-slate-400">DC Thermal</div>
                <div className="font-mono tabular-nums text-amber-300 font-semibold mt-0.5">
                  -{result.thermalFastChargePenaltyPct.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: 8-Year Dual-Curve Degradation Chart & Engineering Recommendations */}
        <div className="lg:col-span-7 bg-[#101520] border border-[#1E293B] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  8-Year Battery Degradation Projection
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Comparing your current charging habit against an optimized 80% AC charging profile.
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] font-mono text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 bg-cyan-400 inline-block" /> Current Habit
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-0.5 border-t border-dashed border-emerald-400 inline-block" /> Optimized 80%
                </span>
              </div>
            </div>

            <div className="mt-4 w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full h-auto min-w-[360px]"
                role="img"
                aria-label="8-year EV battery state of health degradation chart"
              >
                {[100, 90, 80, 70].map((tick) => {
                  const y = yForSoh(tick);
                  return (
                    <g key={tick}>
                      <line
                        x1={padL}
                        x2={chartW - padR}
                        y1={y}
                        y2={y}
                        stroke={tick === 70 ? '#F59E0B' : '#1E293B'}
                        strokeDasharray={tick === 70 ? '4 4' : undefined}
                        strokeWidth={1}
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-400 text-[10px] font-mono"
                      >
                        {tick}%
                      </text>
                    </g>
                  );
                })}

                <text
                  x={chartW - padR - 4}
                  y={warrantyY - 5}
                  textAnchor="end"
                  className="fill-amber-400 text-[9.5px] font-mono"
                >
                  70% OEM Warranty Threshold
                </text>

                {result.projectionCurve.map((pt) => (
                  <text
                    key={pt.year}
                    x={xForYear(pt.year)}
                    y={chartH - 8}
                    textAnchor="middle"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    Yr {pt.year}
                  </text>
                ))}

                <path
                  d={optimizedPath}
                  fill="none"
                  stroke="#34D399"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                />
                <path d={currentPath} fill="none" stroke="#06B6D4" strokeWidth={2.5} />

                {result.projectionCurve.map((pt) => (
                  <circle
                    key={`cur-${pt.year}`}
                    cx={xForYear(pt.year)}
                    cy={yForSoh(pt.currentHabitSohPct)}
                    r={3.2}
                    fill="#06B6D4"
                  />
                ))}
              </svg>
            </div>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-[#1E293B]">
            <h3 className="text-xs font-semibold text-slate-200">Longevity Recommendations</h3>
            <ul className="space-y-1.5 text-xs text-slate-300">
              {result.recommendations.map((rec, idx) => (
                <li key={idx} className="leading-relaxed">
                  • {rec}
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-slate-400 pt-1">{result.modelDisclaimer}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
