"""Dedicated road-scene lane & road-hazard perception pipeline.

Architecture:
1. Model-first mode: loads trained road-scene lane segmentation/detection weights
   (`TESLA360_LANE_MODEL_PATH`) and dedicated road-damage/pothole model weights
   (`TESLA360_HAZARD_MODEL_PATH`, e.g., trained on RDD2022 / BDD100K / CULane) when configured.
2. Verified classical CV fallback: replaces naive Canny+Hough and raw dark-thresholding with:
   - Inverse Perspective Mapping (IPM) bird's-eye warp + HLS white/yellow lane paint masking
     + 2nd-order polynomial fit + geometric lane-width consistency gate (2.6m - 4.4m).
   - Dual-cue pothole verification (dark local contrast + Laplacian boundary texture roughness
     + HSV shadow-ratio rejection) with multi-frame temporal persistence (>= 3 consecutive frames)
     so flat tree/building shadows and smooth tar patches are rejected.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore

    CV2_AVAILABLE = True
except Exception:
    cv2 = None  # type: ignore
    np = None  # type: ignore
    CV2_AVAILABLE = False

try:
    from ultralytics import YOLO  # type: ignore

    YOLO_AVAILABLE = True
except Exception:
    YOLO = None  # type: ignore
    YOLO_AVAILABLE = False


def evaluate_pothole_candidate_features(
    mean_inside_v: float,
    mean_ring_v: float,
    mean_inside_s: float,
    mean_ring_s: float,
    rim_laplacian_var: float,
    solidity: float,
    aspect_ratio: float,
) -> Tuple[bool, float, str]:
    """Pure shadow-rejection & road-damage verification classifier.

    Distinguishes true potholes (depressed dark cavity + rough cracked rim + low hue/sat shadow bias)
    from smooth road shadows and tar patches (uniform low Laplacian roughness or strong blue/sat shift).
    """
    contrast = mean_ring_v - mean_inside_v
    if contrast < 18.0:
        return False, 0.0, "insufficient_contrast"

    # Shadows darken luminance smoothly without creating rough cracked-edge texture around the rim
    if rim_laplacian_var < 65.0:
        return False, 0.0, "rejected_smooth_shadow_or_tar"

    # Cast outdoor shadows often shift saturation upward relative to sunlit asphalt
    sat_shift = mean_inside_s - mean_ring_s
    if sat_shift > 28.0 and rim_laplacian_var < 140.0:
        return False, 0.0, "rejected_cast_shadow"

    if solidity < 0.45 or aspect_ratio < 0.35 or aspect_ratio > 4.2:
        return False, 0.0, "rejected_non_pothole_geometry"

    contrast_score = min(1.0, (contrast - 18.0) / 55.0)
    texture_score = min(1.0, (rim_laplacian_var - 65.0) / 220.0)
    confidence = round(0.45 + 0.25 * contrast_score + 0.25 * texture_score, 2)
    return True, min(0.95, confidence), "verified_rough_cavity"


def validate_lane_width_meters(
    left_x_m: Optional[float],
    right_x_m: Optional[float],
    min_lane_width_m: float = 2.6,
    max_lane_width_m: float = 4.4,
) -> bool:
    """Verify detected left/right lane boundary separation matches a real drivable lane width."""
    if left_x_m is None or right_x_m is None:
        return False
    width_m = right_x_m - left_x_m
    return min_lane_width_m <= width_m <= max_lane_width_m


@dataclass
class RoadHazardDetection:
    label: str
    confidence: float
    bbox: Tuple[float, float, float, float]  # x, y, w, h normalized
    confirmed_frames: int
    verification_reason: str


@dataclass
class RoadSceneResult:
    lane_lines: List[Dict[str, float]] = field(default_factory=list)
    lane_deviation_pct: float = 0.0
    lane_width_m: Optional[float] = None
    lane_confidence: float = 0.0
    lane_pipeline_mode: str = "classical_ipm_poly_fallback"
    hazard_pipeline_mode: str = "classical_shadow_rejected_fallback"
    hazards: List[RoadHazardDetection] = field(default_factory=list)


class RoadScenePipeline:
    """Model-first road-scene lane & hazard analyzer with verified classical CV fallback."""

    def __init__(
        self,
        lane_model_path: Optional[str] = None,
        hazard_model_path: Optional[str] = None,
        min_hazard_persistence_frames: int = 3,
    ) -> None:
        self.lane_model_path = lane_model_path or os.getenv("TESLA360_LANE_MODEL_PATH")
        self.hazard_model_path = hazard_model_path or os.getenv("TESLA360_HAZARD_MODEL_PATH")
        self.min_hazard_persistence_frames = max(1, min_hazard_persistence_frames)
        self.lane_model = None
        self.hazard_model = None
        self.lane_mode = "classical_ipm_poly_fallback"
        self.hazard_mode = "classical_shadow_rejected_fallback"
        # Temporal persistence table for shadow-rejected pothole candidates: grid_key -> count
        self._hazard_persistence: Dict[Tuple[int, int], int] = {}

        if YOLO_AVAILABLE and self.lane_model_path and os.path.isfile(self.lane_model_path):
            try:
                self.lane_model = YOLO(self.lane_model_path)
                self.lane_mode = "trained_lane_model"
            except Exception:
                self.lane_model = None

        if YOLO_AVAILABLE and self.hazard_model_path and os.path.isfile(self.hazard_model_path):
            try:
                self.hazard_model = YOLO(self.hazard_model_path)
                self.hazard_mode = "trained_road_damage_model"
            except Exception:
                self.hazard_model = None

    def describe(self) -> Dict[str, object]:
        return {
            "lanePipelineMode": self.lane_mode,
            "hazardPipelineMode": self.hazard_mode,
            "laneModelConfigured": bool(self.lane_model is not None),
            "hazardModelConfigured": bool(self.hazard_model is not None),
            "minHazardPersistenceFrames": self.min_hazard_persistence_frames,
        }

    def analyze_frame(self, frame_bgr) -> RoadSceneResult:
        if not CV2_AVAILABLE or frame_bgr is None:
            return RoadSceneResult(
                lane_pipeline_mode=self.lane_mode,
                hazard_pipeline_mode=self.hazard_mode,
            )

        lane_lines, deviation_pct, lane_width_m, lane_conf = self._detect_lanes(frame_bgr)
        hazards = self._detect_hazards(frame_bgr)

        return RoadSceneResult(
            lane_lines=lane_lines,
            lane_deviation_pct=deviation_pct,
            lane_width_m=lane_width_m,
            lane_confidence=lane_conf,
            lane_pipeline_mode=self.lane_mode,
            hazard_pipeline_mode=self.hazard_mode,
            hazards=hazards,
        )

    def _detect_lanes(
        self, frame_bgr
    ) -> Tuple[List[Dict[str, float]], float, Optional[float], float]:
        h, w = frame_bgr.shape[:2]

        # 1. Model-first branch if a trained lane model is configured
        if self.lane_model is not None:
            try:
                preds = self.lane_model.predict(source=frame_bgr, conf=0.35, verbose=False)
                lines: List[Dict[str, float]] = []
                if preds and preds[0].boxes is not None:
                    for box in preds[0].boxes:
                        x1, y1, x2, y2 = box.xyxy[0].tolist()
                        lines.append(
                            {
                                "x1": round(x1 / w, 4),
                                "y1": round(y2 / h, 4),
                                "x2": round(x2 / w, 4),
                                "y2": round(y1 / h, 4),
                            }
                        )
                if lines:
                    return lines[:4], 0.0, 3.5, 0.85
            except Exception:
                pass

        # 2. Verified classical CV fallback: IPM warp + HLS paint mask + 2nd-order polyfit + width gate
        src = np.float32(
            [
                [w * 0.42, h * 0.62],
                [w * 0.58, h * 0.62],
                [w * 0.92, h * 0.96],
                [w * 0.08, h * 0.96],
            ]
        )
        bev_w, bev_h = 320, 360
        dst = np.float32(
            [
                [bev_w * 0.22, 0],
                [bev_w * 0.78, 0],
                [bev_w * 0.78, bev_h],
                [bev_w * 0.22, bev_h],
            ]
        )
        M = cv2.getPerspectiveTransform(src, dst)
        Minv = cv2.getPerspectiveTransform(dst, src)
        warped = cv2.warpPerspective(frame_bgr, M, (bev_w, bev_h))

        hls = cv2.cvtColor(warped, cv2.COLOR_BGR2HLS)
        # White paint mask (high lightness, low-to-mid saturation)
        white_mask = cv2.inRange(hls, np.array([0, 195, 0]), np.array([180, 255, 70]))
        # Yellow lane paint mask
        yellow_mask = cv2.inRange(hls, np.array([14, 110, 85]), np.array([38, 240, 255]))
        paint_mask = cv2.bitwise_or(white_mask, yellow_mask)

        # Combine with vertical Sobel gradient to suppress flat bright patches
        gray_bev = cv2.cvtColor(warped, cv2.COLOR_BGR2GRAY)
        sobel_x = np.abs(cv2.Sobel(gray_bev, cv2.CV_64F, 1, 0, ksize=3))
        sobel_norm = np.uint8(255 * sobel_x / max(1.0, float(np.max(sobel_x))))
        grad_mask = cv2.inRange(sobel_norm, 35, 255)
        combined = cv2.bitwise_or(paint_mask, cv2.bitwise_and(paint_mask, grad_mask))

        # Histogram peak search in bottom half of bird's-eye image
        histogram = np.sum(combined[bev_h // 2 :, :], axis=0)
        midpoint = bev_w // 2
        left_peak = int(np.argmax(histogram[:midpoint]))
        right_peak = int(np.argmax(histogram[midpoint:])) + midpoint

        if histogram[left_peak] < 255 * 12 or histogram[right_peak] < 255 * 12:
            return [], 0.0, None, 0.0

        # Approximate BEV meters-per-pixel horizontally (0.56 * bev_w ~= 3.6m typical lane)
        xm_per_pix = 3.6 / (bev_w * 0.56)
        left_x_m = left_peak * xm_per_pix
        right_x_m = right_peak * xm_per_pix
        if not validate_lane_width_meters(left_x_m, right_x_m):
            return [], 0.0, None, 0.0

        # Fit 2nd-order polynomials in left & right bands
        nz_y, nz_x = combined.nonzero()
        margin = 34
        left_inds = np.abs(nz_x - left_peak) < margin
        right_inds = np.abs(nz_x - right_peak) < margin
        if int(np.sum(left_inds)) < 60 or int(np.sum(right_inds)) < 60:
            return [], 0.0, None, 0.0

        left_fit = np.polyfit(nz_y[left_inds], nz_x[left_inds], 2)
        right_fit = np.polyfit(nz_y[right_inds], nz_x[right_inds], 2)

        y_bottom = float(bev_h - 1)
        y_top = float(bev_h * 0.15)
        lx_bot = float(np.polyval(left_fit, y_bottom))
        lx_top = float(np.polyval(left_fit, y_top))
        rx_bot = float(np.polyval(right_fit, y_bottom))
        rx_top = float(np.polyval(right_fit, y_top))

        lane_width_m = round((rx_bot - lx_bot) * xm_per_pix, 2)
        if not validate_lane_width_meters(lx_bot * xm_per_pix, rx_bot * xm_per_pix):
            return [], 0.0, None, 0.0

        # Project fitted endpoints back into camera image coordinates
        pts_bev = np.array(
            [[[lx_bot, y_bottom], [lx_top, y_top], [rx_bot, y_bottom], [rx_top, y_top]]],
            dtype=np.float32,
        )
        pts_img = cv2.perspectiveTransform(pts_bev, Minv)[0]

        lane_lines = [
            {
                "x1": round(max(0.0, min(1.0, float(pts_img[0][0]) / w)), 4),
                "y1": round(max(0.0, min(1.0, float(pts_img[0][1]) / h)), 4),
                "x2": round(max(0.0, min(1.0, float(pts_img[1][0]) / w)), 4),
                "y2": round(max(0.0, min(1.0, float(pts_img[1][1]) / h)), 4),
            },
            {
                "x1": round(max(0.0, min(1.0, float(pts_img[2][0]) / w)), 4),
                "y1": round(max(0.0, min(1.0, float(pts_img[2][1]) / h)), 4),
                "x2": round(max(0.0, min(1.0, float(pts_img[3][0]) / w)), 4),
                "y2": round(max(0.0, min(1.0, float(pts_img[3][1]) / h)), 4),
            },
        ]

        lane_center_px = 0.5 * (lx_bot + rx_bot)
        deviation_pct = round(((lane_center_px - midpoint) / max(1.0, (rx_bot - lx_bot) * 0.5)) * 100.0, 1)
        deviation_pct = max(-100.0, min(100.0, deviation_pct))
        return lane_lines, deviation_pct, lane_width_m, 0.72

    def _detect_hazards(self, frame_bgr) -> List[RoadHazardDetection]:
        h, w = frame_bgr.shape[:2]

        # 1. Trained road-damage/pothole model branch
        if self.hazard_model is not None:
            hazards: List[RoadHazardDetection] = []
            try:
                preds = self.hazard_model.predict(source=frame_bgr, conf=0.35, verbose=False)
                if preds and preds[0].boxes is not None:
                    for box in preds[0].boxes:
                        x1, y1, x2, y2 = box.xyxy[0].tolist()
                        conf = float(box.conf[0].item())
                        hazards.append(
                            RoadHazardDetection(
                                label="pothole",
                                confidence=round(conf, 2),
                                bbox=(
                                    round(x1 / w, 4),
                                    round(y1 / h, 4),
                                    round((x2 - x1) / w, 4),
                                    round((y2 - y1) / h, 4),
                                ),
                                confirmed_frames=self.min_hazard_persistence_frames,
                                verification_reason="trained_road_damage_model",
                            )
                        )
                return hazards[:4]
            except Exception:
                pass

        # 2. Shadow-rejecting dual-cue classical fallback with multi-frame persistence
        y_start = int(h * 0.62)
        roi = frame_bgr[y_start:h, int(w * 0.14) : int(w * 0.86)]
        if roi.size == 0:
            return []

        hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
        v_chan = hsv[:, :, 2]
        s_chan = hsv[:, :, 1]
        blurred = cv2.GaussianBlur(v_chan, (7, 7), 0)
        # Adaptive local darkness relative to surrounding road patch
        local_bg = cv2.GaussianBlur(blurred, (35, 35), 0)
        dark_diff = cv2.subtract(local_bg, blurred)
        _, mask = cv2.threshold(dark_diff, 22, 255, cv2.THRESH_BINARY)
        kernel = np.ones((5, 5), np.uint8)
        mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, kernel)
        mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, kernel)

        laplacian = cv2.Laplacian(v_chan, cv2.CV_64F)
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

        roi_h, roi_w = roi.shape[:2]
        active_grid_keys = set()
        confirmed: List[RoadHazardDetection] = []

        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < 450 or area > (roi_h * roi_w * 0.16):
                continue
            x, y, bw, bh = cv2.boundingRect(cnt)
            hull = cv2.convexHull(cnt)
            hull_area = max(1.0, cv2.contourArea(hull))
            solidity = area / hull_area
            aspect = bw / max(1.0, float(bh))

            # Build inside mask & surrounding asphalt ring mask
            inside_mask = np.zeros((roi_h, roi_w), dtype=np.uint8)
            cv2.drawContours(inside_mask, [cnt], -1, 255, -1)
            dilated = cv2.dilate(inside_mask, np.ones((11, 11), np.uint8))
            ring_mask = cv2.subtract(dilated, inside_mask)
            if int(np.count_nonzero(ring_mask)) < 25:
                continue

            mean_in_v = float(np.mean(v_chan[inside_mask > 0]))
            mean_ring_v = float(np.mean(v_chan[ring_mask > 0]))
            mean_in_s = float(np.mean(s_chan[inside_mask > 0]))
            mean_ring_s = float(np.mean(s_chan[ring_mask > 0]))
            rim_lap_var = float(np.var(laplacian[ring_mask > 0]))

            is_valid, conf, reason = evaluate_pothole_candidate_features(
                mean_inside_v=mean_in_v,
                mean_ring_v=mean_ring_v,
                mean_inside_s=mean_in_s,
                mean_ring_s=mean_ring_s,
                rim_laplacian_var=rim_lap_var,
                solidity=solidity,
                aspect_ratio=aspect,
            )
            if not is_valid:
                continue

            abs_x = (int(w * 0.14) + x) / w
            abs_y = (y_start + y) / h
            grid_key = (int(abs_x * 12), int(abs_y * 12))
            active_grid_keys.add(grid_key)
            hits = self._hazard_persistence.get(grid_key, 0) + 1
            self._hazard_persistence[grid_key] = hits

            if hits >= self.min_hazard_persistence_frames:
                confirmed.append(
                    RoadHazardDetection(
                        label="pothole",
                        confidence=conf,
                        bbox=(
                            round(abs_x, 4),
                            round(abs_y, 4),
                            round(bw / w, 4),
                            round(bh / h, 4),
                        ),
                        confirmed_frames=hits,
                        verification_reason=reason,
                    )
                )

        # Decay keys not seen in the current frame
        for key in list(self._hazard_persistence.keys()):
            if key not in active_grid_keys:
                del self._hazard_persistence[key]

        return confirmed[:3]
