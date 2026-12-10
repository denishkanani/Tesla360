"""Tesla360 Consolidated Computer Vision Perception Backend (FastAPI).

Single unified Python perception service combining:
- YOLOv8 object detection (vehicles, pedestrians, cyclists, signs)
- Pinhole intrinsic calibration + ground-plane ray fusion with propagated distance uncertainty
- Multi-frame IoU + alpha-beta tracker estimating relative velocity and TTC uncertainty
- Model-first road-scene lane & shadow-rejected pothole perception pipeline

SAFETY NOTICE:
Research and driver-awareness prototype only. Distance, TTC, lane, and hazard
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
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from perception.calibration import (
    SAFETY_DISCLAIMER,
    CameraIntrinsics,
    GroundTruthSample,
    estimate_calibrated_distance,
    evaluate_distance_calibration,
)
from perception.road_scene import RoadScenePipeline
from perception.tracker import MultiObjectTracker, RawDetection

try:
    from ultralytics import YOLO

    YOLO_AVAILABLE = True
except Exception:
    YOLO_AVAILABLE = False

app = FastAPI(
    title="Tesla360 Consolidated Perception API",
    version="2.0.0",
    description=(
        "Unified FastAPI perception service with pinhole camera calibration, multi-frame "
        "object tracking, TTC uncertainty propagation, and model-first road-scene lane/hazard pipelines."
    ),
)

allowed_origins_env = os.getenv("TESLA360_CORS_ORIGINS", "*")
allowed_origins = (
    ["*"]
    if allowed_origins_env.strip() == "*"
    else [origin.strip() for origin in allowed_origins_env.split(",") if origin.strip()]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False if allowed_origins == ["*"] else True,
    allow_methods=["*"],
    allow_headers=["*"],
)

model = None
if YOLO_AVAILABLE:
    try:
        weights_path = os.getenv("TESLA360_YOLO_WEIGHTS", "yolov8n.pt")
        model = YOLO(weights_path)
    except Exception:
        model = None

# Active runtime camera calibration (configurable via POST /api/calibration)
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

# COCO class IDs relevant for road perception
TARGET_CLASSES: Dict[int, str] = {
    0: "person",
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
    9: "traffic light",
    11: "stop sign",
}

CATEGORY_BY_LABEL: Dict[str, str] = {
    "person": "pedestrian",
    "bicycle": "cyclist",
    "motorcycle": "two_wheeler",
    "car": "vehicle",
    "bus": "heavy_vehicle",
    "truck": "heavy_vehicle",
    "traffic light": "signal",
    "stop sign": "sign",
    "pothole": "road_hazard",
}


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


@app.get("/api/health")
def health_check() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "tesla360-consolidated-perception",
        "version": "2.0.0",
        "yoloLoaded": model is not None,
        "engine": "YOLOv8 + Calibrated Pinhole/Ground Fusion + IoU Tracker + RoadScenePipeline"
        if model is not None
        else "OpenCV RoadScenePipeline (YOLOv8 weights not loaded)",
        "calibration": {
            "calibrated": active_intrinsics.calibrated,
            "source": active_intrinsics.calibration_source,
            "reprojectionErrorPx": active_intrinsics.reprojection_error_px,
        },
        "roadScene": road_scene_pipeline.describe(),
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


def decode_base64_frame(data_url: str) -> Optional[np.ndarray]:
    if "," in data_url:
        data_url = data_url.split(",", 1)[1]
    raw = base64.b64decode(data_url)
    arr = np.frombuffer(raw, dtype=np.uint8)
    return cv2.imdecode(arr, cv2.IMREAD_COLOR)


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

            frame = decode_base64_frame(frame_b64)
            if frame is None:
                continue

            h, w = frame.shape[:2]
            raw_detections: List[RawDetection] = []

            # 1. YOLOv8 object detection + calibrated distance with propagated uncertainty
            if model is not None:
                results = model.predict(source=frame, imgsz=640, conf=0.35, verbose=False)
                if results and results[0].boxes is not None:
                    for box in results[0].boxes:
                        cls_id = int(box.cls[0].item())
                        if cls_id not in TARGET_CLASSES:
                            continue
                        label = TARGET_CLASSES[cls_id]
                        conf = float(box.conf[0].item())
                        x1, y1, x2, y2 = box.xyxy[0].tolist()
                        bw = max(1.0, x2 - x1)
                        bh = max(1.0, y2 - y1)

                        dist_est = estimate_calibrated_distance(
                            label=label,
                            box_height_px=bh,
                            box_bottom_y_px=y2,
                            intrinsics=active_intrinsics,
                            frame_width=w,
                            frame_height=h,
                        )
                        raw_detections.append(
                            RawDetection(
                                label=label,
                                category=CATEGORY_BY_LABEL.get(label, "object"),
                                confidence=round(conf, 2),
                                bbox=(
                                    round(x1 / w, 4),
                                    round(y1 / h, 4),
                                    round(bw / w, 4),
                                    round(bh / h, 4),
                                ),
                                distance_m=dist_est.distance_m,
                                distance_uncertainty_m=dist_est.uncertainty_m,
                                calibration_status=dist_est.calibration_status,
                                distance_method=dist_est.method,
                            )
                        )

            # 2. Dedicated road-scene lane & shadow-rejected pothole perception
            road_scene = session_road_pipeline.analyze_frame(frame)
            for hazard in road_scene.hazards:
                hx, hy, hw, hh = hazard.bbox
                dist_est = estimate_calibrated_distance(
                    label="pothole",
                    box_height_px=max(6.0, hh * h),
                    box_bottom_y_px=(hy + hh) * h,
                    intrinsics=active_intrinsics,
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

            # 3. Multi-frame IoU + alpha-beta tracking for relative velocity & TTC uncertainty
            tracked = tracker.update(raw_detections, timestamp_s=now_s)
            serialized_objects = [
                {
                    "trackId": item.track_id,
                    "label": item.label,
                    "category": item.category,
                    "confidence": item.confidence,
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
                }
                for item in tracked
            ]

            latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
            await websocket.send_json(
                {
                    "objects": serialized_objects,
                    "laneLines": road_scene.lane_lines,
                    "laneDeviationPct": road_scene.lane_deviation_pct,
                    "laneWidthMeters": road_scene.lane_width_m,
                    "laneConfidence": road_scene.lane_confidence,
                    "roadPipelineMode": {
                        "lanes": road_scene.lane_pipeline_mode,
                        "hazards": road_scene.hazard_pipeline_mode,
                    },
                    "calibrationStatus": "calibrated"
                    if active_intrinsics.calibrated
                    else "uncalibrated_approx",
                    "safetyDisclaimer": SAFETY_DISCLAIMER,
                    "latencyMs": latency_ms,
                }
            )
    except WebSocketDisconnect:
        pass
