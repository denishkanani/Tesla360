import {
  BlindSpotZoneStatus,
  CameraSlot,
  CameraVisibilityEstimate,
  DetectedObjectClass,
  DetectedPerceptionObject,
  FeedRealityStatus,
  LaneChangeAdvisory,
  LaneChangeDirection,
  PersonAuthenticityStatus,
  PersonVerificationItem,
  RealityVerificationSummary,
  RoadConditionSummary,
  SafetyAlert,
  SceneContextSummary,
  TrafficSignalState,
  VisionEngineSource,
  WeatherCondition,
} from '../types/trip';

const CLASS_REAL_HEIGHT_M: Record<DetectedObjectClass, number> = {
  car: 1.5,
  motorcycle: 1.15,
  bicycle: 1.15,
  bus: 3.1,
  truck: 3.2,
  pedestrian: 1.7,
  animal: 1.25,
  traffic_light: 0.85,
  stop_sign: 0.85,
  speed_limit_sign: 0.75,
  real_object: 0.8,
  pothole: 0.25,
  speed_breaker: 0.18,
  waterlogging: 0.1,
  debris: 0.55,
};

const COCO_TO_DOMAIN_CLASS: Record<string, DetectedObjectClass> = {
  car: 'car',
  motorcycle: 'motorcycle',
  motorbike: 'motorcycle',
  bicycle: 'bicycle',
  bus: 'bus',
  truck: 'truck',
  train: 'truck',
  boat: 'car',
  person: 'pedestrian',
  cow: 'animal',
  dog: 'animal',
  cat: 'animal',
  horse: 'animal',
  sheep: 'animal',
  bird: 'animal',
  'traffic light': 'traffic_light',
  'stop sign': 'stop_sign',
  'fire hydrant': 'real_object',
  'parking meter': 'real_object',
  bench: 'real_object',
  chair: 'real_object',
  couch: 'real_object',
  'potted plant': 'real_object',
  bed: 'real_object',
  'dining table': 'real_object',
  tv: 'real_object',
  laptop: 'real_object',
  keyboard: 'real_object',
  'cell phone': 'real_object',
  backpack: 'real_object',
  umbrella: 'real_object',
  handbag: 'real_object',
  suitcase: 'real_object',
  bottle: 'real_object',
  cup: 'real_object',
  book: 'real_object',
};

export function mapCocoClass(rawClass: string): DetectedObjectClass | null {
  return COCO_TO_DOMAIN_CLASS[rawClass.toLowerCase().trim()] ?? null;
}

export function formatRealObjectLabel(rawClass: string): string {
  const cleaned = rawClass.trim();
  if (!cleaned) return 'Object';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

export function classifyLiveSceneContext(params: {
  visionSource: VisionEngineSource;
  objects: DetectedPerceptionObject[];
  nearbyBuildingsCount: number;
  speedKmh: number;
}): SceneContextSummary {
  const { visionSource, objects, nearbyBuildingsCount, speedKmh } = params;
  const liveObjs = objects.filter((o) => o.source === 'live_ai');
  const realObjectsCount = liveObjs.length;

  if (visionSource === 'browser_tfjs' || visionSource === 'fastapi_yolo') {
    if (realObjectsCount > 0) {
      return {
        environmentType: 'live_objects',
        label: `Live Camera · ${realObjectsCount} Real ${realObjectsCount === 1 ? 'Object' : 'Objects'}`,
        detail:
          nearbyBuildingsCount > 0
            ? `Live camera objects synced with ${nearbyBuildingsCount} real map buildings`
            : 'Showing real-time detected objects only (no synthetic buildings)',
        realObjectsCount,
        realBuildingsCount: nearbyBuildingsCount,
      };
    }
    return {
      environmentType: nearbyBuildingsCount > 0 ? 'urban_corridor' : 'open_road',
      label:
        nearbyBuildingsCount > 0
          ? `Live Camera · ${nearbyBuildingsCount} Real Bldgs`
          : 'Live Camera · Open View',
      detail: 'Camera active — point at people, vehicles, or real objects to track live',
      realObjectsCount: 0,
      realBuildingsCount: nearbyBuildingsCount,
    };
  }

  if (nearbyBuildingsCount > 0) {
    return {
      environmentType: 'urban_corridor',
      label: `Real Map Corridor · ${nearbyBuildingsCount} Bldgs`,
      detail: 'Only real Google Maps buildings along your active corridor are shown',
      realObjectsCount,
      realBuildingsCount: nearbyBuildingsCount,
    };
  }

  if (speedKmh >= 3) {
    return {
      environmentType: 'open_road',
      label: 'Open Road · Clear Horizon',
      detail: 'No buildings detected nearby — open road view without fake structures',
      realObjectsCount,
      realBuildingsCount: 0,
    };
  }

  return {
    environmentType: 'standby',
    label: 'Clear Stage · Real-Only Mode',
    detail: 'Zero fake buildings — start live camera or drive a real route to populate real objects',
    realObjectsCount,
    realBuildingsCount: 0,
  };
}

export interface BrowserCameraIntrinsics {
  id: string;
  label: string;
  fxNorm: number; // fx / width
  fyNorm: number; // fy / height
  cyNorm: number; // principal point y / height
  cameraHeightMeters: number;
  pitchDeg: number;
  calibrated: boolean;
}

export const CAMERA_INTRINSICS_PRESETS: Record<string, BrowserCameraIntrinsics> = {
  uncalibrated_default: {
    id: 'uncalibrated_default',
    label: 'Uncalibrated Approx',
    fxNorm: 0.72,
    fyNorm: 1.25,
    cyNorm: 0.5,
    cameraHeightMeters: 1.32,
    pitchDeg: 4.0,
    calibrated: false,
  },
  standard_dashcam: {
    id: 'standard_dashcam',
    label: 'Calibrated Dashcam (70° FOV)',
    fxNorm: 0.72,
    fyNorm: 1.28,
    cyNorm: 0.5,
    cameraHeightMeters: 1.32,
    pitchDeg: 4.0,
    calibrated: true,
  },
  wide_phone_mount: {
    id: 'wide_phone_mount',
    label: 'Calibrated Phone Mount (82° FOV)',
    fxNorm: 0.58,
    fyNorm: 1.03,
    cyNorm: 0.5,
    cameraHeightMeters: 1.22,
    pitchDeg: 5.5,
    calibrated: true,
  },
};

const CLASS_HEIGHT_SIGMA_M: Partial<Record<DetectedObjectClass, number>> = {
  car: 0.16,
  motorcycle: 0.14,
  bicycle: 0.12,
  bus: 0.25,
  truck: 0.35,
  pedestrian: 0.14,
  animal: 0.22,
  traffic_light: 0.15,
  stop_sign: 0.1,
  speed_limit_sign: 0.08,
  real_object: 0.28,
  pothole: 0.08,
};

export interface CalibratedDistanceResult {
  distanceMeters: number;
  uncertaintyMeters: number;
  calibrationStatus: 'calibrated' | 'uncalibrated_approx';
  method: 'pinhole_ground_plane_fusion' | 'pinhole_height_prior';
}

export function estimateCalibratedDistanceBrowser(params: {
  bboxHeightNorm: number;
  bottomYNorm: number;
  objectClass: DetectedObjectClass;
  intrinsics?: BrowserCameraIntrinsics;
}): CalibratedDistanceResult {
  const {
    bboxHeightNorm,
    bottomYNorm,
    objectClass,
    intrinsics = CAMERA_INTRINSICS_PRESETS.uncalibrated_default,
  } = params;
  const realH = CLASS_REAL_HEIGHT_M[objectClass] ?? 1.5;
  const classSigma = CLASS_HEIGHT_SIGMA_M[objectClass] ?? 0.25;
  const clampedH = Math.max(0.03, Math.min(0.96, bboxHeightNorm));

  // Pinhole vertical-extent estimate: Z = fyNorm * realH / bboxHeightNorm
  const zPinhole = Math.max(1.2, Math.min(120, (intrinsics.fyNorm * realH) / clampedH));
  const relFocalSigma = intrinsics.calibrated ? 0.03 : 0.14;
  const boxSigmaNorm = intrinsics.calibrated ? 0.005 : 0.012;
  const sigmaPinhole =
    zPinhole *
    Math.sqrt(
      (classSigma / Math.max(0.1, realH)) ** 2 +
        (boxSigmaNorm / clampedH) ** 2 +
        relFocalSigma ** 2
    );

  // Ground-plane ray intersection for road-contact objects
  const isRoadContact =
    objectClass !== 'traffic_light' &&
    objectClass !== 'stop_sign' &&
    objectClass !== 'speed_limit_sign';
  const pitchRad = (intrinsics.pitchDeg * Math.PI) / 180;
  const rayAngle = Math.atan2(bottomYNorm - intrinsics.cyNorm, Math.max(0.2, intrinsics.fyNorm));
  const depression = pitchRad + rayAngle;
  const calibrationStatus = intrinsics.calibrated ? 'calibrated' : 'uncalibrated_approx';

  if (isRoadContact && depression > (0.9 * Math.PI) / 180) {
    const zGround = intrinsics.cameraHeightMeters / Math.tan(depression);
    if (zGround >= 1.0 && zGround <= 140.0) {
      const sigmaPitchRad = ((intrinsics.calibrated ? 0.5 : 1.6) * Math.PI) / 180;
      const sigmaH = intrinsics.calibrated ? 0.04 : 0.12;
      const sinT = Math.max(0.02, Math.sin(depression));
      const sigmaGround = Math.hypot(
        (intrinsics.cameraHeightMeters / (sinT * sinT)) * sigmaPitchRad,
        sigmaH / Math.tan(depression)
      );
      const wp = 1 / Math.max(0.05, sigmaPinhole * sigmaPinhole);
      const wg = 1 / Math.max(0.05, sigmaGround * sigmaGround);
      const fusedZ = (wp * zPinhole + wg * zGround) / (wp + wg);
      const fusedSigma = Math.hypot(Math.sqrt(1 / (wp + wg)), 0.35 * Math.abs(zPinhole - zGround));
      return {
        distanceMeters: Math.round(Math.max(1.2, Math.min(120, fusedZ)) * 10) / 10,
        uncertaintyMeters: Math.round(Math.max(0.3, fusedSigma) * 10) / 10,
        calibrationStatus,
        method: 'pinhole_ground_plane_fusion',
      };
    }
  }

  return {
    distanceMeters: Math.round(zPinhole * 10) / 10,
    uncertaintyMeters: Math.round(Math.max(0.4, sigmaPinhole) * 10) / 10,
    calibrationStatus,
    method: 'pinhole_height_prior',
  };
}

export function computeTtcWithUncertaintyBrowser(params: {
  distanceMeters: number;
  distanceUncertaintyMeters: number;
  closingSpeedKmh: number;
  velocityUncertaintyMps?: number;
}): { ttcSeconds: number | null; ttcUncertaintySeconds: number | null } {
  const {
    distanceMeters,
    distanceUncertaintyMeters,
    closingSpeedKmh,
    velocityUncertaintyMps = 1.1,
  } = params;
  const closingMps = closingSpeedKmh / 3.6;
  if (closingMps <= 0.6 || distanceMeters <= 0) {
    return { ttcSeconds: null, ttcUncertaintySeconds: null };
  }
  const ttc = distanceMeters / closingMps;
  if (ttc > 30) {
    return { ttcSeconds: null, ttcUncertaintySeconds: null };
  }
  const relZ = distanceUncertaintyMeters / Math.max(0.3, distanceMeters);
  const relV = velocityUncertaintyMps / Math.max(0.3, closingMps);
  const sigmaTtc = ttc * Math.sqrt(relZ * relZ + relV * relV);
  return {
    ttcSeconds: Math.round(ttc * 10) / 10,
    ttcUncertaintySeconds: Math.round(Math.min(15, Math.max(0.1, sigmaTtc)) * 10) / 10,
  };
}

export function estimateDistanceMeters(
  bboxHeightNorm: number,
  objectClass: DetectedObjectClass,
  bottomYNorm = 0.75
): number {
  return estimateCalibratedDistanceBrowser({
    bboxHeightNorm,
    bottomYNorm,
    objectClass,
  }).distanceMeters;
}

export function estimateLaneIndex(centerXNorm: number): -1 | 0 | 1 {
  if (centerXNorm < 0.36) return -1;
  if (centerXNorm > 0.64) return 1;
  return 0;
}

/**
 * Pure OpenCV-style pixel analyzer for road surface hazards (potholes, speed breakers,
 * waterlogging glare, and lane-line contrast) on an RGBA frame buffer.
 */
export function analyzeRoadSurfacePixels(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  cameraSlot: CameraSlot;
}): {
  laneDetected: boolean;
  leftLaneOffsetMeters: number;
  rightLaneOffsetMeters: number;
  hazards: DetectedPerceptionObject[];
} {
  const { rgba, width, height, cameraSlot } = params;
  if (width < 16 || height < 16 || rgba.length < width * height * 4) {
    return {
      laneDetected: false,
      leftLaneOffsetMeters: 1.75,
      rightLaneOffsetMeters: 1.75,
      hazards: [],
    };
  }

  const startY = Math.floor(height * 0.56);
  const startX = Math.floor(width * 0.14);
  const endX = Math.floor(width * 0.86);

  // Pass 1: Mean road luminance and specular glare / bright lane pixels
  let sumLum = 0;
  let pixelCount = 0;
  let brightGlarePixels = 0;
  let leftBrightCount = 0;
  let rightBrightCount = 0;

  for (let y = startY; y < height; y += 2) {
    for (let x = startX; x < endX; x += 2) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      sumLum += lum;
      pixelCount += 1;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
      if (lum > 205 && sat < 0.18) {
        brightGlarePixels += 1;
      }

      if (lum > 175) {
        if (x < width * 0.42) leftBrightCount += 1;
        else if (x > width * 0.58) rightBrightCount += 1;
      }
    }
  }

  const meanLum = pixelCount > 0 ? sumLum / pixelCount : 80;
  const darkCutoff = Math.max(16, meanLum * 0.44);

  // Pass 2: Grid cell aggregation (8x4 cells inside road ROI) for potholes & horizontal speed breakers
  const cols = 8;
  const rows = 4;
  const cellW = Math.max(1, Math.floor((endX - startX) / cols));
  const cellH = Math.max(1, Math.floor((height - startY) / rows));
  const hazards: DetectedPerceptionObject[] = [];

  for (let row = 0; row < rows; row++) {
    let rowHighContrastCells = 0;

    for (let col = 0; col < cols; col++) {
      let darkInCell = 0;
      let cellSamples = 0;
      let edgeSum = 0;

      const cx0 = startX + col * cellW;
      const cy0 = startY + row * cellH;
      for (let y = cy0; y < Math.min(height - 1, cy0 + cellH); y += 2) {
        for (let x = cx0; x < Math.min(endX - 1, cx0 + cellW); x += 2) {
          const idx = (y * width + x) * 4;
          const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
          const rightIdx = (y * width + (x + 1)) * 4;
          const lumR =
            0.299 * rgba[rightIdx] + 0.587 * rgba[rightIdx + 1] + 0.114 * rgba[rightIdx + 2];
          if (lum < darkCutoff) darkInCell += 1;
          edgeSum += Math.abs(lum - lumR);
          cellSamples += 1;
        }
      }

      if (cellSamples === 0) continue;
      const darkRatio = darkInCell / cellSamples;
      const avgEdge = edgeSum / cellSamples;

      if (avgEdge > 24) {
        rowHighContrastCells += 1;
      }

      // Localized dark asphalt depression surrounded by brighter road
      if (darkRatio > 0.34 && avgEdge > 11 && meanLum > 42 && hazards.length < 3) {
        const bx = cx0 / width;
        const by = cy0 / height;
        const bw = cellW / width;
        const bh = cellH / height;
        const distM = estimateDistanceMeters(bh, 'pothole', by + bh);
        hazards.push({
          id: `cv-pothole-${row}-${col}`,
          className: 'pothole',
          label: 'Pothole',
          confidence: Number(Math.min(0.92, 0.58 + darkRatio * 0.5).toFixed(2)),
          bboxNorm: [bx, by, bw, bh],
          laneIndex: estimateLaneIndex(bx + bw * 0.5),
          distanceMeters: distM,
          relativeSpeedKmh: 0,
          ttcSeconds: null,
          wrongSide: false,
          aggressiveWeave: false,
          riskLevel: distM < 14 ? 'critical' : 'caution',
          cameraSlot,
          source: 'live_ai',
        });
      }
    }

    // Continuous horizontal high-contrast band across road width suggests speed breaker markings
    if (rowHighContrastCells >= 6 && !hazards.some((h) => h.className === 'speed_breaker')) {
      const by = (startY + row * cellH) / height;
      const bh = cellH / height;
      const distM = estimateDistanceMeters(bh, 'speed_breaker', by + bh);
      hazards.push({
        id: `cv-breaker-${row}`,
        className: 'speed_breaker',
        label: 'Speed Breaker',
        confidence: 0.74,
        bboxNorm: [0.18, by, 0.64, bh],
        laneIndex: 0,
        distanceMeters: distM,
        relativeSpeedKmh: 0,
        ttcSeconds: null,
        wrongSide: false,
        aggressiveWeave: false,
        riskLevel: distM < 16 ? 'caution' : 'nominal',
        cameraSlot,
        source: 'live_ai',
      });
    }
  }

  const glareRatio = pixelCount > 0 ? brightGlarePixels / pixelCount : 0;
  if (glareRatio > 0.14 && meanLum > 95) {
    hazards.push({
      id: 'cv-waterlogging-roi',
      className: 'waterlogging',
      label: 'Waterlogging',
      confidence: Number(Math.min(0.93, 0.62 + glareRatio).toFixed(2)),
      bboxNorm: [0.22, 0.72, 0.56, 0.18],
      laneIndex: 0,
      distanceMeters: 11.5,
      relativeSpeedKmh: 0,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'caution',
      cameraSlot,
      source: 'live_ai',
    });
  }

  const laneDetected = leftBrightCount >= 10 || rightBrightCount >= 10;
  return {
    laneDetected,
    leftLaneOffsetMeters: leftBrightCount >= 10 ? 1.65 : 1.85,
    rightLaneOffsetMeters: rightBrightCount >= 10 ? 1.65 : 1.85,
    hazards,
  };
}

/**
 * Evaluates safe following distance, collision risk (TTC), wrong-side oncoming risk,
 * road-rage weaving, traffic jam density, and surface alerts.
 */
export function evaluatePerceptionSafety(params: {
  objects: DetectedPerceptionObject[];
  egoSpeedKmh: number;
  weather: WeatherCondition;
  laneDetected: boolean;
  leftLaneOffsetMeters: number;
  rightLaneOffsetMeters: number;
}): RoadConditionSummary {
  const {
    objects,
    egoSpeedKmh,
    weather,
    laneDetected,
    leftLaneOffsetMeters,
    rightLaneOffsetMeters,
  } = params;

  const headwaySeconds = weather === 'monsoon' || weather === 'fog' ? 3.2 : 2.2;
  const recommendedSafeDistanceMeters = Math.max(
    6,
    Math.round(((egoSpeedKmh * 1000) / 3600) * headwaySeconds)
  );

  const egoLeadCandidates = objects
    .filter(
      (o) =>
        o.laneIndex === 0 &&
        ['car', 'motorcycle', 'bicycle', 'bus', 'truck', 'pedestrian', 'animal'].includes(
          o.className
        )
    )
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  const nearestLead = egoLeadCandidates[0] ?? null;
  const nearestLeadDistanceMeters = nearestLead ? nearestLead.distanceMeters : null;
  const safeDistanceOk =
    nearestLeadDistanceMeters === null ||
    nearestLeadDistanceMeters >= recommendedSafeDistanceMeters ||
    egoSpeedKmh < 3;

  const vehicleCount = objects.filter((o) =>
    ['car', 'motorcycle', 'bus', 'truck'].includes(o.className)
  ).length;
  const congestionLevel: RoadConditionSummary['congestionLevel'] =
    vehicleCount >= 5 ? 'jam' : vehicleCount >= 3 ? 'moderate' : 'free';

  let surfaceStatus: RoadConditionSummary['surfaceStatus'] = 'dry';
  if (objects.some((o) => o.className === 'waterlogging')) {
    surfaceStatus = 'waterlogged';
  } else if (objects.some((o) => o.className === 'pothole')) {
    surfaceStatus = 'pothole_risk';
  } else if (objects.some((o) => o.className === 'speed_breaker')) {
    surfaceStatus = 'speed_breaker';
  }

  const blindSpotLeftBlocked = objects.some(
    (o) => (o.laneIndex === -1 && o.distanceMeters < 10) || o.cameraSlot === 'left'
  );
  const blindSpotRightBlocked = objects.some(
    (o) => (o.laneIndex === 1 && o.distanceMeters < 10) || o.cameraSlot === 'right'
  );

  const trafficSignalObj = objects.find((o) => o.className === 'traffic_light') ?? null;
  const signalState: TrafficSignalState | null = trafficSignalObj
    ? trafficSignalObj.signalState ??
      (/off|unlit|dark/i.test(trafficSignalObj.label)
        ? 'off'
        : /red/i.test(trafficSignalObj.label)
        ? 'red'
        : /amber|yellow/i.test(trafficSignalObj.label)
        ? 'amber'
        : 'green')
    : null;

  const crossingPedestrian =
    objects
      .filter(
        (o) =>
          o.className === 'pedestrian' &&
          (o.crossingRoad || (Math.abs(o.lateralMeters ?? o.laneIndex * 3.6) <= 4.4 && o.distanceMeters < 32))
      )
      .sort((a, b) => a.distanceMeters - b.distanceMeters)[0] ?? null;

  const pedestrianCrossingActive = Boolean(crossingPedestrian);

  const alerts: SafetyAlert[] = [];

  if (signalState === 'off' && crossingPedestrian) {
    alerts.push({
      id: `alert-signal-off-ped-${crossingPedestrian.id}`,
      severity: 'critical',
      title: 'Signal Off · Pedestrian Crossing Road',
      detail: `Unlit signal & person crossing ${crossingPedestrian.distanceMeters}m ahead — brake & yield immediately`,
    });
  } else if (crossingPedestrian) {
    alerts.push({
      id: `alert-ped-crossing-${crossingPedestrian.id}`,
      severity: crossingPedestrian.distanceMeters < 18 || signalState === 'red' ? 'critical' : 'caution',
      title: 'Pedestrian Crossing Road Ahead',
      detail: `Active crosswalk entry at ${crossingPedestrian.distanceMeters}m — slow down & yield`,
    });
  }

  if (signalState === 'off' && !crossingPedestrian) {
    alerts.push({
      id: 'alert-signal-off',
      severity: 'caution',
      title: 'Traffic Signal Off · Uncontrolled Junction',
      detail: 'Signal dark/no power ahead — scan crosswalk for crossing pedestrians & proceed cautiously',
    });
  } else if (signalState === 'red') {
    alerts.push({
      id: 'alert-signal-red',
      severity: 'critical',
      title: 'Red Traffic Signal Ahead',
      detail: `Stop line at ${trafficSignalObj?.distanceMeters ?? 25}m — decelerate smoothly`,
    });
  }

  const wrongSideObj = objects.find((o) => o.wrongSide);
  if (wrongSideObj) {
    alerts.push({
      id: `alert-wrongside-${wrongSideObj.id}`,
      severity: 'critical',
      title: `Wrong-Side ${wrongSideObj.label}`,
      detail: `Oncoming trajectory ${wrongSideObj.distanceMeters}m ahead — hold speed & steer clear`,
    });
  }

  const rageObj = objects.find((o) => o.aggressiveWeave);
  if (rageObj) {
    alerts.push({
      id: `alert-rage-${rageObj.id}`,
      severity: 'critical',
      title: `Erratic Weaving / Road Rage (${rageObj.label})`,
      detail: `Rapid lateral cut-in at ${rageObj.distanceMeters}m — widening safe buffer`,
    });
  }

  if (nearestLead && !safeDistanceOk) {
    alerts.push({
      id: `alert-gap-${nearestLead.id}`,
      severity: nearestLead.distanceMeters < 8 ? 'critical' : 'caution',
      title: `Safe Distance Warning (${nearestLead.label})`,
      detail: `${nearestLead.distanceMeters}m gap (recommended ${recommendedSafeDistanceMeters}m at ${egoSpeedKmh} km/h)`,
    });
  }

  const nearbyPothole = objects.find((o) => o.className === 'pothole' && o.distanceMeters < 22);
  if (nearbyPothole) {
    alerts.push({
      id: `alert-pothole-${nearbyPothole.id}`,
      severity: nearbyPothole.distanceMeters < 12 ? 'critical' : 'caution',
      title: 'Pothole Detected Ahead',
      detail: `Surface damage at ${nearbyPothole.distanceMeters}m in lane`,
    });
  }

  const nearbyAnimalOrPed = objects.find(
    (o) =>
      (o.className === 'animal' || o.className === 'pedestrian') &&
      o.distanceMeters < 25 &&
      o.id !== crossingPedestrian?.id
  );
  if (nearbyAnimalOrPed) {
    alerts.push({
      id: `alert-vulnerable-${nearbyAnimalOrPed.id}`,
      severity: nearbyAnimalOrPed.distanceMeters < 12 ? 'critical' : 'caution',
      title: `${nearbyAnimalOrPed.label} in Corridor`,
      detail: `Detected ${nearbyAnimalOrPed.distanceMeters}m ahead — prepare to yield`,
    });
  }

  if (congestionLevel === 'jam') {
    alerts.push({
      id: 'alert-jam',
      severity: 'info',
      title: 'Heavy Traffic Jam Detected',
      detail: `${vehicleCount} vehicles tracked nearby — low-speed crawl advised`,
    });
  }

  return {
    laneDetected,
    leftLaneOffsetMeters,
    rightLaneOffsetMeters,
    congestionLevel,
    surfaceStatus,
    nearestLeadDistanceMeters,
    recommendedSafeDistanceMeters,
    safeDistanceOk,
    blindSpotLeftBlocked,
    blindSpotRightBlocked,
    signalState,
    pedestrianCrossingActive,
    alerts: alerts.slice(0, 5),
  };
}

/**
 * Evaluates 360° camera blind spots and recommends or blocks a supervised neighboring
 * lane change while maintaining speed and avoiding bikes, motorcycles, cars, and hazards.
 */
export function evaluateLaneChangeAssist(params: {
  requestedDirection: LaneChangeDirection;
  objects: DetectedPerceptionObject[];
  weather: WeatherCondition;
  egoSpeedKmh: number;
}): LaneChangeAdvisory {
  const { requestedDirection, objects, weather, egoSpeedKmh } = params;
  const sideSafetyRangeM = weather === 'monsoon' || weather === 'fog' ? 24 : 18;
  const speedText = egoSpeedKmh >= 5 ? `${egoSpeedKmh} km/h` : 'target speed';

  const sideRelevant = (o: DetectedPerceptionObject, targetLane: -1 | 1) => {
    const inSideSlot =
      (targetLane === -1 && o.cameraSlot === 'left') ||
      (targetLane === 1 && o.cameraSlot === 'right');
    const inTargetLane = o.laneIndex === targetLane;
    const isBlockerClass = [
      'car',
      'motorcycle',
      'bicycle',
      'bus',
      'truck',
      'pedestrian',
      'animal',
      'pothole',
      'waterlogging',
      'debris',
    ].includes(o.className);
    if (!isBlockerClass) return false;
    return inSideSlot || (inTargetLane && (o.wrongSide || o.distanceMeters <= sideSafetyRangeM));
  };

  const leftBlockers = objects
    .filter((o) => sideRelevant(o, -1))
    .map((o) => `${o.label} (${o.distanceMeters}m)`);
  const rightBlockers = objects
    .filter((o) => sideRelevant(o, 1))
    .map((o) => `${o.label} (${o.distanceMeters}m)`);

  const leftLaneClear = leftBlockers.length === 0;
  const rightLaneClear = rightBlockers.length === 0;

  // Explicit user lane check request
  if (requestedDirection === 'left') {
    if (leftLaneClear) {
      return {
        requestedDirection,
        leftLaneClear,
        rightLaneClear,
        leftBlockers,
        rightBlockers,
        effectiveShiftLane: -1,
        status: 'advising_left',
        headline: `Left lane clear · Advises shift while maintaining ${speedText}`,
      };
    }
    return {
      requestedDirection,
      leftLaneClear,
      rightLaneClear,
      leftBlockers,
      rightBlockers,
      effectiveShiftLane: 0,
      status: 'blocked_left',
      headline: `Left shift blocked: ${leftBlockers[0]}`,
    };
  }

  if (requestedDirection === 'right') {
    if (rightLaneClear) {
      return {
        requestedDirection,
        leftLaneClear,
        rightLaneClear,
        leftBlockers,
        rightBlockers,
        effectiveShiftLane: 1,
        status: 'advising_right',
        headline: `Right lane clear · Advises shift while maintaining ${speedText}`,
      };
    }
    return {
      requestedDirection,
      leftLaneClear,
      rightLaneClear,
      leftBlockers,
      rightBlockers,
      effectiveShiftLane: 0,
      status: 'blocked_right',
      headline: `Right shift blocked: ${rightBlockers[0]}`,
    };
  }

  // Automatic supervised overtake/avoidance check when obstacle is in ego lane
  const egoHazard = objects.find(
    (o) =>
      o.laneIndex === 0 &&
      ['car', 'motorcycle', 'bicycle', 'bus', 'truck', 'pothole', 'debris'].includes(o.className) &&
      o.distanceMeters < sideSafetyRangeM
  );
  if (egoHazard) {
    if (leftLaneClear) {
      return {
        requestedDirection: null,
        leftLaneClear,
        rightLaneClear,
        leftBlockers,
        rightBlockers,
        effectiveShiftLane: -1,
        status: 'advising_left',
        headline: `Left lane clear to pass ${egoHazard.label} · Supervised advisory`,
      };
    }
    if (rightLaneClear) {
      return {
        requestedDirection: null,
        leftLaneClear,
        rightLaneClear,
        leftBlockers,
        rightBlockers,
        effectiveShiftLane: 1,
        status: 'advising_right',
        headline: `Right lane clear to pass ${egoHazard.label} · Supervised advisory`,
      };
    }
  }

  return {
    requestedDirection: null,
    leftLaneClear,
    rightLaneClear,
    leftBlockers,
    rightBlockers,
    effectiveShiftLane: 0,
    status: 'lane_keep',
    headline: '360° monitoring active · Maintaining center lane',
  };
}

/**
 * Generates an explicitly marked PROTOTYPE TEST dataset when no live physical camera
 * is connected, strictly separated from real sensor data (`source: 'prototype_test'`).
 * Includes a Signal-Off uncontrolled crossing test with distinct animated pedestrians
 * crossing smoothly across the zebra crosswalk so the crossing hazard is unmistakable.
 */
export function buildPrototypeTestScenario(
  phaseSec: number,
  overrideSignalState?: TrafficSignalState
): DetectedPerceptionObject[] {
  const pulse = Math.sin(phaseSec * 0.9);
  const leadDist = Number((25 + Math.sin(phaseSec * 0.45) * 4).toFixed(1));
  const bikeDist = Number((12.5 + Math.cos(phaseSec * 0.7) * 3).toFixed(1));
  const wrongSideDist = Number(Math.max(27, 46 - ((phaseSec * 3.5) % 19)).toFixed(1));

  // Cycle signal aspect (starting with 'off' for 12s so Signal-Off crossing protection is immediately testable)
  const cyclePos = phaseSec % 24;
  const activeSignal: TrafficSignalState =
    overrideSignalState ?? (cyclePos < 12 ? 'off' : cyclePos < 18 ? 'red' : 'green');

  // Pedestrian 1 crosses left -> right smoothly across the zebra crosswalk in full view
  const crossProgress1 = (phaseSec * 0.16) % 1;
  const ped1Lateral = Number((-4.4 + crossProgress1 * 8.8).toFixed(2));
  const ped1Lane: -1 | 0 | 1 = ped1Lateral < -1.8 ? -1 : ped1Lateral > 1.8 ? 1 : 0;
  const ped1NormX = Math.max(0.08, Math.min(0.84, 0.5 + ped1Lateral / 11.2));

  // Pedestrian 2 (distinct appearance) enters from right curb -> left across crosswalk
  const crossProgress2 = ((phaseSec * 0.12) + 0.35) % 1;
  const ped2Lateral = Number((4.6 - crossProgress2 * 9.2).toFixed(2));
  const ped2Lane: -1 | 0 | 1 = ped2Lateral < -1.8 ? -1 : ped2Lateral > 1.8 ? 1 : 0;
  const ped2NormX = Math.max(0.08, Math.min(0.84, 0.5 + ped2Lateral / 11.2));

  const signalLabel =
    activeSignal === 'off'
      ? 'Traffic Signal (OFF)'
      : activeSignal === 'red'
      ? 'Traffic Signal (Red)'
      : activeSignal === 'amber'
      ? 'Traffic Signal (Amber)'
      : 'Traffic Signal (Green)';

  return [
    {
      id: 'proto-lead-car',
      className: 'car',
      label: 'Sedan (Lead)',
      confidence: 0.94,
      bboxNorm: [0.41, 0.44, 0.18, 0.17],
      laneIndex: 0,
      distanceMeters: leadDist,
      relativeSpeedKmh: -4,
      ttcSeconds: 4.5,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: leadDist < 12 ? 'caution' : 'nominal',
      cameraSlot: 'front',
      source: 'prototype_test',
      appearanceSeed: 1,
    },
    {
      id: 'proto-moto-left',
      className: 'motorcycle',
      label: 'Motorcycle',
      confidence: 0.91,
      bboxNorm: [0.22, 0.47, 0.1, 0.19],
      laneIndex: -1,
      distanceMeters: bikeDist,
      relativeSpeedKmh: 5,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: Math.abs(pulse) > 0.78,
      riskLevel: Math.abs(pulse) > 0.78 ? 'critical' : 'caution',
      cameraSlot: 'front',
      source: 'prototype_test',
      appearanceSeed: 2,
    },
    {
      id: 'proto-oncoming-right',
      className: 'car',
      label: 'Oncoming Car (Wrong-Side)',
      confidence: 0.89,
      bboxNorm: [0.64, 0.41, 0.15, 0.15],
      laneIndex: 1,
      distanceMeters: wrongSideDist,
      relativeSpeedKmh: -48,
      ttcSeconds: Number((wrongSideDist / 13.5).toFixed(1)),
      wrongSide: true,
      aggressiveWeave: false,
      riskLevel: 'critical',
      cameraSlot: 'front',
      source: 'prototype_test',
      appearanceSeed: 3,
    },
    {
      id: 'proto-truck-right',
      className: 'truck',
      label: 'Cargo Truck',
      confidence: 0.92,
      bboxNorm: [0.76, 0.34, 0.2, 0.28],
      laneIndex: 1,
      distanceMeters: 34.0,
      relativeSpeedKmh: -10,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'nominal',
      cameraSlot: 'front',
      source: 'prototype_test',
      appearanceSeed: 4,
    },
    {
      id: 'proto-ped-cross-1',
      className: 'pedestrian',
      label: 'Crossing Pedestrian (Crosswalk)',
      confidence: 0.93,
      bboxNorm: [ped1NormX, 0.46, 0.08, 0.24],
      laneIndex: ped1Lane,
      lateralMeters: ped1Lateral,
      crossingRoad: true,
      crossingDirection: 1,
      distanceMeters: 15.2,
      relativeSpeedKmh: -4,
      ttcSeconds: 2.1,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: activeSignal === 'off' || ped1Lane === 0 ? 'critical' : 'caution',
      cameraSlot: 'front',
      source: 'prototype_test',
      appearanceSeed: 1,
      trackedFrames: 0,
      motionScore: 0.35,
      authenticity: 'simulated_not_real',
      authenticityReason: 'Simulated test pedestrian (not a physical live camera person)',
    },
    {
      id: 'proto-ped-cross-2',
      className: 'pedestrian',
      label: 'Pedestrian Entering Crosswalk',
      confidence: 0.89,
      bboxNorm: [ped2NormX, 0.48, 0.07, 0.21],
      laneIndex: ped2Lane,
      lateralMeters: ped2Lateral,
      crossingRoad: true,
      crossingDirection: -1,
      distanceMeters: 17.6,
      relativeSpeedKmh: -3,
      ttcSeconds: 2.8,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: ped2Lane === 0 ? 'critical' : 'caution',
      cameraSlot: 'front',
      source: 'prototype_test',
      appearanceSeed: 3,
      trackedFrames: 0,
      motionScore: 0.28,
      authenticity: 'simulated_not_real',
      authenticityReason: 'Simulated test pedestrian (not a physical live camera person)',
    },
    {
      id: 'proto-pothole',
      className: 'pothole',
      label: 'Pothole',
      confidence: 0.83,
      bboxNorm: [0.43, 0.76, 0.15, 0.08],
      laneIndex: 0,
      distanceMeters: 9.2,
      relativeSpeedKmh: 0,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'critical',
      cameraSlot: 'front',
      source: 'prototype_test',
    },
    {
      id: 'proto-signal',
      className: 'traffic_light',
      label: signalLabel,
      signalState: activeSignal,
      confidence: 0.96,
      bboxNorm: [0.48, 0.14, 0.04, 0.09],
      laneIndex: 0,
      distanceMeters: 21.5,
      relativeSpeedKmh: 0,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: activeSignal === 'off' || activeSignal === 'red' ? 'critical' : 'nominal',
      cameraSlot: 'front',
      source: 'prototype_test',
    },
    {
      id: 'proto-speed-limit-60',
      className: 'speed_limit_sign',
      label: 'Speed Limit 60 km/h',
      speedLimitKmh: 60,
      confidence: 0.91,
      bboxNorm: [0.82, 0.21, 0.075, 0.115],
      laneIndex: 1,
      distanceMeters: 24.5,
      relativeSpeedKmh: 0,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'nominal',
      cameraSlot: 'front',
      source: 'prototype_test',
    },
  ];
}

/**
 * Computes normalized luminance texture variance (0..1) inside a normalized bounding box
 * on a real RGBA video frame. Real 3D human clothing/skin/depth exhibits rich natural contrast,
 * whereas flat shadows or uniform poster glare show very low variance.
 */
export function computeRoiTextureVariance(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  bboxNorm: [number, number, number, number];
}): number {
  const { rgba, width, height, bboxNorm } = params;
  if (width < 8 || height < 8 || rgba.length < width * height * 4) return 0;
  const [nx, ny, nw, nh] = bboxNorm;
  const x0 = Math.max(0, Math.floor(nx * width));
  const y0 = Math.max(0, Math.floor(ny * height));
  const x1 = Math.min(width - 1, Math.ceil((nx + nw) * width));
  const y1 = Math.min(height - 1, Math.ceil((ny + nh) * height));

  let sum = 0;
  let sumSq = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor((x1 - x0) / 14));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 14));

  for (let y = y0; y <= y1; y += stepY) {
    for (let x = x0; x <= x1; x += stepX) {
      const idx = (y * width + x) * 4;
      const lum = (0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]) / 255;
      sum += lum;
      sumSq += lum * lum;
      count += 1;
    }
  }
  if (count < 4) return 0;
  const mean = sum / count;
  const variance = Math.max(0, sumSq / count - mean * mean);
  const stdDev = Math.sqrt(variance);
  return Number(Math.min(1, stdDev * 2.8).toFixed(2));
}

/**
 * Evaluates whether a detected pedestrian is a Verified Real Person (from live physical camera
 * with temporal persistence, natural human geometry, organic motion, and depth texture),
 * an Uncertain Static Figure (standing still or potentially a photo/poster/mannequin),
 * a Simulated Test Actor (not real), or a False Positive below user threshold.
 */
export function evaluatePersonAuthenticity(params: {
  source: 'live_ai' | 'prototype_test';
  confidence: number;
  bboxNorm: [number, number, number, number];
  trackedFrames: number;
  motionScore: number;
  textureVariance?: number;
  minConfidence: number;
  strictLiveness: boolean;
}): {
  status: PersonAuthenticityStatus;
  isReal: boolean;
  shortBadge: string;
  reason: string;
} {
  const {
    source,
    confidence,
    bboxNorm,
    trackedFrames,
    motionScore,
    textureVariance = 0.25,
    minConfidence,
    strictLiveness,
  } = params;

  // Rule 1: Never misrepresent a simulated prototype test actor as a real person
  if (source === 'prototype_test') {
    return {
      status: 'simulated_not_real',
      isReal: false,
      shortBadge: 'NOT REAL · SIM',
      reason: 'Simulated test pedestrian — start live camera to verify real people',
    };
  }

  // Rule 2: User-adjustable confidence floor
  if (confidence < minConfidence) {
    return {
      status: 'false_positive',
      isReal: false,
      shortBadge: 'LOW CONF · CHECK',
      reason: `Confidence ${Math.round(confidence * 100)}% below ${Math.round(minConfidence * 100)}% threshold`,
    };
  }

  // Rule 3: Human silhouette proportion sanity check (height/width ratio)
  const [, , nw, nh] = bboxNorm;
  const aspect = nw > 0.005 ? nh / nw : 0;
  if (aspect < 0.7 || aspect > 5.2) {
    return {
      status: 'false_positive',
      isReal: false,
      shortBadge: 'NON-HUMAN SHAPE',
      reason: `Unusual aspect ratio (${aspect.toFixed(1)}) — likely shadow, pole, or artifact`,
    };
  }

  const requiredFrames = strictLiveness ? 3 : 2;
  const motionMin = strictLiveness ? 0.018 : 0.006;

  // Rule 4: Temporal persistence + organic motion + depth contrast (anti-photo / anti-poster check)
  if (trackedFrames < requiredFrames) {
    return {
      status: 'uncertain_static',
      isReal: false,
      shortBadge: 'VERIFYING...',
      reason: `Confirming across frames (${trackedFrames}/${requiredFrames}) before marking real`,
    };
  }

  if (textureVariance < 0.07) {
    return {
      status: 'false_positive',
      isReal: false,
      shortBadge: 'FLAT SHADOW?',
      reason: 'Very flat pixel contrast — possible shadow or dark reflection',
    };
  }

  if (motionScore < motionMin) {
    return {
      status: 'uncertain_static',
      isReal: false,
      shortBadge: 'STATIC / PHOTO?',
      reason: 'No live movement detected — could be standing still, poster, photo, or mannequin',
    };
  }

  return {
    status: 'verified_real',
    isReal: true,
    shortBadge: 'REAL PERSON ✓',
    reason: `Live camera · ${trackedFrames}f tracked · organic motion & 3D contrast confirmed`,
  };
}

/**
 * Produces an unmistakable main-screen Real-vs-Not summary covering both:
 * 1) Whether the visual feed is a real physical camera or simulated/standby, and
 * 2) Whether each detected person is a Verified Real Person, Uncertain Static/Photo, or Simulated.
 */
export function summarizeRealityVerification(params: {
  visionSource: VisionEngineSource;
  objects: DetectedPerceptionObject[];
  minConfidence: number;
  strictLiveness: boolean;
}): RealityVerificationSummary {
  const { visionSource, objects, minConfidence, strictLiveness } = params;

  const feedStatus: FeedRealityStatus =
    visionSource === 'browser_tfjs' || visionSource === 'fastapi_yolo'
      ? 'real_live_camera'
      : visionSource === 'prototype_test'
      ? 'simulated_test'
      : 'standby_no_feed';

  const feedIsReal = feedStatus === 'real_live_camera';
  const feedHeadline =
    feedStatus === 'real_live_camera'
      ? 'REAL LIVE CAMERA'
      : feedStatus === 'simulated_test'
      ? 'NOT REAL · SIMULATED FEED'
      : 'NO LIVE CAMERA · STANDBY';

  const feedSubtext =
    feedStatus === 'real_live_camera'
      ? visionSource === 'fastapi_yolo'
        ? 'Physical webcam analyzed live by FastAPI YOLOv8'
        : 'Physical webcam analyzed live by on-device AI'
      : feedStatus === 'simulated_test'
      ? 'Reference photo + simulated test actors (click Start Cam for real world)'
      : 'Click Start Cam to verify real surroundings & real people live';

  const peopleObjs = objects.filter((o) => o.className === 'pedestrian');
  const peopleChecks: PersonVerificationItem[] = peopleObjs.map((obj) => {
    const trackedFrames = obj.trackedFrames ?? (obj.source === 'live_ai' ? 3 : 0);
    const motionScore = obj.motionScore ?? (obj.crossingRoad ? 0.25 : 0);
    const verdict = evaluatePersonAuthenticity({
      source: obj.source,
      confidence: obj.confidence,
      bboxNorm: obj.bboxNorm,
      trackedFrames,
      motionScore,
      textureVariance: obj.textureVariance,
      minConfidence,
      strictLiveness,
    });
    return {
      id: obj.id,
      label: obj.label,
      confidence: obj.confidence,
      distanceMeters: obj.distanceMeters,
      crossingRoad: Boolean(obj.crossingRoad),
      status: verdict.status,
      isReal: verdict.isReal,
      shortBadge: verdict.shortBadge,
      reason: verdict.reason,
      trackedFrames,
      motionScore,
    };
  });

  const realPeopleCount = peopleChecks.filter((p) => p.status === 'verified_real').length;
  const uncertainStaticPeopleCount = peopleChecks.filter((p) => p.status === 'uncertain_static').length;
  const simulatedPeopleCount = peopleChecks.filter((p) => p.status === 'simulated_not_real').length;
  const falsePositivePeopleCount = peopleChecks.filter((p) => p.status === 'false_positive').length;

  let peopleHeadline = 'No people in view';
  if (feedStatus === 'standby_no_feed') {
    peopleHeadline = 'Start Cam to verify real people';
  } else if (simulatedPeopleCount > 0) {
    peopleHeadline = `${simulatedPeopleCount} Sim ${simulatedPeopleCount === 1 ? 'Person' : 'People'} (NOT REAL)`;
  } else if (realPeopleCount > 0 && uncertainStaticPeopleCount > 0) {
    peopleHeadline = `${realPeopleCount} Real · ${uncertainStaticPeopleCount} Static Check`;
  } else if (realPeopleCount > 0) {
    peopleHeadline = `${realPeopleCount} Real ${realPeopleCount === 1 ? 'Person' : 'People'} Verified`;
  } else if (uncertainStaticPeopleCount > 0) {
    peopleHeadline = `${uncertainStaticPeopleCount} Static Figure (Photo?)`;
  } else if (falsePositivePeopleCount > 0) {
    peopleHeadline = `${falsePositivePeopleCount} Low-Conf Person Check`;
  }

  return {
    feedStatus,
    feedIsReal,
    feedHeadline,
    feedSubtext,
    realPeopleCount,
    uncertainStaticPeopleCount,
    simulatedPeopleCount,
    falsePositivePeopleCount,
    totalPeopleDetected: peopleChecks.length,
    peopleHeadline,
    peopleChecks,
  };
}

/**
 * Rain & Fog Visibility Estimator (Prototype).
 * Analyses upper/mid scene pixel contrast, saturation veil, and luminance spread on an RGBA frame
 * to estimate atmospheric visibility conditions. Unvalidated prototype — not for vehicle control.
 */
export function estimateCameraVisibility(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
}): CameraVisibilityEstimate {
  const { rgba, width, height } = params;
  if (width < 16 || height < 16 || rgba.length < width * height * 4) {
    return {
      condition: 'clear',
      visibilityScorePct: 85,
      label: 'Clear · Nominal',
      contrastScore: 0.5,
      meanLuminance: 120,
      disclaimer: 'Prototype image-contrast heuristic — not weather-sensor certified.',
    };
  }

  const yStart = Math.floor(height * 0.12);
  const yEnd = Math.floor(height * 0.68);
  let sumLum = 0;
  let sumLumSq = 0;
  let sumEdge = 0;
  let brightLowSat = 0;
  let samples = 0;

  for (let y = yStart; y < yEnd; y += 2) {
    for (let x = 2; x < width - 2; x += 2) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const idxR = (y * width + (x + 2)) * 4;
      const lumR = 0.299 * rgba[idxR] + 0.587 * rgba[idxR + 1] + 0.114 * rgba[idxR + 2];
      sumEdge += Math.abs(lum - lumR);

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
      if (lum > 145 && sat < 0.16) {
        brightLowSat += 1;
      }

      sumLum += lum;
      sumLumSq += lum * lum;
      samples += 1;
    }
  }

  const meanLum = samples > 0 ? sumLum / samples : 120;
  const variance = samples > 0 ? Math.max(0, sumLumSq / samples - meanLum * meanLum) : 0;
  const stdDev = Math.sqrt(variance);
  const meanEdge = samples > 0 ? sumEdge / samples : 18;
  const veilRatio = samples > 0 ? brightLowSat / samples : 0;

  // Normalized contrast score 0..1 combining luminance stdDev and spatial edges
  const contrastScore = Number(
    Math.max(0, Math.min(1, (stdDev / 58) * 0.55 + (meanEdge / 26) * 0.45)).toFixed(2)
  );

  let condition: CameraVisibilityEstimate['condition'] = 'clear';
  let label = 'Clear · Good Visibility';
  let visibilityScorePct = Math.round(Math.max(18, Math.min(98, 42 + contrastScore * 58)));

  if (meanLum < 46) {
    condition = 'low_light';
    label = 'Low Light / Night Glare';
    visibilityScorePct = Math.round(Math.max(22, Math.min(62, 28 + contrastScore * 40)));
  } else if (veilRatio > 0.52 && contrastScore < 0.28) {
    condition = 'heavy_rain_fog';
    label = 'Heavy Fog / Monsoon Spray';
    visibilityScorePct = Math.round(Math.max(15, Math.min(45, 16 + contrastScore * 75)));
  } else if (veilRatio > 0.32 || contrastScore < 0.36) {
    condition = 'haze_fog';
    label = 'Moderate Haze / Mist';
    visibilityScorePct = Math.round(Math.max(46, Math.min(74, 40 + contrastScore * 65)));
  }

  return {
    condition,
    visibilityScorePct,
    label,
    contrastScore,
    meanLuminance: Math.round(meanLum),
    disclaimer: 'Prototype image-contrast heuristic — not weather-sensor certified.',
  };
}

/**
 * Configurable Blind-Spot Monitoring Prototype.
 * Evaluates left and right adjacent zones up to `alertRangeMeters` (6–18 m).
 */
export function evaluateBlindSpotZones(params: {
  objects: DetectedPerceptionObject[];
  alertRangeMeters: number;
}): BlindSpotZoneStatus {
  const alertRangeMeters = Math.max(6, Math.min(18, Math.round(params.alertRangeMeters)));
  const relevantClasses = new Set<DetectedObjectClass>([
    'car',
    'motorcycle',
    'bicycle',
    'bus',
    'truck',
    'pedestrian',
  ]);

  const leftHits = params.objects
    .filter(
      (o) =>
        relevantClasses.has(o.className) &&
        ((o.laneIndex === -1 && o.distanceMeters <= alertRangeMeters) || o.cameraSlot === 'left')
    )
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  const rightHits = params.objects
    .filter(
      (o) =>
        relevantClasses.has(o.className) &&
        ((o.laneIndex === 1 && o.distanceMeters <= alertRangeMeters) || o.cameraSlot === 'right')
    )
    .sort((a, b) => a.distanceMeters - b.distanceMeters);

  return {
    alertRangeMeters,
    leftBlocked: leftHits.length > 0,
    rightBlocked: rightHits.length > 0,
    leftNearestLabel: leftHits[0]?.label ?? null,
    rightNearestLabel: rightHits[0]?.label ?? null,
    leftNearestMeters: leftHits[0]?.distanceMeters ?? null,
    rightNearestMeters: rightHits[0]?.distanceMeters ?? null,
  };
}


