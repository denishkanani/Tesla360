export type ParkingScenarioId = 'parallel_street' | 'perpendicular_bay' | 'angled_45_plaza';

export interface VehiclePose {
  x: number; // meters, world X
  y: number; // meters, world Y
  headingRad: number; // radians, 0 = +X
  steerRad: number; // front wheel angle in radians
  gear: 'P' | 'D' | 'R';
  speedMps: number;
}

export interface ObstacleBox {
  id: string;
  label: string;
  x: number; // center X (m)
  y: number; // center Y (m)
  length: number; // along heading (m)
  width: number; // perpendicular to heading (m)
  headingRad: number;
  kind: 'parked_car' | 'curb' | 'pillar';
}

export interface ParkingBay {
  id: string;
  label: string;
  x: number;
  y: number;
  length: number;
  width: number;
  headingRad: number;
  occupied: boolean;
}

export interface DetectedParkingSpace {
  bayId: string;
  label: string;
  status: 'available' | 'occupied' | 'too_tight';
  lengthClearanceM: number;
  widthClearanceM: number;
  confidencePct: number;
  targetPose: { x: number; y: number; headingRad: number };
}

export interface TrajectoryWaypoint {
  x: number;
  y: number;
  headingRad: number;
  steerRad: number;
  gear: 'D' | 'R';
  phaseLabel: string;
  progress: number; // 0..1
}

export interface ParkingClearanceReport {
  collisionDetected: boolean;
  collidingObstacleLabel: string | null;
  minClearanceMeters: number;
  zones: {
    frontLeftM: number;
    frontCenterM: number;
    frontRightM: number;
    rearLeftM: number;
    rearCenterM: number;
    rearRightM: number;
    leftSideM: number;
    rightSideM: number;
  };
  warningLevel: 'clear' | 'caution' | 'critical';
  warningText: string;
}

export interface ParkingQualityMetrics {
  status: 'scanning' | 'in_progress' | 'parked_success' | 'collision_abort';
  lateralErrorCm: number;
  longitudinalErrorCm: number;
  headingErrorDeg: number;
  minClearanceCm: number;
  precisionScore: number; // 0..100
  gearShifts: number;
  summary: string;
}

export interface ParkingScenarioConfig {
  id: ParkingScenarioId;
  label: string;
  description: string;
  worldWidthM: number;
  worldHeightM: number;
  startPose: VehiclePose;
  bays: ParkingBay[];
  obstacles: ObstacleBox[];
  targetBayId: string;
}

export const EGO_VEHICLE_DIMS = {
  lengthM: 4.68,
  widthM: 1.88,
  wheelbaseM: 2.85,
  maxSteerRad: (34 * Math.PI) / 180,
};

export const PARKING_SCENARIOS: Record<ParkingScenarioId, ParkingScenarioConfig> = {
  parallel_street: {
    id: 'parallel_street',
    label: 'Parallel Curbside Bay',
    description: 'Tight urban parallel pocket between two parked sedans along a 6.4m kerb bay.',
    worldWidthM: 28,
    worldHeightM: 14,
    startPose: {
      x: 5.5,
      y: 5.2,
      headingRad: 0,
      steerRad: 0,
      gear: 'D',
      speedMps: 0,
    },
    targetBayId: 'bay-p2',
    bays: [
      { id: 'bay-p1', label: 'Slot P1', x: 7.4, y: 9.8, length: 6.0, width: 2.45, headingRad: 0, occupied: true },
      { id: 'bay-p2', label: 'Slot P2 (Open)', x: 14.2, y: 9.8, length: 6.4, width: 2.45, headingRad: 0, occupied: false },
      { id: 'bay-p3', label: 'Slot P3', x: 21.0, y: 9.8, length: 6.0, width: 2.45, headingRad: 0, occupied: true },
    ],
    obstacles: [
      { id: 'obs-car-1', label: 'Parked SUV (Rear)', x: 7.4, y: 9.8, length: 4.75, width: 1.92, headingRad: 0, kind: 'parked_car' },
      { id: 'obs-car-2', label: 'Parked Sedan (Front)', x: 21.0, y: 9.8, length: 4.65, width: 1.88, headingRad: 0, kind: 'parked_car' },
      { id: 'obs-curb-top', label: 'Footpath Curb', x: 14.0, y: 12.1, length: 28, width: 1.2, headingRad: 0, kind: 'curb' },
      { id: 'obs-curb-bot', label: 'Opposite Median', x: 14.0, y: 1.2, length: 28, width: 1.0, headingRad: 0, kind: 'curb' },
    ],
  },
  perpendicular_bay: {
    id: 'perpendicular_bay',
    label: '90° Reverse Mall Bay',
    description: 'Reverse perpendicular park into a 2.65m basement mall slot flanked by EVs & concrete pillar.',
    worldWidthM: 28,
    worldHeightM: 16,
    startPose: {
      x: 5.2,
      y: 5.1,
      headingRad: 0,
      steerRad: 0,
      gear: 'D',
      speedMps: 0,
    },
    targetBayId: 'bay-r3',
    bays: [
      { id: 'bay-r1', label: 'Bay B1', x: 8.6, y: 11.4, length: 5.4, width: 2.65, headingRad: -Math.PI / 2, occupied: true },
      { id: 'bay-r2', label: 'Bay B2', x: 11.5, y: 11.4, length: 5.4, width: 2.65, headingRad: -Math.PI / 2, occupied: true },
      { id: 'bay-r3', label: 'Bay B3 (Open)', x: 14.4, y: 11.4, length: 5.5, width: 2.75, headingRad: -Math.PI / 2, occupied: false },
      { id: 'bay-r4', label: 'Bay B4', x: 17.3, y: 11.4, length: 5.4, width: 2.65, headingRad: -Math.PI / 2, occupied: true },
    ],
    obstacles: [
      { id: 'obs-r1', label: 'Parked Crossover B1', x: 8.6, y: 11.4, length: 4.55, width: 1.88, headingRad: -Math.PI / 2, kind: 'parked_car' },
      { id: 'obs-r2', label: 'Parked Hatchback B2', x: 11.45, y: 11.4, length: 4.35, width: 1.82, headingRad: -Math.PI / 2, kind: 'parked_car' },
      { id: 'obs-r4', label: 'Parked EV SUV B4', x: 17.35, y: 11.4, length: 4.65, width: 1.9, headingRad: -Math.PI / 2, kind: 'parked_car' },
      { id: 'obs-pillar', label: 'Concrete Pillar', x: 20.4, y: 11.4, length: 0.9, width: 0.9, headingRad: 0, kind: 'pillar' },
      { id: 'obs-back-wall', label: 'Basement Rear Wall', x: 14.0, y: 14.9, length: 28, width: 1.0, headingRad: 0, kind: 'curb' },
      { id: 'obs-front-curb', label: 'Aisle Guardrail', x: 14.0, y: 1.1, length: 28, width: 0.9, headingRad: 0, kind: 'curb' },
    ],
  },
  angled_45_plaza: {
    id: 'angled_45_plaza',
    label: '45° Angled Charging Plaza',
    description: 'Forward diagonal entry into a 45° fast-charging bay with adjacent occupied stalls.',
    worldWidthM: 28,
    worldHeightM: 15,
    startPose: {
      x: 4.6,
      y: 4.8,
      headingRad: 0,
      steerRad: 0,
      gear: 'D',
      speedMps: 0,
    },
    targetBayId: 'bay-a2',
    bays: [
      { id: 'bay-a1', label: 'Charger A1', x: 10.2, y: 10.6, length: 5.5, width: 2.7, headingRad: Math.PI / 4, occupied: true },
      { id: 'bay-a2', label: 'Charger A2 (Open)', x: 14.2, y: 10.6, length: 5.6, width: 2.75, headingRad: Math.PI / 4, occupied: false },
      { id: 'bay-a3', label: 'Charger A3', x: 18.2, y: 10.6, length: 5.5, width: 2.7, headingRad: Math.PI / 4, occupied: true },
    ],
    obstacles: [
      { id: 'obs-a1', label: 'Charging EV A1', x: 10.2, y: 10.6, length: 4.55, width: 1.86, headingRad: Math.PI / 4, kind: 'parked_car' },
      { id: 'obs-a3', label: 'Charging EV A3', x: 18.2, y: 10.6, length: 4.6, width: 1.88, headingRad: Math.PI / 4, kind: 'parked_car' },
      { id: 'obs-chg-wall', label: 'Charger Pedestal Curb', x: 14.0, y: 14.1, length: 28, width: 1.0, headingRad: 0, kind: 'curb' },
      { id: 'obs-aisle-wall', label: 'Plaza Divider', x: 14.0, y: 1.0, length: 28, width: 0.9, headingRad: 0, kind: 'curb' },
    ],
  },
};

export function normalizeAngleRad(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Pure Ackermann bicycle-model step.
 */
export function stepVehicleKinematics(
  pose: VehiclePose,
  input: { speedMps: number; steerRad: number; dtSec: number }
): VehiclePose {
  const dt = Math.max(0.005, Math.min(0.25, input.dtSec));
  const steer = Math.max(
    -EGO_VEHICLE_DIMS.maxSteerRad,
    Math.min(EGO_VEHICLE_DIMS.maxSteerRad, input.steerRad)
  );
  const v = Math.max(-4.5, Math.min(6.0, input.speedMps));
  const angularVel = (v / EGO_VEHICLE_DIMS.wheelbaseM) * Math.tan(steer);

  const nextHeading = normalizeAngleRad(pose.headingRad + angularVel * dt);
  const midHeading = pose.headingRad + (angularVel * dt) / 2;
  const nextX = pose.x + v * Math.cos(midHeading) * dt;
  const nextY = pose.y + v * Math.sin(midHeading) * dt;

  return {
    x: Number(nextX.toFixed(4)),
    y: Number(nextY.toFixed(4)),
    headingRad: Number(nextHeading.toFixed(5)),
    steerRad: Number(steer.toFixed(4)),
    gear: Math.abs(v) < 0.02 ? 'P' : v > 0 ? 'D' : 'R',
    speedMps: Number(v.toFixed(3)),
  };
}

export function getBoxCorners(box: {
  x: number;
  y: number;
  length: number;
  width: number;
  headingRad: number;
}): Array<{ x: number; y: number }> {
  const c = Math.cos(box.headingRad);
  const s = Math.sin(box.headingRad);
  const hl = box.length / 2;
  const hw = box.width / 2;
  return [
    { x: box.x + hl * c - hw * s, y: box.y + hl * s + hw * c }, // Front-Right / Left depending on axis
    { x: box.x + hl * c + hw * s, y: box.y + hl * s - hw * c },
    { x: box.x - hl * c + hw * s, y: box.y - hl * s - hw * c },
    { x: box.x - hl * c - hw * s, y: box.y - hl * s + hw * c },
  ];
}

function projectPoly(pts: Array<{ x: number; y: number }>, axis: { x: number; y: number }): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of pts) {
    const proj = p.x * axis.x + p.y * axis.y;
    if (proj < min) min = proj;
    if (proj > max) max = proj;
  }
  return [min, max];
}

function getBoxAxes(pts: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  const axes: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 2; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    axes.push({ x: -dy / len, y: dx / len });
  }
  return axes;
}

/**
 * Exact Separating Axis Theorem (SAT) distance between two oriented rectangles.
 * Returns 0 if overlapping, or positive minimum separation distance in meters.
 */
export function computeObbSeparationMeters(
  a: { x: number; y: number; length: number; width: number; headingRad: number },
  b: { x: number; y: number; length: number; width: number; headingRad: number }
): number {
  const polyA = getBoxCorners(a);
  const polyB = getBoxCorners(b);
  const axes = [...getBoxAxes(polyA), ...getBoxAxes(polyB)];

  let maxGap = -Infinity;
  for (const axis of axes) {
    const [minA, maxA] = projectPoly(polyA, axis);
    const [minB, maxB] = projectPoly(polyB, axis);
    const gap = Math.max(minB - maxA, minA - maxB);
    if (gap > maxGap) maxGap = gap;
  }
  return maxGap <= 0 ? 0 : maxGap;
}

export function detectAvailableParkingSpaces(
  scenario: ParkingScenarioConfig
): DetectedParkingSpace[] {
  return scenario.bays.map((bay) => {
    const lengthClearanceM = Number((bay.length - EGO_VEHICLE_DIMS.lengthM).toFixed(2));
    const widthClearanceM = Number((bay.width - EGO_VEHICLE_DIMS.widthM).toFixed(2));
    const obstacleInside = scenario.obstacles.some(
      (obs) =>
        obs.kind !== 'curb' &&
        computeObbSeparationMeters(
          { x: bay.x, y: bay.y, length: bay.length * 0.75, width: bay.width * 0.75, headingRad: bay.headingRad },
          obs
        ) === 0
    );
    const fits =
      scenario.id === 'parallel_street'
        ? lengthClearanceM >= 0.85 && widthClearanceM >= 0.35
        : lengthClearanceM >= 0.45 && widthClearanceM >= 0.55;

    const status: DetectedParkingSpace['status'] =
      bay.occupied || obstacleInside ? 'occupied' : fits ? 'available' : 'too_tight';

    return {
      bayId: bay.id,
      label: bay.label,
      status,
      lengthClearanceM,
      widthClearanceM,
      confidencePct: status === 'available' ? 96 : 94,
      targetPose: {
        x: bay.x,
        y: bay.y,
        headingRad: bay.headingRad,
      },
    };
  });
}

function cubicHermite(p0: number, p1: number, m0: number, m1: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * p0 +
    (t3 - 2 * t2 + t) * m0 +
    (-2 * t3 + 3 * t2) * p1 +
    (t3 - t2) * m1
  );
}

function sampleSmoothSegment(params: {
  start: { x: number; y: number; headingRad: number };
  end: { x: number; y: number; headingRad: number };
  gear: 'D' | 'R';
  phaseLabel: string;
  steps: number;
  tangentScale?: number;
}): Array<Omit<TrajectoryWaypoint, 'progress'>> {
  const { start, end, gear, phaseLabel, steps, tangentScale = 0.85 } = params;
  const dist = Math.hypot(end.x - start.x, end.y - start.y);
  const dir = gear === 'D' ? 1 : -1;
  const mLen = Math.max(1.2, dist * tangentScale);
  const m0x = Math.cos(start.headingRad) * mLen * dir;
  const m0y = Math.sin(start.headingRad) * mLen * dir;
  const m1x = Math.cos(end.headingRad) * mLen * dir;
  const m1y = Math.sin(end.headingRad) * mLen * dir;

  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: cubicHermite(start.x, end.x, m0x, m1x, t),
      y: cubicHermite(start.y, end.y, m0y, m1y, t),
    });
  }

  return pts.map((pt, i) => {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tangentAngle = Math.atan2(next.y - prev.y, next.x - prev.x);
    if (gear === 'R') tangentAngle = normalizeAngleRad(tangentAngle + Math.PI);
    const headingRad =
      i === 0
        ? start.headingRad
        : i === pts.length - 1
        ? end.headingRad
        : normalizeAngleRad(tangentAngle);

    // Estimate Ackermann steering angle from discrete heading curvature
    let steerRad = 0;
    if (i > 0 && i < pts.length - 1) {
      const ds = Math.max(0.05, Math.hypot(next.x - prev.x, next.y - prev.y));
      const aPrev = Math.atan2(pt.y - prev.y, pt.x - prev.x);
      const aNext = Math.atan2(next.y - pt.y, next.x - pt.x);
      const dTheta = normalizeAngleRad(aNext - aPrev);
      const curvature = dTheta / (ds * 0.5);
      const rawSteer = Math.atan(EGO_VEHICLE_DIMS.wheelbaseM * curvature) * (gear === 'R' ? -1 : 1);
      steerRad = Math.max(
        -EGO_VEHICLE_DIMS.maxSteerRad,
        Math.min(EGO_VEHICLE_DIMS.maxSteerRad, rawSteer)
      );
    }

    return {
      x: Number(pt.x.toFixed(3)),
      y: Number(pt.y.toFixed(3)),
      headingRad: Number(headingRad.toFixed(4)),
      steerRad: Number(steerRad.toFixed(4)),
      gear,
      phaseLabel,
    };
  });
}

/**
 * Generates a kinematically smooth multi-phase autonomous parking trajectory
 * (Approach -> Reverse/Entry Arc -> Final Alignment) targeting the open bay.
 */
export function planAutonomousParkingTrajectory(
  scenario: ParkingScenarioConfig,
  lateralOffsetBiasM = 0
): TrajectoryWaypoint[] {
  const targetBay = scenario.bays.find((b) => b.id === scenario.targetBayId) ?? scenario.bays[0];
  const start = {
    x: scenario.startPose.x,
    y: scenario.startPose.y,
    headingRad: scenario.startPose.headingRad,
  };
  const bias = Math.max(-0.35, Math.min(0.35, lateralOffsetBiasM));

  let rawWaypoints: Array<Omit<TrajectoryWaypoint, 'progress'>> = [];

  if (scenario.id === 'parallel_street') {
    // Phase 1: Pull forward alongside front parked car
    const stage1 = { x: targetBay.x + 5.8, y: 6.1, headingRad: 0 };
    // Phase 2: S-curve reverse pocket entry
    const stage2 = { x: targetBay.x - 0.55, y: targetBay.y + bias, headingRad: 0 };
    // Phase 3: Small forward centering trim
    const finalPose = { x: targetBay.x, y: targetBay.y + bias, headingRad: 0 };

    rawWaypoints = [
      ...sampleSmoothSegment({
        start,
        end: stage1,
        gear: 'D',
        phaseLabel: 'Phase 1 · Scan & Align Beside Front Vehicle',
        steps: 34,
        tangentScale: 0.6,
      }),
      ...sampleSmoothSegment({
        start: stage1,
        end: stage2,
        gear: 'R',
        phaseLabel: 'Phase 2 · Reverse S-Curve Pocket Entry',
        steps: 46,
        tangentScale: 0.92,
      }).slice(1),
      ...sampleSmoothSegment({
        start: stage2,
        end: finalPose,
        gear: 'D',
        phaseLabel: 'Phase 3 · Final Longitudinal Centering',
        steps: 14,
        tangentScale: 0.5,
      }).slice(1),
    ];
  } else if (scenario.id === 'perpendicular_bay') {
    // Phase 1: Pull past open bay B3 to staging point
    const stage1 = { x: targetBay.x + 4.35, y: 5.2, headingRad: 0 };
    // Phase 2: Reverse 90° right-arc into bay mouth
    const stage2 = { x: targetBay.x + bias, y: 8.85, headingRad: -Math.PI / 2 };
    // Phase 3: Straight reverse settle into stall
    const finalPose = { x: targetBay.x + bias, y: targetBay.y, headingRad: -Math.PI / 2 };

    rawWaypoints = [
      ...sampleSmoothSegment({
        start,
        end: stage1,
        gear: 'D',
        phaseLabel: 'Phase 1 · Pass Bay B3 & Set Reverse Pivot',
        steps: 34,
        tangentScale: 0.55,
      }),
      ...sampleSmoothSegment({
        start: stage1,
        end: stage2,
        gear: 'R',
        phaseLabel: 'Phase 2 · Reverse 90° Ackermann Arc',
        steps: 42,
        tangentScale: 1.05,
      }).slice(1),
      ...sampleSmoothSegment({
        start: stage2,
        end: finalPose,
        gear: 'R',
        phaseLabel: 'Phase 3 · Straight Reverse Stall Centering',
        steps: 20,
        tangentScale: 0.5,
      }).slice(1),
    ];
  } else {
    // 45° angled forward bay entry
    const stage1 = { x: targetBay.x - 4.7, y: 5.5, headingRad: 0 };
    const finalPose = {
      x: targetBay.x + bias * Math.cos(targetBay.headingRad + Math.PI / 2),
      y: targetBay.y + bias * Math.sin(targetBay.headingRad + Math.PI / 2),
      headingRad: targetBay.headingRad,
    };

    rawWaypoints = [
      ...sampleSmoothSegment({
        start,
        end: stage1,
        gear: 'D',
        phaseLabel: 'Phase 1 · Approach Charging Lane & Verify Stall',
        steps: 26,
        tangentScale: 0.6,
      }),
      ...sampleSmoothSegment({
        start: stage1,
        end: finalPose,
        gear: 'D',
        phaseLabel: 'Phase 2 · Forward 45° Diagonal Stall Entry',
        steps: 44,
        tangentScale: 0.95,
      }).slice(1),
    ];
  }

  const total = Math.max(1, rawWaypoints.length - 1);
  return rawWaypoints.map((wp, idx) => ({
    ...wp,
    progress: Number((idx / total).toFixed(4)),
  }));
}

/**
 * Evaluates exact OBB collision against all obstacles and computes 8-sector ultrasonic clearance distances.
 */
export function evaluateParkingClearances(
  pose: VehiclePose,
  obstacles: ObstacleBox[]
): ParkingClearanceReport {
  const egoBox = {
    x: pose.x,
    y: pose.y,
    length: EGO_VEHICLE_DIMS.lengthM,
    width: EGO_VEHICLE_DIMS.widthM,
    headingRad: pose.headingRad,
  };

  let minClearance = 8.0;
  let collisionDetected = false;
  let collidingObstacleLabel: string | null = null;

  for (const obs of obstacles) {
    const gap = computeObbSeparationMeters(egoBox, obs);
    if (gap < minClearance) {
      minClearance = gap;
    }
    if (gap === 0 && !collisionDetected) {
      collisionDetected = true;
      collidingObstacleLabel = obs.label;
    }
  }

  // Approximate 8 perimeter sensor sectors by probing small virtual sensor pads around vehicle body
  const c = Math.cos(pose.headingRad);
  const s = Math.sin(pose.headingRad);
  const hl = EGO_VEHICLE_DIMS.lengthM / 2;
  const hw = EGO_VEHICLE_DIMS.widthM / 2;

  const probeSector = (localX: number, localY: number): number => {
    const wx = pose.x + localX * c - localY * s;
    const wy = pose.y + localX * s + localY * c;
    let best = 4.5;
    for (const obs of obstacles) {
      const d = computeObbSeparationMeters(
        { x: wx, y: wy, length: 0.16, width: 0.16, headingRad: pose.headingRad },
        obs
      );
      if (d < best) best = d;
    }
    return Number(best.toFixed(2));
  };

  const zones = {
    frontLeftM: probeSector(hl, -hw * 0.72),
    frontCenterM: probeSector(hl, 0),
    frontRightM: probeSector(hl, hw * 0.72),
    rearLeftM: probeSector(-hl, -hw * 0.72),
    rearCenterM: probeSector(-hl, 0),
    rearRightM: probeSector(-hl, hw * 0.72),
    leftSideM: probeSector(0, -hw),
    rightSideM: probeSector(0, hw),
  };

  const warningLevel: ParkingClearanceReport['warningLevel'] = collisionDetected
    ? 'critical'
    : minClearance < 0.35
    ? 'critical'
    : minClearance < 0.75
    ? 'caution'
    : 'clear';

  const warningText = collisionDetected
    ? `Collision alert: contact with ${collidingObstacleLabel}`
    : minClearance < 0.35
    ? `Tight clearance (${Math.round(minClearance * 100)} cm) — micro-steering active`
    : minClearance < 0.75
    ? `Close perimeter buffer (${Math.round(minClearance * 100)} cm)`
    : 'All ultrasonic & surround-view sectors nominal';

  return {
    collisionDetected,
    collidingObstacleLabel,
    minClearanceMeters: Number(minClearance.toFixed(2)),
    zones,
    warningLevel,
    warningText,
  };
}

export function evaluateParkingResult(params: {
  pose: VehiclePose;
  targetBay: ParkingBay;
  clearance: ParkingClearanceReport;
  progress: number;
  gearShifts: number;
  hasStarted: boolean;
}): ParkingQualityMetrics {
  const { pose, targetBay, clearance, progress, gearShifts, hasStarted } = params;

  const dx = pose.x - targetBay.x;
  const dy = pose.y - targetBay.y;
  const c = Math.cos(targetBay.headingRad);
  const s = Math.sin(targetBay.headingRad);

  const longitudinalErrorM = Math.abs(dx * c + dy * s);
  const lateralErrorM = Math.abs(-dx * s + dy * c);

  // Heading error invariant to 180° flip for symmetric bays if needed, though target bay has explicit heading
  const rawHeadingErr = Math.abs(normalizeAngleRad(pose.headingRad - targetBay.headingRad));
  const headingErrorDeg = Number(((rawHeadingErr * 180) / Math.PI).toFixed(1));
  const lateralErrorCm = Math.round(lateralErrorM * 100);
  const longitudinalErrorCm = Math.round(longitudinalErrorM * 100);
  const minClearanceCm = Math.round(clearance.minClearanceMeters * 100);

  if (clearance.collisionDetected) {
    return {
      status: 'collision_abort',
      lateralErrorCm,
      longitudinalErrorCm,
      headingErrorDeg,
      minClearanceCm: 0,
      precisionScore: 0,
      gearShifts,
      summary: `Aborted: obstacle contact detected (${clearance.collidingObstacleLabel}).`,
    };
  }

  if (!hasStarted) {
    return {
      status: 'scanning',
      lateralErrorCm,
      longitudinalErrorCm,
      headingErrorDeg,
      minClearanceCm,
      precisionScore: 0,
      gearShifts,
      summary: 'Ready — open bay detected. Start autonomous maneuver to simulate.',
    };
  }

  const penalty =
    Math.min(35, lateralErrorCm * 0.65) +
    Math.min(25, longitudinalErrorCm * 0.35) +
    Math.min(25, headingErrorDeg * 2.2) +
    (minClearanceCm < 25 ? (25 - minClearanceCm) * 0.7 : 0);
  const precisionScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));

  if (progress >= 0.995 && lateralErrorCm <= 32 && longitudinalErrorCm <= 45 && headingErrorDeg <= 6.5) {
    return {
      status: 'parked_success',
      lateralErrorCm,
      longitudinalErrorCm,
      headingErrorDeg,
      minClearanceCm,
      precisionScore,
      gearShifts,
      summary: `Parked cleanly (${precisionScore}/100) · ±${lateralErrorCm}cm lateral · ${headingErrorDeg}° alignment.`,
    };
  }

  return {
    status: 'in_progress',
    lateralErrorCm,
    longitudinalErrorCm,
    headingErrorDeg,
    minClearanceCm,
    precisionScore,
    gearShifts,
    summary: `Tracking trajectory (${Math.round(progress * 100)}%) · Min clearance ${minClearanceCm}cm.`,
  };
}
