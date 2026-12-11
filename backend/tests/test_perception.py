import ast
import math
import sys
import unittest
from pathlib import Path

# Ensure /backend is importable when running unittest from workspace root
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from perception.calibration import (
    CameraIntrinsics,
    GroundTruthSample,
    estimate_calibrated_distance,
    evaluate_distance_calibration,
)
from perception.road_scene import (
    RoadScenePipeline,
    evaluate_pothole_candidate_features,
    validate_lane_width_meters,
)
from perception.tracker import (
    MultiObjectTracker,
    RawDetection,
    compute_iou,
    compute_ttc_with_uncertainty,
)


class TestCameraCalibration(unittest.TestCase):
    def test_calibrated_distance_matches_ground_truth_within_uncertainty(self) -> None:
        intrinsics = CameraIntrinsics(
            fx=920.0,
            fy=920.0,
            cx=640.0,
            cy=360.0,
            width=1280,
            height=720,
            camera_height_m=1.32,
            pitch_deg=4.0,
            calibrated=True,
            calibration_source="checkerboard_test",
        )
        # Car at true distance 15m: pinhole height ~ 920*1.5/15 = 92px;
        # ground depression angle = atan(1.32/15) - 4 deg => ray angle = 5.029 - 4.0 = 1.029 deg
        ray_angle = math.atan(1.32 / 15.0) - math.radians(4.0)
        bottom_y = 360.0 + 920.0 * math.tan(ray_angle)

        est = estimate_calibrated_distance(
            label="car",
            box_height_px=92.0,
            box_bottom_y_px=bottom_y,
            intrinsics=intrinsics,
        )
        self.assertEqual(est.calibration_status, "calibrated")
        self.assertEqual(est.method, "pinhole_ground_plane_fusion")
        self.assertAlmostEqual(est.distance_m, 15.0, delta=0.8)
        self.assertGreater(est.uncertainty_m, 0.25)

    def test_uncalibrated_camera_reports_higher_uncertainty(self) -> None:
        cal = CameraIntrinsics(calibrated=True)
        uncal = CameraIntrinsics(calibrated=False)
        est_cal = estimate_calibrated_distance("car", 80.0, 480.0, cal)
        est_uncal = estimate_calibrated_distance("car", 80.0, 480.0, uncal)
        self.assertEqual(est_uncal.calibration_status, "uncalibrated_approx")
        self.assertGreater(est_uncal.uncertainty_m, est_cal.uncertainty_m)

    def test_ground_truth_benchmark_computes_rmse_and_pass_flag(self) -> None:
        intrinsics = CameraIntrinsics(calibrated=True)
        samples = []
        for dist in (10.0, 18.0, 28.0):
            bh = (920.0 * 1.50) / dist
            ray_angle = math.atan(1.32 / dist) - math.radians(4.0)
            by = 360.0 + 920.0 * math.tan(ray_angle)
            samples.append(GroundTruthSample("car", bh, by, dist))

        report = evaluate_distance_calibration(samples, intrinsics, max_acceptable_rmse_m=1.5)
        self.assertEqual(report["sampleCount"], 3)
        self.assertTrue(report["calibrationPassed"])
        self.assertLess(report["rmseMeters"], 1.0)


class TestMultiObjectTracker(unittest.TestCase):
    def test_tracker_maintains_id_and_estimates_closing_velocity_and_ttc(self) -> None:
        tracker = MultiObjectTracker()
        # Simulate car closing from 26m -> 21m -> 16m -> 11m at 10 m/s (0.5s intervals)
        distances = [26.0, 21.0, 16.0, 11.0]
        last_tracks = []
        for step, dist in enumerate(distances):
            det = RawDetection(
                label="car",
                category="vehicle",
                confidence=0.92,
                bbox=(0.42, 0.45, 0.16, 0.20),
                distance_m=dist,
                distance_uncertainty_m=0.8,
                calibration_status="calibrated",
                distance_method="pinhole_ground_plane_fusion",
            )
            last_tracks = tracker.update([det], timestamp_s=100.0 + step * 0.5)

        self.assertEqual(len(last_tracks), 1)
        trk = last_tracks[0]
        self.assertEqual(trk.track_id, "trk-1")
        self.assertEqual(trk.tracked_frames, 4)
        self.assertGreater(trk.relative_velocity_mps, 5.0)
        self.assertIsNotNone(trk.ttc_seconds)
        self.assertIsNotNone(trk.ttc_uncertainty_seconds)
        self.assertGreater(trk.ttc_uncertainty_seconds or 0.0, 0.0)

    def test_ttc_none_when_object_receding(self) -> None:
        ttc, sigma = compute_ttc_with_uncertainty(15.0, 1.0, -3.5, 0.5)
        self.assertIsNone(ttc)
        self.assertIsNone(sigma)

    def test_iou_computation(self) -> None:
        self.assertAlmostEqual(compute_iou((0, 0, 0.5, 0.5), (0, 0, 0.5, 0.5)), 1.0)
        self.assertAlmostEqual(compute_iou((0, 0, 0.2, 0.2), (0.5, 0.5, 0.2, 0.2)), 0.0)


class TestRoadSceneVerification(unittest.TestCase):
    def test_rejects_smooth_road_shadow_as_pothole(self) -> None:
        # Dark patch with smooth rim (low Laplacian variance) and higher saturation shift = shadow
        is_valid, conf, reason = evaluate_pothole_candidate_features(
            mean_inside_v=60.0,
            mean_ring_v=110.0,
            mean_inside_s=75.0,
            mean_ring_s=35.0,
            rim_laplacian_var=28.0,
            solidity=0.85,
            aspect_ratio=1.4,
        )
        self.assertFalse(is_valid)
        self.assertEqual(conf, 0.0)
        self.assertEqual(reason, "rejected_smooth_shadow_or_tar")

    def test_accepts_rough_cracked_pothole_cavity(self) -> None:
        is_valid, conf, reason = evaluate_pothole_candidate_features(
            mean_inside_v=48.0,
            mean_ring_v=108.0,
            mean_inside_s=32.0,
            mean_ring_s=26.0,
            rim_laplacian_var=210.0,
            solidity=0.78,
            aspect_ratio=1.6,
        )
        self.assertTrue(is_valid)
        self.assertGreater(conf, 0.65)
        self.assertEqual(reason, "verified_rough_cavity")

    def test_lane_width_consistency_gate(self) -> None:
        self.assertTrue(validate_lane_width_meters(1.0, 4.5))  # 3.5m standard lane
        self.assertFalse(validate_lane_width_meters(1.0, 2.2))  # 1.2m too narrow (curb/crack)
        self.assertFalse(validate_lane_width_meters(0.5, 6.5))  # 6.0m too wide

    def test_deterministic_classical_pipeline_has_no_ml_dependencies(self) -> None:
        pipeline = RoadScenePipeline()
        desc = pipeline.describe()
        self.assertEqual(desc["lanePipelineMode"], "classical_ipm_poly")
        self.assertEqual(desc["hazardPipelineMode"], "classical_shadow_rejected")

        for rel_path in ("main.py", "perception/road_scene.py"):
            src = (BACKEND_DIR / rel_path).read_text(encoding="utf-8")
            tree = ast.parse(src)
            imported = []
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imported.extend(alias.name for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imported.append(node.module)
            self.assertFalse(
                any("ultralytics" in mod.lower() or "yolo" in mod.lower() or "torch" in mod.lower() for mod in imported),
                f"Unexpected ML import in {rel_path}: {imported}",
            )


if __name__ == "__main__":
    unittest.main()
