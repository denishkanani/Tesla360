"""Phase 3 Classical Computer Vision Object, Lane, & Traffic Light Detector.

Pure deterministic OpenCV / mathematical algorithms ONLY:
- MOG2 background subtraction + morphological foreground contour extraction
- Calibrated physical-size + geometric aspect-ratio classification:
  car, motorcycle, bicycle, bus, truck, pedestrian, with strict `unknown_object`
  ("Unknown Object") fallback whenever deterministic rules are inconclusive
- HSV bright chroma cluster detection for traffic lights (red / amber / green)
- Zero AI, zero neural networks, zero YOLO/torch dependencies.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore

    CV2_AVAILABLE = True
except ImportError:  # pragma: no cover
    cv2 = None  # type: ignore
    np = None  # type: ignore
    CV2_AVAILABLE = False

from .calibration import CameraIntrinsics, estimate_calibrated_distance


@dataclass
class ClassicalDetection:
    label: str
    category: str
    confidence: float
    bbox: Tuple[float, float, float, float]
    distance_m: float
    distance_uncertainty_m: float
    calibration_status: str
    distance_method: str
    signal_state: Optional[str] = None
    reason: str = ""


def classify_contour_geometry(
    width_norm: float,
    height_norm: float,
    bottom_y_norm: float,
    area_fill_ratio: float = 0.65,
    intrinsics: Optional[CameraIntrinsics] = None,
) -> Tuple[str, str, float, str]:
    """Classify a foreground contour purely via calibrated metric extents and geometry.

    Returns `(label, category, confidence, reason)`. Ambiguous contours strictly return
    `("unknown_object", "unknown", conf, reason)` instead of guessing a vehicle class.
    """
    aspect = width_norm / max(0.01, height_norm)
    area_norm = width_norm * height_norm

    if area_norm < 0.0018 or bottom_y_norm < 0.28 or area_fill_ratio < 0.28:
        return (
            "unknown_object",
            "unknown",
            0.40,
            "Insufficient foreground area or outside ground corridor",
        )

    est_width_m: Optional[float] = None
    if intrinsics is not None and intrinsics.calibrated and height_norm > 0.03:
        approx_z = (intrinsics.fy * 1.5) / (height_norm * intrinsics.height)
        est_width_m = (width_norm * intrinsics.width * approx_z) / max(1.0, intrinsics.fx)

    # Narrow upright contour -> pedestrian / bicycle / scooter / motorcycle
    if 0.22 <= aspect <= 0.65 and 0.075 <= height_norm <= 0.65:
        if est_width_m is not None and est_width_m > 1.35:
            return (
                "unknown_object",
                "unknown",
                0.45,
                "Calibrated width exceeds pedestrian/two-wheeler bounds",
            )
        if aspect <= 0.45:
            return ("pedestrian", "vulnerable_user", 0.72, "Tall upright narrow silhouette")
        if aspect <= 0.54 and area_fill_ratio >= 0.68:
            return ("scooter", "vehicle", 0.69, "Compact step-through scooter two-wheeler contour")
        return ("motorcycle", "vehicle", 0.68, "Semi-upright two-wheeler contour")

    # Tall & large commercial chassis -> bus or truck
    if 0.72 <= aspect <= 1.55 and height_norm >= 0.19 and width_norm >= 0.14:
        if aspect <= 1.12 and area_fill_ratio >= 0.72:
            return ("bus", "vehicle", 0.74, "Tall high-fill transit box contour")
        return ("truck", "vehicle", 0.73, "Large commercial vehicle contour")

    # Passenger car contour
    if 0.95 <= aspect <= 2.35 and height_norm >= 0.055 and width_norm >= 0.065:
        return ("car", "vehicle", 0.77, "Passenger car road-contact aspect ratio")

    return (
        "unknown_object",
        "unknown",
        0.44,
        f"Unclassified classical contour (aspect={aspect:.2f}, area={area_norm:.4f})",
    )


def evaluate_hsv_signal_counts(
    red_pixels: int, amber_pixels: int, green_pixels: int, total_pixels: int
) -> Optional[Tuple[str, float]]:
    """Determine luminous traffic-light state from saturated bright HSV mask pixel counts."""
    if total_pixels <= 0:
        return None
    best_state, best_hits = max(
        (("red", red_pixels), ("amber", amber_pixels), ("green", green_pixels)),
        key=lambda item: item[1],
    )
    ratio = best_hits / total_pixels
    if best_hits >= 12 and 0.004 <= ratio <= 0.45:
        conf = round(min(0.89, 0.55 + ratio * 2.2), 2)
        return best_state, conf
    return None


class ClassicalObjectDetector:
    """OpenCV MOG2 + Canny morphological detector with Unknown Object fallback."""

    def __init__(self) -> None:
        self._bg_subtractor = (
            cv2.createBackgroundSubtractorMOG2(history=180, varThreshold=32, detectShadows=True)
            if CV2_AVAILABLE
            else None
        )

    def detect_traffic_light(
        self, frame: Any, intrinsics: CameraIntrinsics
    ) -> Optional[ClassicalDetection]:
        if not CV2_AVAILABLE or frame is None or frame.size == 0:
            return None
        h, w = frame.shape[:2]
        roi = frame[0 : int(h * 0.48), int(w * 0.15) : int(w * 0.85)]
        if roi.size == 0:
            return None

        hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
        red_mask = cv2.bitwise_or(
            cv2.inRange(hsv, np.array([0, 145, 165]), np.array([10, 255, 255])),
            cv2.inRange(hsv, np.array([165, 145, 165]), np.array([180, 255, 255])),
        )
        amber_mask = cv2.inRange(hsv, np.array([14, 150, 170]), np.array([34, 255, 255]))
        green_mask = cv2.inRange(hsv, np.array([42, 130, 150]), np.array([92, 255, 255]))

        red_hits = int(cv2.countNonZero(red_mask))
        amber_hits = int(cv2.countNonZero(amber_mask))
        green_hits = int(cv2.countNonZero(green_mask))
        res = evaluate_hsv_signal_counts(red_hits, amber_hits, green_hits, roi.shape[0] * roi.shape[1])
        if res is None:
            return None

        state, conf = res
        chosen_mask = {"red": red_mask, "amber": amber_mask, "green": green_mask}[state]
        contours, _ = cv2.findContours(chosen_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not contours:
            return None
        largest = max(contours, key=cv2.contourArea)
        x, y, bw, bh = cv2.boundingRect(largest)
        abs_x = x + int(w * 0.15)
        nx, ny, nw, nh = abs_x / w, y / h, max(0.03, bw / w), max(0.05, (bh * 2.2) / h)
        dist = estimate_calibrated_distance(
            label="traffic_light",
            box_height_px=max(8.0, nh * h),
            box_bottom_y_px=(ny + nh) * h,
            intrinsics=intrinsics,
            frame_width=w,
            frame_height=h,
        )
        return ClassicalDetection(
            label="traffic light",
            category="signal",
            confidence=conf,
            bbox=(round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)),
            distance_m=dist.distance_m,
            distance_uncertainty_m=dist.uncertainty_m,
            calibration_status=dist.calibration_status,
            distance_method=dist.method,
            signal_state=state,
            reason=f"HSV bright chroma cluster ({state})",
        )

    def detect_road_signs(
        self, frame: Any, intrinsics: CameraIntrinsics
    ) -> Optional[ClassicalDetection]:
        """Deterministic HSV red-border + inner-contrast regulatory Stop/ring sign detection."""
        if not CV2_AVAILABLE or frame is None or frame.size == 0:
            return None
        h, w = frame.shape[:2]
        roi = frame[int(h * 0.1) : int(h * 0.56), int(w * 0.48) : int(w * 0.96)]
        if roi.size == 0:
            return None

        hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
        red_mask = cv2.bitwise_or(
            cv2.inRange(hsv, np.array([0, 120, 110]), np.array([10, 255, 255])),
            cv2.inRange(hsv, np.array([165, 120, 110]), np.array([180, 255, 255])),
        )
        contours, _ = cv2.findContours(red_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for cnt in sorted(contours, key=cv2.contourArea, reverse=True)[:4]:
            area = float(cv2.contourArea(cnt))
            if area < 48.0:
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            aspect = bw / max(1.0, float(bh))
            if 0.7 <= aspect <= 1.4:
                abs_x = x + int(w * 0.48)
                abs_y = y + int(h * 0.1)
                nx, ny, nw, nh = abs_x / w, abs_y / h, bw / w, bh / h
                dist = estimate_calibrated_distance(
                    label="stop_sign",
                    box_height_px=float(bh),
                    box_bottom_y_px=float(abs_y + bh),
                    intrinsics=intrinsics,
                    frame_width=w,
                    frame_height=h,
                )
                return ClassicalDetection(
                    label="stop_sign",
                    category="sign",
                    confidence=0.72,
                    bbox=(round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)),
                    distance_m=dist.distance_m,
                    distance_uncertainty_m=dist.uncertainty_m,
                    calibration_status=dist.calibration_status,
                    distance_method=dist.method,
                    reason="HSV red regulatory shape cluster",
                )
        return None

    def detect_frame(
        self, frame: Any, intrinsics: CameraIntrinsics
    ) -> List[ClassicalDetection]:
        if not CV2_AVAILABLE or frame is None or frame.size == 0 or self._bg_subtractor is None:
            return []

        h, w = frame.shape[:2]
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        fg_mask = self._bg_subtractor.apply(blurred)
        # MOG2 encodes shadows as 127 and definite foreground as 255
        _, fg_binary = cv2.threshold(fg_mask, 200, 255, cv2.THRESH_BINARY)

        edges = cv2.Canny(blurred, 55, 160)
        combined = cv2.bitwise_and(fg_binary, cv2.dilate(edges, np.ones((5, 5), np.uint8)))
        closed = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))

        contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        detections: List[ClassicalDetection] = []
        min_area = max(350.0, w * h * 0.002)

        for cnt in sorted(contours, key=cv2.contourArea, reverse=True):
            area = float(cv2.contourArea(cnt))
            if area < min_area or area > w * h * 0.65:
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            nx = max(0.0, min(0.99, x / w))
            ny = max(0.0, min(0.99, y / h))
            nw = max(0.01, min(1.0 - nx, bw / w))
            nh = max(0.01, min(1.0 - ny, bh / h))
            # Reject upper-sky false positives
            if ny < 0.22 or nw < 0.04 or nh < 0.045:
                continue
            fill_ratio = area / max(1.0, float(bw * bh))

            cls_label, cat, conf, reason = classify_contour_geometry(
                width_norm=nw,
                height_norm=nh,
                bottom_y_norm=ny + nh,
                area_fill_ratio=fill_ratio,
                intrinsics=intrinsics,
            )
            dist = estimate_calibrated_distance(
                label=cls_label,
                box_height_px=float(bh),
                box_bottom_y_px=float(y + bh),
                intrinsics=intrinsics,
                frame_width=w,
                frame_height=h,
            )
            detections.append(
                ClassicalDetection(
                    label=cls_label,
                    category=cat,
                    confidence=conf,
                    bbox=(round(nx, 4), round(ny, 4), round(nw, 4), round(nh, 4)),
                    distance_m=dist.distance_m,
                    distance_uncertainty_m=dist.uncertainty_m,
                    calibration_status=dist.calibration_status,
                    distance_method=dist.method,
                    reason=reason,
                )
            )
            if len(detections) >= 8:
                break

        signal = self.detect_traffic_light(frame, intrinsics)
        if signal is not None:
            detections.append(signal)

        sign = self.detect_road_signs(frame, intrinsics)
        if sign is not None:
            detections.append(sign)

        return detections
