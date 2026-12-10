import React, { useMemo, useState } from 'react';
import {
  computeAerodynamicsProfile,
  computeMotorPerformanceCurve,
  simulateQuarterCarSuspension,
  type RoadBumpProfileId,
} from '../../utils/engineeringLabEngine';

export const AutomotivePhysicsLabPanel: React.FC = () => {
  // 1. Motor simulation inputs
  const [peakPowerKw, setPeakPowerKw] = useState(283);
  const [peakTorqueNm, setPeakTorqueNm] = useState(510);
  const [gearRatio, setGearRatio] = useState(9.0);
  const [motorAmbientC, setMotorAmbientC] = useState(32);

  // 2. Suspension simulation inputs
  const [sprungMassKg, setSprungMassKg] = useState(460);
  const [springStiffnessKNm, setSpringStiffnessKNm] = useState(28);
  const [dampingCoeffNsM, setDampingCoeffNsM] = useState(2600);
  const [suspSpeedKmh, setSuspSpeedKmh] = useState(36);
  const [roadProfile, setRoadProfile] = useState<RoadBumpProfileId>('speed_breaker');

  // 3. Aerodynamics inputs
  const [dragCoeffCd, setDragCoeffCd] = useState(0.22);
  const [frontalAreaM2, setFrontalAreaM2] = useState(2.22);
  const [vehicleMassKg, setVehicleMassKg] = useState(1840);

  const motorRes = useMemo(
    () =>
      computeMotorPerformanceCurve({
        peakPowerKw,
        peakTorqueNm,
        maxRpm: 16500,
        gearRatio,
        wheelRadiusM: 0.34,
        ambientTempC: motorAmbientC,
      }),
    [peakPowerKw, peakTorqueNm, gearRatio, motorAmbientC]
  );

  const suspRes = useMemo(
    () =>
      simulateQuarterCarSuspension({
        sprungMassKg,
        springStiffnessKNm,
        dampingCoeffNsM,
        vehicleSpeedKmh: suspSpeedKmh,
        profile: roadProfile,
      }),
    [sprungMassKg, springStiffnessKNm, dampingCoeffNsM, suspSpeedKmh, roadProfile]
  );

  const aeroRes = useMemo(
    () =>
      computeAerodynamicsProfile({
        dragCoeffCd,
        frontalAreaM2,
        vehicleMassKg,
        rollingCoeffCrr: 0.0085,
      }),
    [dragCoeffCd, frontalAreaM2, vehicleMassKg]
  );

  // Motor chart geometry
  const mW = 540;
  const mH = 200;
  const mPadL = 44;
  const mPadR = 16;
  const mPadT = 16;
  const mPadB = 28;
  const mInW = mW - mPadL - mPadR;
  const mInH = mH - mPadT - mPadB;

  const maxTorquePlot = Math.max(600, peakTorqueNm * 1.15);
  const maxPowerPlot = Math.max(350, peakPowerKw * 1.15);
  const motorTorquePath = motorRes.curve
    .map((pt, i) => {
      const x = mPadL + (pt.rpm / 16500) * mInW;
      const y = mPadT + (1 - pt.torqueNm / maxTorquePlot) * mInH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const motorPowerPath = motorRes.curve
    .map((pt, i) => {
      const x = mPadL + (pt.rpm / 16500) * mInW;
      const y = mPadT + (1 - pt.powerKw / maxPowerPlot) * mInH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  // Suspension chart geometry
  const sW = 540;
  const sH = 200;
  const sMidY = mPadT + mInH / 2;
  const sScaleY = mInH / 32; // ±16 cm range
  const roadPath = suspRes.samples
    .map((s, i) => {
      const x = mPadL + (s.timeSec / 2.0) * mInW;
      const y = sMidY - s.roadHeightCm * sScaleY;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const bodyPath = suspRes.samples
    .map((s, i) => {
      const x = mPadL + (s.timeSec / 2.0) * mInW;
      const y = sMidY - Math.max(-15, Math.min(15, s.bodyDisplacementCm)) * sScaleY;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  // Aerodynamics chart geometry
  const maxAeroKw = Math.max(60, aeroRes.points[aeroRes.points.length - 1]?.totalPowerKw ?? 80);
  const aeroOnlyPath = aeroRes.points
    .map((p, i) => {
      const x = mPadL + ((p.speedKmh - 20) / 160) * mInW;
      const y = mPadT + (1 - p.aeroPowerKw / maxAeroKw) * mInH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  const totalPowerPath = aeroRes.points
    .map((p, i) => {
      const x = mPadL + ((p.speedKmh - 20) / 160) * mInW;
      const y = mPadT + (1 - p.totalPowerKw / maxAeroKw) * mInH;
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-5" data-testid="physics-lab-panel">
      {/* Row 1: EV Traction Motor + Quarter-Car Suspension */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Module A: EV Motor Torque-Speed Curve */}
        <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white">EV Motor Torque-Speed & Power Envelope</h2>
              <p className="text-xs text-slate-400">
                Constant-torque acceleration transitioning to field-weakening constant power.
              </p>
            </div>
            <div className="text-right font-mono tabular-nums text-xs">
              <div className="text-cyan-400 font-semibold">Base {motorRes.baseSpeedRpm} RPM</div>
              <div className="text-slate-400">Top {motorRes.topSpeedKmh} km/h</div>
            </div>
          </div>

          <div className="bg-[#090D15] border border-[#1A2232] rounded-lg p-2">
            <svg viewBox={`0 0 ${mW} ${mH}`} className="w-full h-auto block" role="img" aria-label="EV motor torque and power curves">
              {[0, 0.5, 1].map((f) => (
                <line
                  key={f}
                  x1={mPadL}
                  y1={mPadT + f * mInH}
                  x2={mPadL + mInW}
                  y2={mPadT + f * mInH}
                  stroke="#1E293B"
                  strokeWidth={1}
                />
              ))}
              <path d={motorTorquePath} fill="none" stroke="#38BDF8" strokeWidth={2.2} />
              <path d={motorPowerPath} fill="none" stroke="#F59E0B" strokeWidth={2.2} />
              <text x={mPadL + 4} y={mPadT + 11} fill="#38BDF8" fontSize={10} fontFamily="monospace">
                — Torque ({peakTorqueNm} Nm)
              </text>
              <text x={mPadL + 150} y={mPadT + 11} fill="#F59E0B" fontSize={10} fontFamily="monospace">
                — Power ({peakPowerKw} kW)
              </text>
              <text x={mPadL} y={mH - 8} fill="#64748B" fontSize={10} fontFamily="monospace">
                0 RPM
              </text>
              <text x={mPadL + mInW / 2} y={mH - 8} textAnchor="middle" fill="#64748B" fontSize={10} fontFamily="monospace">
                8,250 RPM
              </text>
              <text x={mPadL + mInW} y={mH - 8} textAnchor="end" fill="#64748B" fontSize={10} fontFamily="monospace">
                16,500 RPM
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Peak Power</span>
                <span className="font-mono text-white">{peakPowerKw} kW</span>
              </div>
              <input
                type="range"
                min={100}
                max={600}
                step={10}
                value={peakPowerKw}
                onChange={(e) => setPeakPowerKw(Number(e.target.value))}
                className="w-full accent-[#F59E0B]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Peak Torque</span>
                <span className="font-mono text-white">{peakTorqueNm} Nm</span>
              </div>
              <input
                type="range"
                min={200}
                max={1050}
                step={10}
                value={peakTorqueNm}
                onChange={(e) => setPeakTorqueNm(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Reduction Gear Ratio</span>
                <span className="font-mono text-white">{gearRatio.toFixed(1)}:1</span>
              </div>
              <input
                type="range"
                min={6.5}
                max={12.0}
                step={0.5}
                value={gearRatio}
                onChange={(e) => setGearRatio(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Ambient Temp</span>
                <span className="font-mono text-white">{motorAmbientC}°C</span>
              </div>
              <input
                type="range"
                min={10}
                max={52}
                step={1}
                value={motorAmbientC}
                onChange={(e) => setMotorAmbientC(Number(e.target.value))}
                className="w-full accent-[#F59E0B]"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-1">
            <div className="p-2 rounded bg-[#0B0F18] border border-[#1E293B]">
              <div className="text-[10px] text-slate-400">Wheel Force</div>
              <div className="text-white font-semibold">{motorRes.peakWheelForceN.toLocaleString()} N</div>
            </div>
            <div className="p-2 rounded bg-[#0B0F18] border border-[#1E293B]">
              <div className="text-[10px] text-slate-400">Peak Eff.</div>
              <div className="text-emerald-400 font-semibold">{motorRes.peakEfficiencyPct}%</div>
            </div>
            <div className="p-2 rounded bg-[#0B0F18] border border-[#1E293B]">
              <div className="text-[10px] text-slate-400">Thermal Derate</div>
              <div className={motorRes.thermalDeratingPct > 0 ? 'text-amber-400 font-semibold' : 'text-slate-300'}>
                -{motorRes.thermalDeratingPct}%
              </div>
            </div>
          </div>
        </section>

        {/* Module B: Quarter-Car Suspension Spring-Damper Simulator */}
        <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white">Quarter-Car Suspension Dynamics</h2>
              <p className="text-xs text-slate-400">
                2-DOF spring-damper & tire ODE response over Indian speed-breaker & pothole excitations.
              </p>
            </div>
            <div className="text-right font-mono tabular-nums text-xs shrink-0 whitespace-nowrap">
              <div className="text-emerald-400 font-semibold">Comfort {suspRes.comfortScore}/100</div>
              <div className="text-slate-400">ζ = {suspRes.dampingRatio} · {suspRes.naturalFreqHz} Hz</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['speed_breaker', 'Speed Breaker (+11 cm)'],
                ['deep_pothole', 'Deep Pothole (-12 cm)'],
                ['corrugated_asphalt', 'Corrugated Washboard'],
              ] as Array<[RoadBumpProfileId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setRoadProfile(id)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-md border cursor-pointer ${
                  roadProfile === id
                    ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                    : 'bg-[#0B0F18] border-[#1E293B] text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="bg-[#090D15] border border-[#1A2232] rounded-lg p-2">
            <svg viewBox={`0 0 ${sW} ${sH}`} className="w-full h-auto block" role="img" aria-label="Quarter-car suspension displacement oscilloscope">
              <line x1={mPadL} y1={sMidY} x2={mPadL + mInW} y2={sMidY} stroke="#334155" strokeDasharray="4 4" />
              <path d={roadPath} fill="none" stroke="#64748B" strokeWidth={1.6} strokeDasharray="4 3" />
              <path d={bodyPath} fill="none" stroke="#10B981" strokeWidth={2.2} />
              <text x={mPadL + 4} y={mPadT + 11} fill="#94A3B8" fontSize={10} fontFamily="monospace">
                -- Road Profile (cm)
              </text>
              <text x={mPadL + 155} y={mPadT + 11} fill="#10B981" fontSize={10} fontFamily="monospace">
                — Chassis Body Response (cm)
              </text>
              <text x={mPadL} y={sH - 8} fill="#64748B" fontSize={10} fontFamily="monospace">
                0.0s
              </text>
              <text x={mPadL + mInW} y={sH - 8} textAnchor="end" fill="#64748B" fontSize={10} fontFamily="monospace">
                {(suspRes.samples[suspRes.samples.length - 1]?.timeSec ?? 2.4).toFixed(1)}s
              </text>
            </svg>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Spring Stiffness (k)</span>
                <span className="font-mono text-white">{springStiffnessKNm} kN/m</span>
              </div>
              <input
                type="range"
                min={16}
                max={60}
                step={2}
                value={springStiffnessKNm}
                onChange={(e) => setSpringStiffnessKNm(Number(e.target.value))}
                className="w-full accent-[#10B981]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Damper (c)</span>
                <span className="font-mono text-white">{dampingCoeffNsM} N·s/m</span>
              </div>
              <input
                type="range"
                min={800}
                max={5500}
                step={100}
                value={dampingCoeffNsM}
                onChange={(e) => setDampingCoeffNsM(Number(e.target.value))}
                className="w-full accent-[#10B981]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Approach Speed</span>
                <span className="font-mono text-white">{suspSpeedKmh} km/h</span>
              </div>
              <input
                type="range"
                min={15}
                max={80}
                step={3}
                value={suspSpeedKmh}
                onChange={(e) => setSuspSpeedKmh(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            </label>
            <label className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Corner Sprung Mass</span>
                <span className="font-mono text-white">{sprungMassKg} kg</span>
              </div>
              <input
                type="range"
                min={320}
                max={680}
                step={20}
                value={sprungMassKg}
                onChange={(e) => setSprungMassKg(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums pt-1 text-slate-300">
            <span>Tuning: <strong className="text-white">{suspRes.dampingClassification}</strong></span>
            <span>Peak Body: {suspRes.peakBodyDisplacementCm} cm · Peak {suspRes.peakAccelG}g</span>
          </div>
        </section>
      </div>

      {/* Row 2: Vehicle Aerodynamics & Rolling Resistance Lab */}
      <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Vehicle Aerodynamics & Rolling Resistance Curve</h2>
            <p className="text-xs text-slate-400">
              Cubic velocity drag scaling (P_aero = 0.5 · ρ · Cd · A · v³) vs tyre rolling resistance across expressway speeds.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 font-mono tabular-nums text-xs">
            <span className="text-cyan-400">Aero Crossover: {aeroRes.crossoverSpeedKmh} km/h</span>
            <span className="text-white">100 km/h: {aeroRes.whPerKmAt100Kmh} Wh/km</span>
            <span className="text-amber-300">130 km/h: {aeroRes.whPerKmAt130Kmh} Wh/km</span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-8 bg-[#090D15] border border-[#1A2232] rounded-lg p-2">
            <svg viewBox={`0 0 ${mW} ${mH}`} className="w-full h-auto block" role="img" aria-label="Vehicle aerodynamic and total road-load power curve">
              {[0, 0.5, 1].map((f) => (
                <line
                  key={f}
                  x1={mPadL}
                  y1={mPadT + f * mInH}
                  x2={mPadL + mInW}
                  y2={mPadT + f * mInH}
                  stroke="#1E293B"
                  strokeWidth={1}
                />
              ))}
              <path d={totalPowerPath} fill="none" stroke="#F43F5E" strokeWidth={2.2} />
              <path d={aeroOnlyPath} fill="none" stroke="#38BDF8" strokeWidth={2.2} strokeDasharray="5 3" />
              <text x={mPadL + 4} y={mPadT + 11} fill="#F43F5E" fontSize={10} fontFamily="monospace">
                — Total Road Load Power (kW)
              </text>
              <text x={mPadL + 215} y={mPadT + 11} fill="#38BDF8" fontSize={10} fontFamily="monospace">
                -- Pure Aero Drag Power (kW)
              </text>
              <text x={mPadL} y={mH - 8} fill="#64748B" fontSize={10} fontFamily="monospace">
                20 km/h
              </text>
              <text x={mPadL + mInW / 2} y={mH - 8} textAnchor="middle" fill="#64748B" fontSize={10} fontFamily="monospace">
                100 km/h
              </text>
              <text x={mPadL + mInW} y={mH - 8} textAnchor="end" fill="#64748B" fontSize={10} fontFamily="monospace">
                180 km/h
              </text>
            </svg>
          </div>

          <div className="lg:col-span-4 space-y-3 text-xs">
            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Drag Coefficient (Cd)</span>
                <span className="font-mono text-white">{dragCoeffCd.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.19}
                max={0.44}
                step={0.01}
                value={dragCoeffCd}
                onChange={(e) => setDragCoeffCd(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Frontal Area (A)</span>
                <span className="font-mono text-white">{frontalAreaM2.toFixed(2)} m²</span>
              </div>
              <input
                type="range"
                min={2.0}
                max={3.4}
                step={0.05}
                value={frontalAreaM2}
                onChange={(e) => setFrontalAreaM2(Number(e.target.value))}
                className="w-full accent-[#38BDF8]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-400">Vehicle Mass</span>
                <span className="font-mono text-white">{vehicleMassKg} kg</span>
              </div>
              <input
                type="range"
                min={1400}
                max={2900}
                step={40}
                value={vehicleMassKg}
                onChange={(e) => setVehicleMassKg(Number(e.target.value))}
                className="w-full accent-[#F43F5E]"
              />
            </label>
            <div className="p-2.5 rounded-lg bg-[#0B0F18] border border-[#1E293B] text-[11px] text-slate-300 font-mono tabular-nums">
              At 100 km/h: <strong className="text-white">{aeroRes.powerAt100KmhKw} kW</strong> · At 130 km/h:{' '}
              <strong className="text-amber-300">{aeroRes.powerAt130KmhKw} kW</strong>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
