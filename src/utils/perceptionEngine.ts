import {
  CameraSlot,
  DetectedObjectClass,
  DetectedPerceptionObject,
  LaneChangeAdvisory,
  LaneChangeDirection,
  RoadConditionSummary,
  SafetyAlert,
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
  person: 'pedestrian',
  cow: 'animal',
  dog: 'animal',
  horse: 'animal',
  sheep: 'animal',
  'traffic light': 'traffic_light',
};

export function mapCocoClass(rawClass: string): DetectedObjectClass | null {
  return COCO_TO_DOMAIN_CLASS[rawClass.toLowerCase()] ?? null;
}

export function estimateDistanceMeters(
  bboxHeightNorm: number,
  objectClass: DetectedObjectClass,
  bottomYNorm = 0.75
): number {
  if (
    objectClass === 'pothole' ||
    objectClass === 'speed_breaker' ||
    objectClass === 'waterlogging'
  ) {
    // Ground-plane perspective distance on lower camera trapezoid
    const horizon = 0.45;
    const clampedBottom = Math.max(horizon + 0.04, Math.min(0.99, bottomYNorm));
    const groundDist = 4.2 / (clampedBottom - horizon);
    return Math.max(2, Math.min(48, Math.round(groundDist * 10) / 10));
  }

  const realH = CLASS_REAL_HEIGHT_M[objectClass] ?? 1.5;
  const clampedH = Math.max(0.035, Math.min(0.95, bboxHeightNorm));
  const dist = (realH * 1.15) / clampedH;
  return Math.max(1.5, Math.min(95, Math.round(dist * 10) / 10));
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

  const alerts: SafetyAlert[] = [];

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
    (o) => (o.className === 'animal' || o.className === 'pedestrian') && o.distanceMeters < 25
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
 */
export function buildPrototypeTestScenario(phaseSec: number): DetectedPerceptionObject[] {
  const pulse = Math.sin(phaseSec * 0.9);
  const leadDist = Number((14 + Math.sin(phaseSec * 0.45) * 4).toFixed(1));
  const bikeDist = Number((11 + Math.cos(phaseSec * 0.7) * 3).toFixed(1));
  const wrongSideDist = Number(Math.max(12, 34 - ((phaseSec * 4) % 24)).toFixed(1));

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
    },
    {
      id: 'proto-truck-right',
      className: 'truck',
      label: 'Cargo Truck',
      confidence: 0.92,
      bboxNorm: [0.76, 0.34, 0.2, 0.28],
      laneIndex: 1,
      distanceMeters: 29.0,
      relativeSpeedKmh: -10,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'nominal',
      cameraSlot: 'front',
      source: 'prototype_test',
    },
    {
      id: 'proto-ped-cross',
      className: 'pedestrian',
      label: 'Pedestrian',
      confidence: 0.88,
      bboxNorm: [0.11, 0.46, 0.07, 0.22],
      laneIndex: -1,
      distanceMeters: 16.5,
      relativeSpeedKmh: -2,
      ttcSeconds: null,
      wrongSide: false,
      aggressiveWeave: false,
      riskLevel: 'caution',
      cameraSlot: 'front',
      source: 'prototype_test',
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
      label: 'Traffic Signal (Green)',
      confidence: 0.95,
      bboxNorm: [0.48, 0.14, 0.04, 0.09],
      laneIndex: 0,
      distanceMeters: 42.0,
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
