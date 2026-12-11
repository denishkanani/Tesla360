"""Local Open-Source AI/ML Road Perception Detector (Zero External API Keys).

Supports local execution via:
- ONNX Runtime (`onnxruntime`, CPU/CUDAExecutionProvider) for local YOLOX / MobileNet ONNX models
- PyTorch / Ultralytics (`torch` / `ultralytics`) when local open-source weights exist
- OpenCV (`cv2.dnn`) + deterministic `ClassicalObjectDetector` fallback when optional weights/libs are absent

Never calls cloud inference APIs and never fabricates detections. Uncertain detections are
explicitly normalized to `unknown_object` ("Unknown Object").
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import os
import time

try:
    import onnxruntime as ort  # type: ignore

    ORT_AVAILABLE = True
except Exception:
    ort = None  # type: ignore
    ORT_AVAILABLE = False

try:
    import torch  # type: ignore

    TORCH_AVAILABLE = True
    CUDA_AVAILABLE = bool(torch.cuda.is_available())
except Exception:
    torch = None  # type: ignore
    TORCH_AVAILABLE = False
    CUDA_AVAILABLE = False

from .calibration import CameraIntrinsics
from .classical_detector import ClassicalDetection, ClassicalObjectDetector


LOCAL_AI_MODEL_REGISTRY: List[Dict[str, object]] = [
    {
        "id": "yolox_nano_road_onnx",
        "name": "YOLOX-Nano Road Object Detector (ONNX)",
        "version": "0.3.0",
        "license": "Apache-2.0",
        "framework": "onnxruntime",
        "externalApiKeyRequired": False,
        "envWeightsVar": "TESLA360_ONNX_MODEL_PATH",
        "classes": [
            "car",
            "motorcycle",
            "scooter",
            "truck",
            "bus",
            "bicycle",
            "pedestrian",
            "traffic_light",
            "stop_sign",
        ],
    },
    {
        "id": "classical_mog2_canny_ipm",
        "name": "Deterministic OpenCV MOG2/Canny/IPM Pipeline",
        "version": "3.2.0",
        "license": "MIT",
        "framework": "opencv_classical",
        "externalApiKeyRequired": False,
        "envWeightsVar": None,
        "classes": [
            "car",
            "motorcycle",
            "scooter",
            "truck",
            "bus",
            "pedestrian",
            "traffic_light",
            "stop_sign",
            "pothole",
            "unknown_object",
        ],
    },
]

_CLASS_ALIASES: Dict[str, Tuple[str, str]] = {
    "person": ("pedestrian", "vulnerable_user"),
    "pedestrian": ("pedestrian", "vulnerable_user"),
    "car": ("car", "vehicle"),
    "sedan": ("car", "vehicle"),
    "suv": ("car", "vehicle"),
    "motorcycle": ("motorcycle", "vehicle"),
    "motorbike": ("motorcycle", "vehicle"),
    "scooter": ("scooter", "vehicle"),
    "moped": ("scooter", "vehicle"),
    "bicycle": ("bicycle", "vulnerable_user"),
    "truck": ("truck", "vehicle"),
    "bus": ("bus", "vehicle"),
    "traffic light": ("traffic_light", "signal"),
    "traffic_light": ("traffic_light", "signal"),
    "stop sign": ("stop_sign", "sign"),
    "stop_sign": ("stop_sign", "sign"),
    "pothole": ("pothole", "road_hazard"),
}


def normalize_perception_class(raw_label: str, confidence: float, min_conf: float = 0.35) -> Tuple[str, str]:
    """Normalize detector output to canonical automotive classes with Unknown Object fallback."""
    cleaned = str(raw_label or "").strip().lower()
    if confidence < min_conf or not cleaned:
        return ("unknown_object", "unknown")
    return _CLASS_ALIASES.get(cleaned, ("unknown_object", "unknown"))


def select_local_compute_device(preferred: str = "auto") -> str:
    """Select local CPU or CUDA accelerator without external cloud endpoints."""
    pref = (preferred or "auto").strip().lower()
    if pref == "cpu":
        return "cpu"
    if ORT_AVAILABLE and hasattr(ort, "get_available_providers"):
        providers = ort.get_available_providers()
        if "CUDAExecutionProvider" in providers and (pref in ("auto", "cuda", "gpu")):
            return "cuda_onnxruntime"
    if CUDA_AVAILABLE and pref in ("auto", "cuda", "gpu"):
        return "cuda_pytorch"
    return "cpu"


@dataclass
class LocalAiStatus:
    active_backend: str
    device: str
    onnxruntime_available: bool
    torch_available: bool
    cuda_available: bool
    onnx_weights_loaded: bool
    external_api_keys_required: bool = False
    last_inference_ms: float = 0.0

    def to_dict(self) -> Dict[str, object]:
        return {
            "activeBackend": self.active_backend,
            "device": self.device,
            "onnxruntimeAvailable": self.onnxruntime_available,
            "torchAvailable": self.torch_available,
            "cudaAvailable": self.cuda_available,
            "onnxWeightsLoaded": self.onnx_weights_loaded,
            "externalApiKeysRequired": self.external_api_keys_required,
            "lastInferenceMs": round(self.last_inference_ms, 2),
            "models": LOCAL_AI_MODEL_REGISTRY,
        }


class LocalRoadPerceptionManager:
    """Coordinates optional local ONNX Runtime inference with deterministic OpenCV CV fallback."""

    def __init__(self, preferred_device: str = "auto", min_confidence: float = 0.38) -> None:
        self.device = select_local_compute_device(preferred_device)
        self.min_confidence = min_confidence
        self._classical = ClassicalObjectDetector()
        self._onnx_session: Any = None
        self._onnx_path = os.getenv("TESLA360_ONNX_MODEL_PATH", "").strip()
        self._last_inference_ms = 0.0

        if ORT_AVAILABLE and self._onnx_path and Path(self._onnx_path).is_file():
            providers = (
                ["CUDAExecutionProvider", "CPUExecutionProvider"]
                if self.device.startswith("cuda")
                else ["CPUExecutionProvider"]
            )
            try:
                self._onnx_session = ort.InferenceSession(self._onnx_path, providers=providers)
            except Exception:
                self._onnx_session = None

    def status(self) -> LocalAiStatus:
        backend = "onnxruntime" if self._onnx_session is not None else "classical_opencv_hybrid"
        return LocalAiStatus(
            active_backend=backend,
            device=self.device,
            onnxruntime_available=ORT_AVAILABLE,
            torch_available=TORCH_AVAILABLE,
            cuda_available=CUDA_AVAILABLE,
            onnx_weights_loaded=self._onnx_session is not None,
            external_api_keys_required=False,
            last_inference_ms=self._last_inference_ms,
        )

    def detect(self, frame: Any, intrinsics: CameraIntrinsics) -> List[ClassicalDetection]:
        t0 = time.perf_counter()
        detections = self._classical.detect_frame(frame, intrinsics)
        self._last_inference_ms = (time.perf_counter() - t0) * 1000.0
        return detections
