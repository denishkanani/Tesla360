import type { DetectedPerceptionObject } from '../types/trip';

export type TrafficProviderName = 'none' | 'here' | 'tomtom';

export interface ExternalTrafficFeedSnapshot {
  status: 'ok' | 'unavailable';
  provider: TrafficProviderName;
  fetchedAt: string;
  freshnessStatus?: 'live' | 'cached_fresh' | 'stale' | 'unavailable';
  ageSeconds?: number;
  currentSpeedKmh: number | null;
  freeFlowSpeedKmh: number | null;
  jamFactor: number | null; // 0..10 scale when available
  confidence: number | null;
  roadClosed: boolean | null;
  message: string;
  sourceDetail: string;
}

export interface CameraTrafficIntelligence {
  totalVehicles: number;
  countsByClass: Record<'car' | 'motorcycle' | 'bicycle' | 'bus' | 'truck', number>;
  queuedVehicles: number;
  estimatedQueueLengthMeters: number;
  roadOccupancyPct: number;
  estimatedTrafficSpeedKmh: number | null;
  speedAvailable: boolean;
  speedUnavailableReason: string | null;
  congestionTier: 'free' | 'moderate' | 'heavy';
  measuredAt: number;
  timestampIso: string;
  source: 'classical_camera_cv';
  dataStatus: 'live_camera' | 'standby_no_vehicles';
  confidence: number;
  freshness: 'live';
}

const VEHICLE_CLASSES = new Set(['car', 'motorcycle', 'bicycle', 'bus', 'truck']);

const VEHICLE_FOOTPRINT_M: Record<string, number> = {
  car: 5.0,
  motorcycle: 2.4,
  bicycle: 2.0,
  bus: 12.5,
  truck: 11.0,
};

/**
 * Computes camera-derived traffic flow intelligence deterministically from detected/tracked objects.
 * Speed estimation is STRICTLY omitted (`speedAvailable: false`) unless camera calibration
 * is confirmed and multi-frame closing velocity tracks are available.
 */
export function computeCameraTrafficIntelligence(params: {
  objects: DetectedPerceptionObject[];
  egoSpeedKmh: number | null;
  corridorRangeMeters?: number;
  nowMs?: number;
}): CameraTrafficIntelligence {
  const { objects, egoSpeedKmh, corridorRangeMeters = 45, nowMs = Date.now() } = params;

  const countsByClass: Record<'car' | 'motorcycle' | 'bicycle' | 'bus' | 'truck', number> = {
    car: 0,
    motorcycle: 0,
    bicycle: 0,
    bus: 0,
    truck: 0,
  };

  const vehicles: DetectedPerceptionObject[] = [];
  for (const obj of objects) {
    if (VEHICLE_CLASSES.has(obj.className)) {
      countsByClass[obj.className as keyof typeof countsByClass] += 1;
      vehicles.push(obj);
    }
  }

  // Approximate planar footprint coverage in lower road ROI (normalized area)
  const totalBoxArea = vehicles.reduce(
    (sum, v) => sum + Math.min(0.45, Math.max(0, v.bboxNorm[2] * v.bboxNorm[3])),
    0
  );
  const roadOccupancyPct = Number(Math.min(100, (totalBoxArea / 0.65) * 100).toFixed(1));

  const queued = vehicles.filter((v) => v.distanceMeters <= corridorRangeMeters);
  const estimatedQueueLengthMeters = Number(
    Math.min(
      corridorRangeMeters,
      queued.reduce((acc, v) => acc + (VEHICLE_FOOTPRINT_M[v.className] ?? 5.0), 0)
    ).toFixed(1)
  );

  // Calibrated-only traffic speed estimation
  const speedSamples: number[] = [];
  if (typeof egoSpeedKmh === 'number' && Number.isFinite(egoSpeedKmh) && egoSpeedKmh >= 0) {
    for (const v of vehicles) {
      if (v.calibrationStatus === 'calibrated' && (v.trackedFrames ?? 0) >= 2) {
        // relativeSpeedKmh uses negative for closing toward ego
        const targetSpeed = Math.max(0, Math.min(140, egoSpeedKmh + v.relativeSpeedKmh));
        speedSamples.push(targetSpeed);
      }
    }
  }

  let estimatedTrafficSpeedKmh: number | null = null;
  let speedAvailable = false;
  let speedUnavailableReason: string | null = null;

  if (speedSamples.length > 0) {
    estimatedTrafficSpeedKmh = Number(
      (speedSamples.reduce((a, b) => a + b, 0) / speedSamples.length).toFixed(1)
    );
    speedAvailable = true;
  } else if (vehicles.length === 0) {
    speedUnavailableReason = 'Unavailable — no vehicles currently tracked in live camera FOV';
  } else {
    speedUnavailableReason =
      'Unavailable — requires calibrated lens intrinsics, ego GPS speed, and ≥2 tracked frames';
  }

  const congestionTier: 'free' | 'moderate' | 'heavy' =
    roadOccupancyPct >= 32 || vehicles.length >= 6
      ? 'heavy'
      : roadOccupancyPct >= 14 || vehicles.length >= 3
      ? 'moderate'
      : 'free';

  const avgConfidence =
    vehicles.length > 0
      ? Number(
          (
            vehicles.reduce((sum, v) => sum + (Number.isFinite(v.confidence) ? v.confidence : 0), 0) /
            vehicles.length
          ).toFixed(2)
        )
      : 0;

  return {
    totalVehicles: vehicles.length,
    countsByClass,
    queuedVehicles: queued.length,
    estimatedQueueLengthMeters,
    roadOccupancyPct,
    estimatedTrafficSpeedKmh,
    speedAvailable,
    speedUnavailableReason,
    congestionTier,
    measuredAt: nowMs,
    timestampIso: new Date(nowMs).toISOString(),
    source: 'classical_camera_cv',
    dataStatus: vehicles.length > 0 ? 'live_camera' : 'standby_no_vehicles',
    confidence: avgConfidence,
    freshness: 'live',
  };
}
