"""Multi-frame IoU + constant-velocity alpha-beta object tracker.

Associates consecutive camera detections into persistent tracks, filters range and
closing velocity, and computes time-to-collision (TTC) with propagated uncertainty.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple


@dataclass
class RawDetection:
    label: str
    category: str
    confidence: float
    bbox: Tuple[float, float, float, float]  # x, y, w, h (normalized 0..1)
    distance_m: float
    distance_uncertainty_m: float
    calibration_status: str
    distance_method: str
    extra: Dict[str, Any] = field(default_factory=dict)


@dataclass
class TrackedDetection:
    track_id: str
    label: str
    category: str
    confidence: float
    bbox: Tuple[float, float, float, float]
    distance_m: float
    distance_uncertainty_m: float
    relative_velocity_mps: float  # positive = approaching ego vehicle
    relative_speed_kmh: float
    velocity_uncertainty_mps: float
    ttc_seconds: Optional[float]
    ttc_uncertainty_seconds: Optional[float]
    tracked_frames: int
    calibration_status: str
    distance_method: str
    confirmed: bool = False
    occluded: bool = False
    movement_direction: str = "stationary"
    tracking_duration_s: float = 0.0
    last_seen_at_s: float = 0.0
    tracking_confidence: float = 0.45
    extra: Dict[str, Any] = field(default_factory=dict)


@dataclass
class _TrackState:
    track_id: str
    label: str
    category: str
    bbox: Tuple[float, float, float, float]
    distance_m: float
    distance_uncertainty_m: float
    velocity_mps: float  # positive = closing toward ego camera
    velocity_uncertainty_mps: float
    first_seen_s: float
    last_timestamp_s: float
    hits: int = 1
    missed: int = 0


def compute_iou(
    box_a: Tuple[float, float, float, float],
    box_b: Tuple[float, float, float, float],
) -> float:
    ax1, ay1, aw, ah = box_a
    bx1, by1, bw, bh = box_b
    ax2, ay2 = ax1 + max(0.0, aw), ay1 + max(0.0, ah)
    bx2, by2 = bx1 + max(0.0, bw), by1 + max(0.0, bh)

    ix1 = max(ax1, bx1)
    iy1 = max(ay1, by1)
    ix2 = min(ax2, bx2)
    iy2 = min(ay2, by2)
    inter_w = max(0.0, ix2 - ix1)
    inter_h = max(0.0, iy2 - iy1)
    inter_area = inter_w * inter_h
    if inter_area <= 0.0:
        return 0.0

    area_a = max(0.0, aw) * max(0.0, ah)
    area_b = max(0.0, bw) * max(0.0, bh)
    union = area_a + area_b - inter_area
    return inter_area / union if union > 1e-9 else 0.0


def compute_ttc_with_uncertainty(
    distance_m: float,
    distance_uncertainty_m: float,
    closing_velocity_mps: float,
    velocity_uncertainty_mps: float,
) -> Tuple[Optional[float], Optional[float]]:
    """Compute TTC = Z / v_closing and propagate 1-sigma uncertainty via first-order Taylor expansion."""
    # Only compute TTC when object is meaningfully closing (> 0.6 m/s ~ 2.2 km/h)
    if closing_velocity_mps <= 0.6 or distance_m <= 0.0:
        return None, None

    ttc = distance_m / closing_velocity_mps
    if ttc > 30.0:
        return None, None

    # sigma_TTC = TTC * sqrt((sigma_Z / Z)^2 + (sigma_v / v)^2)
    rel_z = distance_uncertainty_m / max(0.25, distance_m)
    rel_v = velocity_uncertainty_mps / max(0.25, closing_velocity_mps)
    sigma_ttc = ttc * math.sqrt(rel_z * rel_z + rel_v * rel_v)
    return round(ttc, 2), round(min(15.0, max(0.1, sigma_ttc)), 2)


class MultiObjectTracker:
    """Greedy IoU + class-consistent alpha-beta tracker for monocular perception frames."""

    def __init__(
        self,
        iou_threshold: float = 0.25,
        max_missed_frames: int = 4,
        alpha: float = 0.55,
        beta: float = 0.28,
    ) -> None:
        self.iou_threshold = iou_threshold
        self.max_missed_frames = max_missed_frames
        self.alpha = alpha
        self.beta = beta
        self._tracks: Dict[str, _TrackState] = {}
        self._next_id = 1

    def reset(self) -> None:
        self._tracks.clear()
        self._next_id = 1

    def update(
        self,
        detections: List[RawDetection],
        timestamp_s: float,
    ) -> List[TrackedDetection]:
        unmatched_tracks = set(self._tracks.keys())
        matched_pairs: List[Tuple[str, int]] = []

        # Score candidate (track, detection) matches by IoU + center proximity for same label
        candidates: List[Tuple[float, str, int]] = []
        for track_id, tr in self._tracks.items():
            for idx, det in enumerate(detections):
                if det.label != tr.label:
                    continue
                iou = compute_iou(tr.bbox, det.bbox)
                if iou >= self.iou_threshold:
                    candidates.append((iou, track_id, idx))

        candidates.sort(key=lambda item: item[0], reverse=True)
        used_dets = set()
        for _score, track_id, det_idx in candidates:
            if track_id in unmatched_tracks and det_idx not in used_dets:
                matched_pairs.append((track_id, det_idx))
                unmatched_tracks.remove(track_id)
                used_dets.add(det_idx)

        results: List[TrackedDetection] = []

        # Update matched tracks using alpha-beta filter on distance & closing velocity
        for track_id, det_idx in matched_pairs:
            det = detections[det_idx]
            tr = self._tracks[track_id]
            dt = max(0.03, min(1.5, timestamp_s - tr.last_timestamp_s))

            # Predict expected distance based on prior closing velocity
            predicted_distance = max(0.5, tr.distance_m - tr.velocity_mps * dt)
            residual_m = det.distance_m - predicted_distance

            # Alpha-beta state update (negative residual means object moved closer than predicted)
            filtered_distance = max(0.5, predicted_distance + self.alpha * residual_m)
            instantaneous_closing_v = (tr.distance_m - det.distance_m) / dt
            filtered_velocity = tr.velocity_mps - (self.beta / dt) * residual_m
            # Clamp unreasonable monocular spikes while preserving real braking/approach dynamics
            filtered_velocity = max(-40.0, min(55.0, 0.65 * filtered_velocity + 0.35 * instantaneous_closing_v))

            # Velocity uncertainty improves with tracked frame count & smaller distance uncertainty
            meas_v_sigma = math.hypot(det.distance_uncertainty_m, tr.distance_uncertainty_m) / max(0.15, dt)
            smoothed_v_sigma = max(0.35, min(12.0, meas_v_sigma / math.sqrt(max(1, tr.hits))))
            fused_dist_sigma = max(0.2, min(det.distance_uncertainty_m, 0.7 * det.distance_uncertainty_m + 0.3 * tr.distance_uncertainty_m))

            prev_cx = tr.bbox[0] + tr.bbox[2] * 0.5
            new_cx = det.bbox[0] + det.bbox[2] * 0.5
            lat_rate = (new_cx - prev_cx) / dt
            if abs(filtered_velocity) >= 0.75:
                move_dir = "approaching" if filtered_velocity > 0 else "receding"
            elif lat_rate <= -0.05:
                move_dir = "crossing_left"
            elif lat_rate >= 0.05:
                move_dir = "crossing_right"
            else:
                move_dir = "stationary"

            tracking_duration_s = round(max(0.0, timestamp_s - tr.first_seen_s), 2)
            tracking_conf = round(min(0.99, 0.42 + 0.1 * min(5, tr.hits) + 0.12 * det.confidence), 2)

            tr.bbox = det.bbox
            tr.distance_m = filtered_distance
            tr.distance_uncertainty_m = fused_dist_sigma
            tr.velocity_mps = filtered_velocity
            tr.velocity_uncertainty_mps = smoothed_v_sigma
            tr.last_timestamp_s = timestamp_s
            tr.hits += 1
            tr.missed = 0

            ttc, ttc_unc = (
                compute_ttc_with_uncertainty(
                    filtered_distance,
                    fused_dist_sigma,
                    filtered_velocity,
                    smoothed_v_sigma,
                )
                if tr.hits >= 2
                else (None, None)
            )

            results.append(
                TrackedDetection(
                    track_id=track_id,
                    label=det.label,
                    category=det.category,
                    confidence=det.confidence,
                    bbox=det.bbox,
                    distance_m=round(filtered_distance, 2),
                    distance_uncertainty_m=round(fused_dist_sigma, 2),
                    relative_velocity_mps=round(filtered_velocity, 2),
                    relative_speed_kmh=round(filtered_velocity * 3.6, 1),
                    velocity_uncertainty_mps=round(smoothed_v_sigma, 2),
                    ttc_seconds=ttc,
                    ttc_uncertainty_seconds=ttc_unc,
                    tracked_frames=tr.hits,
                    calibration_status=det.calibration_status,
                    distance_method=det.distance_method,
                    confirmed=tr.hits >= 2,
                    occluded=False,
                    movement_direction=move_dir,
                    tracking_duration_s=tracking_duration_s,
                    last_seen_at_s=timestamp_s,
                    tracking_confidence=tracking_conf,
                    extra=dict(det.extra),
                )
            )

        # Spawn new tracks for unmatched detections
        for idx, det in enumerate(detections):
            if idx in used_dets:
                continue
            track_id = f"trk-{self._next_id}"
            self._next_id += 1
            self._tracks[track_id] = _TrackState(
                track_id=track_id,
                label=det.label,
                category=det.category,
                bbox=det.bbox,
                distance_m=det.distance_m,
                distance_uncertainty_m=det.distance_uncertainty_m,
                velocity_mps=0.0,
                velocity_uncertainty_mps=2.5,
                first_seen_s=timestamp_s,
                last_timestamp_s=timestamp_s,
                hits=1,
                missed=0,
            )
            results.append(
                TrackedDetection(
                    track_id=track_id,
                    label=det.label,
                    category=det.category,
                    confidence=det.confidence,
                    bbox=det.bbox,
                    distance_m=round(det.distance_m, 2),
                    distance_uncertainty_m=round(det.distance_uncertainty_m, 2),
                    relative_velocity_mps=0.0,
                    relative_speed_kmh=0.0,
                    velocity_uncertainty_mps=2.5,
                    ttc_seconds=None,
                    ttc_uncertainty_seconds=None,
                    tracked_frames=1,
                    calibration_status=det.calibration_status,
                    distance_method=det.distance_method,
                    confirmed=False,
                    occluded=False,
                    movement_direction="stationary",
                    tracking_duration_s=0.0,
                    last_seen_at_s=timestamp_s,
                    tracking_confidence=round(0.38 + 0.15 * det.confidence, 2),
                    extra=dict(det.extra),
                )
            )

        # Coast briefly through short occlusions on confirmed tracks, then age out stale tracks
        for stale_id in list(unmatched_tracks):
            tr = self._tracks[stale_id]
            tr.missed += 1
            if tr.missed <= 2 and tr.hits >= 2:
                dt_coast = max(0.05, min(1.0, timestamp_s - tr.last_timestamp_s))
                pred_dist = max(0.8, tr.distance_m - tr.velocity_mps * dt_coast)
                results.append(
                    TrackedDetection(
                        track_id=tr.track_id,
                        label=tr.label,
                        category=tr.category,
                        confidence=0.48,
                        bbox=tr.bbox,
                        distance_m=round(pred_dist, 2),
                        distance_uncertainty_m=round(min(8.0, tr.distance_uncertainty_m * 1.25), 2),
                        relative_velocity_mps=round(tr.velocity_mps, 2),
                        relative_speed_kmh=round(tr.velocity_mps * 3.6, 1),
                        velocity_uncertainty_mps=round(tr.velocity_uncertainty_mps, 2),
                        ttc_seconds=None,
                        ttc_uncertainty_seconds=None,
                        tracked_frames=tr.hits,
                        calibration_status="coasting",
                        distance_method="occlusion_velocity_prediction",
                        confirmed=True,
                        occluded=True,
                    )
                )
            elif tr.missed > self.max_missed_frames:
                del self._tracks[stale_id]

        results.sort(key=lambda item: item.distance_m)
        return results


_ADJACENT_OVERLAP_CAMERAS: Dict[str, Tuple[str, ...]] = {
    "front_main": ("front_wide", "front_tele", "left_pillar", "right_pillar"),
    "front_wide": ("front_main", "left_pillar", "right_pillar"),
    "front_tele": ("front_main",),
    "left_pillar": ("front_main", "front_wide", "left_repeater"),
    "right_pillar": ("front_main", "front_wide", "right_repeater"),
    "rear_main": ("left_repeater", "right_repeater"),
    "left_repeater": ("left_pillar", "rear_main"),
    "right_repeater": ("right_pillar", "rear_main"),
}


def associate_tracks_across_cameras(
    tracks_by_camera: Dict[str, List[TrackedDetection]],
    max_distance_delta_m: float = 3.5,
) -> List[Dict[str, object]]:
    """Link matching object tracks observed simultaneously across overlapping adjacent cameras."""
    associations: List[Dict[str, object]] = []
    cam_keys = sorted(tracks_by_camera.keys())
    for i, cam_a in enumerate(cam_keys):
        adj = _ADJACENT_OVERLAP_CAMERAS.get(cam_a, ())
        for cam_b in cam_keys[i + 1 :]:
            if cam_b not in adj:
                continue
            for ta in tracks_by_camera[cam_a]:
                for tb in tracks_by_camera[cam_b]:
                    if ta.label != tb.label:
                        continue
                    delta_d = abs(ta.distance_m - tb.distance_m)
                    if delta_d <= max_distance_delta_m:
                        associations.append(
                            {
                                "globalId": f"xtrk-{ta.track_id}-{tb.track_id}",
                                "label": ta.label,
                                "cameraA": cam_a,
                                "trackIdA": ta.track_id,
                                "cameraB": cam_b,
                                "trackIdB": tb.track_id,
                                "distanceDeltaM": round(delta_d, 2),
                            }
                        )
    return associations

