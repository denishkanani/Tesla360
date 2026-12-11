"""Stereo Disparity & Calibrated Monocular Depth Estimation (Zero External APIs).

Provides honest depth estimation across:
- Calibrated stereo pair disparity (OpenCV StereoSGBM or pure-Python SAD baseline/focal math)
- Calibrated monocular pinhole + ground-plane ray fusion
- Explicit `"unavailable"` status whenever depth prerequisites are missing
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional, Tuple
import math

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore

    CV2_AVAILABLE = True
except Exception:
    cv2 = None  # type: ignore
    np = None  # type: ignore
    CV2_AVAILABLE = False

from .calibration import CameraIntrinsics, estimate_calibrated_distance


@dataclass
class DepthEstimationResult:
    available: bool
    distance_m: Optional[float]
    uncertainty_m: Optional[float]
    depth_source: str  # stereo_disparity | monocular_calibrated | uncalibrated_approx | unavailable
    reason: str


def compute_stereo_distance_from_disparity(
    focal_px: float,
    baseline_m: float,
    disparity_px: float,
    disparity_sigma_px: float = 0.75,
) -> DepthEstimationResult:
    """Compute depth Z = (f * B) / d with 1-sigma disparity error propagation."""
    if focal_px <= 0.0 or baseline_m <= 0.0 or disparity_px <= 0.25:
        return DepthEstimationResult(
            available=False,
            distance_m=None,
            uncertainty_m=None,
            depth_source="unavailable",
            reason="Stereo disparity too small or calibration focal/baseline invalid.",
        )

    z = (focal_px * baseline_m) / disparity_px
    if z < 0.4 or z > 200.0:
        return DepthEstimationResult(
            available=False,
            distance_m=None,
            uncertainty_m=None,
            depth_source="unavailable",
            reason="Estimated stereo range outside 0.4m..200m operational envelope.",
        )

    sigma_z = z * (max(0.1, disparity_sigma_px) / disparity_px)
    return DepthEstimationResult(
        available=True,
        distance_m=round(z, 2),
        uncertainty_m=round(max(0.15, sigma_z), 2),
        depth_source="stereo_disparity",
        reason="Computed from rectified stereo focal length, baseline, and disparity.",
    )


def estimate_depth_stereo_pair(
    left_frame: Any,
    right_frame: Any,
    bbox_norm: Tuple[float, float, float, float],
    focal_px: float,
    baseline_m: float,
) -> DepthEstimationResult:
    """Compute stereo SGBM disparity inside bbox when OpenCV + synchronized stereo pair exist."""
    if not CV2_AVAILABLE or left_frame is None or right_frame is None:
        return DepthEstimationResult(
            available=False,
            distance_m=None,
            uncertainty_m=None,
            depth_source="unavailable",
            reason="Unavailable — requires OpenCV and synchronized left/right stereo frames.",
        )

    if left_frame.shape[:2] != right_frame.shape[:2]:
        return DepthEstimationResult(
            available=False,
            distance_m=None,
            uncertainty_m=None,
            depth_source="unavailable",
            reason="Unavailable — stereo frame dimensions do not match.",
        )

    gray_l = cv2.cvtColor(left_frame, cv2.COLOR_BGR2GRAY) if len(left_frame.shape) == 3 else left_frame
    gray_r = cv2.cvtColor(right_frame, cv2.COLOR_BGR2GRAY) if len(right_frame.shape) == 3 else right_frame
    matcher = cv2.StereoSGBM_create(minDisparity=0, numDisparities=64, blockSize=5)
    disp = matcher.compute(gray_l, gray_r).astype("float32") / 16.0

    h, w = gray_l.shape[:2]
    x, y, bw, bh = bbox_norm
    x1 = max(0, int(x * w))
    y1 = max(0, int(y * h))
    x2 = min(w, int((x + bw) * w))
    y2 = min(h, int((y + bh) * h))
    roi = disp[y1:y2, x1:x2]
    valid = roi[roi > 0.5] if roi.size > 0 else np.array([])
    if valid.size == 0:
        return DepthEstimationResult(
            available=False,
            distance_m=None,
            uncertainty_m=None,
            depth_source="unavailable",
            reason="Unavailable — insufficient textured disparity inside target region.",
        )

    median_disp = float(np.median(valid))
    return compute_stereo_distance_from_disparity(focal_px=focal_px, baseline_m=baseline_m, disparity_px=median_disp)


def estimate_object_depth(
    label: str,
    bbox_norm: Tuple[float, float, float, float],
    intrinsics: CameraIntrinsics,
    frame_width: int,
    frame_height: int,
    stereo_left: Any = None,
    stereo_right: Any = None,
    stereo_baseline_m: float = 0.0,
) -> DepthEstimationResult:
    """Prefer stereo disparity when calibrated stereo pair exists; fall back to calibrated monocular."""
    if stereo_left is not None and stereo_right is not None and stereo_baseline_m > 0.05:
        stereo = estimate_depth_stereo_pair(
            stereo_left, stereo_right, bbox_norm, intrinsics.fx, stereo_baseline_m
        )
        if stereo.available:
            return stereo

    if frame_width <= 0 or frame_height <= 0:
        return DepthEstimationResult(
            available=False,
            distance_m=None,
            uncertainty_m=None,
            depth_source="unavailable",
            reason="Unavailable — invalid frame dimensions for monocular projection.",
        )

    _x, y, _w, bh = bbox_norm
    est = estimate_calibrated_distance(
        label=label,
        box_height_px=max(4.0, bh * frame_height),
        box_bottom_y_px=(y + bh) * frame_height,
        intrinsics=intrinsics,
        frame_width=frame_width,
        frame_height=frame_height,
    )
    src = "monocular_calibrated" if est.calibration_status == "calibrated" else "uncalibrated_approx"
    return DepthEstimationResult(
        available=True,
        distance_m=est.distance_m,
        uncertainty_m=est.uncertainty_m,
        depth_source=src,
        reason=f"Monocular {est.method} ({est.calibration_status}).",
    )
