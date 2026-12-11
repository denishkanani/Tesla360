import type {
  CameraSlot,
  DetectedObjectClass,
  DetectedPerceptionObject,
  MovementDirectionLabel,
  TrafficSignalState,
} from '../types/trip';
import {
  BrowserCameraIntrinsics,
  CAMERA_INTRINSICS_PRESETS,
  computeTtcWithUncertaintyBrowser,
  estimateCalibratedDistanceBrowser,
  estimateLaneIndex,
} from './perceptionEngine';

export interface ClassicalClassificationResult {
  className: DetectedObjectClass;
  label: string;
  confidence: number;
  reason: string;
}

/**
 * Classifies a detected pixel blob strictly via deterministic aspect ratio,
 * vertical position, motion score, and calibrated physical extents.
 * Falls back to `unknown_object` ("Unknown Object") whenever rules are ambiguous.
 */
export function classifyBlobGeometry(params: {
  widthNorm: number;
  heightNorm: number;
  bottomYNorm: number;
  motionScore: number;
  edgeDensity: number;
  intrinsics?: BrowserCameraIntrinsics;
}): ClassicalClassificationResult {
  const {
    widthNorm,
    heightNorm,
    bottomYNorm,
    motionScore,
    edgeDensity,
    intrinsics = CAMERA_INTRINSICS_PRESETS.uncalibrated_default,
  } = params;

  const aspect = widthNorm / Math.max(0.01, heightNorm);
  const areaNorm = widthNorm * heightNorm;

  if (areaNorm < 0.0018 || edgeDensity < 0.08 || bottomYNorm < 0.28) {
    return {
      className: 'unknown_object',
      label: 'Unknown Object',
      confidence: 0.42,
      reason: 'Insufficient edge support or out-of-ground-plane geometry',
    };
  }

  // Approximate metric width/height from calibrated pinhole if height > 0.03
  const estDist =
    intrinsics.calibrated && heightNorm > 0.03
      ? (intrinsics.fyNorm * 1.55) / heightNorm
      : null;
  const estWidthM =
    estDist !== null ? (widthNorm * estDist) / Math.max(0.2, intrinsics.fxNorm) : null;

  // Upright narrow silhouette => Pedestrian or Two-wheeler
  if (aspect >= 0.24 && aspect <= 0.62 && heightNorm >= 0.075 && heightNorm <= 0.65) {
    if (estWidthM !== null && estWidthM > 1.25) {
      return {
        className: 'unknown_object',
        label: 'Unknown Object',
        confidence: 0.48,
        reason: 'Upright silhouette exceeds human lateral width',
      };
    }
    if (aspect < 0.48 && motionScore >= 0.015) {
      return {
        className: 'pedestrian',
        label: 'Pedestrian',
        confidence: Number(Math.min(0.84, 0.56 + edgeDensity * 0.45).toFixed(2)),
        reason: 'Tall narrow moving silhouette within road zone',
      };
    }
    if (aspect <= 0.54 && widthNorm < 0.14) {
      return {
        className: 'scooter',
        label: 'Scooter / Two-Wheeler',
        confidence: Number(Math.min(0.8, 0.53 + edgeDensity * 0.4).toFixed(2)),
        reason: 'Compact step-through scooter silhouette',
      };
    }
    return {
      className: 'motorcycle',
      label: 'Bike / Two-Wheeler',
      confidence: Number(Math.min(0.79, 0.52 + edgeDensity * 0.4).toFixed(2)),
      reason: 'Semi-upright two-wheeler aspect profile',
    };
  }

  // Tall & wide heavy vehicle => Truck or Bus
  if (aspect >= 0.72 && aspect <= 1.55 && heightNorm >= 0.19 && widthNorm >= 0.14) {
    const isBusLike = aspect <= 1.12 && edgeDensity >= 0.16;
    return {
      className: isBusLike ? 'bus' : 'truck',
      label: isBusLike ? 'Bus' : 'Truck',
      confidence: Number(Math.min(0.83, 0.55 + edgeDensity * 0.42).toFixed(2)),
      reason: isBusLike
        ? 'Tall rectangular transit chassis ratio'
        : 'Large heavy commercial chassis ratio',
    };
  }

  // Standard four-wheeler aspect ratio => Car
  if (aspect >= 0.95 && aspect <= 2.35 && heightNorm >= 0.055 && widthNorm >= 0.065) {
    return {
      className: 'car',
      label: 'Car',
      confidence: Number(Math.min(0.86, 0.58 + edgeDensity * 0.45).toFixed(2)),
      reason: 'Passenger car aspect ratio & road-contact elevation',
    };
  }

  // Anything failing deterministic geometry priors MUST be marked Unknown Object
  return {
    className: 'unknown_object',
    label: 'Unknown Object',
    confidence: 0.46,
    reason: `Ambiguous geometry (aspect=${aspect.toFixed(2)}, area=${areaNorm.toFixed(4)})`,
  };
}

/**
 * Pure classical HSV luminance/chroma detector for traffic signals in upper FOV (top 48%).
 */
export function detectTrafficLightFromRgba(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  cameraSlot: CameraSlot;
  intrinsics?: BrowserCameraIntrinsics;
}): DetectedPerceptionObject | null {
  const { rgba, width, height, cameraSlot, intrinsics } = params;
  if (width < 32 || height < 32 || rgba.length < width * height * 4) return null;

  const maxY = Math.floor(height * 0.48);
  const startX = Math.floor(width * 0.15);
  const endX = Math.floor(width * 0.85);

  const gridCols = 16;
  const gridRows = 8;
  const cellW = Math.max(2, Math.floor((endX - startX) / gridCols));
  const cellH = Math.max(2, Math.floor(maxY / gridRows));

  let bestCell: {
    cx: number;
    cy: number;
    cw: number;
    ch: number;
    state: TrafficSignalState;
    score: number;
  } | null = null;

  for (let row = 0; row < gridRows; row++) {
    for (let col = 0; col < gridCols; col++) {
      const x0 = startX + col * cellW;
      const y0 = row * cellH;
      let redHits = 0;
      let amberHits = 0;
      let greenHits = 0;
      let samples = 0;

      for (let y = y0; y < Math.min(maxY, y0 + cellH); y += 2) {
        for (let x = x0; x < Math.min(endX, x0 + cellW); x += 2) {
          const i = (y * width + x) * 4;
          const r = rgba[i];
          const g = rgba[i + 1];
          const b = rgba[i + 2];
          samples += 1;

          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
          if (maxC < 165 || sat < 0.48) continue;

          if (r > 190 && g < 95 && b < 95) {
            redHits += 1;
          } else if (r > 195 && g >= 115 && g <= 215 && b < 90) {
            amberHits += 1;
          } else if (g > 180 && r < 115 && b < 165) {
            greenHits += 1;
          }
        }
      }

      if (samples === 0) continue;
      const candidates: Array<{ state: TrafficSignalState; hits: number }> = [
        { state: 'red', hits: redHits },
        { state: 'amber', hits: amberHits },
        { state: 'green', hits: greenHits },
      ];
      const top = candidates.sort((a, b) => b.hits - a.hits)[0];
      const ratio = top.hits / samples;
      // Compact bright beacon should occupy small concentrated cluster (not whole sky)
      if (ratio >= 0.22 && ratio <= 0.88 && top.hits >= 4) {
        if (!bestCell || ratio > bestCell.score) {
          bestCell = {
            cx: x0,
            cy: y0,
            cw: cellW,
            ch: cellH * 2,
            state: top.state,
            score: ratio,
          };
        }
      }
    }
  }

  if (!bestCell) return null;
  const nx = bestCell.cx / width;
  const ny = bestCell.cy / height;
  const nw = Math.min(0.12, bestCell.cw / width);
  const nh = Math.min(0.18, bestCell.ch / height);
  const dist = estimateCalibratedDistanceBrowser({
    bboxHeightNorm: Math.max(0.05, nh),
    bottomYNorm: ny + nh,
    objectClass: 'traffic_light',
    intrinsics,
  });

  return {
    id: `cv-signal-${bestCell.state}`,
    className: 'traffic_light',
    label: `Traffic Light (${bestCell.state.toUpperCase()})`,
    confidence: Number(Math.min(0.9, 0.56 + bestCell.score * 0.4).toFixed(2)),
    bboxNorm: [nx, ny, nw, nh],
    laneIndex: estimateLaneIndex(nx + nw * 0.5),
    distanceMeters: dist.distanceMeters,
    distanceUncertaintyMeters: dist.uncertaintyMeters,
    calibrationStatus: dist.calibrationStatus,
    distanceMethod: dist.method,
    relativeSpeedKmh: 0,
    ttcSeconds: null,
    ttcUncertaintySeconds: null,
    wrongSide: false,
    aggressiveWeave: false,
    riskLevel: bestCell.state === 'red' ? 'caution' : 'nominal',
    signalState: bestCell.state,
    cameraSlot,
    source: 'live_cv',
  };
}

/**
 * Deterministic shape + HSV chroma road-sign detector (red regulatory Stop / ring signs)
 * inside the upper-right roadside corridor. Never fabricates uncertain signs.
 */
export function detectRoadSignsFromRgba(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  cameraSlot: CameraSlot;
  intrinsics?: BrowserCameraIntrinsics;
}): DetectedPerceptionObject | null {
  const { rgba, width, height, cameraSlot, intrinsics } = params;
  if (width < 48 || height < 48 || rgba.length < width * height * 4) return null;

  const startX = Math.floor(width * 0.48);
  const endX = Math.floor(width * 0.96);
  const startY = Math.floor(height * 0.1);
  const endY = Math.floor(height * 0.56);

  const cellW = Math.max(8, Math.floor((endX - startX) / 10));
  const cellH = Math.max(8, Math.floor((endY - startY) / 6));

  let bestSign: { x0: number; y0: number; w: number; h: number; fill: number; whiteCenter: number } | null = null;

  for (let y0 = startY; y0 <= endY - cellH; y0 += Math.max(4, Math.floor(cellH * 0.5))) {
    for (let x0 = startX; x0 <= endX - cellW; x0 += Math.max(4, Math.floor(cellW * 0.5))) {
      let redCount = 0;
      let brightInnerCount = 0;
      let total = 0;
      let minX = x0 + cellW;
      let maxX = x0;
      let minY = y0 + cellH;
      let maxY = y0;

      for (let y = y0; y < y0 + cellH; y++) {
        for (let x = x0; x < x0 + cellW; x++) {
          const i = (y * width + x) * 4;
          const r = rgba[i];
          const g = rgba[i + 1];
          const b = rgba[i + 2];
          total += 1;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
          if (r > 155 && g < 85 && b < 85 && sat > 0.45) {
            redCount += 1;
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          } else if (r > 195 && g > 195 && b > 195) {
            brightInnerCount += 1;
          }
        }
      }

      if (total === 0 || redCount < 16) continue;
      const fill = redCount / total;
      const whiteCenter = brightInnerCount / total;
      const bw = Math.max(1, maxX - minX + 1);
      const bh = Math.max(1, maxY - minY + 1);
      const aspect = bw / bh;

      if (fill >= 0.25 && fill <= 0.85 && whiteCenter >= 0.04 && aspect >= 0.72 && aspect <= 1.38) {
        if (!bestSign || fill > bestSign.fill) {
          bestSign = { x0: minX, y0: minY, w: bw, h: bh, fill, whiteCenter };
        }
      }
    }
  }

  if (!bestSign) return null;
  const nx = bestSign.x0 / width;
  const ny = bestSign.y0 / height;
  const nw = bestSign.w / width;
  const nh = bestSign.h / height;
  const dist = estimateCalibratedDistanceBrowser({
    bboxHeightNorm: Math.max(0.05, nh),
    bottomYNorm: ny + nh,
    objectClass: 'stop_sign',
    intrinsics,
  });

  return {
    id: 'cv-sign-stop-regulatory',
    className: 'stop_sign',
    label: 'Regulatory Stop / Red Sign',
    confidence: Number(Math.min(0.84, 0.56 + bestSign.fill * 0.35).toFixed(2)),
    bboxNorm: [Number(nx.toFixed(4)), Number(ny.toFixed(4)), Number(nw.toFixed(4)), Number(nh.toFixed(4))],
    laneIndex: estimateLaneIndex(nx + nw * 0.5),
    distanceMeters: dist.distanceMeters,
    distanceUncertaintyMeters: dist.uncertaintyMeters,
    calibrationStatus: dist.calibrationStatus,
    distanceMethod: dist.method,
    relativeSpeedKmh: 0,
    ttcSeconds: null,
    ttcUncertaintySeconds: null,
    wrongSide: false,
    aggressiveWeave: false,
    riskLevel: 'caution',
    cameraSlot,
    source: 'live_cv',
  };
}

interface InternalTrack {
  id: string;
  className: DetectedObjectClass;
  bbox: [number, number, number, number];
  vxNormPerSec: number;
  vyNormPerSec: number;
  distanceM: number;
  velocityMps: number;
  frames: number;
  missed: number;
  firstTimestampMs: number;
  lastTimestampMs: number;
  colorSignature?: [number, number, number];
  lastDet: DetectedPerceptionObject;
}

export function clampBboxNorm(
  bbox: [number, number, number, number]
): [number, number, number, number] {
  const x = Math.max(0, Math.min(0.99, bbox[0]));
  const y = Math.max(0, Math.min(0.99, bbox[1]));
  const w = Math.max(0.01, Math.min(1 - x, bbox[2]));
  const h = Math.max(0.01, Math.min(1 - y, bbox[3]));
  return [
    Number(x.toFixed(4)),
    Number(y.toFixed(4)),
    Number(w.toFixed(4)),
    Number(h.toFixed(4)),
  ];
}

function computeIoU(a: [number, number, number, number], b: [number, number, number, number]): number {
  const ax2 = a[0] + a[2];
  const ay2 = a[1] + a[3];
  const bx2 = b[0] + b[2];
  const by2 = b[1] + b[3];
  const ix1 = Math.max(a[0], b[0]);
  const iy1 = Math.max(a[1], b[1]);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);
  if (ix2 <= ix1 || iy2 <= iy1) return 0;
  const inter = (ix2 - ix1) * (iy2 - iy1);
  const union = a[2] * a[3] + b[2] * b[3] - inter;
  return union > 0 ? inter / union : 0;
}

function colorCosineSimilarity(
  a?: [number, number, number],
  b?: [number, number, number]
): number {
  if (!a || !b) return 0.7;
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const magA = Math.hypot(a[0], a[1], a[2]);
  const magB = Math.hypot(b[0], b[1], b[2]);
  if (magA < 1e-4 || magB < 1e-4) return 0.5;
  return Math.max(0, Math.min(1, dot / (magA * magB)));
}

function deriveMovementDirection(
  vxNormPerSec: number,
  closingVelocityMps: number
): MovementDirectionLabel {
  if (Math.abs(vxNormPerSec) > 0.08) {
    return vxNormPerSec < 0 ? 'crossing_left' : 'crossing_right';
  }
  if (closingVelocityMps > 0.75) return 'approaching';
  if (closingVelocityMps < -0.75) return 'receding';
  return 'stationary';
}

/**
 * ByteTrack-inspired two-stage (high-conf + low-conf recovery) Kalman/alpha-beta
 * tracker with optical center-shift velocity and color signature re-identification.
 */
export class BrowserClassicalTracker {
  private nextId = 1;
  private tracks = new Map<string, InternalTrack>();

  update(
    detections: DetectedPerceptionObject[],
    timestampMs = Date.now(),
    egoSpeedKmh = 0
  ): DetectedPerceptionObject[] {
    const matchedTrackIds = new Set<string>();
    const matchedDetIndices = new Set<number>();
    const results: DetectedPerceptionObject[] = [];

    const normalizedDets = detections.map((rawDet) => ({
      ...rawDet,
      bboxNorm: clampBboxNorm(rawDet.bboxNorm),
    }));

    // Predict current bbox center with constant-velocity kinematic step for tight matching
    const predictTrackBox = (trk: InternalTrack): [number, number, number, number] => {
      const dt = Math.max(0, Math.min(0.6, (timestampMs - trk.lastTimestampMs) / 1000));
      return clampBboxNorm([
        trk.bbox[0] + trk.vxNormPerSec * dt,
        trk.bbox[1] + trk.vyNormPerSec * dt,
        trk.bbox[2],
        trk.bbox[3],
      ]);
    };

    const runAssociationPass = (detIndices: number[], minIou: number) => {
      const pairs: Array<{ score: number; trackId: string; detIdx: number }> = [];
      for (const detIdx of detIndices) {
        if (matchedDetIndices.has(detIdx)) continue;
        const det = normalizedDets[detIdx];
        for (const [trackId, trk] of this.tracks.entries()) {
          if (matchedTrackIds.has(trackId)) continue;
          const predBox = predictTrackBox(trk);
          const iou = Math.max(computeIoU(trk.bbox, det.bboxNorm), computeIoU(predBox, det.bboxNorm));
          if (iou < minIou) continue;
          const classBonus = trk.className === det.className ? 0.14 : 0;
          const appSim = colorCosineSimilarity(trk.colorSignature, det.colorSignature) * 0.12;
          pairs.push({ score: iou + classBonus + appSim, trackId, detIdx });
        }
      }
      pairs.sort((a, b) => b.score - a.score);
      for (const p of pairs) {
        if (matchedTrackIds.has(p.trackId) || matchedDetIndices.has(p.detIdx)) continue;
        matchedTrackIds.add(p.trackId);
        matchedDetIndices.add(p.detIdx);

        const trk = this.tracks.get(p.trackId)!;
        const det = normalizedDets[p.detIdx];
        const dtSec = Math.max(0.04, (timestampMs - trk.lastTimestampMs) / 1000);

        const prevCx = trk.bbox[0] + trk.bbox[2] * 0.5;
        const prevCy = trk.bbox[1] + trk.bbox[3] * 0.5;
        const curCx = det.bboxNorm[0] + det.bboxNorm[2] * 0.5;
        const curCy = det.bboxNorm[1] + det.bboxNorm[3] * 0.5;
        const instVx = (curCx - prevCx) / dtSec;
        const instVy = (curCy - prevCy) / dtSec;
        trk.vxNormPerSec = trk.vxNormPerSec * 0.55 + instVx * 0.45;
        trk.vyNormPerSec = trk.vyNormPerSec * 0.55 + instVy * 0.45;

        const closingMps = (trk.distanceM - det.distanceMeters) / dtSec;
        const smoothedV = trk.frames >= 2 ? trk.velocityMps * 0.65 + closingMps * 0.35 : closingMps;
        const smoothedDist = trk.distanceM * 0.45 + det.distanceMeters * 0.55;

        trk.bbox = det.bboxNorm;
        trk.distanceM = smoothedDist;
        trk.velocityMps = Math.max(-35, Math.min(35, smoothedV));
        trk.frames += 1;
        trk.missed = 0;
        trk.lastTimestampMs = timestampMs;
        if (det.colorSignature) trk.colorSignature = det.colorSignature;

        const closingKmh = Math.round(trk.velocityMps * 3.6);
        const estimatedSpeedKmh =
          det.calibrationStatus === 'calibrated'
            ? Math.max(0, Math.round(egoSpeedKmh - closingKmh))
            : null;
        const ttc =
          trk.frames >= 2 && closingKmh > 2
            ? computeTtcWithUncertaintyBrowser({
                distanceMeters: smoothedDist,
                distanceUncertaintyMeters: det.distanceUncertaintyMeters ?? 1.4,
                closingSpeedKmh: closingKmh,
              })
            : { ttcSeconds: null, ttcUncertaintySeconds: null };

        const confirmed = trk.frames >= 2;
        const trackingDurationMs = Math.max(0, timestampMs - trk.firstTimestampMs);
        const trackingConfidence = Number(
          Math.min(0.99, det.confidence * 0.65 + Math.min(1, trk.frames / 6) * 0.35).toFixed(2)
        );
        const out: DetectedPerceptionObject = {
          ...det,
          id: trk.id,
          trackId: trk.id,
          distanceMeters: Number(smoothedDist.toFixed(1)),
          relativeSpeedKmh: -closingKmh,
          estimatedSpeedKmh,
          movementDirection: deriveMovementDirection(trk.vxNormPerSec, trk.velocityMps),
          ttcSeconds: ttc.ttcSeconds,
          ttcUncertaintySeconds: ttc.ttcUncertaintySeconds,
          trackedFrames: trk.frames,
          trackingDurationMs,
          lastSeenAtMs: timestampMs,
          trackingConfidence,
          confirmationState: confirmed ? 'confirmed' : 'tentative',
          occluded: false,
        };
        trk.lastDet = out;
        results.push(out);
      }
    };

    // ByteTrack Stage 1: high-confidence detections (>= 0.45)
    const highIndices: number[] = [];
    const lowIndices: number[] = [];
    normalizedDets.forEach((d, idx) => {
      if (d.confidence >= 0.45) highIndices.push(idx);
      else if (d.confidence >= 0.25) lowIndices.push(idx);
    });
    runAssociationPass(highIndices, 0.22);
    // ByteTrack Stage 2: low-confidence occluded target recovery
    runAssociationPass(lowIndices, 0.28);

    // Spawn new tracks for unmatched high-confidence detections
    for (const detIdx of highIndices) {
      if (matchedDetIndices.has(detIdx)) continue;
      const det = normalizedDets[detIdx];
      const newId = `cv-trk-${this.nextId++}`;
      const out: DetectedPerceptionObject = {
        ...det,
        id: newId,
        trackId: newId,
        trackedFrames: 1,
        trackingDurationMs: 0,
        lastSeenAtMs: timestampMs,
        movementDirection: 'stationary',
        estimatedSpeedKmh: null,
        trackingConfidence: Number((det.confidence * 0.7).toFixed(2)),
        confirmationState: 'tentative',
        occluded: false,
      };
      this.tracks.set(newId, {
        id: newId,
        className: det.className,
        bbox: det.bboxNorm,
        vxNormPerSec: 0,
        vyNormPerSec: 0,
        distanceM: det.distanceMeters,
        velocityMps: 0,
        frames: 1,
        missed: 0,
        firstTimestampMs: timestampMs,
        lastTimestampMs: timestampMs,
        colorSignature: det.colorSignature,
        lastDet: out,
      });
      results.push(out);
    }

    for (const [id, trk] of this.tracks.entries()) {
      if (!matchedTrackIds.has(id)) {
        trk.missed += 1;
        if (trk.missed <= 2 && trk.frames >= 2) {
          const dtCoast = Math.max(0.05, (timestampMs - trk.lastTimestampMs) / 1000);
          const predictedDist = Math.max(1.2, trk.distanceM - trk.velocityMps * dtCoast);
          results.push({
            ...trk.lastDet,
            bboxNorm: predictTrackBox(trk),
            distanceMeters: Number(predictedDist.toFixed(1)),
            confidence: Number(Math.max(0.35, trk.lastDet.confidence * 0.85).toFixed(2)),
            trackingDurationMs: Math.max(0, timestampMs - trk.firstTimestampMs),
            lastSeenAtMs: trk.lastTimestampMs,
            confirmationState: 'confirmed',
            occluded: true,
          });
        } else if (trk.missed > 4) {
          this.tracks.delete(id);
        }
      }
    }

    return results;
  }

  reset(): void {
    this.tracks.clear();
    this.nextId = 1;
  }
}

export interface CrossCameraAssociationMatch {
  globalTrackId: string;
  className: DetectedObjectClass;
  cameraTracks: Array<{ cameraSlot: CameraSlot; trackId: string; worldBearingDeg: number; distanceMeters: number }>;
  fusedDistanceMeters: number;
}

const CAMERA_YAW_FOV_DEG: Record<string, { yawDeg: number; fovDeg: number }> = {
  front_main: { yawDeg: 0, fovDeg: 70 },
  front: { yawDeg: 0, fovDeg: 70 },
  left_pillar: { yawDeg: -55, fovDeg: 90 },
  right_pillar: { yawDeg: 55, fovDeg: 90 },
  front_wide: { yawDeg: -90, fovDeg: 120 },
  front_tele: { yawDeg: 90, fovDeg: 110 },
  left_repeater: { yawDeg: -140, fovDeg: 85 },
  left: { yawDeg: -140, fovDeg: 85 },
  right_repeater: { yawDeg: 140, fovDeg: 85 },
  right: { yawDeg: 140, fovDeg: 85 },
  rear_main: { yawDeg: 180, fovDeg: 110 },
  rear: { yawDeg: 180, fovDeg: 110 },
};

function normalizeDeg180(deg: number): number {
  let d = ((deg + 180) % 360 + 360) % 360 - 180;
  return d;
}

/**
 * Associates tracked objects across overlapping calibrated camera views using
 * vehicle-frame bearing & range consistency. Never fabricates matches across blind non-overlapping cams.
 */
export function associateTracksAcrossCameras(
  objects: DetectedPerceptionObject[],
  maxBearingDeltaDeg = 16,
  maxDistanceDeltaM = 4.5
): CrossCameraAssociationMatch[] {
  const projected = objects
    .filter((o) => o.trackId && CAMERA_YAW_FOV_DEG[o.cameraSlot])
    .map((o) => {
      const cam = CAMERA_YAW_FOV_DEG[o.cameraSlot];
      const cx = o.bboxNorm[0] + o.bboxNorm[2] * 0.5;
      const worldBearingDeg = normalizeDeg180(cam.yawDeg + (cx - 0.5) * cam.fovDeg);
      return { obj: o, worldBearingDeg };
    });

  const used = new Set<number>();
  const matches: CrossCameraAssociationMatch[] = [];
  let seq = 1;

  for (let i = 0; i < projected.length; i++) {
    if (used.has(i)) continue;
    const anchor = projected[i];
    const group = [anchor];
    for (let j = i + 1; j < projected.length; j++) {
      if (used.has(j)) continue;
      const cand = projected[j];
      if (cand.obj.cameraSlot === anchor.obj.cameraSlot) continue;
      if (cand.obj.className !== anchor.obj.className) continue;
      const bearingDiff = Math.abs(normalizeDeg180(cand.worldBearingDeg - anchor.worldBearingDeg));
      const distDiff = Math.abs(cand.obj.distanceMeters - anchor.obj.distanceMeters);
      if (bearingDiff <= maxBearingDeltaDeg && distDiff <= maxDistanceDeltaM) {
        group.push(cand);
        used.add(j);
      }
    }
    if (group.length >= 2) {
      used.add(i);
      const avgDist =
        group.reduce((s, g) => s + g.obj.distanceMeters, 0) / group.length;
      matches.push({
        globalTrackId: `global-trk-${seq++}`,
        className: anchor.obj.className,
        cameraTracks: group.map((g) => ({
          cameraSlot: g.obj.cameraSlot,
          trackId: g.obj.trackId || g.obj.id,
          worldBearingDeg: Number(g.worldBearingDeg.toFixed(1)),
          distanceMeters: g.obj.distanceMeters,
        })),
        fusedDistanceMeters: Number(avgDist.toFixed(1)),
      });
    }
  }
  return matches;
}

/**
 * Stateful browser-side classical CV foreground & vehicle detector using
 * temporal luminance frame differencing + horizontal/vertical Sobel edge clustering.
 */
export class ClassicalBrowserDetector {
  private prevLuma: Float32Array | null = null;
  private prevWidth = 0;
  private prevHeight = 0;
  readonly tracker = new BrowserClassicalTracker();

  analyzeFrame(params: {
    rgba: Uint8ClampedArray;
    width: number;
    height: number;
    cameraSlot: CameraSlot;
    intrinsics?: BrowserCameraIntrinsics;
    timestampMs?: number;
  }): DetectedPerceptionObject[] {
    const {
      rgba,
      width,
      height,
      cameraSlot,
      intrinsics = CAMERA_INTRINSICS_PRESETS.uncalibrated_default,
      timestampMs = Date.now(),
    } = params;

    if (width < 32 || height < 24 || rgba.length < width * height * 4) {
      return [];
    }

    const totalPx = width * height;
    const luma = new Float32Array(totalPx);
    for (let i = 0; i < totalPx; i++) {
      const p = i * 4;
      luma[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    }

    const hasPrev =
      this.prevLuma !== null && this.prevWidth === width && this.prevHeight === height;

    // Coarse 16x12 grid connected component clustering over drivable corridor band (y: 0.24..0.90)
    const cols = 16;
    const rows = 12;
    const cellW = Math.floor(width / cols);
    const cellH = Math.floor(height / rows);
    const activeCells = new Uint8Array(cols * rows);
    const cellMotion = new Float32Array(cols * rows);
    const cellEdge = new Float32Array(cols * rows);

    for (let r = 3; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        let motionHits = 0;
        let edgeSum = 0;
        let samples = 0;

        const y0 = r * cellH;
        const x0 = c * cellW;
        for (let y = y0 + 1; y < Math.min(height - 1, y0 + cellH - 1); y += 2) {
          for (let x = x0 + 1; x < Math.min(width - 1, x0 + cellW - 1); x += 2) {
            const idx = y * width + x;
            const gx = Math.abs(luma[idx + 1] - luma[idx - 1]);
            const gy = Math.abs(luma[idx + width] - luma[idx - width]);
            const edge = gx + gy;
            edgeSum += edge;

            if (hasPrev && this.prevLuma) {
              if (Math.abs(luma[idx] - this.prevLuma[idx]) > 20) {
                motionHits += 1;
              }
            }
            samples += 1;
          }
        }

        const avgEdge = samples > 0 ? edgeSum / samples / 255 : 0;
        const motionFrac = samples > 0 ? motionHits / samples : 0;
        const idxCell = r * cols + c;
        cellMotion[idxCell] = motionFrac;
        cellEdge[idxCell] = avgEdge;

        // Require strong structural edges AND (if prev frame available) motion or high coherent structure
        if (avgEdge > 0.12 && (hasPrev ? motionFrac > 0.11 || avgEdge > 0.26 : avgEdge > 0.24)) {
          activeCells[idxCell] = 1;
        }
      }
    }

    this.prevLuma = luma;
    this.prevWidth = width;
    this.prevHeight = height;

    // 4-neighbor BFS clustering on grid cells
    const visited = new Uint8Array(cols * rows);
    const rawDetections: DetectedPerceptionObject[] = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const start = r * cols + c;
        if (!activeCells[start] || visited[start]) continue;

        const stack = [start];
        visited[start] = 1;
        let minC = c;
        let maxC = c;
        let minR = r;
        let maxR = r;
        let count = 0;
        let sumMotion = 0;
        let sumEdge = 0;

        while (stack.length > 0) {
          const cur = stack.pop()!;
          const cr = Math.floor(cur / cols);
          const cc = cur % cols;
          minC = Math.min(minC, cc);
          maxC = Math.max(maxC, cc);
          minR = Math.min(minR, cr);
          maxR = Math.max(maxR, cr);
          count += 1;
          sumMotion += cellMotion[cur];
          sumEdge += cellEdge[cur];

          const neighbors = [
            cr > 0 ? (cr - 1) * cols + cc : -1,
            cr < rows - 1 ? (cr + 1) * cols + cc : -1,
            cc > 0 ? cr * cols + (cc - 1) : -1,
            cc < cols - 1 ? cr * cols + (cc + 1) : -1,
          ];
          for (const n of neighbors) {
            if (n >= 0 && activeCells[n] && !visited[n]) {
              visited[n] = 1;
              stack.push(n);
            }
          }
        }

        if (count < 2) continue;
        const bx = (minC * cellW) / width;
        const by = (minR * cellH) / height;
        const bw = ((maxC - minC + 1) * cellW) / width;
        const bh = ((maxR - minR + 1) * cellH) / height;

        // Reject upper-sky false positives and huge frame-wide lighting shifts
        if (by < 0.22 || bw * bh > 0.65 || bw < 0.04 || bh < 0.045) continue;

        const avgEdge = sumEdge / count;
        // Reject low-contrast uniform shadow patches
        if (avgEdge < 0.14) continue;

        const cls = classifyBlobGeometry({
          widthNorm: bw,
          heightNorm: bh,
          bottomYNorm: by + bh,
          motionScore: sumMotion / count,
          edgeDensity: avgEdge,
          intrinsics,
        });

        const dist = estimateCalibratedDistanceBrowser({
          bboxHeightNorm: bh,
          bottomYNorm: by + bh,
          objectClass: cls.className,
          intrinsics,
        });

        rawDetections.push({
          id: `cv-raw-${rawDetections.length}`,
          className: cls.className,
          label: cls.label,
          rawObjectLabel: cls.label,
          confidence: cls.confidence,
          bboxNorm: [
            Number(bx.toFixed(4)),
            Number(by.toFixed(4)),
            Number(bw.toFixed(4)),
            Number(bh.toFixed(4)),
          ],
          laneIndex: estimateLaneIndex(bx + bw * 0.5),
          distanceMeters: dist.distanceMeters,
          distanceUncertaintyMeters: dist.uncertaintyMeters,
          calibrationStatus: dist.calibrationStatus,
          distanceMethod: dist.method,
          relativeSpeedKmh: 0,
          ttcSeconds: null,
          ttcUncertaintySeconds: null,
          wrongSide: false,
          aggressiveWeave: false,
          riskLevel: dist.distanceMeters < 9 ? 'critical' : dist.distanceMeters < 16 ? 'caution' : 'nominal',
          cameraSlot,
          source: 'live_cv',
          motionScore: Number((sumMotion / count).toFixed(3)),
        });

        if (rawDetections.length >= 6) break;
      }
      if (rawDetections.length >= 6) break;
    }

    const signal = detectTrafficLightFromRgba({
      rgba,
      width,
      height,
      cameraSlot,
      intrinsics,
    });
    if (signal) {
      rawDetections.push(signal);
    }

    const sign = detectRoadSignsFromRgba({
      rgba,
      width,
      height,
      cameraSlot,
      intrinsics,
    });
    if (sign) {
      rawDetections.push(sign);
    }

    return this.tracker.update(rawDetections, timestampMs);
  }

  reset(): void {
    this.prevLuma = null;
    this.tracker.reset();
  }
}

interface TemporalBucket {
  emaConfidence: number;
  streakFrames: number;
  lastTimestampMs: number;
}

/**
 * Deterministic exponential-moving-average confidence smoother across consecutive video frames.
 */
export class TemporalConfidenceSmoother {
  private buckets = new Map<string, TemporalBucket>();

  smooth(
    className: DetectedObjectClass,
    bboxNorm: [number, number, number, number],
    rawConfidence: number,
    timestampMs = Date.now()
  ): { confidence: number; streakFrames: number } {
    const cx = Math.round((bboxNorm[0] + bboxNorm[2] * 0.5) * 16);
    const cy = Math.round((bboxNorm[1] + bboxNorm[3] * 0.5) * 16);
    const key = `${className}:${cx}:${cy}`;
    const clampedConf = Math.max(0.05, Math.min(0.99, rawConfidence));
    const prev = this.buckets.get(key);
    if (!prev || timestampMs - prev.lastTimestampMs > 1600) {
      this.buckets.set(key, {
        emaConfidence: clampedConf,
        streakFrames: 1,
        lastTimestampMs: timestampMs,
      });
      return { confidence: Number(clampedConf.toFixed(2)), streakFrames: 1 };
    }
    const nextEma = prev.emaConfidence * 0.62 + clampedConf * 0.38;
    const nextStreak = Math.min(120, prev.streakFrames + 1);
    this.buckets.set(key, {
      emaConfidence: nextEma,
      streakFrames: nextStreak,
      lastTimestampMs: timestampMs,
    });
    return { confidence: Number(nextEma.toFixed(2)), streakFrames: nextStreak };
  }

  prune(nowMs = Date.now()): void {
    for (const [key, val] of this.buckets.entries()) {
      if (nowMs - val.lastTimestampMs > 2500) {
        this.buckets.delete(key);
      }
    }
  }

  reset(): void {
    this.buckets.clear();
  }
}

