import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  FlaskConical,
  RefreshCw,
  Video,
} from 'lucide-react';
import {
  CameraSlot,
  DetectedPerceptionObject,
  VisionEngineSource,
} from '../types/trip';
import {
  analyzeRoadSurfacePixels,
  buildPrototypeTestScenario,
  estimateDistanceMeters,
  estimateLaneIndex,
  mapCocoClass,
} from '../utils/perceptionEngine';

interface LiveCameraFeedProps {
  activeSlot: CameraSlot;
  autoStartSignal: boolean;
  prototypeTestActive: boolean;
  compact?: boolean;
  embedded?: boolean;
  onSelectSlot: (slot: CameraSlot) => void;
  onTogglePrototypeTest: () => void;
  onModelStatusChange?: (status: 'idle' | 'loading' | 'ready' | 'fastapi') => void;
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
  compact = false,
  embedded = false,
  onSelectSlot,
  onTogglePrototypeTest,
  onModelStatusChange,
  onDetectionsUpdate,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const cocoModelRef = useRef<{
    detect: (
      input: HTMLVideoElement | HTMLCanvasElement
    ) => Promise<Array<{ class: string; score: number; bbox: [number, number, number, number] }>>;
  } | null>(null);
  const prevBoxesRef = useRef<Map<string, { cx: number; h: number; ts: number }>>(new Map());
  const onUpdateRef = useRef(onDetectionsUpdate);
  onUpdateRef.current = onDetectionsUpdate;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready' | 'fastapi'>('idle');
  const [liveObjects, setLiveObjects] = useState<DetectedPerceptionObject[]>([]);

  useEffect(() => {
    onModelStatusChange?.(modelStatus);
  }, [modelStatus, onModelStatusChange]);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    wsRef.current?.close();
    wsRef.current = null;
    setCameraActive(false);
    if (!prototypeTestActive) {
      setLiveObjects([]);
      onUpdateRef.current([], 'standby', {
        laneDetected: false,
        leftOffset: 1.75,
        rightOffset: 1.75,
      });
    }
  }, [prototypeTestActive]);

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore enumeration errors
    }
  }, []);

  const ensureModelsLoaded = useCallback(async () => {
    // 1. Probe optional local Python FastAPI + YOLOv8 perception server
    try {
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 900);
      const res = await fetch('http://localhost:8000/api/health', { signal: ctrl.signal });
      window.clearTimeout(t);
      if (res.ok) {
        const ws = new WebSocket('ws://localhost:8000/ws/perception');
        wsRef.current = ws;
        setModelStatus('fastapi');
        return;
      }
    } catch {
      // Local FastAPI backend not started; run real in-browser TensorFlow.js COCO-SSD + Road ROI
    }

    if (cocoModelRef.current) {
      setModelStatus('ready');
      return;
    }

    setModelStatus('loading');
    try {
      const tf = await import('@tensorflow/tfjs');
      await tf.ready();
      const cocoSsd = await import('@tensorflow-models/coco-ssd');
      const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      cocoModelRef.current = model;
      setModelStatus('ready');
    } catch (err) {
      console.error('TF.js model initialization error:', err);
      setCameraError('AI vision model could not initialize; road-surface pixel analysis active.');
      setModelStatus('ready');
    }
  }, []);

  const startCamera = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API unavailable in this browser.');
      return;
    }

    setCameraError(null);
    stopCamera();

    try {
      const constraints: MediaStreamConstraints = {
        video: selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId }, width: { ideal: 640 }, height: { ideal: 480 } }
          : {
              facingMode: activeSlot === 'front' ? { ideal: 'environment' } : 'user',
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
      void refreshDevices();
      void ensureModelsLoaded();
    } catch {
      setCameraActive(false);
      setCameraError('No physical camera available or permission blocked.');
    }
  }, [activeSlot, selectedDeviceId, stopCamera, refreshDevices, ensureModelsLoaded]);

  // Auto-activate live camera when device movement begins (only if camera not errored)
  useEffect(() => {
    if (autoStartSignal && !cameraActive && !cameraError && !prototypeTestActive) {
      void startCamera();
    }
  }, [autoStartSignal, cameraActive, cameraError, prototypeTestActive, startCamera]);

  useEffect(() => {
    void refreshDevices();
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      wsRef.current?.close();
    };
  }, [refreshDevices]);

  // Draw crisp Tesla-style bounding boxes onto the overlay canvas
  const drawDetectionsOverlay = useCallback(
    (objects: DetectedPerceptionObject[], isPrototype: boolean) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      if (isPrototype) {
        // Draw clean road perspective grid strictly labeled as PROTOTYPE TEST background
        ctx.fillStyle = '#0B1018';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(w * 0.42, h * 0.45);
        ctx.lineTo(w * 0.1, h);
        ctx.moveTo(w * 0.58, h * 0.45);
        ctx.lineTo(w * 0.9, h);
        ctx.stroke();
      }

      objects.forEach((obj) => {
        const [nx, ny, nw, nh] = obj.bboxNorm;
        const x = nx * w;
        const y = ny * h;
        const bw = nw * w;
        const bh = nh * h;

        const color =
          obj.wrongSide || obj.aggressiveWeave || obj.riskLevel === 'critical'
            ? '#EF4444'
            : obj.className === 'pothole'
            ? '#F8FAFC'
            : obj.className === 'pedestrian' || obj.className === 'animal'
            ? '#F97316'
            : '#38BDF8';

        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, bw, bh);

        const tag = `${obj.label.toUpperCase()} ${obj.distanceMeters}m`;
        ctx.font = '600 10px ui-monospace, monospace';
        const textW = ctx.measureText(tag).width + 8;
        ctx.fillStyle = 'rgba(11, 13, 17, 0.85)';
        ctx.fillRect(x, Math.max(0, y - 16), textW, 15);
        ctx.fillStyle = color;
        ctx.fillText(tag, x + 4, Math.max(11, y - 5));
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
            laneDetected: boolean;
            detections: DetectedPerceptionObject[];
          };
          const enriched = (payload.detections ?? []).map((d) => ({
            ...d,
            relativeSpeedKmh: d.relativeSpeedKmh ?? 0,
            ttcSeconds: d.ttcSeconds ?? null,
            wrongSide: Boolean(d.wrongSide),
            aggressiveWeave: Boolean(d.aggressiveWeave),
            riskLevel: d.riskLevel ?? (d.distanceMeters < 10 ? 'critical' : 'nominal'),
          }));
          setLiveObjects(enriched);
          drawDetectionsOverlay(enriched, false);
          onUpdateRef.current(enriched, 'fastapi_yolo', {
            laneDetected: Boolean(payload.laneDetected),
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

            const now = Date.now();
            const detected: DetectedPerceptionObject[] = [...road.hazards];

            if (cocoModelRef.current) {
              try {
                const preds = await cocoModelRef.current.detect(work);
                preds.forEach((p, idx) => {
                  const mapped = mapCocoClass(p.class);
                  if (!mapped || p.score < 0.42) return;
                  const [px, py, pw, ph] = p.bbox;
                  const nx = px / work.width;
                  const ny = py / work.height;
                  const nw = pw / work.width;
                  const nh = ph / work.height;
                  const cx = nx + nw * 0.5;
                  const dist = estimateDistanceMeters(nh, mapped, ny + nh);

                  const trackKey = `${mapped}-${Math.round(cx * 5)}`;
                  const prev = prevBoxesRef.current.get(trackKey);
                  let wrongSide = false;
                  let aggressiveWeave = false;
                  let relSpeedKmh = 0;

                  if (prev) {
                    const dtSec = Math.max(0.1, (now - prev.ts) / 1000);
                    const lateralRate = Math.abs(cx - prev.cx) / dtSec;
                    const heightGrowthRate = (nh - prev.h) / dtSec;
                    aggressiveWeave = lateralRate > 0.38 && dist < 24;
                    wrongSide = heightGrowthRate > 0.22 && dist < 26 && mapped !== 'pedestrian';
                    relSpeedKmh = Math.round(-heightGrowthRate * 95);
                  }
                  prevBoxesRef.current.set(trackKey, { cx, h: nh, ts: now });

                  detected.push({
                    id: `tf-${idx}-${mapped}`,
                    className: mapped,
                    label: wrongSide ? `Oncoming ${mapped}` : mapped.replace('_', ' '),
                    confidence: Number(p.score.toFixed(2)),
                    bboxNorm: [nx, ny, nw, nh],
                    laneIndex: estimateLaneIndex(cx),
                    distanceMeters: dist,
                    relativeSpeedKmh: relSpeedKmh,
                    ttcSeconds:
                      relSpeedKmh < -10 ? Number((dist / Math.abs(relSpeedKmh / 3.6)).toFixed(1)) : null,
                    wrongSide,
                    aggressiveWeave,
                    riskLevel: wrongSide || aggressiveWeave || dist < 9 ? 'critical' : dist < 16 ? 'caution' : 'nominal',
                    cameraSlot: activeSlot,
                    source: 'live_ai',
                  });
                });
              } catch {
                // ignore transient frame error
              }
            }

            setLiveObjects(detected);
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

  // Prototype Test Overlay Render (shared perception state is managed in App.tsx)
  useEffect(() => {
    if (!prototypeTestActive) return;

    const start = Date.now();
    const runStep = () => {
      const phase = (Date.now() - start) / 1000;
      const proto = buildPrototypeTestScenario(phase);
      setLiveObjects(proto);
      drawDetectionsOverlay(proto, true);
    };
    runStep();
    const timer = window.setInterval(runStep, 400);
    return () => window.clearInterval(timer);
  }, [prototypeTestActive, drawDetectionsOverlay]);

  const activeSourceLabel = prototypeTestActive
    ? 'PROTOTYPE TEST DATA (SIMULATED)'
    : cameraActive
    ? modelStatus === 'fastapi'
      ? 'FASTAPI + YOLOv8 LIVE'
      : modelStatus === 'loading'
      ? 'LOADING TF.JS AI...'
      : 'LIVE DEVICE CAMERA AI'
    : 'CAMERA STANDBY';

  return (
    <div
      className={`flex flex-col bg-[#0E121A] border border-[#242B3A] rounded-xl overflow-hidden ${
        compact ? 'w-[250px] shadow-2xl' : 'w-full h-full'
      }`}
      data-testid="live-camera-panel"
    >
      {/* Provenance & Camera Slot Header */}
      <div className="px-3 py-2 border-b border-[#1E2533] bg-[#111622] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Video className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
          <span
            className={`text-[11px] font-semibold truncate ${
              prototypeTestActive
                ? 'text-amber-300'
                : cameraActive
                ? 'text-emerald-400'
                : 'text-slate-300'
            }`}
            data-testid="vision-provenance-label"
          >
            {activeSourceLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!compact &&
            SLOTS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSlot(s.id)}
                aria-pressed={activeSlot === s.id}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeSlot === s.id
                    ? 'bg-[#3B82F6] text-white'
                    : 'text-slate-400 hover:text-white bg-[#171E2C]'
                }`}
              >
                {s.label}
              </button>
            ))}

          <button
            type="button"
            onClick={() => (cameraActive ? stopCamera() : void startCamera())}
            aria-label={cameraActive ? 'Stop live camera' : 'Start live camera'}
            className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1 ${
              cameraActive
                ? 'bg-red-600 hover:bg-red-500 text-white'
                : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
            }`}
          >
            {cameraActive ? (
              <>
                <CameraOff className="w-3 h-3" aria-hidden="true" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Camera className="w-3 h-3" aria-hidden="true" />
                <span>Start Cam</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Video + Bounding Box Canvas Viewport */}
      <div
        className={`relative bg-[#070A0F] overflow-hidden ${
          compact ? 'h-[142px]' : embedded ? 'flex-1 min-h-[150px]' : 'flex-1 min-h-[260px]'
        }`}
      >
        <video
          ref={videoRef}
          muted
          playsInline
          className={`w-full h-full object-cover ${cameraActive && !prototypeTestActive ? 'block' : 'hidden'}`}
        />
        <canvas
          ref={overlayCanvasRef}
          width={640}
          height={360}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />

        {!cameraActive && !prototypeTestActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <p className="text-xs font-medium text-slate-200">
              {cameraError ?? 'Connect or start device camera for real-time object & pothole AI'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => void startCamera()}
                className="px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg cursor-pointer"
              >
                Enable Live Camera
              </button>
              <button
                type="button"
                onClick={onTogglePrototypeTest}
                data-testid="prototype-test-toggle"
                className="px-3 py-1.5 text-xs font-medium bg-[#182030] hover:bg-[#222D42] border border-[#2E3B54] text-amber-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Prototype Sensor Test</span>
              </button>
            </div>
          </div>
        )}

        {prototypeTestActive && (
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 bg-amber-950/90 border border-amber-700/70 rounded-md px-2.5 py-1 text-[10px] text-amber-200">
            <span>SIMULATED PROTOTYPE TEST FEED · NOT LIVE CAMERA</span>
            <button
              type="button"
              onClick={onTogglePrototypeTest}
              className="underline font-semibold text-white shrink-0 cursor-pointer"
            >
              Exit Test
            </button>
          </div>
        )}
      </div>

      {/* Hardware Device Selector + Live Tracked Detections Strip (Full View Only) */}
      {!compact && !embedded && (
        <div className="p-3 border-t border-[#1E2533] bg-[#0E131D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <label htmlFor="camera-device-select" className="text-xs text-slate-400 shrink-0">
              Camera Source:
            </label>
            <select
              id="camera-device-select"
              value={selectedDeviceId}
              onChange={(e) => setSelectedDeviceId(e.target.value)}
              className="bg-[#141A26] border border-[#273145] text-xs text-slate-200 rounded-md px-2 py-1 max-w-[220px]"
            >
              <option value="">Auto ({activeSlot} angle)</option>
              {devices.map((d, idx) => (
                <option key={d.deviceId || idx} value={d.deviceId}>
                  {d.label || `Vehicle Camera ${idx + 1}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void refreshDevices()}
              aria-label="Refresh connected cameras"
              className="p-1.5 text-slate-400 hover:text-white bg-[#141A26] border border-[#273145] rounded-md cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="text-xs font-mono-tabular text-slate-300">
            {liveObjects.length} objects tracked ·{' '}
            {modelStatus === 'fastapi'
              ? 'Backend: FastAPI YOLOv8'
              : 'Engine: Browser TF.js + Road Surface ROI'}
          </div>
        </div>
      )}
    </div>
  );
};
