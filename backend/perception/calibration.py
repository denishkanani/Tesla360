"""Pinhole camera intrinsic calibration, ground-plane projection, and uncertainty propagation.

SAFETY NOTICE:
Monocular camera distance estimates are intended solely for research, driver-awareness
visualization, and offline evaluation. They MUST NOT be used to control or actuate a real vehicle.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, asdict
from typing import Dict, List, Optional, Tuple


SAFETY_DISCLAIMER = (
    "Research & awareness prototype only. Monocular camera distance, TTC, lane, and hazard "
    "estimates are NOT safety-certified and MUST NOT be used to control a real vehicle."
)

# Reference physical object heights (meters) with realistic class variance (1-sigma in meters)
CLASS_HEIGHT_PRIORS_M: Dict[str, Tuple[float, float]] = {
    "person": (1.68, 0.14),
    "pedestrian": (1.68, 0.14),
    "bicycle": (1.10, 0.12),
    "motorcycle": (1.22, 0.14),
    "scooter": (1.18, 0.13),
    "car": (1.50, 0.16),
    "bus": (3.15, 0.25),
    "truck": (2.95, 0.35),
    "auto": (1.75, 0.14),
    "traffic light": (0.85, 0.15),
    "traffic_light": (0.85, 0.15),
    "stop sign": (0.75, 0.10),
    "stop_sign": (0.75, 0.10),
    "pothole": (0.12, 0.05),
    "unknown_object": (1.50, 0.35),
}


@dataclass
class CameraIntrinsics:
    """Pinhole camera intrinsic & extrinsic mounting parameters."""

    fx: float = 920.0
    fy: float = 920.0
    cx: float = 640.0
    cy: float = 360.0
    width: int = 1280
    height: int = 720
    camera_height_m: float = 1.32
    pitch_deg: float = 4.0
    k1: float = 0.0
    k2: float = 0.0
    calibrated: bool = False
    calibration_source: str = "uncalibrated_default_dashcam"
    reprojection_error_px: Optional[float] = None

    def scale_to_resolution(self, width: int, height: int) -> "CameraIntrinsics":
        """Scale focal lengths and principal point when incoming frame size differs from calibrated size."""
        safe_w = max(1, int(width))
        safe_h = max(1, int(height))
        sx = safe_w / max(1, self.width)
        sy = safe_h / max(1, self.height)
        return CameraIntrinsics(
            fx=self.fx * sx,
            fy=self.fy * sy,
            cx=self.cx * sx,
            cy=self.cy * sy,
            width=safe_w,
            height=safe_h,
            camera_height_m=self.camera_height_m,
            pitch_deg=self.pitch_deg,
            k1=self.k1,
            k2=self.k2,
            calibrated=self.calibrated,
            calibration_source=self.calibration_source,
            reprojection_error_px=self.reprojection_error_px,
        )

    def to_dict(self) -> Dict[str, object]:
        return asdict(self)


@dataclass
class DistanceEstimate:
    distance_m: float
    uncertainty_m: float
    method: str
    calibration_status: str
    ground_plane_distance_m: Optional[float] = None
    pinhole_height_distance_m: Optional[float] = None


@dataclass
class GroundTruthSample:
    label: str
    box_height_px: float
    box_bottom_y_px: float
    actual_distance_m: float


def estimate_ground_plane_distance(
    box_bottom_y_px: float,
    intrinsics: CameraIntrinsics,
) -> Optional[Tuple[float, float]]:
    """Estimate forward distance via flat-ground pinhole ray intersection.

    Returns (distance_m, uncertainty_m) or None if the bottom pixel lies at/above the horizon.
    """
    pitch_rad = math.radians(intrinsics.pitch_deg)
    # Ray angle below optical axis
    ray_angle = math.atan2(box_bottom_y_px - intrinsics.cy, max(1.0, intrinsics.fy))
    total_depression = pitch_rad + ray_angle
    # Reject pixels too close to or above the horizon (< 0.8 deg depression)
    if total_depression <= math.radians(0.8):
        return None

    dist_m = intrinsics.camera_height_m / math.tan(total_depression)
    if dist_m < 0.8 or dist_m > 160.0:
        return None

    # Propagate pitch uncertainty (~0.5 deg calibrated, ~1.5 deg uncalibrated) & mounting height uncertainty
    sigma_pitch_rad = math.radians(0.5 if intrinsics.calibrated else 1.5)
    sigma_h_m = 0.04 if intrinsics.calibrated else 0.12
    # dZ/dtheta = -H / sin^2(theta)
    sin_theta = max(0.02, math.sin(total_depression))
    d_pitch = (intrinsics.camera_height_m / (sin_theta * sin_theta)) * sigma_pitch_rad
    d_height = sigma_h_m / math.tan(total_depression)
    sigma_z = math.hypot(d_pitch, d_height)
    return dist_m, sigma_z


def estimate_calibrated_distance(
    label: str,
    box_height_px: float,
    box_bottom_y_px: float,
    intrinsics: CameraIntrinsics,
    frame_width: Optional[int] = None,
    frame_height: Optional[int] = None,
) -> DistanceEstimate:
    """Fuse pinhole apparent-height and ground-plane ray distance using inverse-variance weighting.

    Always returns an explicit 1-sigma distance uncertainty (`uncertainty_m`) and calibration status.
    """
    scaled = (
        intrinsics.scale_to_resolution(frame_width, frame_height)
        if frame_width and frame_height
        else intrinsics
    )
    safe_h_px = max(4.0, float(box_height_px))
    nominal_h_m, class_h_sigma_m = CLASS_HEIGHT_PRIORS_M.get(label, (1.55, 0.25))

    # 1. Pinhole vertical-extent estimate: Z = fy * H / h_px
    z_pinhole = (scaled.fy * nominal_h_m) / safe_h_px
    z_pinhole = max(1.0, min(150.0, z_pinhole))

    # Propagate class-height variance, bounding-box quantization error (~3px calibrated, ~6px uncalibrated),
    # and focal-length calibration error (~2% calibrated, ~12% uncalibrated)
    sigma_px = 3.0 if scaled.calibrated else 6.0
    rel_fx_sigma = 0.02 if scaled.calibrated else 0.12
    sigma_pinhole = z_pinhole * math.sqrt(
        (class_h_sigma_m / max(0.1, nominal_h_m)) ** 2
        + (sigma_px / safe_h_px) ** 2
        + rel_fx_sigma ** 2
    )

    # 2. Ground-plane homography/ray estimate for road-contact classes
    ground_estimate = (
        estimate_ground_plane_distance(box_bottom_y_px, scaled)
        if label not in ("traffic light", "stop sign")
        else None
    )

    calibration_status = "calibrated" if scaled.calibrated else "uncalibrated_approx"

    if ground_estimate is not None:
        z_ground, sigma_ground = ground_estimate
        # Inverse-variance fusion when both measurements are physically consistent
        w_p = 1.0 / max(0.05, sigma_pinhole * sigma_pinhole)
        w_g = 1.0 / max(0.05, sigma_ground * sigma_ground)
        fused_z = (w_p * z_pinhole + w_g * z_ground) / (w_p + w_g)
        fused_sigma = math.sqrt(1.0 / (w_p + w_g))
        # Inflate uncertainty when pinhole and ground-plane cues disagree (e.g. slope or occlusion)
        disagreement = abs(z_pinhole - z_ground)
        total_sigma = math.hypot(fused_sigma, 0.35 * disagreement)
        return DistanceEstimate(
            distance_m=round(max(1.0, min(150.0, fused_z)), 2),
            uncertainty_m=round(max(0.25, total_sigma), 2),
            method="pinhole_ground_plane_fusion",
            calibration_status=calibration_status,
            ground_plane_distance_m=round(z_ground, 2),
            pinhole_height_distance_m=round(z_pinhole, 2),
        )

    return DistanceEstimate(
        distance_m=round(z_pinhole, 2),
        uncertainty_m=round(max(0.35, sigma_pinhole), 2),
        method="pinhole_height_prior",
        calibration_status=calibration_status,
        ground_plane_distance_m=None,
        pinhole_height_distance_m=round(z_pinhole, 2),
    )


def evaluate_distance_calibration(
    samples: List[GroundTruthSample],
    intrinsics: CameraIntrinsics,
    frame_width: Optional[int] = None,
    frame_height: Optional[int] = None,
    max_acceptable_rmse_m: float = 2.0,
) -> Dict[str, object]:
    """Benchmark camera calibration against measured ground-truth target distances."""
    if not samples:
        return {
            "sampleCount": 0,
            "maeMeters": None,
            "rmseMeters": None,
            "maxErrorMeters": None,
            "meanRelativeErrorPct": None,
            "withinUncertaintyPct": None,
            "calibrationPassed": False,
            "safetyDisclaimer": SAFETY_DISCLAIMER,
        }

    abs_errors: List[float] = []
    sq_errors: List[float] = []
    rel_errors: List[float] = []
    within_ci = 0
    rows: List[Dict[str, object]] = []

    for sample in samples:
        est = estimate_calibrated_distance(
            label=sample.label,
            box_height_px=sample.box_height_px,
            box_bottom_y_px=sample.box_bottom_y_px,
            intrinsics=intrinsics,
            frame_width=frame_width,
            frame_height=frame_height,
        )
        err = abs(est.distance_m - sample.actual_distance_m)
        abs_errors.append(err)
        sq_errors.append(err * err)
        rel_errors.append((err / max(0.5, sample.actual_distance_m)) * 100.0)
        # 1.645 * sigma corresponds to ~90% interval
        if err <= 1.645 * est.uncertainty_m:
            within_ci += 1
        rows.append(
            {
                "label": sample.label,
                "actualMeters": round(sample.actual_distance_m, 2),
                "estimatedMeters": est.distance_m,
                "uncertaintyMeters": est.uncertainty_m,
                "absErrorMeters": round(err, 2),
                "method": est.method,
            }
        )

    n = len(samples)
    mae = sum(abs_errors) / n
    rmse = math.sqrt(sum(sq_errors) / n)
    max_err = max(abs_errors)
    mean_rel = sum(rel_errors) / n
    coverage_pct = (within_ci / n) * 100.0

    return {
        "sampleCount": n,
        "maeMeters": round(mae, 3),
        "rmseMeters": round(rmse, 3),
        "maxErrorMeters": round(max_err, 3),
        "meanRelativeErrorPct": round(mean_rel, 2),
        "withinUncertaintyPct": round(coverage_pct, 1),
        "calibrationPassed": bool(rmse <= max_acceptable_rmse_m),
        "thresholdRmseMeters": max_acceptable_rmse_m,
        "samples": rows,
        "safetyDisclaimer": SAFETY_DISCLAIMER,
    }
