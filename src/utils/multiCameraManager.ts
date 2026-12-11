import type {
  CameraConnectionStatus,
  CameraFacingMode,
  CameraSlot,
  CanonicalCameraPosition,
  ResolutionPreset,
  TargetFpsOption,
} from '../types/trip';

export function parseResolutionPreset(preset: ResolutionPreset): { width: number; height: number } {
  if (preset === '640x480') return { width: 640, height: 480 };
  if (preset === '1920x1080') return { width: 1920, height: 1080 };
  return { width: 1280, height: 720 };
}

export interface CameraCalibrationProfile {
  fxNorm: number;
  fyNorm: number;
  cxNorm: number;
  cyNorm: number;
  mountHeightM: number;
  yawDeg: number;
  pitchDeg: number;
  fovDeg: number;
  calibrated: boolean;
  presetLabel: string;
}

export interface CameraPositionSpec {
  position: CanonicalCameraPosition;
  label: string;
  shortLabel: string;
  defaultFacing: CameraFacingMode;
  role: string;
  defaultCalibration: CameraCalibrationProfile;
}

export const NINE_CAMERA_SPECS: readonly CameraPositionSpec[] = [
  {
    position: 'front_main',
    label: 'Front Main Camera',
    shortLabel: 'Front Main',
    defaultFacing: 'environment',
    role: 'Primary lane keeping, lead vehicle & road hazard detection',
    defaultCalibration: {
      fxNorm: 0.72,
      fyNorm: 1.25,
      cxNorm: 0.5,
      cyNorm: 0.5,
      mountHeightM: 1.45,
      yawDeg: 0,
      pitchDeg: 4.0,
      fovDeg: 70,
      calibrated: false,
      presetLabel: 'Uncalibrated Front Main Default',
    },
  },
  {
    position: 'left_pillar',
    label: 'Front Left Camera',
    shortLabel: 'Front Left',
    defaultFacing: 'environment',
    role: 'Front-left intersection cross-traffic & curb clearance',
    defaultCalibration: {
      fxNorm: 0.62,
      fyNorm: 1.05,
      cxNorm: 0.5,
      cyNorm: 0.5,
      mountHeightM: 1.32,
      yawDeg: -55,
      pitchDeg: 6.0,
      fovDeg: 90,
      calibrated: false,
      presetLabel: 'Uncalibrated Front Left Default',
    },
  },
  {
    position: 'right_pillar',
    label: 'Front Right Camera',
    shortLabel: 'Front Right',
    defaultFacing: 'environment',
    role: 'Front-right intersection cross-traffic & pedestrian clearance',
    defaultCalibration: {
      fxNorm: 0.62,
      fyNorm: 1.05,
      cxNorm: 0.5,
      cyNorm: 0.5,
      mountHeightM: 1.32,
      yawDeg: 55,
      pitchDeg: 6.0,
      fovDeg: 90,
      calibrated: false,
      presetLabel: 'Uncalibrated Front Right Default',
    },
  },
  {
    position: 'rear_main',
    label: 'Rear Main Camera',
    shortLabel: 'Rear Main',
    defaultFacing: 'environment',
    role: 'Tailgating monitor, reverse path & rear approach tracking',
    defaultCalibration: {
      fxNorm: 0.52,
      fyNorm: 0.92,
      cxNorm: 0.5,
      cyNorm: 0.54,
      mountHeightM: 1.05,
      yawDeg: 180,
      pitchDeg: 11.0,
      fovDeg: 110,
      calibrated: false,
      presetLabel: 'Uncalibrated Rear Main Default',
    },
  },
  {
    position: 'left_repeater',
    label: 'Rear Left Camera',
    shortLabel: 'Rear Left',
    defaultFacing: 'environment',
    role: 'Rear-left merging traffic & overtaking two-wheeler coverage',
    defaultCalibration: {
      fxNorm: 0.6,
      fyNorm: 1.02,
      cxNorm: 0.5,
      cyNorm: 0.52,
      mountHeightM: 0.95,
      yawDeg: -140,
      pitchDeg: 6.5,
      fovDeg: 85,
      calibrated: false,
      presetLabel: 'Uncalibrated Rear Left Default',
    },
  },
  {
    position: 'right_repeater',
    label: 'Rear Right Camera',
    shortLabel: 'Rear Right',
    defaultFacing: 'environment',
    role: 'Rear-right blind-spot & merging lane coverage',
    defaultCalibration: {
      fxNorm: 0.6,
      fyNorm: 1.02,
      cxNorm: 0.5,
      cyNorm: 0.52,
      mountHeightM: 0.95,
      yawDeg: 140,
      pitchDeg: 6.5,
      fovDeg: 85,
      calibrated: false,
      presetLabel: 'Uncalibrated Rear Right Default',
    },
  },
  {
    position: 'front_wide',
    label: 'Left Side Camera',
    shortLabel: 'Left Side',
    defaultFacing: 'environment',
    role: 'Left lateral blind-zone & wide junction perimeter scan',
    defaultCalibration: {
      fxNorm: 0.45,
      fyNorm: 0.8,
      cxNorm: 0.5,
      cyNorm: 0.48,
      mountHeightM: 1.44,
      yawDeg: -90,
      pitchDeg: 5.0,
      fovDeg: 120,
      calibrated: false,
      presetLabel: 'Uncalibrated Left Side Default',
    },
  },
  {
    position: 'front_tele',
    label: 'Right Side Camera',
    shortLabel: 'Right Side',
    defaultFacing: 'environment',
    role: 'Right lateral blind-zone & curb obstacle perimeter scan',
    defaultCalibration: {
      fxNorm: 0.45,
      fyNorm: 0.8,
      cxNorm: 0.5,
      cyNorm: 0.5,
      mountHeightM: 1.44,
      yawDeg: 90,
      pitchDeg: 4.5,
      fovDeg: 110,
      calibrated: false,
      presetLabel: 'Uncalibrated Right Side Default',
    },
  },
  {
    position: 'cabin_interior',
    label: 'Cabin/Driver Camera',
    shortLabel: 'Cabin/Driver',
    defaultFacing: 'user',
    role: 'Driver presence & attention optical feed (local only)',
    defaultCalibration: {
      fxNorm: 0.55,
      fyNorm: 0.95,
      cxNorm: 0.5,
      cyNorm: 0.5,
      mountHeightM: 1.28,
      yawDeg: 180,
      pitchDeg: 10.0,
      fovDeg: 95,
      calibrated: false,
      presetLabel: 'Uncalibrated Cabin Default',
    },
  },
] as const;

const LEGACY_POSITION_MAP: Record<string, CanonicalCameraPosition> = {
  front: 'front_main',
  rear: 'rear_main',
  left: 'left_repeater',
  right: 'right_repeater',
  front_left: 'left_pillar',
  front_right: 'right_pillar',
  rear_left: 'left_repeater',
  rear_right: 'right_repeater',
  left_side: 'front_wide',
  right_side: 'front_tele',
  driver: 'cabin_interior',
};

export function normalizeCameraPosition(slot: CameraSlot | string): CanonicalCameraPosition {
  return LEGACY_POSITION_MAP[slot] ?? (slot as CanonicalCameraPosition);
}

export function getCameraSpec(slot: CameraSlot): CameraPositionSpec {
  const canonical = normalizeCameraPosition(slot);
  return NINE_CAMERA_SPECS.find((s) => s.position === canonical) ?? NINE_CAMERA_SPECS[1];
}

export interface CameraFrameEnvelope<T = unknown> {
  position: CanonicalCameraPosition;
  seq: number;
  timestampMs: number;
  width: number;
  height: number;
  payload: T;
}

/**
 * Fixed-capacity FIFO frame buffer with drop-oldest backpressure policy.
 * Prevents unbounded RAM growth during high-FPS multi-camera capture.
 */
export class BoundedFrameQueue<T> {
  private readonly items: Array<CameraFrameEnvelope<T>> = [];
  private droppedCount = 0;
  private enqueuedCount = 0;

  constructor(private readonly maxCapacity = 4) {
    if (maxCapacity < 1) {
      throw new Error('BoundedFrameQueue capacity must be >= 1');
    }
  }

  enqueue(frame: CameraFrameEnvelope<T>): { droppedOldest: boolean } {
    let droppedOldest = false;
    if (this.items.length >= this.maxCapacity) {
      this.items.shift();
      this.droppedCount += 1;
      droppedOldest = true;
    }
    this.items.push(frame);
    this.enqueuedCount += 1;
    return { droppedOldest };
  }

  dequeueLatest(): CameraFrameEnvelope<T> | null {
    if (this.items.length === 0) return null;
    const latest = this.items[this.items.length - 1];
    const discarded = this.items.length - 1;
    if (discarded > 0) {
      this.droppedCount += discarded;
    }
    this.items.length = 0;
    return latest;
  }

  peekLatest(): CameraFrameEnvelope<T> | null {
    return this.items.length > 0 ? this.items[this.items.length - 1] : null;
  }

  clear(): void {
    this.items.length = 0;
  }

  getStats(): { depth: number; capacity: number; droppedCount: number; enqueuedCount: number } {
    return {
      depth: this.items.length,
      capacity: this.maxCapacity,
      droppedCount: this.droppedCount,
      enqueuedCount: this.enqueuedCount,
    };
  }
}

export interface SyncedCameraBundle<T = unknown> {
  referencePosition: CanonicalCameraPosition;
  referenceTimestampMs: number;
  maxSkewObservedMs: number;
  synchronized: boolean;
  frames: Partial<Record<CanonicalCameraPosition, CameraFrameEnvelope<T>>>;
  outOfSyncPositions: CanonicalCameraPosition[];
}

/**
 * Aligns multi-camera frames using nearest timestamp within `maxSkewMs`.
 */
export class MultiCameraFrameSynchronizer<T = unknown> {
  private readonly queues = new Map<CanonicalCameraPosition, BoundedFrameQueue<T>>();

  constructor(private readonly maxSkewMs = 120, queueCapacity = 4) {
    for (const spec of NINE_CAMERA_SPECS) {
      this.queues.set(spec.position, new BoundedFrameQueue<T>(queueCapacity));
    }
  }

  pushFrame(frame: CameraFrameEnvelope<T>): { droppedOldest: boolean } {
    const queue = this.queues.get(frame.position);
    if (!queue) {
      throw new Error(`Unsupported camera position: ${frame.position}`);
    }
    return queue.enqueue(frame);
  }

  collectSyncedBundle(
    referencePosition: CanonicalCameraPosition = 'front_main'
  ): SyncedCameraBundle<T> | null {
    const refQueue = this.queues.get(referencePosition);
    const refFrame = refQueue?.peekLatest();
    if (!refFrame) return null;

    const frames: Partial<Record<CanonicalCameraPosition, CameraFrameEnvelope<T>>> = {
      [referencePosition]: refFrame,
    };
    const outOfSyncPositions: CanonicalCameraPosition[] = [];
    let maxSkewObservedMs = 0;

    for (const [pos, queue] of this.queues.entries()) {
      if (pos === referencePosition) continue;
      const candidate = queue.peekLatest();
      if (!candidate) continue;
      const skew = Math.abs(candidate.timestampMs - refFrame.timestampMs);
      if (skew <= this.maxSkewMs) {
        frames[pos] = candidate;
        maxSkewObservedMs = Math.max(maxSkewObservedMs, skew);
      } else {
        outOfSyncPositions.push(pos);
      }
    }

    return {
      referencePosition,
      referenceTimestampMs: refFrame.timestampMs,
      maxSkewObservedMs,
      synchronized: outOfSyncPositions.length === 0,
      frames,
      outOfSyncPositions,
    };
  }

  getQueueStats(position: CanonicalCameraPosition) {
    return this.queues.get(position)?.getStats() ?? null;
  }

  reset(position?: CanonicalCameraPosition): void {
    if (position) {
      this.queues.get(position)?.clear();
      return;
    }
    for (const queue of this.queues.values()) {
      queue.clear();
    }
  }
}

export interface CameraSlotBinding {
  position: CanonicalCameraPosition;
  label: string;
  shortLabel: string;
  deviceId: string | null;
  deviceLabel: string | null;
  resolution: ResolutionPreset;
  targetFps: TargetFpsOption;
  connectionStatus: CameraConnectionStatus;
  lastError: string | null;
  fps: number;
  avgLatencyMs: number;
  droppedFrames: number;
  processedFrames: number;
  lastFrameAtMs: number | null;
  queueDepth: number;
  reconnectAttempts: number;
  outOfOrderFrames: number;
  calibration: CameraCalibrationProfile;
}

export class MultiCameraManager {
  private readonly bindings = new Map<CanonicalCameraPosition, CameraSlotBinding>();
  private readonly frameTimestamps = new Map<CanonicalCameraPosition, number[]>();
  private readonly latencies = new Map<CanonicalCameraPosition, number[]>();
  readonly synchronizer: MultiCameraFrameSynchronizer;

  constructor(maxSkewMs = 120) {
    this.synchronizer = new MultiCameraFrameSynchronizer(maxSkewMs, 4);
    for (const spec of NINE_CAMERA_SPECS) {
      this.bindings.set(spec.position, {
        position: spec.position,
        label: spec.label,
        shortLabel: spec.shortLabel,
        deviceId: null,
        deviceLabel: null,
        resolution: '1280x720',
        targetFps: 24,
        connectionStatus: 'standby',
        lastError: null,
        fps: 0,
        avgLatencyMs: 0,
        droppedFrames: 0,
        processedFrames: 0,
        lastFrameAtMs: null,
        queueDepth: 0,
        reconnectAttempts: 0,
        outOfOrderFrames: 0,
        calibration: { ...spec.defaultCalibration },
      });
      this.frameTimestamps.set(spec.position, []);
      this.latencies.set(spec.position, []);
    }
  }

  bindHardwareDevice(
    slot: CameraSlot,
    deviceId: string | null,
    deviceLabel: string | null
  ): CameraSlotBinding {
    const pos = normalizeCameraPosition(slot);
    const current = this.bindings.get(pos)!;
    const updated: CameraSlotBinding = {
      ...current,
      deviceId: deviceId?.trim() || null,
      deviceLabel: deviceLabel?.trim() || null,
      lastError: null,
    };
    this.bindings.set(pos, updated);
    return updated;
  }

  updateStatus(
    slot: CameraSlot,
    status: CameraConnectionStatus,
    errorMsg: string | null = null
  ): CameraSlotBinding {
    const pos = normalizeCameraPosition(slot);
    const current = this.bindings.get(pos)!;
    const updated: CameraSlotBinding = {
      ...current,
      connectionStatus: status,
      lastError: errorMsg,
      fps: status === 'live' ? current.fps : 0,
    };
    this.bindings.set(pos, updated);
    return updated;
  }

  updateCalibration(
    slot: CameraSlot,
    patch: Partial<CameraCalibrationProfile>
  ): CameraSlotBinding {
    const pos = normalizeCameraPosition(slot);
    const current = this.bindings.get(pos)!;
    const updated: CameraSlotBinding = {
      ...current,
      calibration: {
        ...current.calibration,
        ...patch,
      },
    };
    this.bindings.set(pos, updated);
    return updated;
  }

  updateStreamConfig(
    slot: CameraSlot,
    config: { resolution?: ResolutionPreset; targetFps?: TargetFpsOption }
  ): CameraSlotBinding {
    const pos = normalizeCameraPosition(slot);
    const current = this.bindings.get(pos)!;
    const updated: CameraSlotBinding = {
      ...current,
      resolution: config.resolution ?? current.resolution,
      targetFps: config.targetFps ?? current.targetFps,
    };
    this.bindings.set(pos, updated);
    return updated;
  }

  markDisconnected(slot: CameraSlot, reason = 'Camera stream disconnected'): CameraSlotBinding {
    const pos = normalizeCameraPosition(slot);
    const current = this.bindings.get(pos)!;
    this.synchronizer.reset(pos);
    const updated: CameraSlotBinding = {
      ...current,
      connectionStatus: 'disconnected',
      lastError: reason,
      fps: 0,
      queueDepth: 0,
    };
    this.bindings.set(pos, updated);
    return updated;
  }

  attemptReconnect(
    slot: CameraSlot,
    maxAttempts = 3
  ): { allowed: boolean; attempt: number; nextRetryDelayMs: number; binding: CameraSlotBinding } {
    const pos = normalizeCameraPosition(slot);
    const current = this.bindings.get(pos)!;
    const nextAttempt = current.reconnectAttempts + 1;
    if (nextAttempt > maxAttempts) {
      const failed: CameraSlotBinding = {
        ...current,
        connectionStatus: 'error',
        lastError: `Camera reconnect limit (${maxAttempts}) reached`,
        fps: 0,
      };
      this.bindings.set(pos, failed);
      return { allowed: false, attempt: nextAttempt, nextRetryDelayMs: 0, binding: failed };
    }
    const nextRetryDelayMs = Math.min(8000, 500 * Math.pow(2, nextAttempt - 1));
    const retrying: CameraSlotBinding = {
      ...current,
      connectionStatus: 'requesting',
      reconnectAttempts: nextAttempt,
      lastError: `Reconnecting (${nextAttempt}/${maxAttempts})…`,
    };
    this.bindings.set(pos, retrying);
    return { allowed: true, attempt: nextAttempt, nextRetryDelayMs, binding: retrying };
  }

  recordFrame(params: {
    slot: CameraSlot;
    seq: number;
    timestampMs: number;
    processingLatencyMs: number;
    width: number;
    height: number;
    payload?: unknown;
  }): CameraSlotBinding {
    const pos = normalizeCameraPosition(params.slot);
    const current = this.bindings.get(pos)!;
    const now = Date.now();
    if (
      !Number.isFinite(params.timestampMs) ||
      params.timestampMs <= 0 ||
      params.timestampMs - now > 5000
    ) {
      throw new Error('Invalid or future-skewed frame timestamp.');
    }

    const isOutOfOrder =
      current.lastFrameAtMs !== null && params.timestampMs < current.lastFrameAtMs;
    if (isOutOfOrder) {
      const updatedOut: CameraSlotBinding = {
        ...current,
        outOfOrderFrames: current.outOfOrderFrames + 1,
        droppedFrames: current.droppedFrames + 1,
      };
      this.bindings.set(pos, updatedOut);
      return updatedOut;
    }

    const { droppedOldest } = this.synchronizer.pushFrame({
      position: pos,
      seq: params.seq,
      timestampMs: params.timestampMs,
      width: params.width,
      height: params.height,
      payload: params.payload ?? null,
    });

    const tsList = this.frameTimestamps.get(pos)!;
    tsList.push(params.timestampMs);
    const cutoff = params.timestampMs - 5000;
    while (tsList.length > 0 && tsList[0] < cutoff) {
      tsList.shift();
    }

    let fps = 0;
    if (tsList.length >= 2) {
      const spanSec = (tsList[tsList.length - 1] - tsList[0]) / 1000;
      if (spanSec > 0.05) {
        fps = Number(((tsList.length - 1) / spanSec).toFixed(1));
      }
    }

    const latList = this.latencies.get(pos)!;
    latList.push(Math.max(0, params.processingLatencyMs));
    if (latList.length > 20) latList.shift();
    const avgLatencyMs = Number(
      (latList.reduce((acc, v) => acc + v, 0) / Math.max(1, latList.length)).toFixed(1)
    );

    const stats = this.synchronizer.getQueueStats(pos);
    const updated: CameraSlotBinding = {
      ...current,
      connectionStatus: 'live',
      lastError: null,
      fps,
      avgLatencyMs,
      processedFrames: current.processedFrames + 1,
      droppedFrames: stats?.droppedCount ?? current.droppedFrames + (droppedOldest ? 1 : 0),
      lastFrameAtMs: params.timestampMs,
      queueDepth: stats?.depth ?? 0,
      reconnectAttempts: 0,
    };
    this.bindings.set(pos, updated);
    return updated;
  }

  dispose(): void {
    this.synchronizer.reset();
    for (const spec of NINE_CAMERA_SPECS) {
      const cur = this.bindings.get(spec.position)!;
      this.frameTimestamps.set(spec.position, []);
      this.latencies.set(spec.position, []);
      this.bindings.set(spec.position, {
        ...cur,
        connectionStatus: 'standby',
        fps: 0,
        queueDepth: 0,
        lastError: null,
      });
    }
  }

  getSlot(slot: CameraSlot): CameraSlotBinding {
    return this.bindings.get(normalizeCameraPosition(slot))!;
  }

  getAllSlots(): CameraSlotBinding[] {
    return NINE_CAMERA_SPECS.map((spec) => this.bindings.get(spec.position)!);
  }

  getHealthSummary(): {
    totalPositions: number;
    liveCount: number;
    boundCount: number;
    unhealthyCount: number;
    avgLatencyMs: number;
    totalDroppedFrames: number;
    stalePositions: CanonicalCameraPosition[];
  } {
    const slots = this.getAllSlots();
    const live = slots.filter((s) => s.connectionStatus === 'live');
    const bound = slots.filter((s) => Boolean(s.deviceId));
    const unhealthy = slots.filter((s) =>
      ['disconnected', 'denied', 'unavailable', 'error'].includes(s.connectionStatus)
    );
    const now = Date.now();
    const stalePositions = live
      .filter((s) => s.lastFrameAtMs !== null && now - s.lastFrameAtMs > 2500)
      .map((s) => s.position);

    const avgLatencyMs =
      live.length > 0
        ? Number(
            (live.reduce((acc, s) => acc + s.avgLatencyMs, 0) / live.length).toFixed(1)
          )
        : 0;

    return {
      totalPositions: slots.length,
      liveCount: live.length,
      boundCount: bound.length,
      unhealthyCount: unhealthy.length,
      avgLatencyMs,
      totalDroppedFrames: slots.reduce((acc, s) => acc + s.droppedFrames, 0),
      stalePositions,
    };
  }
}
