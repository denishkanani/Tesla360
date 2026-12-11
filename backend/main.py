"""Tesla360 Consolidated Classical Computer Vision Perception Backend (FastAPI).

Single unified Python perception service combining:
- Phase 2: 9-camera position registry, bounded frame queues, sync, & hardware adapters
- Phase 3: Classical OpenCV MOG2/Canny vehicle/pedestrian/signal detector + Unknown Object fallback,
  IPM lane & shadow-rejected pothole pipeline, pinhole+ground calibration, & IoU/alpha-beta tracker
- Phase 4: Classical non-neural ANPR with Indian plate validation & privacy masking
- Phase 5: GNSS NMEA-0183 parser & hardware readiness status
- Phase 6: Camera-based vehicle counts, queue length, road occupancy, & calibrated-only speed estimation

SAFETY NOTICE:
Research and driver-awareness prototype only. Distance, TTC, lane, hazard, and traffic
estimates MUST NOT be used to control or actuate a real vehicle.
"""

from __future__ import annotations

import base64
import json
import os
import time
from typing import Any, Dict, List, Optional

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from perception.anpr import scan_frame_for_plate, verify_plate_privacy_token
from perception.calibration import (
    SAFETY_DISCLAIMER,
    CameraIntrinsics,
    GroundTruthSample,
    estimate_calibrated_distance,
    evaluate_distance_calibration,
)
from perception.camera_manager import (
    MultiCameraManager,
    normalize_camera_position,
)
from perception.classical_detector import ClassicalObjectDetector
from perception.gnss_adapter import HardwareGnssAdapter, parse_nmea_sentence
from perception.hardware_hal import probe_hardware_hal
from perception.road_scene import RoadScenePipeline
from perception.tracker import MultiObjectTracker, RawDetection
from perception.traffic_metrics import TrafficMetricInput, compute_camera_traffic_metrics

app = FastAPI(
    title="Tesla360 Classical Computer Vision Perception API",
    version="4.0.0",
    description=(
        "Unified local FastAPI perception service (ZERO external API keys, ZERO neural runtime models): "
        "9-camera manager, deterministic OpenCV MOG2+Canny detection, Unknown Object fallback, "
        "classical 5x7 ANPR, GNSS readiness, hardware HAL probes, and traffic density analytics."
    ),
)

allowed_origins_env = os.getenv(
    "TESLA360_CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
).strip()
allowed_origins = (
    ["*"]
    if allowed_origins_env == "*"
    else [origin.strip() for origin in allowed_origins_env.split(",") if origin.strip()]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False if allowed_origins == ["*"] else True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    if request.url.path.startswith("/api/anpr"):
        response.headers["Cache-Control"] = "no-store, max-age=0"
    return response


@app.exception_handler(Exception)
async def safe_unhandled_exception_handler(_request: Request, _exc: Exception):
    return JSONResponse(status_code=500, content={"error": "Perception service error."})

# Active default camera intrinsics (configurable per-slot via /api/cameras/calibration/{position})
active_intrinsics = CameraIntrinsics(
    fx=float(os.getenv("TESLA360_CAM_FX", "920.0")),
    fy=float(os.getenv("TESLA360_CAM_FY", "920.0")),
    cx=float(os.getenv("TESLA360_CAM_CX", "640.0")),
    cy=float(os.getenv("TESLA360_CAM_CY", "360.0")),
    width=int(os.getenv("TESLA360_CAM_WIDTH", "1280")),
    height=int(os.getenv("TESLA360_CAM_HEIGHT", "720")),
    camera_height_m=float(os.getenv("TESLA360_CAM_HEIGHT_M", "1.32")),
    pitch_deg=float(os.getenv("TESLA360_CAM_PITCH_DEG", "4.0")),
    calibrated=os.getenv("TESLA360_CAM_CALIBRATED", "false").lower() == "true",
    calibration_source=os.getenv("TESLA360_CAM_SOURCE", "uncalibrated_default_dashcam"),
)

road_scene_pipeline = RoadScenePipeline()
camera_manager = MultiCameraManager()
gnss_adapter = HardwareGnssAdapter()
classical_detector = ClassicalObjectDetector()


class CalibrationUpdateRequest(BaseModel):
    fx: float = Field(..., gt=100.0, lt=10000.0)
    fy: float = Field(..., gt=100.0, lt=10000.0)
    cx: float = Field(..., ge=0.0, lt=10000.0)
    cy: float = Field(..., ge=0.0, lt=10000.0)
    width: int = Field(..., ge=160, le=7680)
    height: int = Field(..., ge=120, le=4320)
    camera_height_m: float = Field(..., gt=0.2, lt=4.5)
    pitch_deg: float = Field(..., ge=-20.0, le=45.0)
    k1: float = Field(default=0.0, ge=-2.0, le=2.0)
    k2: float = Field(default=0.0, ge=-2.0, le=2.0)
    calibrated: bool = True
    calibration_source: str = "checkerboard_user_calibration"
    reprojection_error_px: Optional[float] = Field(default=None, ge=0.0, le=25.0)


class GroundTruthSamplePayload(BaseModel):
    label: str
    box_height_px: float = Field(..., gt=1.0)
    box_bottom_y_px: float = Field(..., ge=0.0)
    actual_distance_m: float = Field(..., gt=0.2, lt=200.0)


class CalibrationEvaluationRequest(BaseModel):
    frame_width: Optional[int] = Field(default=None, ge=160, le=7680)
    frame_height: Optional[int] = Field(default=None, ge=120, le=4320)
    max_acceptable_rmse_m: float = Field(default=2.0, gt=0.1, lt=20.0)
    samples: List[GroundTruthSamplePayload]


class CameraBindRequest(BaseModel):
    adapter_type: str = Field(default="browser_websocket")
    source_id: Optional[str] = Field(default=None, max_length=120)
    device_index: Optional[int] = Field(default=None, ge=0, le=32)


class AnprScanRequest(BaseModel):
    frame: str = Field(..., min_length=16, max_length=3_500_000)


class AnprVerifyRequest(BaseModel):
    plate: str = Field(..., min_length=4, max_length=20)
    privacyToken: str = Field(..., min_length=10, max_length=80)


class NmeaParseRequest(BaseModel):
    sentence: str = Field(..., min_length=6, max_length=256)


@app.get("/api/health")
def health_check() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "tesla360-classical-cv-perception",
        "version": "4.0.0",
        "cvLoaded": True,
        "externalApiKeysRequired": False,
        "engine": "Deterministic Classical OpenCV (MOG2+Canny+IPM+5x7 ANPR) + Depth Calibration + Alpha-Beta Tracker",
        "neuralModelsUsed": False,
        "classicalCvRuntime": {
            "mode": "deterministic_classical_cv",
            "externalApiKeysRequired": False,
            "neuralModelsUsed": False,
        },
        "calibration": {
            "calibrated": active_intrinsics.calibrated,
            "source": active_intrinsics.calibration_source,
            "reprojectionErrorPx": active_intrinsics.reprojection_error_px,
        },
        "cameras": camera_manager.health_summary(),
        "gnss": gnss_adapter.probe_status(),
        "roadScene": road_scene_pipeline.describe(),
        "safetyDisclaimer": SAFETY_DISCLAIMER,
    }


@app.get("/api/hardware/hal")
def hardware_hal_status() -> Dict[str, Any]:
    return probe_hardware_hal()


@app.get("/api/cameras")
def list_cameras() -> Dict[str, Any]:
    return {
        "positions": camera_manager.list_slots(),
        "totalPositions": 9,
    }


@app.get("/api/cameras/health")
def cameras_health() -> Dict[str, Any]:
    return camera_manager.health_summary()


@app.post("/api/cameras/{position}/bind")
def bind_camera(position: str, payload: CameraBindRequest) -> Dict[str, Any]:
    try:
        slot = camera_manager.bind_slot(
            position=position,
            adapter_type=payload.adapter_type,
            source_id=payload.source_id,
            device_index=payload.device_index,
        )
        return {"slot": slot}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/cameras/{position}/unbind")
def unbind_camera(position: str) -> Dict[str, Any]:
    try:
        return {"slot": camera_manager.unbind_slot(position)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/cameras/calibration/{position}")
def update_camera_slot_calibration(
    position: str, payload: CalibrationUpdateRequest
) -> Dict[str, Any]:
    try:
        pos = normalize_camera_position(position)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    intr = CameraIntrinsics(
        fx=payload.fx,
        fy=payload.fy,
        cx=payload.cx,
        cy=payload.cy,
        width=payload.width,
        height=payload.height,
        camera_height_m=payload.camera_height_m,
        pitch_deg=payload.pitch_deg,
        k1=payload.k1,
        k2=payload.k2,
        calibrated=payload.calibrated,
        calibration_source=payload.calibration_source,
        reprojection_error_px=payload.reprojection_error_px,
    )
    return {
        "position": pos,
        "slot": camera_manager.set_calibration(pos, intr),
        "safetyDisclaimer": SAFETY_DISCLAIMER,
    }


@app.get("/api/calibration")
def get_calibration() -> Dict[str, Any]:
    return {
        "intrinsics": active_intrinsics.to_dict(),
        "safetyDisclaimer": SAFETY_DISCLAIMER,
    }


@app.post("/api/calibration")
def update_calibration(payload: CalibrationUpdateRequest) -> Dict[str, Any]:
    global active_intrinsics
    active_intrinsics = CameraIntrinsics(
        fx=payload.fx,
        fy=payload.fy,
        cx=payload.cx,
        cy=payload.cy,
        width=payload.width,
        height=payload.height,
        camera_height_m=payload.camera_height_m,
        pitch_deg=payload.pitch_deg,
        k1=payload.k1,
        k2=payload.k2,
        calibrated=payload.calibrated,
        calibration_source=payload.calibration_source,
        reprojection_error_px=payload.reprojection_error_px,
    )
    return {
        "status": "updated",
        "intrinsics": active_intrinsics.to_dict(),
        "safetyDisclaimer": SAFETY_DISCLAIMER,
    }


@app.post("/api/calibration/evaluate")
def evaluate_calibration(payload: CalibrationEvaluationRequest) -> Dict[str, Any]:
    samples = [
        GroundTruthSample(
            label=item.label,
            box_height_px=item.box_height_px,
            box_bottom_y_px=item.box_bottom_y_px,
            actual_distance_m=item.actual_distance_m,
        )
        for item in payload.samples
    ]
    return evaluate_distance_calibration(
        samples=samples,
        intrinsics=active_intrinsics,
        frame_width=payload.frame_width,
        frame_height=payload.frame_height,
        max_acceptable_rmse_m=payload.max_acceptable_rmse_m,
    )


MAX_DECODED_FRAME_BYTES = 2_500_000


def decode_base64_frame(data_url: str) -> Optional[np.ndarray]:
    if not isinstance(data_url, str) or len(data_url) > 3_500_000:
        return None
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    try:
        raw = base64.b64decode(data_url, validate=True)
    except Exception:
        return None
    if len(raw) == 0 or len(raw) > MAX_DECODED_FRAME_BYTES:
        return None
    arr = np.frombuffer(raw, dtype=np.uint8)
    return cv2.imdecode(arr, cv2.IMREAD_COLOR)


@app.post("/api/anpr/scan")
def scan_plate_endpoint(payload: AnprScanRequest) -> Dict[str, Any]:
    frame = decode_base64_frame(payload.frame)
    if frame is None:
        raise HTTPException(status_code=400, detail="Invalid or oversized image frame payload")
    result = scan_frame_for_plate(frame)
    return result.to_dict()


@app.post("/api/anpr/verify")
def verify_plate_endpoint(payload: AnprVerifyRequest) -> Dict[str, Any]:
    return {
        "valid": verify_plate_privacy_token(payload.plate, payload.privacyToken),
        "algorithm": "hmac-sha256",
    }


@app.get("/api/gnss/status")
def gnss_status() -> Dict[str, Any]:
    return gnss_adapter.probe_status()


@app.post("/api/gnss/parse-nmea")
def parse_nmea_endpoint(payload: NmeaParseRequest) -> Dict[str, Any]:
    return parse_nmea_sentence(payload.sentence).to_dict()


@app.websocket("/ws/perception")
async def perception_socket(websocket: WebSocket) -> None:
    await websocket.accept()
    tracker = MultiObjectTracker()
    session_road_pipeline = RoadScenePipeline()

    try:
        while True:
            raw_msg = await websocket.receive_text()
            t0 = time.perf_counter()
            now_s = time.time()

            try:
                payload = json.loads(raw_msg)
            except Exception:
                await websocket.send_json({"error": "Invalid JSON frame payload"})
                continue

            frame_b64 = payload.get("frame")
            if not frame_b64:
                continue

            raw_slot = str(payload.get("cameraSlot") or "front_main")
            try:
                cam_pos = normalize_camera_position(raw_slot)
                slot_intrinsics = camera_manager.slots[cam_pos].intrinsics
                if not slot_intrinsics.calibrated and active_intrinsics.calibrated:
                    slot_intrinsics = active_intrinsics
            except ValueError:
                cam_pos = "front_main"
                slot_intrinsics = active_intrinsics

            frame = decode_base64_frame(frame_b64)
            if frame is None:
                continue

            h, w = frame.shape[:2]
            raw_detections: List[RawDetection] = []

            # 1. Deterministic OpenCV MOG2/Canny vehicle, scooter, pedestrian, signal & Unknown Object detection
            classical_objs = classical_detector.detect_frame(frame, slot_intrinsics)
            for cobj in classical_objs:
                raw_detections.append(
                    RawDetection(
                        label=cobj.label,
                        category=cobj.category,
                        confidence=cobj.confidence,
                        bbox=cobj.bbox,
                        distance_m=cobj.distance_m,
                        distance_uncertainty_m=cobj.distance_uncertainty_m,
                        calibration_status=cobj.calibration_status,
                        distance_method=cobj.distance_method,
                        extra={"signalState": cobj.signal_state, "reason": cobj.reason},
                    )
                )

            # 2. Classical OpenCV IPM lane & shadow-rejected pothole perception
            road_scene = session_road_pipeline.analyze_frame(frame)
            for hazard in road_scene.hazards:
                hx, hy, hw, hh = hazard.bbox
                dist_est = estimate_calibrated_distance(
                    label="pothole",
                    box_height_px=max(6.0, hh * h),
                    box_bottom_y_px=(hy + hh) * h,
                    intrinsics=slot_intrinsics,
                    frame_width=w,
                    frame_height=h,
                )
                raw_detections.append(
                    RawDetection(
                        label=hazard.label,
                        category="road_hazard",
                        confidence=hazard.confidence,
                        bbox=hazard.bbox,
                        distance_m=dist_est.distance_m,
                        distance_uncertainty_m=dist_est.uncertainty_m,
                        calibration_status=dist_est.calibration_status,
                        distance_method=dist_est.method,
                    )
                )

            # 3. Multi-frame IoU + alpha-beta tracking for relative velocity, movement direction & TTC uncertainty
            tracked = tracker.update(raw_detections, timestamp_s=now_s)
            serialized_objects = [
                {
                    "trackId": item.track_id,
                    "cameraPosition": cam_pos,
                    "label": item.label,
                    "category": item.category,
                    "confidence": item.confidence,
                    "trackingConfidence": item.tracking_confidence,
                    "movementDirection": item.movement_direction,
                    "trackingDurationSec": item.tracking_duration_s,
                    "lastSeenAtSec": item.last_seen_at_s,
                    "bbox": list(item.bbox),
                    "distanceMeters": item.distance_m,
                    "distanceUncertaintyMeters": item.distance_uncertainty_m,
                    "relativeVelocityMps": item.relative_velocity_mps,
                    "relativeSpeedKmh": item.relative_speed_kmh,
                    "ttcSeconds": item.ttc_seconds,
                    "ttcUncertaintySeconds": item.ttc_uncertainty_seconds,
                    "trackedFrames": item.tracked_frames,
                    "calibrationStatus": item.calibration_status,
                    "distanceMethod": item.distance_method,
                    "signalState": item.extra.get("signalState"),
                }
                for item in tracked
            ]

            ego_speed_kmh = payload.get("egoSpeedKmh")
            ego_speed_mps = (
                float(ego_speed_kmh) / 3.6
                if isinstance(ego_speed_kmh, (int, float)) and ego_speed_kmh >= 0
                else None
            )
            traffic_metrics = compute_camera_traffic_metrics(
                [
                    TrafficMetricInput(
                        label=t.label,
                        bbox=t.bbox,
                        distance_m=t.distance_m,
                        relative_velocity_mps=t.relative_velocity_mps,
                        tracked_frames=t.tracked_frames,
                        calibration_status=t.calibration_status,
                    )
                    for t in tracked
                ],
                ego_speed_mps=ego_speed_mps,
            )

            latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            camera_manager.push_frame(
                position=cam_pos,
                frame=None,  # Do not retain raw image buffer once processed
                width=w,
                height=h,
                timestamp_s=now_s,
                latency_ms=latency_ms,
                source_type="browser_websocket",
            )

            await websocket.send_json(
                {
                    "cameraPosition": cam_pos,
                    "objects": serialized_objects,
                    "laneLines": road_scene.lane_lines,
                    "laneDeviationPct": road_scene.lane_deviation_pct,
                    "laneWidthMeters": road_scene.lane_width_m,
                    "laneConfidence": road_scene.lane_confidence,
                    "trafficMetrics": traffic_metrics,
                    "roadPipelineMode": {
                        "lanes": road_scene.lane_pipeline_mode,
                        "hazards": road_scene.hazard_pipeline_mode,
                    },
                    "calibrationStatus": "calibrated"
                    if slot_intrinsics.calibrated
                    else "uncalibrated_approx",
                    "safetyDisclaimer": SAFETY_DISCLAIMER,
                    "latencyMs": latency_ms,
                }
            )
    except WebSocketDisconnect:
        pass
