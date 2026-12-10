import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  FlaskConical,
  RefreshCw,
  Video,
} from 'lucide-react';
import dashcamJunctionImg from '../assets/images/dashcam_indian_junction_1796816420468.jpg';
import dashcamExpresswayImg from '../assets/images/dashcam_indian_expressway_1796816422378.jpg';
import {
  CameraSlot,
  DetectedPerceptionObject,
  VisionEngineSource,
} from '../types/trip';
import {
  analyzeRoadSurfacePixels,
  buildPrototypeTestScenario,
  computeRoiTextureVariance,
  estimateDistanceMeters,
  estimateLaneIndex,
  evaluatePersonAuthenticity,
  formatRealObjectLabel,
  mapCocoClass,
} from '../utils/perceptionEngine';

interface LiveCameraFeedProps {
  activeSlot: CameraSlot;
  autoStartSignal: boolean;
  prototypeTestActive: boolean;
  minConfidence?: number;
  strictLiveness?: boolean;
  compact?: boolean;
  embedded?: boolean;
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
  const minConfRef = useRef(minConfidence);
  minConfRef.current = minConfidence;
  const strictLivenessRef = useRef(strictLiveness);
  strictLivenessRef.current = strictLiveness;

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<'idle' | 'loading' | 'ready' | 'fastapi'>('idle');
  const [liveObjects, setLiveObjects] = useState<DetectedPerceptionObject[]>([]);

  useEffect(() => {
    onModelStatusChange?.(modelStatus);
  }, [modelStatus, onModelStatusChange]);

  useEffect(() => {
    if (!onRegisterSnapshotter) return;
    const captureFrame = (): string | null => {
      try {
        const snap = document.createElement('canvas');
        snap.width = 640;
        snap.height = 360;
        const ctx = snap.getContext('2d');
        if (!ctx) return null;
        ctx.fillStyle = '#0B0F17';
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
        };
        const name =
          obj.className === 'real_object'
            ? (obj.rawCocoClass ?? obj.label).toUpperCase().slice(0, 14)
            : shortClass[obj.className] ?? obj.className.toUpperCase();
        return `${name} · ${confPct}% · ${obj.distanceMeters}m`;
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
            laneDetected: boolean;
            detections: DetectedPerceptionObject[];
          };
          const enriched = (payload.detections ?? [])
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
                  const dist = estimateDistanceMeters(nh, mapped, ny + nh);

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
                    const verticalRate = Math.abs(cy - prev.cy) / dtSec;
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
                    className: mapped,
                    label: prettyLabel,
                    rawCocoClass: p.class,
                    confidence: Number(p.score.toFixed(2)),
                    bboxNorm: [nx, ny, nw, nh],
                    laneIndex: estimateLaneIndex(cx),
                    distanceMeters: dist,
                    relativeSpeedKmh: relSpeedKmh,
                    ttcSeconds:
                      relSpeedKmh < -10 ? Number((dist / Math.abs(relSpeedKmh / 3.6)).toFixed(1)) : null,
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
        (o) => o.className === 'traffic_light' || o.confidence >= minConfRef.current
      );
      setLiveObjects(proto);
      drawDetectionsOverlay(proto, true);
    };
    runStep();
    const timer = window.setInterval(runStep, 400);
    return () => window.clearInterval(timer);
  }, [prototypeTestActive, cameraActive, minConfidence, drawDetectionsOverlay]);

  const activeSourceLabel = prototypeTestActive
    ? 'OPTICAL TEST FEED (SIMULATED)'
    : cameraActive
    ? modelStatus === 'fastapi'
      ? 'FASTAPI + YOLOv8 LIVE'
      : modelStatus === 'loading'
      ? 'LOADING TF.JS AI...'
      : 'LIVE DEVICE CAMERA AI'
    : 'OPTICAL CAMERA STANDBY';

  const opticalBackdropSrc = prototypeTestActive ? dashcamJunctionImg : dashcamExpresswayImg;
  const opticalBackdropAlt = prototypeTestActive
    ? 'Real-life Indian city junction optical dashcam reference feed with zebra crosswalk, unlit traffic signal, and urban traffic'
    : 'Real-life Indian expressway optical dashcam standby reference view';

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

      {/* Real Optical Dashcam / Hardware Video + Precision Bounding Box Canvas Viewport */}
      <div
        className={`relative bg-[#070A0F] overflow-hidden ${
          compact ? 'h-[142px]' : embedded ? 'flex-1 min-h-[150px]' : 'flex-1 min-h-[260px]'
        }`}
      >
        {/* Real Hardware Camera Video Stream */}
        <video
          ref={videoRef}
          muted
          playsInline
          className={`w-full h-full object-cover ${cameraActive && !prototypeTestActive ? 'block' : 'hidden'}`}
        />

        {/* Real-Life Photorealistic Indian Dashcam Optical Reference Backdrop (Prototype Test & Standby) */}
        {(!cameraActive || prototypeTestActive) && (
          <img
            src={opticalBackdropSrc}
            alt={opticalBackdropAlt}
            referrerPolicy="no-referrer"
            className={`w-full h-full object-cover transition-opacity duration-300 ${
              prototypeTestActive ? 'opacity-95' : 'opacity-45'
            }`}
          />
        )}

        {/* Transparent AI Detection & Lane Corridor Canvas Overlay */}
        <canvas
          ref={overlayCanvasRef}
          width={640}
          height={360}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none"
        />

        {/* Crisp Always-Unclipped Top-Right Feed Provenance Stamp */}
        {(cameraActive || prototypeTestActive) && (
          <div
            className={`absolute top-2 right-2 z-10 px-2 py-0.5 rounded text-[9.5px] font-mono-tabular font-semibold tracking-wide pointer-events-none border ${
              prototypeTestActive
                ? 'bg-[#080C13]/90 border-amber-500/50 text-amber-300'
                : 'bg-[#080C13]/90 border-emerald-500/50 text-emerald-300'
            }`}
          >
            {prototypeTestActive
              ? 'NOT REAL · SIMULATED TEST FEED'
              : `${activeSlot.toUpperCase()} CAM · REAL LIVE AI`}
          </div>
        )}

        {!cameraActive && !prototypeTestActive && (
          <div className="absolute inset-0 bg-gradient-to-t from-[#070A0F]/92 via-[#070A0F]/55 to-[#070A0F]/35 flex flex-col items-center justify-center p-4 text-center">
            <p className="text-xs font-medium text-slate-100 drop-shadow">
              {cameraError ?? 'Connect device camera for real-time optical object & lane AI'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
              <button
                type="button"
                onClick={() => void startCamera()}
                className="px-3 py-1.5 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg cursor-pointer shadow-lg"
              >
                Enable Live Camera
              </button>
              <button
                type="button"
                onClick={onTogglePrototypeTest}
                data-testid="prototype-test-toggle"
                className="px-3 py-1.5 text-xs font-medium bg-[#0D131F]/90 hover:bg-[#172133] border border-[#32415B] text-amber-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer shadow-lg"
              >
                <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Prototype Sensor Test</span>
              </button>
            </div>
          </div>
        )}

        {prototypeTestActive && (
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 bg-[#090D16]/88 border border-amber-500/60 rounded-md px-2.5 py-1 text-[10px] text-amber-200">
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
