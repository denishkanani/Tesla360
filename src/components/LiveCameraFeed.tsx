import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  FlaskConical,
  RefreshCw,
  SlidersHorizontal,
  SwitchCamera,
  X,
} from 'lucide-react';
import {
  CameraConnectionStatus,
  CameraFacingMode,
  CameraSlot,
  CameraVisibilityEstimate,
  DetectedPerceptionObject,
  VisionEngineSource,
} from '../types/trip';
import {
  CAMERA_STATUS_LABELS,
  formatSensorClock,
  isSecureOriginForDeviceSensors,
  mapCameraErrorToState,
} from '../utils/gpsPrecision';
import {
  analyzeRoadSurfacePixels,
  buildPrototypeTestScenario,
  CAMERA_INTRINSICS_PRESETS,
  computeRoiTextureVariance,
  computeTtcWithUncertaintyBrowser,
  estimateCalibratedDistanceBrowser,
  estimateCameraVisibility,
  estimateLaneIndex,
  evaluateBlindSpotZones,
  evaluatePersonAuthenticity,
  formatRealObjectLabel,
  mapCocoClass,
} from '../utils/perceptionEngine';
import { resolvePerceptionEndpoints } from '../utils/perceptionConfig';

export interface CameraMetaSnapshot {
  status: CameraConnectionStatus;
  error: string | null;
  facingMode: CameraFacingMode;
  selectedDeviceId: string;
  activeDeviceLabel: string | null;
  devices: Array<{ deviceId: string; label: string }>;
  backendNote: string;
  lastDetectionAt: number | null;
}

export interface CameraControlHandle {
  startCamera: () => Promise<void>;
  stopCamera: () => void;
  switchFacing: (next?: CameraFacingMode) => void;
  selectDevice: (deviceId: string) => void;
  refreshDevices: () => Promise<void>;
}

interface LiveCameraFeedProps {
  activeSlot: CameraSlot;
  autoStartSignal: boolean;
  prototypeTestActive: boolean;
  minConfidence?: number;
  strictLiveness?: boolean;
  compact?: boolean;
  embedded?: boolean;
  facingMode?: CameraFacingMode;
  selectedDeviceId?: string;
  onChangeFacingMode?: (mode: CameraFacingMode) => void;
  onChangeSelectedDeviceId?: (deviceId: string) => void;
  cameraControlRef?: React.MutableRefObject<CameraControlHandle | null>;
  onCameraMetaChange?: (meta: CameraMetaSnapshot) => void;
  onSelectSlot: (slot: CameraSlot) => void;
  onTogglePrototypeTest: () => void;
  onModelStatusChange?: (status: 'idle' | 'loading' | 'ready' | 'fastapi') => void;
  onRegisterSnapshotter?: (fn: (() => string | null) | null) => void;
  onDetectionsUpdate: (
    objects: DetectedPerceptionObject[],
    source: VisionEngineSource,
    laneMeta: { laneDetected: boolean; leftOffset: number; rightOffset: number }
  ) => void;
}

const SLOTS: Array<{ id: CameraSlot; label: string }> = [
  { id: 'front', label: 'Front' },
  { id: 'rear', label: 'Rear' },
  { id: 'left', label: 'Left 360°' },
  { id: 'right', label: 'Right 360°' },
];

export const LiveCameraFeed: React.FC<LiveCameraFeedProps> = ({
  activeSlot,
  autoStartSignal,
  prototypeTestActive,
  minConfidence = 0.45,
  strictLiveness = true,
  compact = false,
  embedded = false,
  facingMode: controlledFacingMode,
  selectedDeviceId: controlledDeviceId,
  onChangeFacingMode,
  onChangeSelectedDeviceId,
  cameraControlRef,
  onCameraMetaChange,
  onSelectSlot,
  onTogglePrototypeTest,
  onModelStatusChange,
  onRegisterSnapshotter,
  onDetectionsUpdate,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const startSeqRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const cocoModelRef = useRef<{
    detect: (
      input: HTMLVideoElement | HTMLCanvasElement
    ) => Promise<Array<{ class: string; score: number; bbox: [number, number, number, number] }>>;
  } | null>(null);
  const prevBoxesRef = useRef<
    Map<string, { cx: number; cy: number; h: number; ts: number; frames: number; motionAvg: number }>
  >(new Map());
  const onUpdateRef = useRef(onDetectionsUpdate);
  onUpdateRef.current = onDetectionsUpdate;
  const onCameraMetaRef = useRef(onCameraMetaChange);
  onCameraMetaRef.current = onCameraMetaChange;
  const minConfRef = useRef(minConfidence);
  minConfRef.current = minConfidence;
  const strictLivenessRef = useRef(strictLiveness);
  strictLivenessRef.current = strictLiveness;

  const [internalFacingMode, setInternalFacingMode] = useState<CameraFacingMode>('environment');
  const [internalDeviceId, setInternalDeviceId] = useState<string>('');
  const facingMode = controlledFacingMode ?? internalFacingMode;
  const selectedDeviceId = controlledDeviceId ?? internalDeviceId;

  const setFacingModeValue = useCallback(
    (next: CameraFacingMode) => {
      if (onChangeFacingMode) onChangeFacingMode(next);
      else setInternalFacingMode(next);
    },
    [onChangeFacingMode]
  );

  const setSelectedDeviceIdValue = useCallback(
    (next: string) => {
      if (onChangeSelectedDeviceId) onChangeSelectedDeviceId(next);
      else setInternalDeviceId(next);
    },
    [onChangeSelectedDeviceId]
  );

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceLabel, setActiveDeviceLabel] = useState<string | null>(null);
  const [cameraStatus, setCameraStatus] = useState<CameraConnectionStatus>('standby');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready' | 'fastapi'>('idle');
  const [liveObjects, setLiveObjects] = useState<DetectedPerceptionObject[]>([]);
  const [lastDetectionAt, setLastDetectionAt] = useState<number | null>(null);
  const [calibrationPresetId, setCalibrationPresetId] = useState<string>('uncalibrated_default');
  const [blindSpotRangeM, setBlindSpotRangeM] = useState<number>(14);
  const [visibilityEstimate, setVisibilityEstimate] = useState<CameraVisibilityEstimate>({
    condition: 'clear',
    visibilityScorePct: 88,
    label: 'Standby · Awaiting Camera',
    contrastScore: 0.62,
    meanLuminance: 124,
    disclaimer: 'Prototype image-contrast heuristic — not weather-sensor certified.',
  });
  const [backendConnectionNote, setBackendConnectionNote] = useState<string>(
    'On-device TF.js COCO-SSD ready (FastAPI optional)'
  );
  const [sensorDrawerOpen, setSensorDrawerOpen] = useState<boolean>(false);
  const calibrationPresetRef = useRef(CAMERA_INTRINSICS_PRESETS.uncalibrated_default);
  calibrationPresetRef.current =
    CAMERA_INTRINSICS_PRESETS[calibrationPresetId] ?? CAMERA_INTRINSICS_PRESETS.uncalibrated_default;

  const cameraActive = cameraStatus === 'live';

  useEffect(() => {
    onModelStatusChange?.(modelStatus);
  }, [modelStatus, onModelStatusChange]);

  useEffect(() => {
    onCameraMetaRef.current?.({
      status: cameraStatus,
      error: cameraError,
      facingMode,
      selectedDeviceId,
      activeDeviceLabel,
      devices: devices.map((d, idx) => ({
        deviceId: d.deviceId,
        label: d.label || `Physical Camera ${idx + 1}`,
      })),
      backendNote: backendConnectionNote,
      lastDetectionAt,
    });
  }, [
    cameraStatus,
    cameraError,
    facingMode,
    selectedDeviceId,
    activeDeviceLabel,
    devices,
    backendConnectionNote,
    lastDetectionAt,
  ]);

  useEffect(() => {
    if (!onRegisterSnapshotter) return;
    const captureFrame = (): string | null => {
      try {
        const snap = document.createElement('canvas');
        snap.width = 640;
        snap.height = 360;
        const ctx = snap.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#070A0F';
        ctx.fillRect(0, 0, snap.width, snap.height);
        const video = videoRef.current;
        if (cameraActive && video && video.readyState >= 2) {
          ctx.drawImage(video, 0, 0, snap.width, snap.height);
        }
        const overlay = overlayCanvasRef.current;
        if (overlay) {
          ctx.drawImage(overlay, 0, 0, snap.width, snap.height);
        }
        return snap.toDataURL('image/jpeg', 0.78);
      } catch {
        return null;
      }
    };
    onRegisterSnapshotter(captureFrame);
    return () => onRegisterSnapshotter(null);
  }, [cameraActive, onRegisterSnapshotter]);

  const stopTracksAndSocket = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (wsRef.current) {
      wsRef.current.onclose = null;
      wsRef.current.onerror = null;
      wsRef.current.onmessage = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const stopCamera = useCallback(() => {
    startSeqRef.current += 1;
    stopTracksAndSocket();
    setCameraStatus('standby');
    setActiveDeviceLabel(null);
    if (!prototypeTestActive) {
      setLiveObjects([]);
      setLastDetectionAt(null);
      const canvas = overlayCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
      }
      onUpdateRef.current([], 'standby', {
        laneDetected: false,
        leftOffset: 1.75,
        rightOffset: 1.75,
      });
    }
  }, [prototypeTestActive, stopTracksAndSocket]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      if (!mountedRef.current) return;
      setDevices(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore enumeration errors
    }
  }, []);

  const loadBrowserTfjsModel = useCallback(async () => {
    if (cocoModelRef.current) {
      if (mountedRef.current) setModelStatus('ready');
      return;
    }
    if (mountedRef.current) setModelStatus('loading');
    try {
      const tf = await import('@tensorflow/tfjs');
      await tf.ready();
      const cocoSsd = await import('@tensorflow-models/coco-ssd');
      const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      if (!mountedRef.current) return;
      cocoModelRef.current = model;
      setModelStatus('ready');
    } catch (err) {
      console.error('TF.js model initialization error:', err);
      if (!mountedRef.current) return;
      setBackendConnectionNote(
        'TF.js model could not load; optical road-surface analysis remains active.'
      );
      setModelStatus('ready');
    }
  }, []);

  const ensureModelsLoaded = useCallback(async () => {
    // 1. Probe environment-configured FastAPI YOLOv8 backend (never probes localhost from a deployed HTTPS origin)
    const endpoints = resolvePerceptionEndpoints({
      envApiUrl: import.meta.env.VITE_PERCEPTION_API_URL as string | undefined,
      envWsUrl: import.meta.env.VITE_PERCEPTION_WS_URL as string | undefined,
    });
    setBackendConnectionNote(endpoints.reason);

    if (endpoints.configured && endpoints.healthUrl && endpoints.wsUrl) {
      try {
        const ctrl = new AbortController();
        const t = window.setTimeout(() => ctrl.abort(), 1100);
        const res = await fetch(endpoints.healthUrl, { signal: ctrl.signal });
        window.clearTimeout(t);
        if (res.ok && mountedRef.current) {
          const ws = new WebSocket(endpoints.wsUrl);
          ws.onerror = () => {
            if (!mountedRef.current) return;
            wsRef.current = null;
            setBackendConnectionNote(
              'FastAPI AI backend disconnected; switched cleanly to on-device TF.js COCO-SSD.'
            );
            void loadBrowserTfjsModel();
          };
          ws.onclose = () => {
            if (!mountedRef.current) return;
            if (wsRef.current === ws) {
              wsRef.current = null;
              setBackendConnectionNote(
                'FastAPI AI backend closed; running on-device TF.js COCO-SSD.'
              );
              void loadBrowserTfjsModel();
            }
          };
          wsRef.current = ws;
          setModelStatus('fastapi');
          setBackendConnectionNote(
            endpoints.mode === 'configured_remote'
              ? 'Connected to production FastAPI YOLOv8 server (WSS)'
              : 'Connected to local FastAPI YOLOv8 perception server'
          );
          return;
        }
      } catch {
        setBackendConnectionNote(
          'AI perception server unavailable; running on-device TF.js COCO-SSD.'
        );
      }
    }

    await loadBrowserTfjsModel();
  }, [loadBrowserTfjsModel]);

  const startCameraWithOpts = useCallback(
    async (opts?: { facing?: CameraFacingMode; deviceId?: string }) => {
      const targetFacing = opts?.facing ?? facingMode;
      const targetDeviceId = opts?.deviceId !== undefined ? opts.deviceId : selectedDeviceId;

      if (!isSecureOriginForDeviceSensors()) {
        stopTracksAndSocket();
        setCameraStatus('error');
        setCameraError(
          'Physical camera access requires HTTPS (or localhost). Open Tesla360 over a secure HTTPS URL.'
        );
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        stopTracksAndSocket();
        setCameraStatus('unavailable');
        setCameraError('Browser getUserMedia Camera API is unavailable in this environment.');
        return;
      }

      const seq = ++startSeqRef.current;
      setCameraError(null);
      setCameraStatus('requesting');
      stopTracksAndSocket();

      const buildConstraints = (fallbackLoose: boolean): MediaStreamConstraints => {
        if (targetDeviceId && !fallbackLoose) {
          return {
            video: {
              deviceId: { exact: targetDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          };
        }
        if (fallbackLoose) {
          return { video: true, audio: false };
        }
        return {
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        };
      };

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia(buildConstraints(false));
        } catch (firstErr) {
          const errName =
            typeof firstErr === 'object' && firstErr !== null && 'name' in firstErr
              ? String((firstErr as { name?: unknown }).name)
              : '';
          // Retry with unconstrained video ONLY when facingMode/resolution is overconstrained (never bypass denial)
          if (errName === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia(buildConstraints(true));
          } else {
            throw firstErr;
          }
        }

        // Guard against race conditions if component unmounted or stopCamera() was called while awaiting permission
        if (!mountedRef.current || seq !== startSeqRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack || videoTrack.readyState !== 'live') {
          stream.getTracks().forEach((t) => t.stop());
          setCameraStatus('unavailable');
          setCameraError('Physical camera stream ended before playback started.');
          return;
        }

        videoTrack.onended = () => {
          if (!mountedRef.current) return;
          setCameraStatus('unavailable');
          setActiveDeviceLabel(null);
          setCameraError('Physical camera disconnected. Reconnect and click Start Camera.');
        };

        streamRef.current = stream;
        setActiveDeviceLabel(
          videoTrack.label ||
            (targetFacing === 'environment' ? 'Rear Road Camera' : 'Front Cabin Camera')
        );

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }

        setCameraStatus('live');
        void refreshDevices();
        void ensureModelsLoaded();
      } catch (err) {
        if (!mountedRef.current || seq !== startSeqRef.current) return;
        const mapped = mapCameraErrorToState(err);
        setCameraStatus(mapped.status);
        setCameraError(mapped.message);
        setActiveDeviceLabel(null);
      }
    },
    [facingMode, selectedDeviceId, stopTracksAndSocket, refreshDevices, ensureModelsLoaded]
  );

  const startCamera = useCallback(async () => {
    await startCameraWithOpts();
  }, [startCameraWithOpts]);

  const handleSwitchFacing = useCallback(
    (next?: CameraFacingMode) => {
      const resolved: CameraFacingMode =
        next ?? (facingMode === 'environment' ? 'user' : 'environment');
      setFacingModeValue(resolved);
      setSelectedDeviceIdValue('');
      onSelectSlot(resolved === 'environment' ? 'front' : 'rear');
      if (cameraActive) {
        void startCameraWithOpts({ facing: resolved, deviceId: '' });
      }
    },
    [facingMode, setFacingModeValue, setSelectedDeviceIdValue, onSelectSlot, cameraActive, startCameraWithOpts]
  );

  const handleSelectDevice = useCallback(
    (deviceId: string) => {
      setSelectedDeviceIdValue(deviceId);
      if (cameraActive) {
        void startCameraWithOpts({ deviceId });
      }
    },
    [setSelectedDeviceIdValue, cameraActive, startCameraWithOpts]
  );

  useEffect(() => {
    if (!cameraControlRef) return;
    cameraControlRef.current = {
      startCamera,
      stopCamera,
      switchFacing: handleSwitchFacing,
      selectDevice: handleSelectDevice,
      refreshDevices,
    };
    return () => {
      cameraControlRef.current = null;
    };
  }, [cameraControlRef, startCamera, stopCamera, handleSwitchFacing, handleSelectDevice, refreshDevices]);

  // Auto-activate live camera only when explicit autoStartSignal activates AND camera is currently standby without error
  useEffect(() => {
    if (autoStartSignal && cameraStatus === 'standby' && !cameraError && !prototypeTestActive) {
      void startCamera();
    }
  }, [autoStartSignal, cameraStatus, cameraError, prototypeTestActive, startCamera]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshDevices();
    return () => {
      mountedRef.current = false;
      startSeqRef.current += 1;
      stopTracksAndSocket();
    };
  }, [refreshDevices, stopTracksAndSocket]);

  // Draw crisp automotive CV corner-bracket bounding boxes + subtle drivable corridor on transparent canvas
  const drawDetectionsOverlay = useCallback(
    (objects: DetectedPerceptionObject[], isPrototype: boolean) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Subtle drivable ego-lane corridor overlay on lower asphalt perspective
      const laneGrad = ctx.createLinearGradient(w * 0.5, h * 0.56, w * 0.5, h);
      laneGrad.addColorStop(0, 'rgba(56, 189, 248, 0.04)');
      laneGrad.addColorStop(1, 'rgba(56, 189, 248, 0.16)');
      ctx.fillStyle = laneGrad;
      ctx.beginPath();
      ctx.moveTo(w * 0.43, h * 0.58);
      ctx.lineTo(w * 0.57, h * 0.58);
      ctx.lineTo(w * 0.78, h);
      ctx.lineTo(w * 0.22, h);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.43, h * 0.58);
      ctx.lineTo(w * 0.22, h);
      ctx.moveTo(w * 0.57, h * 0.58);
      ctx.lineTo(w * 0.78, h);
      ctx.stroke();

      // Subtle automotive optical center horizon reticle
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - 10, h * 0.48);
      ctx.lineTo(w * 0.5 + 10, h * 0.48);
      ctx.moveTo(w * 0.5, h * 0.48 - 7);
      ctx.lineTo(w * 0.5, h * 0.48 + 7);
      ctx.stroke();

      // Precision YOLOv8-style corner brackets + collision-free compact telemetry tags
      const placedTags: Array<{ x: number; y: number; w: number; h: number }> = [];

      const formatCompactTag = (obj: DetectedPerceptionObject): string => {
        const confPct = Math.round(obj.confidence * 100);
        if (obj.className === 'traffic_light') {
          const st = (obj.signalState ?? 'off').toUpperCase();
          return `SIGNAL ${st} · ${obj.distanceMeters}m`;
        }
        if (obj.className === 'speed_limit_sign') {
          return `SPEED ${obj.speedLimitKmh ?? 60} · ${confPct}% · ${obj.distanceMeters}m`;
        }
        if (obj.wrongSide) return `ONCOMING · ${confPct}% · ${obj.distanceMeters}m`;
        if (obj.className === 'pedestrian') {
          if (obj.source === 'prototype_test' || obj.authenticity === 'simulated_not_real') {
            return `SIM PED (NOT REAL) · ${confPct}% · ${obj.distanceMeters}m`;
          }
          if (obj.authenticity === 'verified_real') {
            return `REAL PERSON ✓ · ${confPct}% · ${obj.distanceMeters}m`;
          }
          if (obj.authenticity === 'uncertain_static') {
            return `STATIC / PHOTO? · ${confPct}% · ${obj.distanceMeters}m`;
          }
          if (obj.authenticity === 'false_positive') {
            return `CHECK PERSON · ${confPct}%`;
          }
          return `${obj.crossingRoad ? 'CROSSING PED' : 'PERSON'} · ${confPct}% · ${obj.distanceMeters}m`;
        }
        const shortClass: Record<string, string> = {
          car: 'CAR',
          truck: 'TRUCK',
          bus: 'BUS',
          motorcycle: 'MOTO',
          bicycle: 'CYCLE',
          pothole: 'POTHOLE',
          animal: 'ANIMAL',
          waterlogging: 'WATER',
          speed_breaker: 'BUMP',
          debris: 'DEBRIS',
          stop_sign: 'STOP SIGN',
          speed_limit_sign: 'SPEED SIGN',
        };
        const name =
          obj.className === 'real_object'
            ? (obj.rawCocoClass ?? obj.label).toUpperCase().slice(0, 14)
            : shortClass[obj.className] ?? obj.className.toUpperCase();
        const uncSuffix =
          typeof obj.distanceUncertaintyMeters === 'number'
            ? `±${obj.distanceUncertaintyMeters.toFixed(1)}m`
            : 'm';
        const ttcSuffix =
          typeof obj.ttcSeconds === 'number' && obj.ttcSeconds < 6
            ? ` · TTC ${obj.ttcSeconds}s${
                typeof obj.ttcUncertaintySeconds === 'number'
                  ? `±${obj.ttcUncertaintySeconds}s`
                  : ''
              }`
            : '';
        return `${name} · ${confPct}% · ${obj.distanceMeters}${uncSuffix}${ttcSuffix}`;
      };

      objects.forEach((obj) => {
        const [nx, ny, nw, nh] = obj.bboxNorm;
        const x = nx * w;
        const y = ny * h;
        const bw = nw * w;
        const bh = nh * h;

        const isVerifiedRealPerson =
          obj.className === 'pedestrian' && obj.authenticity === 'verified_real';
        const isStaticPersonCheck =
          obj.className === 'pedestrian' && obj.authenticity === 'uncertain_static';
        const isCritical =
          obj.wrongSide ||
          obj.aggressiveWeave ||
          obj.riskLevel === 'critical' ||
          (obj.className === 'pedestrian' && obj.crossingRoad);

        const color = isVerifiedRealPerson
          ? '#10B981'
          : isStaticPersonCheck
          ? '#F59E0B'
          : isCritical
          ? '#F43F5E'
          : obj.className === 'speed_limit_sign' || obj.className === 'stop_sign'
          ? '#FACC15'
          : obj.className === 'traffic_light' && obj.signalState === 'off'
          ? '#F59E0B'
          : obj.className === 'pothole'
          ? '#F8FAFC'
          : obj.className === 'pedestrian' || obj.className === 'animal'
          ? '#FB923C'
          : '#38BDF8';

        // Faint precision bounding tint
        ctx.fillStyle = isVerifiedRealPerson
          ? 'rgba(16, 185, 129, 0.14)'
          : isStaticPersonCheck
          ? 'rgba(245, 158, 11, 0.14)'
          : isCritical
          ? 'rgba(244, 63, 94, 0.12)'
          : obj.className === 'traffic_light' && obj.signalState === 'off'
          ? 'rgba(245, 158, 11, 0.12)'
          : 'rgba(56, 189, 248, 0.08)';
        ctx.fillRect(x, y, bw, bh);

        // Ultra-thin perimeter hairline
        ctx.strokeStyle = `${color}55`;
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, bw, bh);

        // Crisp L-shaped optical tracking corner brackets
        const corner = Math.max(6, Math.min(14, bw * 0.24, bh * 0.24));
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x, y + corner);
        ctx.lineTo(x, y);
        ctx.lineTo(x + corner, y);
        // Top-right
        ctx.moveTo(x + bw - corner, y);
        ctx.lineTo(x + bw, y);
        ctx.lineTo(x + bw, y + corner);
        // Bottom-right
        ctx.moveTo(x + bw, y + bh - corner);
        ctx.lineTo(x + bw, y + bh);
        ctx.lineTo(x + bw - corner, y + bh);
        // Bottom-left
        ctx.moveTo(x + corner, y + bh);
        ctx.lineTo(x, y + bh);
        ctx.lineTo(x, y + bh - corner);
        ctx.stroke();

        // Compact high-contrast optical telemetry chip (clamped + collision-avoiding)
        const tag = formatCompactTag(obj);
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        const textW = Math.ceil(ctx.measureText(tag).width + 10);
        const tagH = 15;
        const labelX = Math.max(4, Math.min(w - textW - 4, x));
        let labelY = Math.max(24, y - tagH - 2);

        for (let attempt = 0; attempt < 5; attempt++) {
          const overlaps = placedTags.some(
            (p) =>
              labelX < p.x + p.w + 3 &&
              labelX + textW + 3 > p.x &&
              labelY < p.y + p.h + 2 &&
              labelY + tagH + 2 > p.y
          );
          if (!overlaps) break;
          labelY = labelY > 42 ? labelY - (tagH + 3) : labelY + (tagH + 3);
        }
        labelY = Math.max(24, Math.min(h - 34, labelY));
        placedTags.push({ x: labelX, y: labelY, w: textW, h: tagH });

        ctx.fillStyle = 'rgba(8, 12, 19, 0.9)';
        ctx.fillRect(labelX, labelY, textW, tagH);
        ctx.fillStyle = color;
        ctx.fillRect(labelX, labelY, 2.5, tagH);
        ctx.fillStyle = '#F8FAFC';
        ctx.fillText(tag, labelX + 6, labelY + 10.5);
      });
    },
    []
  );

  // Real-Time Inference Loop for Live Camera (TF.js + OpenCV ROI OR FastAPI YOLOv8 WS)
  useEffect(() => {
    if (!cameraActive || prototypeTestActive) return;

    let active = true;
    let timer = 0;

    if (!workCanvasRef.current) {
      workCanvasRef.current = document.createElement('canvas');
      workCanvasRef.current.width = 320;
      workCanvasRef.current.height = 240;
    }

    const ws = wsRef.current;
    if (ws && modelStatus === 'fastapi') {
      ws.onmessage = (evt) => {
        if (!active) return;
        try {
          const payload = JSON.parse(String(evt.data)) as {
            laneDetected?: boolean;
            laneLines?: Array<{ x1: number; y1: number; x2: number; y2: number }>;
            objects?: Array<{
              trackId?: string;
              label: string;
              confidence: number;
              bbox: [number, number, number, number];
              distanceMeters: number;
              distanceUncertaintyMeters?: number;
              relativeSpeedKmh?: number;
              ttcSeconds?: number | null;
              ttcUncertaintySeconds?: number | null;
              trackedFrames?: number;
              calibrationStatus?: 'calibrated' | 'uncalibrated_approx';
              distanceMethod?: string;
            }>;
            detections?: DetectedPerceptionObject[];
          };

          const rawItems: DetectedPerceptionObject[] = payload.objects
            ? payload.objects
                .map((item, idx): DetectedPerceptionObject | null => {
                  const mapped =
                    item.label === 'pothole' ? 'pothole' : mapCocoClass(item.label) ?? 'real_object';
                  const [nx, ny, nw, nh] = item.bbox;
                  const cx = nx + nw * 0.5;
                  const closingKmh = item.relativeSpeedKmh ?? 0;
                  return {
                    id: item.trackId ?? `ws-${idx}-${mapped}`,
                    trackId: item.trackId,
                    className: mapped,
                    label: formatRealObjectLabel(item.label),
                    rawCocoClass: item.label,
                    confidence: item.confidence,
                    bboxNorm: [nx, ny, nw, nh],
                    laneIndex: estimateLaneIndex(cx),
                    distanceMeters: item.distanceMeters,
                    distanceUncertaintyMeters: item.distanceUncertaintyMeters,
                    relativeSpeedKmh: -closingKmh,
                    ttcSeconds: item.ttcSeconds ?? null,
                    ttcUncertaintySeconds: item.ttcUncertaintySeconds ?? null,
                    wrongSide: false,
                    aggressiveWeave: false,
                    riskLevel:
                      (item.ttcSeconds !== null &&
                        item.ttcSeconds !== undefined &&
                        item.ttcSeconds < 2.5) ||
                      item.distanceMeters < 9
                        ? 'critical'
                        : item.distanceMeters < 16
                        ? 'caution'
                        : 'nominal',
                    cameraSlot: activeSlot,
                    source: 'live_ai',
                    trackedFrames: item.trackedFrames ?? 1,
                    calibrationStatus: item.calibrationStatus,
                    distanceMethod: item.distanceMethod,
                  };
                })
                .filter((x): x is DetectedPerceptionObject => x !== null)
            : payload.detections ?? [];

          const enriched = rawItems
            .filter((d) => d.confidence >= minConfRef.current)
            .map((d) => {
              const baseObj: DetectedPerceptionObject = {
                ...d,
                relativeSpeedKmh: d.relativeSpeedKmh ?? 0,
                ttcSeconds: d.ttcSeconds ?? null,
                wrongSide: Boolean(d.wrongSide),
                aggressiveWeave: Boolean(d.aggressiveWeave),
                riskLevel: d.riskLevel ?? (d.distanceMeters < 10 ? 'critical' : 'nominal'),
                source: 'live_ai',
              };
              if (baseObj.className === 'pedestrian') {
                const verdict = evaluatePersonAuthenticity({
                  source: 'live_ai',
                  confidence: baseObj.confidence,
                  bboxNorm: baseObj.bboxNorm,
                  trackedFrames: baseObj.trackedFrames ?? 3,
                  motionScore: baseObj.motionScore ?? 0.04,
                  textureVariance: baseObj.textureVariance ?? 0.25,
                  minConfidence: minConfRef.current,
                  strictLiveness: strictLivenessRef.current,
                });
                baseObj.authenticity = verdict.status;
                baseObj.authenticityReason = verdict.reason;
              }
              return baseObj;
            });
          setLiveObjects(enriched);
          setLastDetectionAt(Date.now());
          drawDetectionsOverlay(enriched, false);
          onUpdateRef.current(enriched, 'fastapi_yolo', {
            laneDetected: Boolean(
              payload.laneDetected ?? (payload.laneLines && payload.laneLines.length >= 2)
            ),
            leftOffset: 1.65,
            rightOffset: 1.65,
          });
        } catch {
          // ignore malformed ws frame
        }
      };
    }

    const processFrame = async () => {
      if (!active) return;
      const video = videoRef.current;
      const work = workCanvasRef.current;
      if (video && work && video.readyState >= 2) {
        const wCtx = work.getContext('2d', { willReadFrequently: true });
        if (wCtx) {
          wCtx.drawImage(video, 0, 0, work.width, work.height);

          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            const frameB64 = work.toDataURL('image/jpeg', 0.65);
            wsRef.current.send(JSON.stringify({ frame: frameB64, cameraSlot: activeSlot }));
          } else {
            const imgData = wCtx.getImageData(0, 0, work.width, work.height);
            const road = analyzeRoadSurfacePixels({
              rgba: imgData.data,
              width: work.width,
              height: work.height,
              cameraSlot: activeSlot,
            });
            setVisibilityEstimate(
              estimateCameraVisibility({
                rgba: imgData.data,
                width: work.width,
                height: work.height,
              })
            );

            const now = Date.now();
            const detected: DetectedPerceptionObject[] = [...road.hazards];

            if (cocoModelRef.current) {
              try {
                const preds = await cocoModelRef.current.detect(work);
                const confFloor = Math.max(0.32, minConfRef.current - 0.08);
                preds.forEach((p, idx) => {
                  const mapped = mapCocoClass(p.class);
                  if (!mapped || p.score < confFloor) return;
                  const [px, py, pw, ph] = p.bbox;
                  const nx = px / work.width;
                  const ny = py / work.height;
                  const nw = pw / work.width;
                  const nh = ph / work.height;
                  const cx = nx + nw * 0.5;
                  const cy = ny + nh * 0.5;
                  const distRes = estimateCalibratedDistanceBrowser({
                    bboxHeightNorm: nh,
                    bottomYNorm: ny + nh,
                    objectClass: mapped,
                    intrinsics: calibrationPresetRef.current,
                  });
                  const dist = distRes.distanceMeters;

                  const trackKey = `${mapped}-${Math.round(cx * 5)}`;
                  const prev = prevBoxesRef.current.get(trackKey);
                  let wrongSide = false;
                  let aggressiveWeave = false;
                  let relSpeedKmh = 0;
                  let trackedFrames = 1;
                  let motionAvg = 0;

                  if (prev && now - prev.ts < 1800) {
                    const dtSec = Math.max(0.1, (now - prev.ts) / 1000);
                    const lateralRate = Math.abs(cx - prev.cx) / dtSec;
                    const heightGrowthRate = (nh - prev.h) / dtSec;
                    aggressiveWeave = lateralRate > 0.38 && dist < 24;
                    wrongSide = heightGrowthRate > 0.22 && dist < 26 && mapped !== 'pedestrian';
                    relSpeedKmh = Math.round(-heightGrowthRate * 95);
                    trackedFrames = prev.frames + 1;
                    const instantMotion = Math.min(
                      1,
                      Math.hypot(cx - prev.cx, cy - prev.cy) * 3.5 + Math.abs(nh - prev.h) * 2.5
                    );
                    motionAvg = Number((prev.motionAvg * 0.55 + instantMotion * 0.45).toFixed(3));
                  }
                  prevBoxesRef.current.set(trackKey, {
                    cx,
                    cy,
                    h: nh,
                    ts: now,
                    frames: trackedFrames,
                    motionAvg,
                  });

                  const ttcCalc = computeTtcWithUncertaintyBrowser({
                    distanceMeters: dist,
                    distanceUncertaintyMeters: distRes.uncertaintyMeters,
                    closingSpeedKmh: -relSpeedKmh,
                    velocityUncertaintyMps: trackedFrames >= 3 ? 0.9 : 2.0,
                  });

                  const textureVariance =
                    mapped === 'pedestrian'
                      ? computeRoiTextureVariance({
                          rgba: imgData.data,
                          width: work.width,
                          height: work.height,
                          bboxNorm: [nx, ny, nw, nh],
                        })
                      : undefined;

                  const personVerdict =
                    mapped === 'pedestrian'
                      ? evaluatePersonAuthenticity({
                          source: 'live_ai',
                          confidence: p.score,
                          bboxNorm: [nx, ny, nw, nh],
                          trackedFrames,
                          motionScore: motionAvg,
                          textureVariance,
                          minConfidence: minConfRef.current,
                          strictLiveness: strictLivenessRef.current,
                        })
                      : null;

                  if (mapped !== 'pedestrian' && p.score < minConfRef.current) return;

                  const prettyLabel =
                    mapped === 'real_object'
                      ? formatRealObjectLabel(p.class)
                      : mapped === 'stop_sign'
                      ? 'Stop Sign'
                      : wrongSide
                      ? `Oncoming ${mapped}`
                      : formatRealObjectLabel(mapped.replace('_', ' '));

                  detected.push({
                    id: `tf-${idx}-${mapped}`,
                    trackId: trackKey,
                    className: mapped,
                    label: prettyLabel,
                    rawCocoClass: p.class,
                    confidence: Number(p.score.toFixed(2)),
                    bboxNorm: [nx, ny, nw, nh],
                    laneIndex: estimateLaneIndex(cx),
                    distanceMeters: dist,
                    distanceUncertaintyMeters: distRes.uncertaintyMeters,
                    calibrationStatus: distRes.calibrationStatus,
                    distanceMethod: distRes.method,
                    relativeSpeedKmh: relSpeedKmh,
                    ttcSeconds: ttcCalc.ttcSeconds,
                    ttcUncertaintySeconds: ttcCalc.ttcUncertaintySeconds,
                    wrongSide,
                    aggressiveWeave,
                    riskLevel:
                      wrongSide || aggressiveWeave || (mapped !== 'real_object' && dist < 9)
                        ? 'critical'
                        : dist < 16
                        ? 'caution'
                        : 'nominal',
                    cameraSlot: activeSlot,
                    source: 'live_ai',
                    trackedFrames,
                    motionScore: motionAvg,
                    textureVariance,
                    authenticity: personVerdict?.status,
                    authenticityReason: personVerdict?.reason,
                  });
                });
              } catch {
                // ignore transient frame error
              }
            }

            setLiveObjects(detected);
            setLastDetectionAt(Date.now());
            drawDetectionsOverlay(detected, false);
            onUpdateRef.current(detected, 'browser_tfjs', {
              laneDetected: road.laneDetected,
              leftOffset: road.leftLaneOffsetMeters,
              rightOffset: road.rightLaneOffsetMeters,
            });
          }
        }
      }
      if (active) {
        timer = window.setTimeout(() => {
          void processFrame();
        }, 260);
      }
    };

    void processFrame();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [cameraActive, prototypeTestActive, activeSlot, modelStatus, drawDetectionsOverlay]);

  // Optical Prototype Test Overlay Render (shared perception state is managed in App.tsx)
  useEffect(() => {
    if (!prototypeTestActive) {
      if (!cameraActive && overlayCanvasRef.current) {
        const ctx = overlayCanvasRef.current.getContext('2d');
        ctx?.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
      }
      return;
    }

    const start = Date.now();
    const runStep = () => {
      const phase = (Date.now() - start) / 1000;
      const proto = buildPrototypeTestScenario(phase).filter(
        (o) =>
          o.className === 'traffic_light' ||
          o.className === 'speed_limit_sign' ||
          o.confidence >= minConfRef.current
      );
      setLiveObjects(proto);
      setLastDetectionAt(Date.now());
      setVisibilityEstimate({
        condition: 'haze_fog',
        visibilityScorePct: 68,
        label: 'Urban Haze · Simulated',
        contrastScore: 0.44,
        meanLuminance: 132,
        disclaimer: 'Prototype image-contrast heuristic — not weather-sensor certified.',
      });
      drawDetectionsOverlay(proto, true);
    };
    runStep();
    const timer = window.setInterval(runStep, 400);
    return () => window.clearInterval(timer);
  }, [prototypeTestActive, cameraActive, minConfidence, drawDetectionsOverlay]);

  const blindSpotStatus = evaluateBlindSpotZones({
    objects: liveObjects,
    alertRangeMeters: blindSpotRangeM,
  });
  const detectedSpeedSign = liveObjects.find((o) => o.className === 'speed_limit_sign') ?? null;
  const detectedStopSign = liveObjects.find((o) => o.className === 'stop_sign') ?? null;
  const detectedSignal = liveObjects.find((o) => o.className === 'traffic_light') ?? null;

  const activeSourceLabel = prototypeTestActive
    ? 'SIMULATED PROTOTYPE TEST (NOT LIVE CAMERA)'
    : cameraActive
    ? modelStatus === 'fastapi'
      ? 'PHYSICAL CAMERA · FASTAPI YOLOv8'
      : modelStatus === 'loading'
      ? 'PHYSICAL CAMERA · LOADING TF.JS AI'
      : 'PHYSICAL CAMERA · TF.JS LIVE AI'
    : `PHYSICAL CAMERA · ${CAMERA_STATUS_LABELS[cameraStatus].toUpperCase()}`;

  const compactSourceLabel = prototypeTestActive
    ? 'Simulated Test'
    : cameraActive
    ? `${facingMode === 'environment' ? 'Rear' : 'Front'} · ${
        modelStatus === 'fastapi'
          ? 'YOLOv8'
          : modelStatus === 'loading'
          ? 'Loading AI'
          : 'TF.js AI'
      }`
    : `${facingMode === 'environment' ? 'Rear' : 'Front'} · ${CAMERA_STATUS_LABELS[cameraStatus]}`;

  return (
    <div
      className={`relative flex flex-col bg-[#06080C] overflow-hidden ${
        compact ? 'w-[260px] rounded-2xl border border-white/[0.12] shadow-2xl' : 'w-full h-full'
      }`}
      data-testid="live-camera-panel"
      data-camera-status={cameraStatus}
      data-facing-mode={facingMode}
    >
      {/* Full-Bleed Physical Hardware Camera Stream + AI Detection & Lane Canvas Overlay */}
      <div
        className={`relative bg-[#06080C] overflow-hidden ${
          compact ? 'h-[156px]' : embedded ? 'flex-1 min-h-[180px]' : 'flex-1 min-h-[260px]'
        }`}
      >
        {/* Real Physical Device Camera Video Stream (opacity toggle — never display:none) */}
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          data-testid="physical-camera-video"
          className={`w-full h-full object-cover ${
            cameraActive && !prototypeTestActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />

        {/* Refined Obsidian Optical Horizon Backdrop when Camera is Off or Prototype Test Active */}
        {(!cameraActive || prototypeTestActive) && (
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_42%,rgba(30,41,59,0.28)_0%,rgba(6,8,12,0.96)_68%,#06080C_100%)]"
          >
            {/* Subtle automotive optical horizon lines */}
            <svg
              className="absolute inset-0 w-full h-full opacity-[0.14] pointer-events-none"
              viewBox="0 0 1200 720"
              preserveAspectRatio="xMidYMid slice"
            >
              <line x1="0" y1="430" x2="1200" y2="430" stroke="white" strokeWidth="1" strokeDasharray="3 8" />
              <path d="M 380 720 L 545 430" stroke="white" strokeWidth="1" fill="none" />
              <path d="M 820 720 L 655 430" stroke="white" strokeWidth="1" fill="none" />
              <circle cx="600" cy="360" r="140" stroke="white" strokeWidth="0.75" fill="none" opacity="0.45" />
            </svg>
          </div>
        )}

        {/* Transparent AI Detection & Lane Corridor Canvas Overlay */}
        <canvas
          ref={overlayCanvasRef}
          width={640}
          height={360}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />

        {/* Subtle Top/Bottom Vignette for Legible Floating Glass Controls */}
        {cameraActive && !prototypeTestActive && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent pointer-events-none"
          />
        )}
        {cameraActive && !prototypeTestActive && !compact && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 to-transparent pointer-events-none"
          />
        )}

        {/* Top-Left Floating Glass Status HUD */}
        <div
          className={`absolute z-20 flex items-center gap-2 ${
            compact ? 'top-2 left-2 right-2 justify-between' : 'top-3.5 left-4'
          }`}
        >
          <div className="cockpit-glass rounded-full px-3 py-1.5 flex items-center gap-2 max-w-full">
            {cameraActive && !prototypeTestActive ? (
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-mono font-semibold tracking-wide text-emerald-400 shrink-0"
                data-testid="camera-live-indicator"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                LIVE
              </span>
            ) : (
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  prototypeTestActive
                    ? 'bg-amber-400'
                    : cameraStatus === 'denied' || cameraStatus === 'unavailable' || cameraStatus === 'error'
                    ? 'bg-rose-400'
                    : 'bg-zinc-500'
                }`}
                aria-hidden="true"
              />
            )}

            <span
              className={`text-[11px] font-medium truncate ${
                prototypeTestActive
                  ? 'text-amber-300'
                  : cameraActive
                  ? 'text-zinc-100'
                  : cameraStatus === 'denied' || cameraStatus === 'unavailable' || cameraStatus === 'error'
                  ? 'text-rose-300'
                  : 'text-zinc-300'
              }`}
              data-testid="vision-provenance-label"
              title={activeSourceLabel}
            >
              {compactSourceLabel}
            </span>

            {activeDeviceLabel && cameraActive && !compact && (
              <span className="hidden xl:inline text-[11px] text-zinc-500 truncate max-w-[160px]">
                · {activeDeviceLabel}
              </span>
            )}
          </div>

          {compact && (
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : void startCamera())}
              disabled={cameraStatus === 'requesting'}
              data-testid="camera-start-stop-btn"
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer shrink-0 ${
                cameraActive
                  ? 'bg-rose-500/80 hover:bg-rose-500 text-white'
                  : 'bg-white hover:bg-zinc-200 text-black'
              }`}
            >
              {cameraActive ? 'Stop' : 'Start'}
            </button>
          )}
        </div>

        {/* Top-Right Floating Provenance Stamp & Live AI Detections (when Live or Sim Active) */}
        {(cameraActive || prototypeTestActive) && !compact && (
          <div className="absolute top-3.5 right-4 z-20 flex flex-col items-end gap-1.5 pointer-events-none max-w-[55%]">
            <div
              className={`cockpit-glass rounded-full px-3 py-1 text-[10px] font-mono tabular-nums font-medium tracking-wide ${
                prototypeTestActive ? 'text-amber-300 border-amber-500/40' : 'text-zinc-200'
              }`}
              data-testid="camera-feed-stamp"
            >
              {prototypeTestActive
                ? 'SIMULATED TEST DATA · NOT LIVE CAMERA'
                : `${facingMode === 'environment' ? 'REAR' : 'FRONT'} CAM · ${formatSensorClock(lastDetectionAt)}`}
            </div>

            {!embedded && (
              <div
                className="hidden md:flex flex-wrap justify-end items-center gap-x-2.5 gap-y-0.5 cockpit-glass rounded-full px-3 py-1 text-[11px] font-mono tabular-nums text-zinc-300"
                data-testid="live-detections-summary"
              >
                {liveObjects.length === 0 ? (
                  <span className="text-zinc-400">
                    Scanning · ≥{Math.round(minConfidence * 100)}%
                  </span>
                ) : (
                  liveObjects.slice(0, 4).map((obj) => (
                    <span key={obj.id} className="whitespace-nowrap">
                      <span className="text-white">{obj.label}</span>{' '}
                      <span className="text-sky-400">{Math.round(obj.confidence * 100)}%</span>
                      <span className="text-zinc-500"> · {obj.distanceMeters}m</span>
                    </span>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* Minimal Flagship Standby / Permission / Error Overlay */}
        {!cameraActive && !prototypeTestActive && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 pb-12 text-center"
            data-testid="camera-standby-overlay"
          >
            <div className="max-w-md flex flex-col items-center">
              <div className="w-12 h-12 rounded-full bg-white/[0.04] border border-white/[0.1] flex items-center justify-center mb-4">
                {cameraStatus === 'denied' || cameraStatus === 'unavailable' || cameraStatus === 'error' ? (
                  <AlertTriangle className="w-5 h-5 text-amber-400" aria-hidden="true" />
                ) : (
                  <Camera className="w-5 h-5 text-zinc-200" aria-hidden="true" />
                )}
              </div>

              <h2 className="font-display text-xl md:text-2xl font-medium tracking-tight text-white">
                {cameraStatus === 'denied'
                  ? 'Camera Permission Required'
                  : cameraStatus === 'unavailable'
                  ? 'Camera Unavailable'
                  : cameraStatus === 'requesting'
                  ? 'Connecting Camera...'
                  : 'Live Driving Camera'}
              </h2>

              <p
                className={`text-xs md:text-sm mt-2 leading-relaxed max-w-sm ${
                  cameraError ? 'text-amber-300' : 'text-zinc-400'
                }`}
                data-testid="camera-error-message"
              >
                {cameraError ??
                  'Stream your physical device camera with real-time on-device vehicle, pedestrian, and lane perception.'}
              </p>

              <button
                type="button"
                onClick={() => void startCamera()}
                disabled={cameraStatus === 'requesting'}
                data-testid="camera-primary-start-btn"
                className="mt-6 px-7 py-2.5 text-sm font-semibold bg-white hover:bg-zinc-200 text-black rounded-full transition-colors cursor-pointer inline-flex items-center gap-2 shadow-xl disabled:opacity-60"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>
                  {cameraStatus === 'requesting'
                    ? 'Starting Camera...'
                    : cameraError
                    ? 'Retry Camera'
                    : 'Start Camera'}
                </span>
              </button>

              {!compact && (
                <div className="mt-4 flex items-center justify-center gap-4 text-xs text-zinc-400">
                  <button
                    type="button"
                    onClick={() => handleSwitchFacing()}
                    className="hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <SwitchCamera className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                    <span>
                      {facingMode === 'environment' ? 'Using Rear Lens' : 'Using Front Lens'}
                    </span>
                  </button>
                  <span className="text-zinc-700" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onTogglePrototypeTest}
                    data-testid="prototype-test-toggle"
                    className="hover:text-amber-300 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sensor Simulation</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Active Prototype Test Notice (Floating Pill Above Dock) */}
        {prototypeTestActive && !compact && (
          <div className="absolute bottom-[74px] left-1/2 -translate-x-1/2 z-20 cockpit-glass border-amber-500/40 rounded-full px-4 py-1.5 flex items-center gap-3 text-[11px] text-amber-200 max-w-[92%]">
            <span className="truncate">Simulated sensor overlay — synthetic objects only</span>
            <button
              type="button"
              onClick={onTogglePrototypeTest}
              className="font-semibold text-white hover:text-amber-200 underline shrink-0 cursor-pointer"
            >
              Exit
            </button>
          </div>
        )}

        {/* Collapsible Floating Glass Vision & Optical Sensors Drawer */}
        {!compact && !embedded && sensorDrawerOpen && (
          <div
            className="absolute bottom-[72px] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-2xl cockpit-glass rounded-2xl p-4 shadow-2xl space-y-3.5"
            data-testid="camera-sensors-drawer"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2">
                <span className="font-display text-xs font-semibold tracking-wide text-white">
                  Optical Sensors &amp; Calibration
                </span>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400">
                  · {liveObjects.length} detected ·{' '}
                  {modelStatus === 'fastapi'
                    ? 'YOLOv8'
                    : modelStatus === 'loading'
                    ? 'Loading TF.js'
                    : 'TF.js COCO-SSD'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSensorDrawerOpen(false)}
                aria-label="Close sensors drawer"
                className="p-1 text-zinc-400 hover:text-white rounded-full transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Hardware Device & Intrinsics Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="camera-device-select" className="block text-[11px] text-zinc-400">
                  Physical Camera Device
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    id="camera-device-select"
                    data-testid="camera-device-select"
                    value={selectedDeviceId}
                    onChange={(e) => handleSelectDevice(e.target.value)}
                    className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-100 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-white/30"
                  >
                    <option value="" className="bg-[#0A0D14]">
                      Auto ({facingMode === 'environment' ? 'Rear / Road' : 'Front / Cabin'})
                    </option>
                    {devices.map((d, idx) => (
                      <option key={d.deviceId || idx} value={d.deviceId} className="bg-[#0A0D14]">
                        {d.label || `Physical Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void refreshDevices()}
                    aria-label="Refresh connected physical cameras"
                    className="p-1.5 text-zinc-400 hover:text-white bg-white/[0.05] border border-white/[0.1] rounded-lg cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="camera-calibration-select" className="block text-[11px] text-zinc-400">
                  Lens Calibration Preset
                </label>
                <select
                  id="camera-calibration-select"
                  value={calibrationPresetId}
                  onChange={(e) => setCalibrationPresetId(e.target.value)}
                  className="w-full bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-100 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-white/30"
                >
                  {Object.values(CAMERA_INTRINSICS_PRESETS).map((preset) => (
                    <option key={preset.id} value={preset.id} className="bg-[#0A0D14]">
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Hairline-Divided Optical Prototype Readouts */}
            <div
              className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/[0.08]"
              data-testid="cv-prototypes-bar"
            >
              <div>
                <div className="text-[11px] text-zinc-500">Traffic Signs</div>
                <div className="mt-1 text-xs font-mono tabular-nums font-medium text-white">
                  {detectedSpeedSign
                    ? `${detectedSpeedSign.speedLimitKmh ?? 60} km/h`
                    : detectedStopSign
                    ? `STOP · ${detectedStopSign.distanceMeters}m`
                    : 'Scanning'}
                </div>
              </div>

              <div className="sm:border-l sm:border-white/[0.08] sm:pl-3">
                <div className="text-[11px] text-zinc-500">Traffic Light</div>
                <div className="mt-1 text-xs font-mono tabular-nums font-medium">
                  {detectedSignal ? (
                    <span
                      className={
                        detectedSignal.signalState === 'red'
                          ? 'text-rose-400'
                          : detectedSignal.signalState === 'green'
                          ? 'text-emerald-400'
                          : 'text-amber-300'
                      }
                    >
                      {(detectedSignal.signalState ?? 'off').toUpperCase()} · {detectedSignal.distanceMeters}m
                    </span>
                  ) : (
                    <span className="text-zinc-400">None</span>
                  )}
                </div>
              </div>

              <div className="sm:border-l sm:border-white/[0.08] sm:pl-3">
                <div className="text-[11px] text-zinc-500 flex items-center justify-between">
                  <span>Visibility</span>
                  <span className="font-mono tabular-nums text-sky-400">
                    {visibilityEstimate.visibilityScorePct}%
                  </span>
                </div>
                <div className="mt-1 text-xs font-medium text-zinc-200 truncate">
                  {visibilityEstimate.label}
                </div>
              </div>

              <div className="sm:border-l sm:border-white/[0.08] sm:pl-3">
                <div className="text-[11px] text-zinc-500 flex items-center justify-between gap-1">
                  <span>Blind-Spot</span>
                  <span className="font-mono tabular-nums text-zinc-300">{blindSpotRangeM}m</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className={blindSpotStatus.leftBlocked ? 'text-rose-400 font-semibold' : 'text-emerald-400'}>
                    L: {blindSpotStatus.leftBlocked ? `${blindSpotStatus.leftNearestMeters}m` : 'Clear'}
                  </span>
                  <span className={blindSpotStatus.rightBlocked ? 'text-rose-400 font-semibold' : 'text-emerald-400'}>
                    R: {blindSpotStatus.rightBlocked ? `${blindSpotStatus.rightNearestMeters}m` : 'Clear'}
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={18}
                  step={2}
                  value={blindSpotRangeM}
                  aria-label="Blind-spot alert range in meters"
                  onChange={(e) => setBlindSpotRangeM(Number(e.target.value))}
                  className="w-full mt-1 accent-white h-1 cursor-pointer"
                />
              </div>
            </div>

            {/* Quiet Safety Footnote + Sim Toggle */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/[0.08] text-[11px] text-zinc-500"
              data-testid="camera-safety-disclaimer"
            >
              <span className="leading-snug">
                Awareness prototype only — monocular distance and road-sign estimates are unvalidated.{' '}
                {backendConnectionNote.replace(/\.+$/, '')}.
              </span>
              <button
                type="button"
                onClick={onTogglePrototypeTest}
                className="text-amber-300 hover:text-amber-200 font-medium cursor-pointer shrink-0"
              >
                {prototypeTestActive ? 'Stop Simulation' : 'Test Overlay'}
              </button>
            </div>
          </div>
        )}

        {/* Bottom-Center Floating Glass Camera Control Dock */}
        {!compact && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 cockpit-glass rounded-full p-1.5 flex items-center gap-1.5 shadow-2xl max-w-[calc(100%-1.5rem)]">
            <button
              type="button"
              onClick={() => (cameraActive ? stopCamera() : void startCamera())}
              disabled={cameraStatus === 'requesting'}
              data-testid="camera-start-stop-btn"
              aria-label={cameraActive ? 'Stop physical camera' : 'Start physical camera'}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-60 ${
                cameraActive
                  ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30'
                  : prototypeTestActive
                  ? 'bg-white hover:bg-zinc-200 text-black'
                  : 'bg-white/[0.08] hover:bg-white/[0.15] text-zinc-100 border border-white/[0.1]'
              }`}
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{cameraStatus === 'requesting' ? 'Starting...' : 'Start Camera'}</span>
                </>
              )}
            </button>

            {/* Segmented Rear / Front Lens Selector */}
            <div className="hidden sm:inline-flex items-center bg-white/[0.06] rounded-full p-0.5">
              {SLOTS.slice(0, 2).map((s) => {
                const targetFacing: CameraFacingMode = s.id === 'front' ? 'environment' : 'user';
                const isSelected = facingMode === targetFacing;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleSwitchFacing(targetFacing)}
                    aria-pressed={isSelected}
                    data-testid={`camera-lens-${targetFacing}`}
                    className={`px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                      isSelected ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {targetFacing === 'environment' ? 'Rear' : 'Front'}
                  </button>
                );
              })}
            </div>

            {/* Compact Lens Flip Button on Mobile */}
            <button
              type="button"
              onClick={() => handleSwitchFacing()}
              data-testid="camera-switch-facing-btn"
              title="Switch between Rear and Front physical camera"
              className="sm:hidden px-3 py-1.5 text-xs font-medium rounded-full text-zinc-200 hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5"
            >
              <SwitchCamera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{facingMode === 'environment' ? 'Rear' : 'Front'}</span>
            </button>

            {!embedded && (
              <button
                type="button"
                onClick={() => setSensorDrawerOpen((v) => !v)}
                aria-expanded={sensorDrawerOpen}
                data-testid="camera-sensors-drawer-btn"
                className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  sensorDrawerOpen
                    ? 'bg-white text-black'
                    : 'text-zinc-300 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sensors</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
