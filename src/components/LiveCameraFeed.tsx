import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Cpu,
  Grid3X3,
  RefreshCw,
  SlidersHorizontal,
  SwitchCamera,
  X,
} from 'lucide-react';
import {
  CanonicalCameraPosition,
  DetectedObjectClass,
  CameraConnectionStatus,
  CameraFacingMode,
  CameraSlot,
  CameraVisibilityEstimate,
  DetectedPerceptionObject,
  LocalAiBackendType,
  ResolutionPreset,
  TargetFpsOption,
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
  CAMERA_INTRINSICS_PRESETS,
  estimateCameraVisibility,
  estimateLaneIndex,
  evaluateBlindSpotZones,
  evaluatePersonAuthenticity,
  formatRealObjectLabel,
} from '../utils/perceptionEngine';
import { resolvePerceptionEndpoints } from '../utils/perceptionConfig';
import {
  MultiCameraManager,
  NINE_CAMERA_SPECS,
  normalizeCameraPosition,
  parseResolutionPreset,
  type CameraSlotBinding,
} from '../utils/multiCameraManager';
import {
  ClassicalBrowserDetector,
  associateTracksAcrossCameras,
} from '../utils/classicalVisionEngine';
import {
  MultiFrameAnprConsensus,
  associatePlateWithVehicleTrack,
  recognizePlateWithLocalTesseract,
  runClassicalAnprOnRgba,
  type AnprCandidateResult,
} from '../utils/anprEngine';
import {
  LocalNeuralInferenceManager,
  TemporalConfidenceSmoother,
  detectHardwareAcceleratorSupport,
} from '../utils/localAiEngine';
import {
  computeCameraTrafficIntelligence,
  type CameraTrafficIntelligence,
} from '../utils/trafficIntelligenceEngine';
import { platformApi } from '../services/platformApi';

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
  minConfidence?: number;
  strictLiveness?: boolean;
  egoSpeedKmh?: number | null;
  compact?: boolean;
  embedded?: boolean;
  facingMode?: CameraFacingMode;
  selectedDeviceId?: string;
  onChangeFacingMode?: (mode: CameraFacingMode) => void;
  onChangeSelectedDeviceId?: (deviceId: string) => void;
  cameraControlRef?: React.MutableRefObject<CameraControlHandle | null>;
  onCameraMetaChange?: (meta: CameraMetaSnapshot) => void;
  onSelectSlot: (slot: CameraSlot) => void;
  onEngineStatusChange?: (status: 'idle' | 'ready' | 'fastapi') => void;
  onRegisterSnapshotter?: (fn: (() => string | null) | null) => void;
  onDetectionsUpdate: (
    objects: DetectedPerceptionObject[],
    source: VisionEngineSource,
    laneMeta: { laneDetected: boolean; leftOffset: number; rightOffset: number }
  ) => void;
}

const DOMAIN_CLASS_BY_LABEL: Record<string, DetectedObjectClass> = {
  car: 'car',
  motorcycle: 'motorcycle',
  motorbike: 'motorcycle',
  scooter: 'scooter',
  moped: 'scooter',
  'two-wheeler': 'scooter',
  bicycle: 'bicycle',
  bus: 'bus',
  truck: 'truck',
  person: 'pedestrian',
  pedestrian: 'pedestrian',
  pothole: 'pothole',
  speed_breaker: 'speed_breaker',
  waterlogging: 'waterlogging',
  debris: 'debris',
  'traffic light': 'traffic_light',
  traffic_light: 'traffic_light',
  'stop sign': 'stop_sign',
  stop_sign: 'stop_sign',
  unknown_object: 'unknown_object',
  'unknown object': 'unknown_object',
};

function normalizeBackendLabel(rawLabel: string): DetectedObjectClass {
  return DOMAIN_CLASS_BY_LABEL[rawLabel.trim().toLowerCase()] ?? 'unknown_object';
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
  minConfidence = 0.45,
  strictLiveness = true,
  egoSpeedKmh = null,
  compact = false,
  embedded = false,
  facingMode: controlledFacingMode,
  selectedDeviceId: controlledDeviceId,
  onChangeFacingMode,
  onChangeSelectedDeviceId,
  cameraControlRef,
  onCameraMetaChange,
  onSelectSlot,
  onEngineStatusChange,
  onRegisterSnapshotter,
  onDetectionsUpdate,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const streamsBySlotRef = useRef<Map<CanonicalCameraPosition, MediaStream>>(new Map());
  const surroundVideoRefs = useRef<Map<CanonicalCameraPosition, HTMLVideoElement | null>>(new Map());
  const tracksBySlotRef = useRef<Map<CanonicalCameraPosition, DetectedPerceptionObject[]>>(new Map());
  const wsRef = useRef<WebSocket | null>(null);
  const startSeqRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);
  const onUpdateRef = useRef(onDetectionsUpdate);
  onUpdateRef.current = onDetectionsUpdate;
  const onCameraMetaRef = useRef(onCameraMetaChange);
  onCameraMetaRef.current = onCameraMetaChange;
  const minConfRef = useRef(minConfidence);
  minConfRef.current = minConfidence;
  const strictLivenessRef = useRef(strictLiveness);
  strictLivenessRef.current = strictLiveness;
  const egoSpeedRef = useRef<number | null>(egoSpeedKmh);
  egoSpeedRef.current = egoSpeedKmh;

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
  const [cvEngineStatus, setCvEngineStatus] = useState<'idle' | 'ready' | 'fastapi'>('idle');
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
    disclaimer: 'Image-contrast heuristic — not weather-sensor certified.',
  });
  const [pythonBackendConnected, setPythonBackendConnected] = useState<boolean>(false);
  const [backendConnectionNote, setBackendConnectionNote] = useState<string>(
    'Python CV Server Offline · Local On-Device Hybrid AI Ready'
  );
  const [sensorDrawerOpen, setSensorDrawerOpen] = useState<boolean>(false);
  const [surroundGridOpen, setSurroundGridOpen] = useState<boolean>(false);
  const [aiMode, setAiMode] = useState<'hybrid_coco_ssd' | 'classical_cv'>('hybrid_coco_ssd');
  const [preferredBackend, setPreferredBackend] = useState<LocalAiBackendType>('auto');
  const [aiStats, setAiStats] = useState<{
    activeBackend: string;
    modelId: string;
    latencyMs: number;
    fps: number;
    loaded: boolean;
  }>({
    activeBackend: 'browser-classical-cv',
    modelId: 'tfjs-coco-ssd-mobilenet-v2',
    latencyMs: 0,
    fps: 0,
    loaded: false,
  });
  const [crossCamMatchesCount, setCrossCamMatchesCount] = useState<number>(0);
  const [anprResult, setAnprResult] = useState<AnprCandidateResult | null>(null);
  const [anprConsensusCount, setAnprConsensusCount] = useState<number>(0);
  const [revealPlateRaw, setRevealPlateRaw] = useState<boolean>(false);
  const [cameraTraffic, setCameraTraffic] = useState<CameraTrafficIntelligence | null>(null);
  const multiCamRef = useRef<MultiCameraManager>(new MultiCameraManager(120));
  const classicalDetectorRef = useRef<ClassicalBrowserDetector>(new ClassicalBrowserDetector());
  const localAiRef = useRef<LocalNeuralInferenceManager>(new LocalNeuralInferenceManager());
  const temporalSmootherRef = useRef<TemporalConfidenceSmoother>(new TemporalConfidenceSmoother());
  const anprConsensusRef = useRef<MultiFrameAnprConsensus>(new MultiFrameAnprConsensus());
  const neuralBusyRef = useRef<boolean>(false);
  const ocrBusyRef = useRef<boolean>(false);
  const frameSeqRef = useRef<number>(0);
  const lastTokenizedPlateRef = useRef<string>('');
  const [cameraBindings, setCameraBindings] = useState<CameraSlotBinding[]>(() =>
    multiCamRef.current.getAllSlots()
  );
  const [activeResolution, setActiveResolution] = useState<ResolutionPreset>('1280x720');
  const [activeTargetFps, setActiveTargetFps] = useState<TargetFpsOption>(24);
  const calibrationPresetRef = useRef(CAMERA_INTRINSICS_PRESETS.uncalibrated_default);
  calibrationPresetRef.current =
    CAMERA_INTRINSICS_PRESETS[calibrationPresetId] ?? CAMERA_INTRINSICS_PRESETS.uncalibrated_default;

  const cameraActive = cameraStatus === 'live';
  const activeCanonicalPosition = normalizeCameraPosition(activeSlot);
  const hardwareCaps = detectHardwareAcceleratorSupport();

  // Probe optional Python perception backend cleanly via Express /api/perception/status (no console connection errors when offline)
  const checkOptionalPythonBackend = useCallback(async (): Promise<{
    available: boolean;
    wsUrl: string | null;
    note: string;
  }> => {
    const envApiUrl = (import.meta.env.VITE_PERCEPTION_API_URL as string | undefined) ?? '';
    const envWsUrl = (import.meta.env.VITE_PERCEPTION_WS_URL as string | undefined) ?? '';

    if (envApiUrl.trim()) {
      const endpoints = resolvePerceptionEndpoints({ envApiUrl, envWsUrl });
      if (endpoints.configured && endpoints.healthUrl && endpoints.wsUrl) {
        try {
          const ctrl = new AbortController();
          const t = window.setTimeout(() => ctrl.abort(), 1100);
          const res = await fetch(endpoints.healthUrl, { signal: ctrl.signal });
          window.clearTimeout(t);
          if (res.ok) {
            return {
              available: true,
              wsUrl: endpoints.wsUrl,
              note:
                endpoints.mode === 'configured_remote'
                  ? 'Connected to FastAPI OpenCV perception server (WSS)'
                  : 'Connected to local FastAPI OpenCV perception server',
            };
          }
        } catch {
          return {
            available: false,
            wsUrl: null,
            note: 'Optical CV Perception Backend Not Connected · Browser Optical CV Ready',
          };
        }
      }
      return {
        available: false,
        wsUrl: null,
        note: 'Optical CV Perception Backend Not Connected · Browser Optical CV Ready',
      };
    }

    try {
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 900);
      const res = await fetch('/api/perception/status', { signal: ctrl.signal });
      window.clearTimeout(t);
      if (res.ok) {
        const data = (await res.json()) as {
          available?: boolean;
          wsUrl?: string | null;
          message?: string;
        };
        if (data.available && data.wsUrl) {
          return {
            available: true,
            wsUrl: data.wsUrl,
            note: data.message || 'Connected to OpenCV Perception backend',
          };
        }
      }
    } catch {
      // Optional backend check failed; remain gracefully on deterministic browser CV
    }

    return {
      available: false,
      wsUrl: null,
      note: 'Optical CV Perception Backend Not Connected · Browser Optical CV Ready',
    };
  }, []);

  useEffect(() => {
    let active = true;
    void checkOptionalPythonBackend().then((status) => {
      if (!active || !mountedRef.current) return;
      setPythonBackendConnected(status.available);
      setBackendConnectionNote(status.note);
    });
    return () => {
      active = false;
    };
  }, [checkOptionalPythonBackend]);

  useEffect(() => {
    onEngineStatusChange?.(cvEngineStatus);
  }, [cvEngineStatus, onEngineStatusChange]);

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

  const stopSlotStream = useCallback((slot: CameraSlot) => {
    const canonical = normalizeCameraPosition(slot);
    const existing = streamsBySlotRef.current.get(canonical);
    if (existing) {
      existing.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      streamsBySlotRef.current.delete(canonical);
    }
    if (streamRef.current === existing) {
      streamRef.current = null;
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }
    const vid = surroundVideoRefs.current.get(canonical);
    if (vid) vid.srcObject = null;
    multiCamRef.current.updateStatus(canonical, 'standby', null);
    setCameraBindings(multiCamRef.current.getAllSlots());
  }, []);

  const stopTracksAndSocket = useCallback(() => {
    streamsBySlotRef.current.forEach((s) => {
      s.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
    });
    streamsBySlotRef.current.clear();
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
    surroundVideoRefs.current.forEach((vid) => {
      if (vid) vid.srcObject = null;
    });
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
    NINE_CAMERA_SPECS.forEach((spec) => {
      multiCamRef.current.updateStatus(spec.position, 'standby', null);
    });
    classicalDetectorRef.current.reset();
    temporalSmootherRef.current.reset();
    anprConsensusRef.current.clear();
    tracksBySlotRef.current.clear();
    setCrossCamMatchesCount(0);
    setCameraBindings(multiCamRef.current.getAllSlots());
    setCameraStatus('standby');
    setActiveDeviceLabel(null);
    setLiveObjects([]);
    setAnprResult(null);
    setAnprConsensusCount(0);
    setCameraTraffic(null);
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
  }, [stopTracksAndSocket]);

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

  const connectOptionalCvBackend = useCallback(async () => {
    const status = await checkOptionalPythonBackend();
    if (!mountedRef.current) return;
    setPythonBackendConnected(status.available);
    setBackendConnectionNote(status.note);

    if (status.available && status.wsUrl) {
      try {
        const ws = new WebSocket(status.wsUrl);
        ws.onerror = () => {
          if (!mountedRef.current) return;
          wsRef.current = null;
          setPythonBackendConnected(false);
          setBackendConnectionNote(
            'Python CV Server Offline · Running Local On-Device Hybrid AI'
          );
          setCvEngineStatus('ready');
        };
        ws.onclose = () => {
          if (!mountedRef.current) return;
          if (wsRef.current === ws) {
            wsRef.current = null;
            setPythonBackendConnected(false);
            setBackendConnectionNote(
              'Python CV Server Offline · Running Local On-Device Hybrid AI'
            );
            setCvEngineStatus('ready');
          }
        };
        wsRef.current = ws;
        setCvEngineStatus('fastapi');
        return;
      } catch {
        setPythonBackendConnected(false);
        setBackendConnectionNote(
          'Python CV Server Offline · Running Local On-Device Hybrid AI'
        );
      }
    }

    setCvEngineStatus('ready');
  }, [checkOptionalPythonBackend]);

  const startCameraWithOpts = useCallback(
    async (opts?: {
      facing?: CameraFacingMode;
      deviceId?: string;
      slot?: CameraSlot;
      resolution?: ResolutionPreset;
      targetFps?: TargetFpsOption;
    }) => {
      const targetSlot = normalizeCameraPosition(opts?.slot ?? activeSlot);
      const slotBinding = multiCamRef.current.getSlot(targetSlot);
      const targetFacing = opts?.facing ?? facingMode;
      const targetDeviceId =
        opts?.deviceId !== undefined
          ? opts.deviceId
          : targetSlot === activeCanonicalPosition
          ? selectedDeviceId
          : slotBinding.deviceId ?? '';
      const targetResolution = opts?.resolution ?? slotBinding.resolution ?? activeResolution;
      const targetFps = opts?.targetFps ?? slotBinding.targetFps ?? activeTargetFps;
      const dims = parseResolutionPreset(targetResolution);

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

      // Never duplicate one physical device stream onto two different slots
      if (targetDeviceId) {
        NINE_CAMERA_SPECS.forEach((spec) => {
          if (spec.position !== targetSlot) {
            const b = multiCamRef.current.getSlot(spec.position);
            if (b.deviceId === targetDeviceId && streamsBySlotRef.current.has(spec.position)) {
              stopSlotStream(spec.position);
              multiCamRef.current.bindHardwareDevice(spec.position, null, null);
            }
          }
        });
      }

      const seq = ++startSeqRef.current;
      if (targetSlot === activeCanonicalPosition) {
        setCameraError(null);
        setCameraStatus('requesting');
      }
      stopSlotStream(targetSlot);

      const buildConstraints = (fallbackLoose: boolean): MediaStreamConstraints => {
        if (targetDeviceId && !fallbackLoose) {
          return {
            video: {
              deviceId: { exact: targetDeviceId },
              width: { ideal: dims.width },
              height: { ideal: dims.height },
              frameRate: { ideal: targetFps },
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
            width: { ideal: dims.width },
            height: { ideal: dims.height },
            frameRate: { ideal: targetFps },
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
          if (errName === 'OverconstrainedError') {
            stream = await navigator.mediaDevices.getUserMedia(buildConstraints(true));
          } else {
            throw firstErr;
          }
        }

        if (!mountedRef.current || (targetSlot === activeCanonicalPosition && seq !== startSeqRef.current)) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const videoTrack = stream.getVideoTracks()[0];
        if (!videoTrack || videoTrack.readyState !== 'live') {
          stream.getTracks().forEach((t) => t.stop());
          if (targetSlot === activeCanonicalPosition) {
            setCameraStatus('unavailable');
            setCameraError('Physical camera stream ended before playback started.');
          }
          multiCamRef.current.updateStatus(targetSlot, 'unavailable', 'Stream ended early');
          setCameraBindings(multiCamRef.current.getAllSlots());
          return;
        }

        const resolvedDeviceId =
          targetDeviceId || videoTrack.getSettings?.().deviceId || `hw-${targetSlot}`;

        // Ensure another slot is not silently sharing this exact physical device ID
        NINE_CAMERA_SPECS.forEach((spec) => {
          if (spec.position !== targetSlot) {
            const b = multiCamRef.current.getSlot(spec.position);
            if (b.deviceId === resolvedDeviceId && streamsBySlotRef.current.has(spec.position)) {
              stopSlotStream(spec.position);
              multiCamRef.current.bindHardwareDevice(spec.position, null, null);
            }
          }
        });

        videoTrack.onended = () => {
          if (!mountedRef.current) return;
          streamsBySlotRef.current.delete(targetSlot);
          multiCamRef.current.markDisconnected(
            targetSlot,
            'Physical camera disconnected. Reconnect and click Start Camera.'
          );
          setCameraBindings(multiCamRef.current.getAllSlots());
          if (targetSlot === activeCanonicalPosition) {
            streamRef.current = null;
            setCameraStatus('disconnected');
            setActiveDeviceLabel(null);
            setCameraError('Physical camera disconnected. Reconnect and click Start Camera.');
          }
        };

        streamsBySlotRef.current.set(targetSlot, stream);
        const resolvedLabel =
          videoTrack.label ||
          (targetFacing === 'environment' ? 'Rear Road Camera' : 'Front Cabin Camera');
        multiCamRef.current.bindHardwareDevice(targetSlot, resolvedDeviceId, resolvedLabel);
        multiCamRef.current.updateStreamConfig(targetSlot, {
          resolution: targetResolution,
          targetFps,
        });
        multiCamRef.current.updateStatus(targetSlot, 'live', null);
        setCameraBindings(multiCamRef.current.getAllSlots());

        const gridVideo = surroundVideoRefs.current.get(targetSlot);
        if (gridVideo) {
          gridVideo.srcObject = stream;
          void gridVideo.play().catch(() => {});
        }

        if (targetSlot === activeCanonicalPosition) {
          streamRef.current = stream;
          setActiveDeviceLabel(resolvedLabel);
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play().catch(() => {});
          }
          setCameraStatus('live');
        }

        void refreshDevices();
        void connectOptionalCvBackend();
      } catch (err) {
        if (!mountedRef.current) return;
        const mapped = mapCameraErrorToState(err);
        multiCamRef.current.updateStatus(targetSlot, mapped.status, mapped.message);
        setCameraBindings(multiCamRef.current.getAllSlots());
        if (targetSlot === activeCanonicalPosition) {
          setCameraStatus(mapped.status);
          setCameraError(mapped.message);
          setActiveDeviceLabel(null);
        }
      }
    },
    [
      activeSlot,
      activeCanonicalPosition,
      facingMode,
      selectedDeviceId,
      activeResolution,
      activeTargetFps,
      stopSlotStream,
      stopTracksAndSocket,
      refreshDevices,
      connectOptionalCvBackend,
    ]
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
      onSelectSlot(resolved === 'environment' ? 'front_main' : 'cabin_interior');
      if (cameraActive) {
        void startCameraWithOpts({
          facing: resolved,
          deviceId: '',
          slot: resolved === 'environment' ? 'front_main' : 'cabin_interior',
        });
      }
    },
    [facingMode, setFacingModeValue, setSelectedDeviceIdValue, onSelectSlot, cameraActive, startCameraWithOpts]
  );

  const handleSelectDevice = useCallback(
    (deviceId: string, targetSlot: CameraSlot = activeSlot) => {
      const canonical = normalizeCameraPosition(targetSlot);
      if (canonical === activeCanonicalPosition) {
        setSelectedDeviceIdValue(deviceId);
      }
      const matched = devices.find((d) => d.deviceId === deviceId);
      multiCamRef.current.bindHardwareDevice(
        canonical,
        deviceId || null,
        matched?.label || null
      );
      setCameraBindings(multiCamRef.current.getAllSlots());
      if (cameraActive && canonical === activeCanonicalPosition) {
        void startCameraWithOpts({ deviceId, slot: canonical });
      }
    },
    [activeSlot, activeCanonicalPosition, devices, setSelectedDeviceIdValue, cameraActive, startCameraWithOpts]
  );

  const handleResolutionChange = useCallback(
    (nextRes: ResolutionPreset) => {
      setActiveResolution(nextRes);
      multiCamRef.current.updateStreamConfig(activeCanonicalPosition, { resolution: nextRes });
      setCameraBindings(multiCamRef.current.getAllSlots());
      if (cameraActive) {
        void startCameraWithOpts({ resolution: nextRes, slot: activeCanonicalPosition });
      }
    },
    [activeCanonicalPosition, cameraActive, startCameraWithOpts]
  );

  const handleFpsChange = useCallback(
    (nextFps: TargetFpsOption) => {
      setActiveTargetFps(nextFps);
      multiCamRef.current.updateStreamConfig(activeCanonicalPosition, { targetFps: nextFps });
      setCameraBindings(multiCamRef.current.getAllSlots());
      if (cameraActive) {
        void startCameraWithOpts({ targetFps: nextFps, slot: activeCanonicalPosition });
      }
    },
    [activeCanonicalPosition, cameraActive, startCameraWithOpts]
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
    if (autoStartSignal && cameraStatus === 'standby' && !cameraError) {
      void startCamera();
    }
  }, [autoStartSignal, cameraStatus, cameraError, startCamera]);

  useEffect(() => {
    mountedRef.current = true;
    void refreshDevices();
    return () => {
      mountedRef.current = false;
      startSeqRef.current += 1;
      stopTracksAndSocket();
      multiCamRef.current.dispose();
    };
  }, [refreshDevices, stopTracksAndSocket]);

  // Draw crisp automotive CV corner-bracket bounding boxes + subtle drivable corridor on transparent canvas
  const drawDetectionsOverlay = useCallback((objects: DetectedPerceptionObject[]) => {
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

      // Precision automotive corner brackets + collision-free compact telemetry tags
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
          scooter: 'SCOOTER',
          bicycle: 'CYCLE',
          pothole: 'POTHOLE',
          animal: 'ANIMAL',
          waterlogging: 'WATER',
          speed_breaker: 'BUMP',
          debris: 'DEBRIS',
          stop_sign: 'STOP SIGN',
          speed_limit_sign: 'SPEED SIGN',
          unknown_object: 'UNKNOWN',
        };
        const name =
          obj.className === 'real_object'
            ? (obj.rawObjectLabel ?? obj.label).toUpperCase().slice(0, 14)
            : shortClass[obj.className] ?? obj.className.toUpperCase();
        const uncSuffix =
          typeof obj.distanceUncertaintyMeters === 'number'
            ? `±${obj.distanceUncertaintyMeters.toFixed(1)}m`
            : 'm';
        const trackPrefix = obj.trackId ? `#${obj.trackId} ` : '';
        const ttcSuffix =
          typeof obj.ttcSeconds === 'number' && obj.ttcSeconds < 6
            ? ` · TTC ${obj.ttcSeconds}s${
                typeof obj.ttcUncertaintySeconds === 'number'
                  ? `±${obj.ttcUncertaintySeconds}s`
                  : ''
              }`
            : '';
        return `${trackPrefix}${name} · ${confPct}% · ${obj.distanceMeters}${uncSuffix}${ttcSuffix}`;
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

  // Real-Time Deterministic CV Loop for Live Camera (Browser Optical CV or FastAPI OpenCV WS)
  useEffect(() => {
    if (!cameraActive) return;

    let active = true;
    let timer = 0;

    if (!workCanvasRef.current) {
      workCanvasRef.current = document.createElement('canvas');
      workCanvasRef.current.width = 320;
      workCanvasRef.current.height = 240;
    }

    const ws = wsRef.current;
    if (ws && cvEngineStatus === 'fastapi') {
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
                  const mapped = normalizeBackendLabel(item.label);
                  const [nx, ny, nw, nh] = item.bbox;
                  const cx = nx + nw * 0.5;
                  const closingKmh = item.relativeSpeedKmh ?? 0;
                  return {
                    id: item.trackId ?? `ws-${idx}-${mapped}`,
                    trackId: item.trackId,
                    className: mapped,
                    label: formatRealObjectLabel(item.label),
                    rawObjectLabel: item.label,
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
                    source: 'live_cv',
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
                source: 'live_cv',
              };
              if (baseObj.className === 'pedestrian') {
                const verdict = evaluatePersonAuthenticity({
                  source: 'live_cv',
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
          drawDetectionsOverlay(enriched);
          onUpdateRef.current(enriched, 'fastapi_cv', {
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
            const t0 = performance.now();
            const imgData = wCtx.getImageData(0, 0, work.width, work.height);
            const road = analyzeRoadSurfacePixels({
              rgba: imgData.data,
              width: work.width,
              height: work.height,
              cameraSlot: activeSlot,
            });
            const nowMs = Date.now();
            const classicalObjs = classicalDetectorRef.current.analyzeFrame({
              rgba: imgData.data,
              width: work.width,
              height: work.height,
              cameraSlot: activeSlot,
              intrinsics: calibrationPresetRef.current,
              timestampMs: nowMs,
            });

            // Optional local on-device COCO-SSD neural pass fused with classical CV & temporal smoothing
            let neuralObjs: DetectedPerceptionObject[] = [];
            if (aiMode === 'hybrid_coco_ssd' && !neuralBusyRef.current) {
              neuralBusyRef.current = true;
              try {
                const preSnap = localAiRef.current.getSnapshot();
                if (!preSnap.modelLoaded && !preSnap.modelLoading) {
                  await localAiRef.current.initialize(preferredBackend);
                }
                const det = await localAiRef.current.detectFrame({
                  sourceElement: video,
                  frameWidth: video.videoWidth || work.width,
                  frameHeight: video.videoHeight || work.height,
                  cameraSlot: activeSlot,
                  intrinsics: calibrationPresetRef.current,
                  minConfidence: Math.min(0.32, minConfRef.current),
                });
                if (det) {
                  neuralObjs = det;
                }
                const nStats = localAiRef.current.getSnapshot();
                if (mountedRef.current) {
                  setAiStats({
                    activeBackend: nStats.activeBackend,
                    modelId: nStats.modelVersion,
                    latencyMs: Math.round(nStats.lastInferenceMs),
                    fps: Number(nStats.estimatedFps.toFixed(1)),
                    loaded: nStats.modelLoaded,
                  });
                }
              } catch {
                // Gracefully retain deterministic classical CV detections when TFJS backend is unavailable
              } finally {
                neuralBusyRef.current = false;
              }
            }

            // Fuse neural + classical detections via IoU suppression + temporal confidence smoothing
            const combinedCandidates = [...neuralObjs, ...classicalObjs].sort(
              (a, b) => b.confidence - a.confidence
            );
            const deduped: DetectedPerceptionObject[] = [];
            for (const cand of combinedCandidates) {
              const [ax, ay, aw, ah] = cand.bboxNorm;
              const overlaps = deduped.some((kept) => {
                if (kept.className !== cand.className) return false;
                const [bx, by, bw, bh] = kept.bboxNorm;
                const ix1 = Math.max(ax, bx);
                const iy1 = Math.max(ay, by);
                const ix2 = Math.min(ax + aw, bx + bw);
                const iy2 = Math.min(ay + ah, by + bh);
                if (ix2 <= ix1 || iy2 <= iy1) return false;
                const inter = (ix2 - ix1) * (iy2 - iy1);
                const union = aw * ah + bw * bh - inter;
                return union > 0 && inter / union > 0.48;
              });
              if (!overlaps) {
                deduped.push(cand);
              }
            }

            const smoothedObjects: DetectedPerceptionObject[] = deduped.map((obj) => {
              const s = temporalSmootherRef.current.smooth(
                obj.className,
                obj.bboxNorm,
                obj.confidence,
                nowMs
              );
              return {
                ...obj,
                confidence: s.confidence,
                trackedFrames: Math.max(obj.trackedFrames ?? 1, s.streakFrames),
              };
            });
            temporalSmootherRef.current.prune(nowMs);

            tracksBySlotRef.current.set(activeCanonicalPosition, smoothedObjects);
            const crossCamMatches = associateTracksAcrossCameras(
              Array.from(tracksBySlotRef.current.values()).flat()
            );
            setCrossCamMatchesCount(crossCamMatches.length);

            // Privacy-first Local ANPR: 5x7 classical + Tesseract WASM multi-frame consensus every 4 frames
            frameSeqRef.current += 1;
            if (frameSeqRef.current % 4 === 0) {
              const anpr = runClassicalAnprOnRgba({
                rgba: imgData.data,
                width: work.width,
                height: work.height,
              });
              const attachedTrackId = anpr.bboxNorm
                ? associatePlateWithVehicleTrack(anpr.bboxNorm, smoothedObjects)
                : null;
              const consensus =
                anpr.readable && anpr.rawPlate
                  ? anprConsensusRef.current.recordObservation(
                      attachedTrackId ?? activeCanonicalPosition,
                      anpr.rawPlate,
                      anpr.confidence,
                      nowMs
                    )
                  : null;
              setAnprConsensusCount(consensus?.votes ?? 0);
              const finalAnpr: AnprCandidateResult = consensus?.agreedPlate
                ? {
                    ...anpr,
                    readable: true,
                    rawPlate: consensus.agreedPlate,
                    maskedPlate: consensus.maskedPlate,
                    confidence: Math.max(anpr.confidence, consensus.avgConfidence),
                    displayText: consensus.maskedPlate,
                    attachedTrackId,
                  }
                : { ...anpr, attachedTrackId };
              setAnprResult(finalAnpr);

              // Background local WASM OCR enhancement on cropped high-contrast region
              if (!ocrBusyRef.current && frameSeqRef.current % 8 === 0 && anpr.bboxNorm) {
                ocrBusyRef.current = true;
                const [pbx, pby, pbw, pbh] = anpr.bboxNorm;
                const cropCanvas = document.createElement('canvas');
                cropCanvas.width = Math.max(96, Math.round(pbw * work.width));
                cropCanvas.height = Math.max(32, Math.round(pbh * work.height));
                const cropCtx = cropCanvas.getContext('2d');
                if (cropCtx) {
                  cropCtx.drawImage(
                    work,
                    Math.max(0, Math.floor(pbx * work.width)),
                    Math.max(0, Math.floor(pby * work.height)),
                    Math.max(24, Math.floor(pbw * work.width)),
                    Math.max(10, Math.floor(pbh * work.height)),
                    0,
                    0,
                    cropCanvas.width,
                    cropCanvas.height
                  );
                }
                void recognizePlateWithLocalTesseract(cropCanvas)
                  .then((tess) => {
                    if (!mountedRef.current || !tess || !tess.readable || !tess.rawPlate) return;
                    const cons = anprConsensusRef.current.recordObservation(
                      attachedTrackId ?? activeCanonicalPosition,
                      tess.rawPlate,
                      tess.confidence
                    );
                    setAnprConsensusCount(cons.votes);
                    setAnprResult({ ...tess, attachedTrackId });
                  })
                  .catch(() => {})
                  .finally(() => {
                    ocrBusyRef.current = false;
                  });
              }

              if (
                finalAnpr.readable &&
                finalAnpr.rawPlate &&
                finalAnpr.rawPlate !== lastTokenizedPlateRef.current
              ) {
                lastTokenizedPlateRef.current = finalAnpr.rawPlate;
                void platformApi
                  .tokenizeAnprPlate({
                    plate: finalAnpr.rawPlate,
                    confidence: finalAnpr.confidence,
                    cameraSlot: activeSlot,
                  })
                  .then((tok) => {
                    if (!mountedRef.current) return;
                    setAnprResult((prev) =>
                      prev && prev.rawPlate === finalAnpr.rawPlate
                        ? {
                            ...prev,
                            privacyToken: tok.privacyToken,
                            maskedPlate: tok.maskedPlate,
                          }
                        : prev
                    );
                  })
                  .catch(() => {
                    // Preserve local ephemeral UUID fallback cleanly when offline
                  });
              }
            }

            setVisibilityEstimate(
              estimateCameraVisibility({
                rgba: imgData.data,
                width: work.width,
                height: work.height,
              })
            );

            const merged = [...smoothedObjects, ...road.hazards].filter(
              (o) => o.confidence >= minConfRef.current || o.className === 'unknown_object'
            );
            const latencyMs = Math.max(0.5, performance.now() - t0);
            multiCamRef.current.recordFrame({
              slot: activeSlot,
              seq: frameSeqRef.current,
              timestampMs: Date.now(),
              processingLatencyMs: latencyMs,
              width: work.width,
              height: work.height,
            });
            setCameraBindings(multiCamRef.current.getAllSlots());
            setCameraTraffic(
              computeCameraTrafficIntelligence({
                objects: merged,
                egoSpeedKmh: egoSpeedRef.current,
              })
            );

            setLiveObjects(merged);
            setLastDetectionAt(Date.now());
            drawDetectionsOverlay(merged);
            onUpdateRef.current(
              merged,
              aiMode === 'hybrid_coco_ssd' && localAiRef.current.getSnapshot().modelLoaded
                ? 'local_ai_hybrid'
                : 'browser_cv',
              {
                laneDetected: road.laneDetected,
                leftOffset: road.leftLaneOffsetMeters,
                rightOffset: road.rightLaneOffsetMeters,
              }
            );
          }
        }
      }
      if (active) {
        const intervalMs = Math.max(120, Math.round(1000 / Math.max(4, Math.min(8, activeTargetFps))));
        timer = window.setTimeout(() => {
          void processFrame();
        }, intervalMs);
      }
    };

    void processFrame();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    cameraActive,
    activeSlot,
    activeCanonicalPosition,
    cvEngineStatus,
    aiMode,
    preferredBackend,
    activeTargetFps,
    aiStats.loaded,
    drawDetectionsOverlay,
  ]);

  useEffect(() => {
    if (!cameraActive && overlayCanvasRef.current) {
      const ctx = overlayCanvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, overlayCanvasRef.current.width, overlayCanvasRef.current.height);
    }
  }, [cameraActive]);

  const blindSpotStatus = evaluateBlindSpotZones({
    objects: liveObjects,
    alertRangeMeters: blindSpotRangeM,
  });
  const detectedSpeedSign = liveObjects.find((o) => o.className === 'speed_limit_sign') ?? null;
  const detectedStopSign = liveObjects.find((o) => o.className === 'stop_sign') ?? null;
  const detectedSignal = liveObjects.find((o) => o.className === 'traffic_light') ?? null;

  const activeSourceLabel = cameraActive
    ? cvEngineStatus === 'fastapi'
      ? 'PHYSICAL CAMERA · LOCAL PYTHON AI'
      : aiMode === 'hybrid_coco_ssd' && aiStats.loaded
      ? `PHYSICAL CAMERA · ${aiStats.activeBackend.toUpperCase()} AI`
      : 'PHYSICAL CAMERA · OPTICAL CV'
    : `PHYSICAL CAMERA · ${CAMERA_STATUS_LABELS[cameraStatus].toUpperCase()}`;

  const compactSourceLabel = cameraActive
    ? `${facingMode === 'environment' ? 'Rear' : 'Front'} · ${
        cvEngineStatus === 'fastapi'
          ? 'Python AI'
          : aiMode === 'hybrid_coco_ssd' && aiStats.loaded
          ? 'Local AI'
          : 'Optical CV'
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
            cameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        />

        {/* Refined Obsidian Optical Horizon Backdrop when Camera is Off */}
        {!cameraActive && (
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
        {cameraActive && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent pointer-events-none"
          />
        )}
        {cameraActive && !compact && (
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
            {cameraActive ? (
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
                  cameraStatus === 'denied' ||
                  cameraStatus === 'unavailable' ||
                  cameraStatus === 'disconnected' ||
                  cameraStatus === 'error'
                    ? 'bg-rose-400'
                    : cameraStatus === 'requesting'
                    ? 'bg-amber-300'
                    : 'bg-zinc-500'
                }`}
                aria-hidden="true"
              />
            )}

            <span
              className={`text-[11px] font-medium truncate ${
                cameraActive
                  ? 'text-zinc-100'
                  : cameraStatus === 'denied' ||
                    cameraStatus === 'unavailable' ||
                    cameraStatus === 'disconnected' ||
                    cameraStatus === 'error'
                  ? 'text-rose-300'
                  : cameraStatus === 'requesting'
                  ? 'text-amber-200'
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

          {!compact && !pythonBackendConnected && (
            <span
              className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full bg-amber-950/80 border border-amber-500/40 text-[10.5px] font-medium text-amber-200 whitespace-nowrap"
              data-testid="python-backend-status-badge"
            >
              Optical CV Perception Backend Not Connected
            </span>
          )}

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

        {/* Top-Right Floating Provenance Stamp & Live AI Detections (strictly when real hardware stream is Live) */}
        {cameraActive && !compact && (
          <div className="absolute top-3.5 right-4 z-20 flex flex-col items-end gap-1.5 pointer-events-none max-w-[55%]">
            <div
              className="cockpit-glass rounded-full px-3 py-1 text-[10px] font-mono tabular-nums font-medium tracking-wide text-zinc-200"
              data-testid="camera-feed-stamp"
            >
              {`${facingMode === 'environment' ? 'REAR' : 'FRONT'} CAM · ${formatSensorClock(lastDetectionAt)}`}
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
        {!cameraActive && (
          <div
            className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 pb-12 text-center"
            data-testid="camera-standby-overlay"
          >
            <div className="max-w-md flex flex-col items-center">
              <div className="w-12 h-12 rounded-full bg-white/[0.04] border border-white/[0.1] flex items-center justify-center mb-4">
                {cameraStatus === 'denied' ||
                cameraStatus === 'unavailable' ||
                cameraStatus === 'disconnected' ||
                cameraStatus === 'error' ? (
                  <AlertTriangle className="w-5 h-5 text-rose-400" aria-hidden="true" />
                ) : (
                  <Camera className="w-5 h-5 text-zinc-200" aria-hidden="true" />
                )}
              </div>

              <h2 className="font-display text-xl md:text-2xl font-medium tracking-tight text-white">
                {cameraStatus === 'denied'
                  ? 'Camera Permission Required'
                  : cameraStatus === 'disconnected'
                  ? 'Camera Disconnected'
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

              {!pythonBackendConnected && (
                <div
                  className="mt-3 px-3 py-1 rounded-full bg-amber-950/60 border border-amber-500/35 text-[11px] font-medium text-amber-200"
                  data-testid="camera-standby-backend-status"
                >
                  Optical CV Perception Backend Not Connected · Browser Optical CV Ready
                </div>
              )}

              <button
                type="button"
                onClick={() => void startCamera()}
                disabled={cameraStatus === 'requesting'}
                data-testid="camera-primary-start-btn"
                className="mt-5 px-7 py-2.5 text-sm font-semibold bg-white hover:bg-zinc-200 text-black rounded-full transition-colors cursor-pointer inline-flex items-center gap-2 shadow-xl disabled:opacity-60"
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
                </div>
              )}
            </div>
          </div>
        )}

        {/* Collapsible Floating Glass Vision & Optical Sensors Drawer */}
        {!compact && !embedded && sensorDrawerOpen && (
          <div
            className="absolute bottom-[72px] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-3xl max-h-[calc(100%-96px)] overflow-y-auto cockpit-glass rounded-2xl p-4 shadow-2xl space-y-3.5"
            data-testid="camera-sensors-drawer"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-display text-xs font-semibold tracking-wide text-white truncate">
                  Optical Sensors &amp; Calibration
                </span>
                <span className="text-[11px] font-mono tabular-nums text-zinc-400 truncate">
                  · {liveObjects.length} detected ·{' '}
                  {cvEngineStatus === 'fastapi'
                    ? 'OpenCV Backend'
                    : 'Deterministic Optical CV'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSensorDrawerOpen(false)}
                aria-label="Close sensors drawer"
                className="p-1 text-zinc-400 hover:text-white rounded-full transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Hardware Device, Resolution, FPS & Local AI Accelerator Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1 min-w-0">
                <label htmlFor="camera-device-select" className="block text-[11px] text-zinc-400">
                  Physical Camera Device
                </label>
                <div className="flex items-center gap-1.5 min-w-0">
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
                    className="p-1.5 text-zinc-400 hover:text-white bg-white/[0.05] border border-white/[0.1] rounded-lg cursor-pointer transition-colors shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="space-y-1 min-w-0">
                <label htmlFor="camera-calibration-select" className="block text-[11px] text-zinc-400">
                  Lens Calibration Preset
                </label>
                <select
                  id="camera-calibration-select"
                  value={calibrationPresetId}
                  onChange={(e) => setCalibrationPresetId(e.target.value)}
                  className="w-full min-w-0 bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-100 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-white/30"
                >
                  {Object.values(CAMERA_INTRINSICS_PRESETS).map((preset) => (
                    <option key={preset.id} value={preset.id} className="bg-[#0A0D14]">
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1 min-w-0">
                <label htmlFor="camera-resolution-select" className="block text-[11px] text-zinc-400">
                  Stream Resolution &amp; FPS
                </label>
                <div className="flex items-center gap-1.5 min-w-0">
                  <select
                    id="camera-resolution-select"
                    data-testid="camera-resolution-select"
                    value={activeResolution}
                    onChange={(e) => handleResolutionChange(e.target.value as ResolutionPreset)}
                    className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-100 rounded-lg px-2 py-1.5 focus:outline-none focus:border-white/30"
                  >
                    <option value="640x480" className="bg-[#0A0D14]">480p (640x480)</option>
                    <option value="1280x720" className="bg-[#0A0D14]">720p (1280x720)</option>
                    <option value="1920x1080" className="bg-[#0A0D14]">1080p (1920x1080)</option>
                  </select>
                  <select
                    id="camera-fps-select"
                    data-testid="camera-fps-select"
                    value={activeTargetFps}
                    onChange={(e) => handleFpsChange(Number(e.target.value) as TargetFpsOption)}
                    className="w-[84px] shrink-0 bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-100 rounded-lg px-2 py-1.5 focus:outline-none focus:border-white/30"
                  >
                    <option value={15} className="bg-[#0A0D14]">15 FPS</option>
                    <option value={24} className="bg-[#0A0D14]">24 FPS</option>
                    <option value={30} className="bg-[#0A0D14]">30 FPS</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1 min-w-0">
                <label htmlFor="local-ai-backend-select" className="block text-[11px] text-zinc-400">
                  Local AI Model &amp; Runtime
                </label>
                <div className="flex items-center gap-1.5 min-w-0">
                  <select
                    id="local-ai-backend-select"
                    data-testid="local-ai-backend-select"
                    value={aiMode === 'classical_cv' ? 'classical_cv' : preferredBackend}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'classical_cv') {
                        setAiMode('classical_cv');
                      } else {
                        setAiMode('hybrid_coco_ssd');
                        setPreferredBackend(val as LocalAiBackendType);
                      }
                    }}
                    className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.1] text-xs text-zinc-100 rounded-lg px-2 py-1.5 focus:outline-none focus:border-white/30"
                  >
                    <option value="auto" className="bg-[#0A0D14]">
                      Hybrid COCO-SSD ({hardwareCaps.webgl ? 'WebGL/GPU' : 'CPU'})
                    </option>
                    <option value="webgpu" className="bg-[#0A0D14]">Hybrid WebGPU</option>
                    <option value="webgl" className="bg-[#0A0D14]">Hybrid WebGL</option>
                    <option value="wasm" className="bg-[#0A0D14]">Local ONNX WASM</option>
                    <option value="classical_cv" className="bg-[#0A0D14]">Classical CV Only</option>
                  </select>
                </div>
                <div className="text-[10px] font-mono text-zinc-500 truncate" data-testid="local-ai-mode-badge">
                  {aiStats.loaded
                    ? `${aiStats.activeBackend} · ${aiStats.latencyMs}ms · ${aiStats.fps} FPS`
                    : `${aiMode === 'hybrid_coco_ssd' ? 'TFJS + ByteTrack Ready' : 'Classical CV'} · Cross-Cam ${crossCamMatchesCount}`}
                </div>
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

            {/* 9-Camera Architecture Matrix & Sync Health */}
            <div className="pt-3 border-t border-white/[0.08] space-y-2" data-testid="nine-camera-matrix">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-zinc-400 font-medium">9-Camera Vehicle Positions &amp; Sync (No Feed Cloning)</span>
                <span className="font-mono tabular-nums text-zinc-400">
                  {cameraBindings.filter((b) => b.connectionStatus === 'live').length}/9 live ·{' '}
                  {cameraBindings.find((b) => b.position === activeCanonicalPosition)?.fps ?? 0} FPS ·{' '}
                  {cameraBindings.find((b) => b.position === activeCanonicalPosition)?.avgLatencyMs ?? 0}ms
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {NINE_CAMERA_SPECS.map((spec) => {
                  const binding = cameraBindings.find((b) => b.position === spec.position);
                  const isActivePos = spec.position === activeCanonicalPosition;
                  const isLive = binding?.connectionStatus === 'live';
                  return (
                    <button
                      key={spec.position}
                      type="button"
                      onClick={() => {
                        onSelectSlot(spec.position);
                        if (binding?.deviceId) {
                          setSelectedDeviceIdValue(binding.deviceId);
                        }
                      }}
                      data-testid={`cam-pos-${spec.position}`}
                      className={`px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                        isActivePos
                          ? 'bg-white text-black border-white'
                          : isLive
                          ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-100'
                          : 'bg-white/[0.04] border-white/[0.08] text-zinc-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold">
                        <span className="truncate">{spec.shortLabel}</span>
                        <span className={isLive ? 'text-emerald-500' : 'opacity-60'}>
                          {isLive ? 'LIVE' : binding?.deviceId ? 'BOUND' : 'DISC'}
                        </span>
                      </div>
                      <div className="text-[9px] opacity-70 truncate mt-0.5">
                        {binding?.deviceLabel || `${spec.defaultCalibration.fovDeg}° FOV · ${binding?.resolution ?? '720p'}`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Local ANPR & Camera Traffic Flow Readout */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-white/[0.08] text-xs">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Local ANPR (Tesseract WASM + RTO)</span>
                  {anprResult?.readable && (
                    <button
                      type="button"
                      onClick={() => setRevealPlateRaw((v) => !v)}
                      className="text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      {revealPlateRaw ? 'Mask Plate' : 'Reveal Local'}
                    </button>
                  )}
                </div>
                <div className="font-mono tabular-nums text-xs text-zinc-100">
                  {anprResult
                    ? anprResult.readable
                      ? revealPlateRaw && anprResult.rawPlate
                        ? anprResult.rawPlate
                        : anprResult.maskedPlate
                      : anprResult.displayText || 'Number plate not readable.'
                    : cameraActive
                    ? 'Scanning (no plate cropped)'
                    : 'Camera Standby'}
                </div>
                <div className="text-[10px] text-zinc-500 truncate">
                  {anprResult?.readable
                    ? `Token ${anprResult.privacyToken} · Votes ${anprConsensusCount} · Track ${anprResult.attachedTrackId ?? 'N/A'}`
                    : 'Local Tesseract WASM + 5x7 OCR + Indian RTO/BH validator'}
                </div>
              </div>

              <div className="space-y-1 sm:border-l sm:border-white/[0.08] sm:pl-3">
                <div className="text-[11px] text-zinc-400">Camera Traffic Metrics</div>
                <div className="font-mono tabular-nums text-xs text-zinc-100">
                  {cameraTraffic
                    ? `${cameraTraffic.totalVehicles} veh · ${cameraTraffic.roadOccupancyPct}% occ · Q ${cameraTraffic.estimatedQueueLengthMeters}m`
                    : cameraActive
                    ? 'Analyzing road corridor...'
                    : 'No live feed'}
                </div>
                <div className="text-[10px] text-zinc-500 truncate">
                  {cameraTraffic?.speedAvailable && cameraTraffic.estimatedTrafficSpeedKmh !== null
                    ? `Flow ${cameraTraffic.estimatedTrafficSpeedKmh} km/h (calibrated)`
                    : 'Speed: Unavailable without calibrated multi-frame track'}
                </div>
              </div>
            </div>

            {/* Quiet Safety Footnote */}
            <div
              className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-white/[0.08] text-[11px] text-zinc-500"
              data-testid="camera-safety-disclaimer"
            >
              <span className="leading-snug">
                Advisory ADAS awareness only — monocular distance &amp; signs carry explicit uncertainty, zero auto-actuation.{' '}
                {backendConnectionNote.replace(/\.+$/, '')}.
              </span>
            </div>
          </div>
        )}

        {/* Full 9-Camera Surround-View Grid Overlay (Independent Physical Streams Only, Never Mirrored) */}
        {!compact && !embedded && surroundGridOpen && (
          <div
            className="absolute inset-3 z-30 cockpit-glass rounded-2xl p-4 shadow-2xl flex flex-col gap-3 overflow-hidden"
            data-testid="nine-camera-surround-overlay"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <Grid3X3 className="w-4 h-4 text-sky-400" aria-hidden="true" />
                <span className="font-display text-sm font-semibold text-white">
                  9-Camera Automotive Surround-View HAL
                </span>
                <span className="text-[11px] font-mono text-zinc-400">
                  {cameraBindings.filter((b) => b.connectionStatus === 'live').length}/9 connected
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void refreshDevices()}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 cursor-pointer"
                >
                  Scan USB/GMSL Devices
                </button>
                <button
                  type="button"
                  onClick={() => setSurroundGridOpen(false)}
                  aria-label="Close 9-camera surround view"
                  className="p-1 text-zinc-400 hover:text-white rounded-full cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1 overflow-y-auto pr-1">
              {NINE_CAMERA_SPECS.map((spec) => {
                const binding = cameraBindings.find((b) => b.position === spec.position);
                const slotStream = streamsBySlotRef.current.get(spec.position) ?? null;
                const isSlotLive = Boolean(slotStream && binding?.connectionStatus === 'live');
                return (
                  <div
                    key={spec.position}
                    className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 bg-[#070A10]/90 ${
                      isSlotLive
                        ? 'border-emerald-500/45'
                        : spec.position === activeCanonicalPosition
                        ? 'border-sky-400/50'
                        : 'border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-white truncate">
                        {spec.label}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          isSlotLive
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'bg-zinc-800 text-zinc-400'
                        }`}
                      >
                        {isSlotLive ? `LIVE · ${binding?.fps ?? 0} FPS` : 'DISCONNECTED'}
                      </span>
                    </div>

                    <div className="relative h-24 rounded-lg bg-black/80 border border-white/[0.06] overflow-hidden flex items-center justify-center">
                      {isSlotLive ? (
                        <video
                          ref={(el) => {
                            surroundVideoRefs.current.set(spec.position, el);
                            if (el && slotStream && el.srcObject !== slotStream) {
                              el.srcObject = slotStream;
                              void el.play().catch(() => {});
                            }
                          }}
                          muted
                          playsInline
                          autoPlay
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center px-2">
                          <CameraOff className="w-4 h-4 text-zinc-600 mx-auto mb-1" aria-hidden="true" />
                          <div className="text-[10px] text-zinc-500">
                            {binding?.lastError || 'No independent physical camera connected'}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1.5 text-[10px]">
                      <select
                        value={binding?.deviceId ?? ''}
                        aria-label={`Select physical camera for ${spec.label}`}
                        onChange={(e) => handleSelectDevice(e.target.value, spec.position)}
                        className="flex-1 min-w-0 bg-white/[0.05] border border-white/[0.1] rounded px-1.5 py-1 text-zinc-200"
                      >
                        <option value="" className="bg-[#0A0D14]">Unassigned</option>
                        {devices.map((d, idx) => (
                          <option key={d.deviceId || idx} value={d.deviceId} className="bg-[#0A0D14]">
                            {d.label || `Camera ${idx + 1}`}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (isSlotLive) {
                            stopSlotStream(spec.position);
                          } else {
                            onSelectSlot(spec.position);
                            void startCameraWithOpts({
                              slot: spec.position,
                              deviceId: binding?.deviceId ?? '',
                            });
                          }
                        }}
                        className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                          isSlotLive
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                            : 'bg-white text-black hover:bg-zinc-200'
                        }`}
                      >
                        {isSlotLive ? 'Stop' : 'Bind & Start'}
                      </button>
                    </div>
                  </div>
                );
              })}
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
              <>
                <button
                  type="button"
                  onClick={() => setSurroundGridOpen((v) => !v)}
                  aria-expanded={surroundGridOpen}
                  data-testid="camera-surround-grid-btn"
                  className={`px-3 py-1.5 text-xs font-medium rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                    surroundGridOpen
                      ? 'bg-sky-500 text-black font-semibold'
                      : 'text-zinc-300 hover:text-white hover:bg-white/[0.08]'
                  }`}
                >
                  <Grid3X3 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="hidden md:inline">9-Cam</span>
                </button>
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
                <span className="hidden lg:inline-flex items-center gap-1 px-2 text-[10px] font-mono text-zinc-400">
                  <Cpu className="w-3 h-3 text-sky-400" aria-hidden="true" />
                  {aiMode === 'hybrid_coco_ssd' ? 'Local AI' : 'CV'}
                </span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
