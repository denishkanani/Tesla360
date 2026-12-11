import type {
  CameraSlot,
  DetectedObjectClass,
  DetectedPerceptionObject,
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

  if (areaNorm < 0.0012 || edgeDensity < 0.06 || bottomYNorm < 0.25) {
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

interface InternalTrack {
  id: string;
  className: DetectedObjectClass;
  bbox: [number, number, number, number];
  distanceM: number;
  velocityMps: number;
  frames: number;
  missed: number;
  lastTimestampMs: number;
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

/**
 * Deterministic multi-frame IoU + alpha-beta tracker for browser classical CV detections.
 */
export class BrowserClassicalTracker {
  private nextId = 1;
  private tracks = new Map<string, InternalTrack>();

  update(
    detections: DetectedPerceptionObject[],
    timestampMs = Date.now()
  ): DetectedPerceptionObject[] {
    const matchedTrackIds = new Set<string>();
    const results: DetectedPerceptionObject[] = [];

    for (const det of detections) {
      let bestId: string | null = null;
      let bestIou = 0.22;
      for (const [id, trk] of this.tracks.entries()) {
        if (matchedTrackIds.has(id)) continue;
        const iou = computeIoU(trk.bbox, det.bboxNorm);
        if (iou > bestIou) {
          bestIou = iou;
          bestId = id;
        }
      }

      if (bestId) {
        const trk = this.tracks.get(bestId)!;
        matchedTrackIds.add(bestId);
        const dtSec = Math.max(0.04, (timestampMs - trk.lastTimestampMs) / 1000);
        const closingMps = (trk.distanceM - det.distanceMeters) / dtSec;
        const smoothedV = trk.frames >= 2 ? trk.velocityMps * 0.65 + closingMps * 0.35 : closingMps;
        const smoothedDist = trk.distanceM * 0.45 + det.distanceMeters * 0.55;

        trk.bbox = det.bboxNorm;
        trk.distanceM = smoothedDist;
        trk.velocityMps = Math.max(-35, Math.min(35, smoothedV));
        trk.frames += 1;
        trk.missed = 0;
        trk.lastTimestampMs = timestampMs;

        const closingKmh = Math.round(trk.velocityMps * 3.6);
        const ttc =
          trk.frames >= 2 && closingKmh > 2
            ? computeTtcWithUncertaintyBrowser({
                distanceMeters: smoothedDist,
                distanceUncertaintyMeters: det.distanceUncertaintyMeters ?? 1.4,
                closingSpeedKmh: closingKmh,
              })
            : { ttcSeconds: null, ttcUncertaintySeconds: null };

        results.push({
          ...det,
          id: trk.id,
          trackId: trk.id,
          distanceMeters: Number(smoothedDist.toFixed(1)),
          relativeSpeedKmh: -closingKmh,
          ttcSeconds: ttc.ttcSeconds,
          ttcUncertaintySeconds: ttc.ttcUncertaintySeconds,
          trackedFrames: trk.frames,
        });
      } else {
        const newId = `cv-trk-${this.nextId++}`;
        this.tracks.set(newId, {
          id: newId,
          className: det.className,
          bbox: det.bboxNorm,
          distanceM: det.distanceMeters,
          velocityMps: 0,
          frames: 1,
          missed: 0,
          lastTimestampMs: timestampMs,
        });
        results.push({
          ...det,
          id: newId,
          trackId: newId,
          trackedFrames: 1,
        });
      }
    }

    for (const [id, trk] of this.tracks.entries()) {
      if (!matchedTrackIds.has(id)) {
        trk.missed += 1;
        if (trk.missed > 4) {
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

        // Ignore huge frame-wide lighting shifts (>65% of viewport)
        if (bw * bh > 0.65) continue;

        const cls = classifyBlobGeometry({
          widthNorm: bw,
          heightNorm: bh,
          bottomYNorm: by + bh,
          motionScore: sumMotion / count,
          edgeDensity: sumEdge / count,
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

    return this.tracker.update(rawDetections, timestampMs);
  }

  reset(): void {
    this.prevLuma = null;
    this.tracker.reset();
  }
}
