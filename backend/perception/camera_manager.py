"""Phase 2 Multi-Camera Architecture, Bounded Frame Queues, Sync, & Hardware Adapters.

Implements the 9 canonical camera positions, thread-safe bounded queues with drop-oldest
backpressure, cross-camera timestamp synchronization, health telemetry, and honest
hardware adapters (never simulating fake cameras when physical hardware is absent).
"""

from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Any, Deque, Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore

    CV2_AVAILABLE = True
except ImportError:  # pragma: no cover
    cv2 = None  # type: ignore
    CV2_AVAILABLE = False

from .calibration import CameraIntrinsics

CANONICAL_CAMERA_POSITIONS: Tuple[str, ...] = (
    "front_wide",
    "front_main",
    "front_tele",
    "rear_main",
    "left_pillar",
    "right_pillar",
    "left_repeater",
    "right_repeater",
    "cabin_interior",
)

CAMERA_POSITION_LABELS: Dict[str, str] = {
    "front_main": "Front Main Camera",
    "left_pillar": "Front Left Camera",
    "right_pillar": "Front Right Camera",
    "rear_main": "Rear Main Camera",
    "left_repeater": "Rear Left Camera",
    "right_repeater": "Rear Right Camera",
    "front_wide": "Left Side Camera",
    "front_tele": "Right Side Camera",
    "cabin_interior": "Cabin/Driver Camera",
}

LEGACY_CAMERA_ALIASES: Dict[str, str] = {
    "front": "front_main",
    "rear": "rear_main",
    "left": "left_repeater",
    "right": "right_repeater",
    "front_left": "left_pillar",
    "front_right": "right_pillar",
    "rear_left": "left_repeater",
    "rear_right": "right_repeater",
    "left_side": "front_wide",
    "right_side": "front_tele",
    "cabin": "cabin_interior",
    "driver": "cabin_interior",
}


def normalize_camera_position(position: str) -> str:
    cleaned = position.strip().lower()
    canonical = LEGACY_CAMERA_ALIASES.get(cleaned, cleaned)
    if canonical not in CANONICAL_CAMERA_POSITIONS:
        raise ValueError(f"Unsupported camera position: {position}")
    return canonical


@dataclass
class FramePacket:
    position: str
    seq: int
    timestamp_s: float
    width: int
    height: int
    frame: Any = None
    source_type: str = "unknown"


class BoundedFrameQueue:
    """Thread-safe fixed-capacity frame queue using drop-oldest backpressure."""

    def __init__(self, maxsize: int = 4) -> None:
        if maxsize < 1:
            raise ValueError("maxsize must be >= 1")
        self._maxsize = maxsize
        self._queue: Deque[FramePacket] = deque()
        self._lock = threading.Lock()
        self.dropped_frames = 0
        self.enqueued_frames = 0

    def push(self, packet: FramePacket) -> bool:
        dropped = False
        with self._lock:
            if len(self._queue) >= self._maxsize:
                self._queue.popleft()
                self.dropped_frames += 1
                dropped = True
            self._queue.append(packet)
            self.enqueued_frames += 1
        return dropped

    def pop_latest(self) -> Optional[FramePacket]:
        with self._lock:
            if not self._queue:
                return None
            latest = self._queue[-1]
            discarded = len(self._queue) - 1
            if discarded > 0:
                self.dropped_frames += discarded
            self._queue.clear()
            return latest

    def peek_latest(self) -> Optional[FramePacket]:
        with self._lock:
            return self._queue[-1] if self._queue else None

    def clear(self) -> None:
        with self._lock:
            self._queue.clear()

    def stats(self) -> Dict[str, int]:
        with self._lock:
            return {
                "depth": len(self._queue),
                "capacity": self._maxsize,
                "droppedFrames": self.dropped_frames,
                "enqueuedFrames": self.enqueued_frames,
            }


class HardwareCameraAdapter:
    """Base adapter interface for physical or browser-streamed cameras."""

    adapter_type: str = "base"

    def connect(self) -> Tuple[bool, str]:
        raise NotImplementedError

    def read_frame(self) -> Optional[Any]:
        raise NotImplementedError

    def disconnect(self) -> None:
        raise NotImplementedError


class OpenCVCameraAdapter(HardwareCameraAdapter):
    """Direct OS hardware camera adapter via OpenCV VideoCapture (USB / CSI / V4L2)."""

    adapter_type = "opencv_hardware"

    def __init__(self, device_index: int = 0) -> None:
        self.device_index = device_index
        self._capture: Any = None
        self.connected = False
        self.last_error: Optional[str] = None

    def connect(self) -> Tuple[bool, str]:
        if not CV2_AVAILABLE:
            self.connected = False
            self.last_error = "OpenCV (cv2) runtime not installed on host; hardware capture unavailable."
            return False, self.last_error

        cap = cv2.VideoCapture(self.device_index)
        if not cap or not cap.isOpened():
            if cap:
                cap.release()
            self.connected = False
            self.last_error = f"Physical camera index {self.device_index} could not be opened."
            return False, self.last_error

        self._capture = cap
        self.connected = True
        self.last_error = None
        return True, f"Connected physical hardware camera index {self.device_index}"

    def read_frame(self) -> Optional[Any]:
        if not self.connected or self._capture is None:
            return None
        ok, frame = self._capture.read()
        if not ok:
            self.last_error = f"Failed to read frame from camera index {self.device_index}"
            return None
        return frame

    def disconnect(self) -> None:
        if self._capture is not None:
            self._capture.release()
            self._capture = None
        self.connected = False


class BrowserWebSocketCameraAdapter(HardwareCameraAdapter):
    """Receives frames pushed from an authenticated browser WebRTC/getUserMedia stream."""

    adapter_type = "browser_websocket"

    def __init__(self, device_label: str = "Browser MediaStream") -> None:
        self.device_label = device_label
        self.connected = True

    def connect(self) -> Tuple[bool, str]:
        self.connected = True
        return True, f"Ready to ingest frames from {self.device_label}"

    def read_frame(self) -> Optional[Any]:
        return None

    def disconnect(self) -> None:
        self.connected = False


@dataclass
class CameraSlotState:
    position: str
    status: str = "standby"  # standby | connected | hardware_unavailable | error
    adapter_type: Optional[str] = None
    source_id: Optional[str] = None
    last_error: Optional[str] = None
    intrinsics: CameraIntrinsics = field(default_factory=CameraIntrinsics)
    queue: BoundedFrameQueue = field(default_factory=lambda: BoundedFrameQueue(maxsize=4))
    processed_frames: int = 0
    avg_latency_ms: float = 0.0
    last_frame_ts: Optional[float] = None
    reconnect_attempts: int = 0
    out_of_order_frames: int = 0
    _timestamps: Deque[float] = field(default_factory=lambda: deque(maxlen=30))

    def estimated_fps(self) -> float:
        if len(self._timestamps) < 2:
            return 0.0
        span = self._timestamps[-1] - self._timestamps[0]
        if span <= 0.05:
            return 0.0
        return round((len(self._timestamps) - 1) / span, 1)

    def to_dict(self) -> Dict[str, Any]:
        qstats = self.queue.stats()
        return {
            "position": self.position,
            "label": CAMERA_POSITION_LABELS.get(self.position, self.position),
            "status": self.status,
            "adapterType": self.adapter_type,
            "sourceId": self.source_id,
            "lastError": self.last_error,
            "processedFrames": self.processed_frames,
            "fps": self.estimated_fps(),
            "avgLatencyMs": round(self.avg_latency_ms, 1),
            "lastFrameAt": self.last_frame_ts,
            "reconnectAttempts": self.reconnect_attempts,
            "outOfOrderFrames": self.out_of_order_frames,
            "queue": qstats,
            "calibration": self.intrinsics.to_dict(),
        }


class MultiCameraManager:
    """Manages 9 canonical camera positions, health telemetry, and frame sync."""

    def __init__(self, max_sync_skew_ms: float = 120.0) -> None:
        self.max_sync_skew_ms = max_sync_skew_ms
        self._lock = threading.Lock()
        self._adapters: Dict[str, HardwareCameraAdapter] = {}
        self.slots: Dict[str, CameraSlotState] = {
            pos: CameraSlotState(position=pos) for pos in CANONICAL_CAMERA_POSITIONS
        }

    def bind_slot(
        self,
        position: str,
        adapter_type: str = "browser_websocket",
        source_id: Optional[str] = None,
        device_index: Optional[int] = None,
    ) -> Dict[str, Any]:
        pos = normalize_camera_position(position)
        with self._lock:
            existing = self._adapters.pop(pos, None)
            if existing is not None:
                existing.disconnect()

            slot = self.slots[pos]
            if adapter_type == "opencv_hardware":
                idx = 0 if device_index is None else int(device_index)
                adapter = OpenCVCameraAdapter(device_index=idx)
                ok, message = adapter.connect()
                if ok:
                    self._adapters[pos] = adapter
                    slot.status = "connected"
                    slot.adapter_type = adapter_type
                    slot.source_id = f"video:{idx}"
                    slot.last_error = None
                else:
                    slot.status = "hardware_unavailable"
                    slot.adapter_type = adapter_type
                    slot.source_id = f"video:{idx}"
                    slot.last_error = message
            elif adapter_type == "browser_websocket":
                adapter = BrowserWebSocketCameraAdapter(device_label=source_id or "Browser Camera")
                adapter.connect()
                self._adapters[pos] = adapter
                slot.status = "connected"
                slot.adapter_type = adapter_type
                slot.source_id = source_id or "browser_stream"
                slot.last_error = None
            else:
                raise ValueError(f"Unsupported adapter_type: {adapter_type}")
            return slot.to_dict()

    def unbind_slot(self, position: str) -> Dict[str, Any]:
        pos = normalize_camera_position(position)
        with self._lock:
            existing = self._adapters.pop(pos, None)
            if existing is not None:
                existing.disconnect()
            slot = self.slots[pos]
            slot.status = "standby"
            slot.adapter_type = None
            slot.source_id = None
            slot.last_error = None
            slot.queue.clear()
            return slot.to_dict()

    def set_calibration(self, position: str, intrinsics: CameraIntrinsics) -> Dict[str, Any]:
        pos = normalize_camera_position(position)
        with self._lock:
            slot = self.slots[pos]
            slot.intrinsics = intrinsics
            return slot.to_dict()

    def mark_disconnected(self, position: str, reason: str = "Camera disconnected") -> Dict[str, Any]:
        pos = normalize_camera_position(position)
        with self._lock:
            existing = self._adapters.pop(pos, None)
            if existing is not None:
                existing.disconnect()
            slot = self.slots[pos]
            slot.status = "disconnected"
            slot.last_error = reason
            slot.queue.clear()
            return slot.to_dict()

    def schedule_reconnect(self, position: str, max_attempts: int = 3) -> Dict[str, Any]:
        pos = normalize_camera_position(position)
        with self._lock:
            slot = self.slots[pos]
            slot.reconnect_attempts += 1
            if slot.reconnect_attempts > max_attempts:
                slot.status = "error"
                slot.last_error = f"Camera reconnect limit ({max_attempts}) exceeded"
                return {
                    "allowed": False,
                    "attempt": slot.reconnect_attempts,
                    "backoffSeconds": 0.0,
                    "slot": slot.to_dict(),
                }
            backoff = min(8.0, 0.5 * (2 ** (slot.reconnect_attempts - 1)))
            slot.status = "reconnecting"
            slot.last_error = f"Attempting reconnect ({slot.reconnect_attempts}/{max_attempts})"
            return {
                "allowed": True,
                "attempt": slot.reconnect_attempts,
                "backoffSeconds": backoff,
                "slot": slot.to_dict(),
            }

    def push_frame(
        self,
        position: str,
        frame: Any,
        width: int,
        height: int,
        timestamp_s: Optional[float] = None,
        latency_ms: float = 0.0,
        source_type: str = "browser_websocket",
    ) -> Dict[str, Any]:
        pos = normalize_camera_position(position)
        now = time.time()
        ts = now if timestamp_s is None else float(timestamp_s)
        if ts <= 0.0 or (ts - now) > 5.0:
            raise ValueError("Invalid or future-skewed camera frame timestamp.")

        with self._lock:
            slot = self.slots[pos]
            if slot.last_frame_ts is not None and ts < slot.last_frame_ts:
                slot.out_of_order_frames += 1
                slot.queue.dropped_frames += 1
                return slot.to_dict()

            seq = slot.processed_frames + 1
            packet = FramePacket(
                position=pos,
                seq=seq,
                timestamp_s=ts,
                width=width,
                height=height,
                frame=frame,
                source_type=source_type,
            )
            slot.queue.push(packet)
            slot.status = "connected"
            slot.last_error = None
            slot.reconnect_attempts = 0
            slot.processed_frames = seq
            slot.last_frame_ts = ts
            slot._timestamps.append(ts)
            if slot.processed_frames == 1:
                slot.avg_latency_ms = latency_ms
            else:
                slot.avg_latency_ms = slot.avg_latency_ms * 0.8 + latency_ms * 0.2
            return slot.to_dict()

    def collect_synchronized_bundle(self, reference_position: str = "front_main") -> Optional[Dict[str, Any]]:
        ref_pos = normalize_camera_position(reference_position)
        with self._lock:
            ref_packet = self.slots[ref_pos].queue.peek_latest()
            if ref_packet is None:
                return None

            matched: Dict[str, FramePacket] = {ref_pos: ref_packet}
            out_of_sync: List[str] = []
            max_skew_ms = 0.0

            for pos, slot in self.slots.items():
                if pos == ref_pos:
                    continue
                cand = slot.queue.peek_latest()
                if cand is None:
                    continue
                skew_ms = abs(cand.timestamp_s - ref_packet.timestamp_s) * 1000.0
                if skew_ms <= self.max_sync_skew_ms:
                    matched[pos] = cand
                    max_skew_ms = max(max_skew_ms, skew_ms)
                else:
                    out_of_sync.append(pos)

            return {
                "referencePosition": ref_pos,
                "referenceTimestampS": ref_packet.timestamp_s,
                "maxSkewObservedMs": round(max_skew_ms, 2),
                "synchronized": len(out_of_sync) == 0,
                "matchedPositions": list(matched.keys()),
                "outOfSyncPositions": out_of_sync,
            }

    def list_slots(self) -> List[Dict[str, Any]]:
        with self._lock:
            return [self.slots[pos].to_dict() for pos in CANONICAL_CAMERA_POSITIONS]

    def shutdown(self) -> None:
        with self._lock:
            for adapter in self._adapters.values():
                adapter.disconnect()
            self._adapters.clear()
            for slot in self.slots.values():
                slot.queue.clear()
                slot.status = "standby"
                slot.last_error = None

    def health_summary(self) -> Dict[str, Any]:
        with self._lock:
            slot_dicts = [self.slots[pos].to_dict() for pos in CANONICAL_CAMERA_POSITIONS]
            connected = [s for s in slot_dicts if s["status"] == "connected"]
            unavailable = [
                s
                for s in slot_dicts
                if s["status"] in ("hardware_unavailable", "disconnected", "error")
            ]
            total_dropped = sum(s["queue"]["droppedFrames"] for s in slot_dicts)
            avg_latency = (
                round(sum(s["avgLatencyMs"] for s in connected) / len(connected), 1)
                if connected
                else 0.0
            )
            return {
                "opencvAvailable": CV2_AVAILABLE,
                "totalPositions": len(CANONICAL_CAMERA_POSITIONS),
                "connectedCount": len(connected),
                "unavailableCount": len(unavailable),
                "totalDroppedFrames": total_dropped,
                "avgLatencyMs": avg_latency,
                "slots": slot_dicts,
            }
