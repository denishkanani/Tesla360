import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pause, Play, RotateCcw, ShieldAlert } from 'lucide-react';
import {
  detectAvailableParkingSpaces,
  EGO_VEHICLE_DIMS,
  evaluateParkingClearances,
  evaluateParkingResult,
  PARKING_SCENARIOS,
  planAutonomousParkingTrajectory,
  type ParkingScenarioId,
  type VehiclePose,
} from '../../utils/autonomousParkingEngine';

export const AutonomousParkingSimulator: React.FC = () => {
  const [scenarioId, setScenarioId] = useState<ParkingScenarioId>('parallel_street');
  const [lateralBiasCm, setLateralBiasCm] = useState<number>(0);
  const [simSpeed, setSimSpeed] = useState<1 | 2>(1);
  const [running, setRunning] = useState<boolean>(false);
  const [hasStarted, setHasStarted] = useState<boolean>(false);
  const [waypointIdx, setWaypointIdx] = useState<number>(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const scenario = PARKING_SCENARIOS[scenarioId];

  const detectedSpaces = useMemo(
    () => detectAvailableParkingSpaces(scenario),
    [scenario]
  );

  const trajectory = useMemo(
    () => planAutonomousParkingTrajectory(scenario, lateralBiasCm / 100),
    [scenario, lateralBiasCm]
  );

  const targetBay = useMemo(
    () => scenario.bays.find((b) => b.id === scenario.targetBayId) ?? scenario.bays[0],
    [scenario]
  );

  const activeWaypoint = trajectory[Math.min(waypointIdx, trajectory.length - 1)] ?? trajectory[0];

  const currentPose: VehiclePose = useMemo(() => {
    const isFinished = waypointIdx >= trajectory.length - 1 && hasStarted;
    return {
      x: activeWaypoint.x,
      y: activeWaypoint.y,
      headingRad: activeWaypoint.headingRad,
      steerRad: isFinished ? 0 : activeWaypoint.steerRad,
      gear: !hasStarted || isFinished ? 'P' : activeWaypoint.gear,
      speedMps: !running || isFinished ? 0 : activeWaypoint.gear === 'R' ? -1.2 : 1.7,
    };
  }, [activeWaypoint, waypointIdx, trajectory.length, hasStarted, running]);

  const gearShifts = useMemo(() => {
    let shifts = 0;
    for (let i = 1; i <= Math.min(waypointIdx, trajectory.length - 1); i++) {
      if (trajectory[i].gear !== trajectory[i - 1].gear) shifts += 1;
    }
    return shifts;
  }, [trajectory, waypointIdx]);

  const clearance = useMemo(
    () => evaluateParkingClearances(currentPose, scenario.obstacles),
    [currentPose, scenario.obstacles]
  );

  const progress = trajectory.length > 1 ? waypointIdx / (trajectory.length - 1) : 0;

  const quality = useMemo(
    () =>
      evaluateParkingResult({
        pose: currentPose,
        targetBay,
        clearance,
        progress,
        gearShifts,
        hasStarted,
      }),
    [currentPose, targetBay, clearance, progress, gearShifts, hasStarted]
  );

  // Advance along planned Ackermann trajectory when running
  useEffect(() => {
    if (!running) return;
    if (clearance.collisionDetected || waypointIdx >= trajectory.length - 1) {
      setRunning(false);
      return;
    }
    const msPerStep = simSpeed === 2 ? 32 : 65;
    const timer = window.setInterval(() => {
      setWaypointIdx((idx) => {
        if (idx >= trajectory.length - 1) {
          setRunning(false);
          return trajectory.length - 1;
        }
        return idx + 1;
      });
    }, msPerStep);
    return () => window.clearInterval(timer);
  }, [running, simSpeed, trajectory.length, clearance.collisionDetected, waypointIdx]);

  const handleChangeScenario = (nextId: ParkingScenarioId) => {
    setRunning(false);
    setHasStarted(false);
    setWaypointIdx(0);
    setLateralBiasCm(0);
    setScenarioId(nextId);
  };

  const handleStartToggle = () => {
    if (waypointIdx >= trajectory.length - 1 || clearance.collisionDetected) {
      setWaypointIdx(0);
      setHasStarted(true);
      setRunning(true);
      return;
    }
    setHasStarted(true);
    setRunning((r) => !r);
  };

  const handleReset = () => {
    setRunning(false);
    setHasStarted(false);
    setWaypointIdx(0);
  };

  // Render crisp engineering top-down CAD/Robotics parking viewport
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    const pad = 26;
    const scaleX = (cw - pad * 2) / scenario.worldWidthM;
    const scaleY = (ch - pad * 2) / scenario.worldHeightM;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (cw - scenario.worldWidthM * scale) / 2;
    const offsetY = (ch - scenario.worldHeightM * scale) / 2;

    const toPx = (wx: number, wy: number) => ({
      x: offsetX + wx * scale,
      y: offsetY + wy * scale,
    });

    // Asphalt stage background
    ctx.fillStyle = '#0A0F18';
    ctx.fillRect(0, 0, cw, ch);

    // 1-meter CAD metric grid
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.28)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= scenario.worldWidthM; x += 1) {
      const p0 = toPx(x, 0);
      const p1 = toPx(x, scenario.worldHeightM);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    for (let y = 0; y <= scenario.worldHeightM; y += 1) {
      const p0 = toPx(0, y);
      const p1 = toPx(scenario.worldWidthM, y);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }

    // Draw Parking Bays (detected available vs occupied)
    scenario.bays.forEach((bay) => {
      const detected = detectedSpaces.find((d) => d.bayId === bay.id);
      const isAvail = detected?.status === 'available';
      const center = toPx(bay.x, bay.y);
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.rotate(bay.headingRad);
      const bl = bay.length * scale;
      const bw = bay.width * scale;

      ctx.fillStyle = isAvail ? 'rgba(16, 185, 129, 0.14)' : 'rgba(30, 41, 59, 0.35)';
      ctx.fillRect(-bl / 2, -bw / 2, bl, bw);

      ctx.strokeStyle = isAvail ? '#10B981' : '#475569';
      ctx.lineWidth = isAvail ? 2 : 1.25;
      ctx.setLineDash(isAvail ? [6, 4] : []);
      ctx.strokeRect(-bl / 2, -bw / 2, bl, bw);
      ctx.setLineDash([]);

      ctx.fillStyle = isAvail ? '#6EE7B7' : '#94A3B8';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(bay.label, 0, isAvail ? 4 : -bw / 2 - 6);
      ctx.restore();
    });

    // Draw Obstacles (curbs, pillars, parked vehicles)
    scenario.obstacles.forEach((obs) => {
      const center = toPx(obs.x, obs.y);
      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.rotate(obs.headingRad);
      const ol = obs.length * scale;
      const ow = obs.width * scale;

      if (obs.kind === 'curb') {
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(-ol / 2, -ow / 2, ol, ow);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-ol / 2, -ow / 2, ol, ow);
      } else if (obs.kind === 'pillar') {
        ctx.fillStyle = '#475569';
        ctx.fillRect(-ol / 2, -ow / 2, ol, ow);
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.strokeRect(-ol / 2, -ow / 2, ol, ow);
      } else {
        // Parked vehicle top-down silhouette
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.roundRect(-ol / 2, -ow / 2, ol, ow, 7);
        ctx.fill();
        ctx.strokeStyle = '#64748B';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Cabin greenhouse
        ctx.fillStyle = '#0F172A';
        ctx.beginPath();
        ctx.roundRect(-ol * 0.24, -ow * 0.36, ol * 0.48, ow * 0.72, 4);
        ctx.fill();

        // Taillights & headlights
        ctx.fillStyle = '#991B1B';
        ctx.fillRect(-ol / 2 + 1, -ow * 0.36, 3, ow * 0.22);
        ctx.fillRect(-ol / 2 + 1, ow * 0.14, 3, ow * 0.22);
      }
      ctx.restore();
    });

    // Draw Planned Ackermann Trajectory (Drive = cyan, Reverse = amber)
    for (let i = 1; i < trajectory.length; i++) {
      const p0 = toPx(trajectory[i - 1].x, trajectory[i - 1].y);
      const p1 = toPx(trajectory[i].x, trajectory[i].y);
      const isDone = i <= waypointIdx;
      ctx.strokeStyle =
        trajectory[i].gear === 'R'
          ? isDone
            ? '#F59E0B'
            : 'rgba(245, 158, 11, 0.5)'
          : isDone
          ? '#38BDF8'
          : 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = isDone ? 3 : 2;
      ctx.setLineDash(isDone ? [] : [5, 4]);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Draw Ego EV + Articulated Front Wheels + Ultrasonic Perimeter Arcs
    const egoPx = toPx(currentPose.x, currentPose.y);
    ctx.save();
    ctx.translate(egoPx.x, egoPx.y);
    ctx.rotate(currentPose.headingRad);

    const el = EGO_VEHICLE_DIMS.lengthM * scale;
    const ew = EGO_VEHICLE_DIMS.widthM * scale;

    // Ultrasonic proximity glow rings
    const zoneColor = (m: number) =>
      m < 0.35 ? 'rgba(244, 63, 94, 0.8)' : m < 0.75 ? 'rgba(245, 158, 11, 0.75)' : 'rgba(16, 185, 129, 0.45)';

    // Front ultrasonic arc
    ctx.strokeStyle = zoneColor(
      Math.min(clearance.zones.frontLeftM, clearance.zones.frontCenterM, clearance.zones.frontRightM)
    );
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(el * 0.35, 0, ew * 0.72, -0.75, 0.75);
    ctx.stroke();

    // Rear ultrasonic arc
    ctx.strokeStyle = zoneColor(
      Math.min(clearance.zones.rearLeftM, clearance.zones.rearCenterM, clearance.zones.rearRightM)
    );
    ctx.beginPath();
    ctx.arc(-el * 0.35, 0, ew * 0.72, Math.PI - 0.75, Math.PI + 0.75);
    ctx.stroke();

    // 4 wheels (front two articulated by currentPose.steerRad)
    const wheelW = 0.68 * scale;
    const wheelH = 0.24 * scale;
    const axleX = (EGO_VEHICLE_DIMS.wheelbaseM / 2) * scale;
    const trackY = ew * 0.47;

    const drawWheel = (wx: number, wy: number, angle: number) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(angle);
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1;
      ctx.fillRect(-wheelW / 2, -wheelH / 2, wheelW, wheelH);
      ctx.strokeRect(-wheelW / 2, -wheelH / 2, wheelW, wheelH);
      ctx.restore();
    };
    drawWheel(axleX, -trackY, currentPose.steerRad);
    drawWheel(axleX, trackY, currentPose.steerRad);
    drawWheel(-axleX, -trackY, 0);
    drawWheel(-axleX, trackY, 0);

    // Ego body shell
    ctx.fillStyle = clearance.collisionDetected ? '#991B1B' : '#0EA5E9';
    ctx.beginPath();
    ctx.roundRect(-el / 2, -ew / 2, el, ew, 9);
    ctx.fill();
    ctx.strokeStyle = clearance.collisionDetected ? '#FCA5A5' : '#E0F2FE';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Panoramic roof glass
    ctx.fillStyle = '#082F49';
    ctx.beginPath();
    ctx.roundRect(-el * 0.28, -ew * 0.36, el * 0.52, ew * 0.72, 6);
    ctx.fill();

    // LED headlights & brake lights
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(el / 2 - 3, -ew * 0.38, 3, ew * 0.2);
    ctx.fillRect(el / 2 - 3, ew * 0.18, 3, ew * 0.2);
    ctx.fillStyle = currentPose.gear === 'R' ? '#FDE047' : '#F43F5E';
    ctx.fillRect(-el / 2, -ew * 0.38, 3, ew * 0.2);
    ctx.fillRect(-el / 2, ew * 0.18, 3, ew * 0.2);

    ctx.restore();
  }, [scenario, detectedSpaces, trajectory, waypointIdx, currentPose, clearance]);

  const steerDeg = Number(((currentPose.steerRad * 180) / Math.PI).toFixed(1));

  return (
    <div className="space-y-4" data-testid="autonomous-parking-sim">
      {/* Top Scenario Switcher + Playback Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[#101520] border border-[#1E293B] rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Parking maneuver scenarios">
          {Object.values(PARKING_SCENARIOS).map((sc) => (
            <button
              key={sc.id}
              type="button"
              onClick={() => handleChangeScenario(sc.id)}
              aria-pressed={scenarioId === sc.id}
              data-testid={`parking-scenario-${sc.id}`}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                scenarioId === sc.id
                  ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                  : 'bg-[#0B0F18] border-[#1E293B] text-slate-300 hover:text-white'
              }`}
            >
              {sc.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleStartToggle}
            data-testid="parking-start-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg cursor-pointer"
          >
            {running ? <Pause className="w-3.5 h-3.5" aria-hidden="true" /> : <Play className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>
              {running
                ? 'Pause Maneuver'
                : waypointIdx >= trajectory.length - 1
                ? 'Replay Auto-Park'
                : 'Start Auto-Park'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSimSpeed((s) => (s === 1 ? 2 : 1))}
            className="px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#0B0F18] border border-[#263248] text-slate-200 rounded-lg cursor-pointer"
          >
            {simSpeed}x Speed
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs bg-[#0B0F18] hover:bg-[#161E2E] border border-[#263248] text-slate-300 rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {/* Measurable Results KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5" data-testid="parking-kpi-strip">
        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-3">
          <div className="text-[11px] text-slate-400">Maneuver Status</div>
          <div
            className={`mt-1 text-sm font-semibold ${
              quality.status === 'parked_success'
                ? 'text-emerald-400'
                : quality.status === 'collision_abort'
                ? 'text-rose-400'
                : 'text-cyan-400'
            }`}
            data-testid="parking-status-value"
          >
            {quality.status === 'parked_success'
              ? `Parked · ${quality.precisionScore}/100`
              : quality.status === 'collision_abort'
              ? 'Collision Abort'
              : quality.status === 'in_progress'
              ? `Active · ${Math.round(progress * 100)}%`
              : 'Bay Detected'}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 truncate">{activeWaypoint.phaseLabel}</div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-3">
          <div className="text-[11px] text-slate-400">Lateral Error</div>
          <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-white">
            ±{quality.lateralErrorCm} cm
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
            Long. ±{quality.longitudinalErrorCm} cm
          </div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-3">
          <div className="text-[11px] text-slate-400">Heading Alignment</div>
          <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-white">
            {quality.headingErrorDeg}°
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Target ≤ 3.0°</div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-3">
          <div className="text-[11px] text-slate-400">Min Clearance</div>
          <div
            className={`mt-1 text-lg font-mono tabular-nums font-semibold ${
              clearance.collisionDetected
                ? 'text-rose-400'
                : clearance.minClearanceMeters < 0.35
                ? 'text-amber-400'
                : 'text-emerald-400'
            }`}
          >
            {Math.round(clearance.minClearanceMeters * 100)} cm
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">OBB SAT exact</div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-3">
          <div className="text-[11px] text-slate-400">Front Steer Angle</div>
          <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-cyan-400">
            {steerDeg > 0 ? `+${steerDeg}°` : `${steerDeg}°`}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">Max ±34.0° Ackermann</div>
        </div>

        <div className="bg-[#101520] border border-[#1E293B] rounded-xl p-3">
          <div className="text-[11px] text-slate-400">Gear & Shifts</div>
          <div className="mt-1 text-lg font-mono tabular-nums font-semibold text-white">
            {currentPose.gear} <span className="text-xs text-slate-400">({gearShifts} shifts)</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5 font-mono tabular-nums">
            {Math.abs(currentPose.speedMps * 3.6).toFixed(1)} km/h
          </div>
        </div>
      </div>

      {/* Main CAD Canvas + Telemetry Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 bg-[#0A0F18] border border-[#1E293B] rounded-xl overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#1E293B] bg-[#0F1522] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-white">
              2D Ackermann Kinematic & Ultrasonic Clearance Stage
            </span>
            <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono">
              <span className="text-cyan-400">— Drive (D)</span>
              <span className="text-amber-400">— Reverse (R)</span>
              <span className="text-emerald-400">- - Detected Bay</span>
            </div>
          </div>

          <div className="p-2">
            <canvas
              ref={canvasRef}
              width={860}
              height={460}
              className="w-full h-auto block rounded-lg"
              aria-label="Autonomous parking kinematic trajectory and clearance simulation canvas"
            />
          </div>

          {/* Collision / Completion Banner */}
          <div
            className={`px-3.5 py-2.5 border-t flex items-center justify-between gap-2 text-xs ${
              clearance.collisionDetected
                ? 'bg-rose-950/45 border-rose-500/40 text-rose-200'
                : quality.status === 'parked_success'
                ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-200'
                : 'bg-[#0F1522] border-[#1E293B] text-slate-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {clearance.collisionDetected ? (
                <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              ) : quality.status === 'parked_success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
              )}
              <span>{quality.summary}</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
              Pos ({currentPose.x.toFixed(1)}m, {currentPose.y.toFixed(1)}m)
            </span>
          </div>
        </div>

        {/* Right Engineering Controls & Sensor Sectors */}
        <aside className="lg:col-span-4 space-y-4">
          {/* Perturbation & Manual Stepper */}
          <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Path Planner & Perturbation Test
            </h2>
            <p className="text-xs text-slate-400">{scenario.description}</p>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Target Lateral Bias (Test Tight Margins)</span>
                <span className="font-mono tabular-nums text-cyan-400">
                  {lateralBiasCm > 0 ? `+${lateralBiasCm}` : lateralBiasCm} cm
                </span>
              </div>
              <input
                type="range"
                min={-32}
                max={32}
                step={4}
                value={lateralBiasCm}
                onChange={(e) => {
                  setRunning(false);
                  setLateralBiasCm(Number(e.target.value));
                }}
                className="w-full accent-[#3B82F6]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300">Manual Trajectory Scrub</span>
                <span className="font-mono tabular-nums text-white">
                  {waypointIdx}/{trajectory.length - 1}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(1, trajectory.length - 1)}
                step={1}
                value={waypointIdx}
                onChange={(e) => {
                  setRunning(false);
                  setHasStarted(true);
                  setWaypointIdx(Number(e.target.value));
                }}
                className="w-full accent-[#10B981]"
              />
            </label>
          </section>

          {/* Detected Parking Spaces */}
          <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Detected Parking Bays
            </h2>
            <div className="space-y-1.5">
              {detectedSpaces.map((sp) => (
                <div
                  key={sp.bayId}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0B0F18] border border-[#1E293B] text-xs"
                >
                  <div>
                    <div className="font-medium text-white">{sp.label}</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      +{sp.lengthClearanceM}m L · +{sp.widthClearanceM}m W
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-mono font-semibold ${
                      sp.status === 'available'
                        ? 'text-emerald-400'
                        : sp.status === 'too_tight'
                        ? 'text-amber-400'
                        : 'text-slate-500'
                    }`}
                  >
                    {sp.status === 'available'
                      ? `OPEN ${sp.confidencePct}%`
                      : sp.status === 'too_tight'
                      ? 'TOO TIGHT'
                      : 'OCCUPIED'}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* 8-Sector Ultrasonic Clearance Matrix */}
          <section className="bg-[#101520] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                360° Ultrasonic Clearance (m)
              </h2>
              <span className="text-[11px] text-slate-400">{clearance.warningLevel.toUpperCase()}</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono tabular-nums">
              {[
                ['Front Left', clearance.zones.frontLeftM],
                ['Front Right', clearance.zones.frontRightM],
                ['Front Center', clearance.zones.frontCenterM],
                ['Rear Center', clearance.zones.rearCenterM],
                ['Left Side', clearance.zones.leftSideM],
                ['Right Side', clearance.zones.rightSideM],
                ['Rear Left', clearance.zones.rearLeftM],
                ['Rear Right', clearance.zones.rearRightM],
              ].map(([lbl, val]) => {
                const dist = Number(val);
                return (
                  <div
                    key={String(lbl)}
                    className="flex items-center justify-between px-2 py-1.5 rounded bg-[#0B0F18] border border-[#1E293B]"
                  >
                    <span className="text-slate-400">{lbl}</span>
                    <span
                      className={
                        dist < 0.35
                          ? 'text-rose-400 font-semibold'
                          : dist < 0.75
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                      }
                    >
                      {dist.toFixed(2)}m
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
