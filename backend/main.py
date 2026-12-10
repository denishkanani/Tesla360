"""
Tesla360 · IndiaDrive AI — Production FastAPI Perception, Persistence & Telemetry Server

Features:
- Real-time WebSocket perception stream (/ws/perception) with YOLOv8 + OpenCV road-hazard ROI
- Recognizes traffic actors AND everyday physical objects (chair, laptop, bottle, stop sign, etc.)
- Parameterized SQLite persistent storage for trips, dashcam incident snapshots, and telemetry
- Security hardening: explicit CORS allowlist, optional constant-time X-API-Key guard,
  sliding-window rate limiting, WebSocket frame size bounds, and security response headers.
"""

from __future__ import annotations

import base64
import hmac
import logging
import os
import sqlite3
import time
from collections import defaultdict, deque
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Deque, Dict, Iterator, List, Literal, Optional

import cv2
import numpy as np
from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

try:
    from ultralytics import YOLO  # type: ignore
except ImportError:
    YOLO = None

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("tesla360.backend")

# ---------------------------------------------------------------------------
# Configuration (environment-driven, zero hardcoded secrets)
# ---------------------------------------------------------------------------
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "TESLA360_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip() and origin.strip() != "*"
]
API_KEY_CONFIGURED = os.getenv("TESLA360_API_KEY", "").strip()
DB_PATH = Path(os.getenv("TESLA360_DB_PATH", "./tesla360.db")).resolve()
MAX_WS_PAYLOAD_BYTES = 1_500_000  # 1.5 MB strict cap per base64 video frame
MAX_REST_REQ_PER_MIN = 120
MAX_WS_FRAMES_PER_SEC = 15

CameraSlot = Literal["front", "rear", "left", "right"]
VALID_CAMERA_SLOTS = {"front", "rear", "left", "right"}

app = FastAPI(
    title="Tesla360 · IndiaDrive AI Perception & Telemetry API",
    version="2.0.0",
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-API-Key"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    return response


# ---------------------------------------------------------------------------
# In-memory sliding-window rate limiter & optional constant-time API key guard
# ---------------------------------------------------------------------------
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)


def check_rate_limit(request: Request) -> None:
    client_ip = request.client.host if request.client else "local"
    now = time.monotonic()
    bucket = _rate_buckets[client_ip]
    while bucket and now - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= MAX_REST_REQ_PER_MIN:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again shortly.")
    bucket.append(now)


def verify_api_key(x_api_key: Optional[str] = Header(default=None)) -> None:
    if not API_KEY_CONFIGURED:
        return
    if not x_api_key or not hmac.compare_digest(x_api_key.strip(), API_KEY_CONFIGURED):
        raise HTTPException(status_code=401, detail="Invalid or missing X-API-Key header.")


# ---------------------------------------------------------------------------
# SQLite Persistent Database (100% parameterized queries)
# ---------------------------------------------------------------------------
def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS trips (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                origin_name TEXT NOT NULL,
                destination_name TEXT NOT NULL,
                distance_km REAL NOT NULL,
                duration_min INTEGER NOT NULL,
                avg_speed_kmh REAL NOT NULL,
                max_speed_kmh REAL NOT NULL,
                drive_profile TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS incidents (
                id TEXT PRIMARY KEY,
                road_name TEXT NOT NULL,
                speed_kmh INTEGER NOT NULL,
                vision_source TEXT NOT NULL,
                summary TEXT NOT NULL,
                objects_count INTEGER NOT NULL,
                captured_at TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS telemetry_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                speed_kmh REAL NOT NULL,
                road_name TEXT,
                objects_count INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            )
            """
        )
        conn.commit()


@contextmanager
def get_db() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


init_db()

# ---------------------------------------------------------------------------
# Pydantic v2 Request / Response Schemas
# ---------------------------------------------------------------------------
class TripCreate(BaseModel):
    origin_name: str = Field(..., min_length=1, max_length=140)
    destination_name: str = Field(..., min_length=1, max_length=140)
    distance_km: float = Field(..., ge=0.0, le=5000.0)
    duration_min: int = Field(..., ge=0, le=10000)
    avg_speed_kmh: float = Field(..., ge=0.0, le=260.0)
    max_speed_kmh: float = Field(..., ge=0.0, le=260.0)
    drive_profile: Literal["chill", "standard", "hurry"] = "standard"


class IncidentCreate(BaseModel):
    id: str = Field(..., min_length=3, max_length=64)
    road_name: str = Field(..., min_length=1, max_length=140)
    speed_kmh: int = Field(..., ge=0, le=260)
    vision_source: Literal["standby", "browser_tfjs", "fastapi_yolo", "prototype_test"]
    summary: str = Field(..., min_length=1, max_length=240)
    objects_count: int = Field(..., ge=0, le=200)
    captured_at: str = Field(..., min_length=4, max_length=32)


class TelemetryCreate(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    speed_kmh: float = Field(..., ge=0.0, le=260.0)
    road_name: Optional[str] = Field(default=None, max_length=140)
    objects_count: int = Field(default=0, ge=0, le=200)


# ---------------------------------------------------------------------------
# YOLOv8 Model + Real-World Object Class Mapping
# ---------------------------------------------------------------------------
model = YOLO("yolov8n.pt") if YOLO is not None else None

CLASS_MAP: Dict[str, str] = {
    "car": "car",
    "motorcycle": "motorcycle",
    "bicycle": "bicycle",
    "bus": "bus",
    "truck": "truck",
    "train": "truck",
    "boat": "car",
    "person": "pedestrian",
    "cow": "animal",
    "dog": "animal",
    "cat": "animal",
    "horse": "animal",
    "sheep": "animal",
    "bird": "animal",
    "traffic light": "traffic_light",
    "stop sign": "stop_sign",
    "fire hydrant": "real_object",
    "parking meter": "real_object",
    "bench": "real_object",
    "chair": "real_object",
    "couch": "real_object",
    "potted plant": "real_object",
    "bed": "real_object",
    "dining table": "real_object",
    "tv": "real_object",
    "laptop": "real_object",
    "keyboard": "real_object",
    "cell phone": "real_object",
    "backpack": "real_object",
    "umbrella": "real_object",
    "handbag": "real_object",
    "suitcase": "real_object",
    "bottle": "real_object",
    "cup": "real_object",
    "book": "real_object",
}

REAL_HEIGHT_M: Dict[str, float] = {
    "car": 1.5,
    "motorcycle": 1.15,
    "bicycle": 1.15,
    "bus": 3.1,
    "truck": 3.2,
    "pedestrian": 1.7,
    "animal": 1.25,
    "traffic_light": 0.85,
    "stop_sign": 0.85,
    "real_object": 0.8,
}


def estimate_distance(norm_h: float, cls_name: str) -> float:
    real_h = REAL_HEIGHT_M.get(cls_name, 1.4)
    clamped = max(0.035, min(0.95, norm_h))
    return round(max(1.2, min(95.0, (real_h * 1.15) / clamped)), 1)


def detect_road_hazards_and_lanes(
    frame: np.ndarray, camera_slot: str
) -> tuple[bool, List[Dict[str, Any]]]:
    h, w, _ = frame.shape
    roi = frame[int(h * 0.56) : h, int(w * 0.12) : int(w * 0.88)]
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 70, 170)

    lines = cv2.HoughLinesP(
        edges, 1, np.pi / 180, threshold=35, minLineLength=30, maxLineGap=25
    )
    lane_detected = lines is not None and len(lines) >= 2

    hazards: List[Dict[str, Any]] = []
    mean_lum = float(np.mean(gray))
    if mean_lum > 45:
        _, dark_mask = cv2.threshold(gray, int(mean_lum * 0.45), 255, cv2.THRESH_BINARY_INV)
        contours, _ = cv2.findContours(dark_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for idx, cnt in enumerate(contours[:3]):
            area = cv2.contourArea(cnt)
            if area < 180 or area > (roi.shape[0] * roi.shape[1] * 0.35):
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            nx = (x + int(w * 0.12)) / w
            ny = (y + int(h * 0.56)) / h
            nw = bw / w
            nh = bh / h
            dist = round(max(3.0, min(42.0, 4.2 / max(0.06, (ny + nh) - 0.45))), 1)
            cx = nx + nw * 0.5
            lane_idx = -1 if cx < 0.36 else (1 if cx > 0.64 else 0)
            hazards.append(
                {
                    "id": f"cv-pothole-{idx}",
                    "className": "pothole",
                    "label": "Pothole",
                    "confidence": 0.78,
                    "bboxNorm": [round(nx, 3), round(ny, 3), round(nw, 3), round(nh, 3)],
                    "laneIndex": lane_idx,
                    "distanceMeters": dist,
                    "relativeSpeedKmh": 0,
                    "ttcSeconds": None,
                    "wrongSide": False,
                    "aggressiveWeave": False,
                    "riskLevel": "critical" if dist < 13 else "caution",
                    "cameraSlot": camera_slot,
                    "source": "live_ai",
                }
            )

    return lane_detected, hazards


# ---------------------------------------------------------------------------
# REST Endpoints
# ---------------------------------------------------------------------------
@app.get("/api/health")
def health(request: Request) -> Dict[str, Any]:
    check_rate_limit(request)
    return {
        "status": "ok",
        "service": "tesla360-perception-api",
        "version": "2.0.0",
        "yoloLoaded": model is not None,
        "dbReady": DB_PATH.exists(),
    }


@app.get("/api/trips", dependencies=[Depends(verify_api_key)])
def list_trips(request: Request, limit: int = 25) -> Dict[str, Any]:
    check_rate_limit(request)
    safe_limit = max(1, min(100, limit))
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM trips ORDER BY created_at DESC LIMIT ?", (safe_limit,)
        ).fetchall()
    return {"trips": [dict(r) for r in rows]}


@app.post("/api/trips", dependencies=[Depends(verify_api_key)])
def create_trip(payload: TripCreate, request: Request) -> Dict[str, Any]:
    check_rate_limit(request)
    now_ms = int(time.time() * 1000)
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO trips (
                origin_name, destination_name, distance_km, duration_min,
                avg_speed_kmh, max_speed_kmh, drive_profile, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.origin_name,
                payload.destination_name,
                payload.distance_km,
                payload.duration_min,
                payload.avg_speed_kmh,
                payload.max_speed_kmh,
                payload.drive_profile,
                now_ms,
            ),
        )
        conn.commit()
        trip_id = cur.lastrowid
    return {"id": trip_id, "created_at": now_ms}


@app.get("/api/incidents", dependencies=[Depends(verify_api_key)])
def list_incidents(request: Request, limit: int = 30) -> Dict[str, Any]:
    check_rate_limit(request)
    safe_limit = max(1, min(100, limit))
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM incidents ORDER BY created_at DESC LIMIT ?", (safe_limit,)
        ).fetchall()
    return {"incidents": [dict(r) for r in rows]}


@app.post("/api/incidents", dependencies=[Depends(verify_api_key)])
def create_incident(payload: IncidentCreate, request: Request) -> Dict[str, Any]:
    check_rate_limit(request)
    now_ms = int(time.time() * 1000)
    with get_db() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO incidents (
                id, road_name, speed_kmh, vision_source, summary,
                objects_count, captured_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.id,
                payload.road_name,
                payload.speed_kmh,
                payload.vision_source,
                payload.summary,
                payload.objects_count,
                payload.captured_at,
                now_ms,
            ),
        )
        conn.commit()
    return {"saved": True, "id": payload.id}


@app.delete("/api/incidents/{incident_id}", dependencies=[Depends(verify_api_key)])
def delete_incident(incident_id: str, request: Request) -> Dict[str, Any]:
    check_rate_limit(request)
    if len(incident_id) > 64:
        raise HTTPException(status_code=400, detail="Invalid incident ID.")
    with get_db() as conn:
        cur = conn.execute("DELETE FROM incidents WHERE id = ?", (incident_id,))
        conn.commit()
    return {"deleted": cur.rowcount > 0, "id": incident_id}


@app.post("/api/telemetry", dependencies=[Depends(verify_api_key)])
def record_telemetry(payload: TelemetryCreate, request: Request) -> Dict[str, Any]:
    check_rate_limit(request)
    now_ms = int(time.time() * 1000)
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO telemetry_events (lat, lng, speed_kmh, road_name, objects_count, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                payload.lat,
                payload.lng,
                payload.speed_kmh,
                payload.road_name,
                payload.objects_count,
                now_ms,
            ),
        )
        conn.commit()
    return {"recorded": True}


# ---------------------------------------------------------------------------
# Real-Time Perception WebSocket (/ws/perception)
# ---------------------------------------------------------------------------
@app.websocket("/ws/perception")
async def perception_ws(ws: WebSocket) -> None:
    if API_KEY_CONFIGURED:
        provided = ws.headers.get("x-api-key", "").strip()
        if not provided or not hmac.compare_digest(provided, API_KEY_CONFIGURED):
            await ws.close(code=1008)
            return

    await ws.accept()
    last_frame_ts = 0.0
    min_frame_interval = 1.0 / MAX_WS_FRAMES_PER_SEC

    try:
        while True:
            payload = await ws.receive_json()
            now = time.monotonic()
            if now - last_frame_ts < min_frame_interval:
                continue
            last_frame_ts = now

            frame_b64 = payload.get("frame", "")
            camera_slot = payload.get("cameraSlot", "front")
            if camera_slot not in VALID_CAMERA_SLOTS:
                camera_slot = "front"
            if not isinstance(frame_b64, str) or "," not in frame_b64:
                continue
            if len(frame_b64) > MAX_WS_PAYLOAD_BYTES:
                await ws.send_json({"error": "Frame payload exceeds 1.5MB limit", "detections": []})
                continue

            raw_bytes = base64.b64decode(frame_b64.split(",", 1)[1], validate=False)
            np_arr = np.frombuffer(raw_bytes, dtype=np.uint8)
            frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
            if frame is None:
                continue

            h, w, _ = frame.shape
            lane_detected, detections = detect_road_hazards_and_lanes(frame, camera_slot)

            if model is not None:
                results = model.predict(frame, imgsz=320, conf=0.38, verbose=False)
                for res in results:
                    names = res.names
                    for idx, box in enumerate(res.boxes):
                        raw_cls = str(names[int(box.cls[0])]).lower()
                        mapped = CLASS_MAP.get(raw_cls)
                        if not mapped:
                            continue
                        x1, y1, x2, y2 = box.xyxy[0].tolist()
                        nx, ny = max(0.0, x1 / w), max(0.0, y1 / h)
                        nw, nh = min(1.0, (x2 - x1) / w), min(1.0, (y2 - y1) / h)
                        cx = nx + nw * 0.5
                        dist = estimate_distance(nh, mapped)
                        lane_idx = -1 if cx < 0.36 else (1 if cx > 0.64 else 0)
                        label = raw_cls.title() if mapped == "real_object" else mapped.replace("_", " ").title()
                        detections.append(
                            {
                                "id": f"yolo-{idx}-{mapped}",
                                "className": mapped,
                                "rawCocoClass": raw_cls,
                                "label": label,
                                "confidence": round(float(box.conf[0]), 2),
                                "bboxNorm": [round(nx, 3), round(ny, 3), round(nw, 3), round(nh, 3)],
                                "laneIndex": lane_idx,
                                "distanceMeters": dist,
                                "relativeSpeedKmh": 0,
                                "ttcSeconds": None,
                                "wrongSide": False,
                                "aggressiveWeave": False,
                                "riskLevel": "critical" if (mapped != "real_object" and dist < 10) else "nominal",
                                "cameraSlot": camera_slot,
                                "source": "live_ai",
                            }
                        )

            await ws.send_json({"laneDetected": lane_detected, "detections": detections})
    except WebSocketDisconnect:
        return
    except Exception as exc:
        logger.warning("WebSocket perception session closed: %s", exc)
        return
