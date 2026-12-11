import ast
import sys
import time
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from perception.anpr import (
    GLYPH_TEMPLATES_5X7,
    hash_plate_privacy_token,
    mask_plate_number,
    recognize_character_bitmaps,
    validate_indian_plate,
    verify_plate_privacy_token,
)
from perception.calibration import CameraIntrinsics
from perception.camera_manager import (
    CANONICAL_CAMERA_POSITIONS,
    BoundedFrameQueue,
    MultiCameraManager,
)
from perception.classical_detector import classify_contour_geometry, evaluate_hsv_signal_counts
from perception.depth_estimator import compute_stereo_distance_from_disparity, estimate_object_depth
from perception.gnss_adapter import HardwareGnssAdapter, parse_nmea_sentence, verify_nmea_checksum
from perception.hardware_hal import probe_hardware_hal
from perception.local_ai_detector import (
    LOCAL_AI_MODEL_REGISTRY,
    LocalRoadPerceptionManager,
    normalize_perception_class,
    select_local_compute_device,
)
from perception.tracker import MultiObjectTracker, RawDetection, associate_tracks_across_cameras
from perception.traffic_metrics import TrafficMetricInput, compute_camera_traffic_metrics


def _nmea_with_checksum(raw: str) -> str:
    body = raw.lstrip("$")
    xor = 0
    for ch in body:
        xor ^= ord(ch)
    return f"{raw}*{xor:02X}"


class TestPhase2To8Python(unittest.TestCase):
    def test_nine_cameras_bounded_queue_sync_and_honest_hw_absence(self) -> None:
        self.assertEqual(len(CANONICAL_CAMERA_POSITIONS), 9)
        q = BoundedFrameQueue(maxsize=2)
        from perception.camera_manager import FramePacket

        q.push(FramePacket("front_main", 1, 1.0, 640, 360))
        q.push(FramePacket("front_main", 2, 1.1, 640, 360))
        q.push(FramePacket("front_main", 3, 1.2, 640, 360))
        self.assertEqual(q.stats()["droppedFrames"], 1)
        self.assertEqual(q.peek_latest().seq, 3)

        mgr = MultiCameraManager(max_sync_skew_ms=100.0)
        slot_res = mgr.bind_slot("front_main", adapter_type="opencv_hardware", device_index=0)
        # In container without physical camera / cv2, must report hardware_unavailable honestly
        self.assertIn(slot_res["status"], ("hardware_unavailable", "connected"))

        mgr.push_frame("front_main", None, 640, 360, timestamp_s=100.0, latency_ms=11.0)
        mgr.push_frame("front_wide", None, 640, 360, timestamp_s=100.04, latency_ms=12.0)
        mgr.push_frame("rear_main", None, 640, 360, timestamp_s=100.40, latency_ms=10.0)
        bundle = mgr.collect_synchronized_bundle("front_main")
        self.assertIsNotNone(bundle)
        self.assertIn("front_wide", bundle["matchedPositions"])
        self.assertIn("rear_main", bundle["outOfSyncPositions"])

        # Future-skew rejection, out-of-order guard, disconnect, bounded reconnect, shutdown
        with self.assertRaises(ValueError):
            mgr.push_frame("front_main", None, 640, 360, timestamp_s=time.time() + 30.0)

        out_order = mgr.push_frame("front_main", None, 640, 360, timestamp_s=99.5)
        self.assertEqual(out_order["outOfOrderFrames"], 1)

        disc = mgr.mark_disconnected("front_main", "Cable lost")
        self.assertEqual(disc["status"], "disconnected")
        self.assertTrue(mgr.schedule_reconnect("front_main", max_attempts=2)["allowed"])
        self.assertTrue(mgr.schedule_reconnect("front_main", max_attempts=2)["allowed"])
        r3 = mgr.schedule_reconnect("front_main", max_attempts=2)
        self.assertFalse(r3["allowed"])
        self.assertEqual(r3["slot"]["status"], "error")
        mgr.shutdown()
        self.assertEqual(mgr.slots["front_main"].status, "standby")

    def test_classical_contour_classifier_tracker_and_unknown_fallback(self) -> None:
        intr = CameraIntrinsics(calibrated=True)
        car_res = classify_contour_geometry(0.18, 0.12, 0.72, 0.7, intr)
        self.assertEqual(car_res[0], "car")

        ped_res = classify_contour_geometry(0.06, 0.18, 0.78, 0.65, intr)
        self.assertEqual(ped_res[0], "pedestrian")

        unknown_res = classify_contour_geometry(0.55, 0.04, 0.65, 0.7, intr)
        self.assertEqual(unknown_res[0], "unknown_object")

        sig = evaluate_hsv_signal_counts(45, 2, 0, 2000)
        self.assertIsNotNone(sig)
        self.assertEqual(sig[0], "red")

        tracker = MultiObjectTracker()
        det = RawDetection(
            label="car",
            category="vehicle",
            confidence=0.85,
            bbox=(0.4, 0.5, 0.18, 0.12),
            distance_m=22.0,
            distance_uncertainty_m=1.1,
            calibration_status="calibrated",
            distance_method="pinhole_ground",
            extra={"lane": 0},
        )
        t1 = tracker.update([det], 10.0)
        self.assertFalse(t1[0].confirmed)
        self.assertEqual(t1[0].extra.get("lane"), 0)
        t2 = tracker.update([RawDetection("car", "vehicle", 0.87, (0.4, 0.5, 0.18, 0.12), 19.0, 1.0, "calibrated", "pinhole_ground", {"lane": 0})], 10.5)
        self.assertTrue(t2[0].confirmed)
        coast = tracker.update([], 11.0)
        self.assertEqual(len(coast), 1)
        self.assertTrue(coast[0].occluded)
        self.assertTrue(coast[0].confirmed)

    def test_non_neural_anpr_indian_validation_hmac_rotation_and_privacy(self) -> None:
        self.assertTrue(validate_indian_plate("MH12DE1433").valid)
        self.assertTrue(validate_indian_plate("23BH1234AB").valid)
        self.assertFalse(validate_indian_plate("XX99AB1234").valid)
        self.assertEqual(mask_plate_number("GJ05AB1234"), "GJ05••••34")

        old_key = b"tesla360-python-old-secret-01"
        new_key = b"tesla360-python-new-secret-02"
        tok = hash_plate_privacy_token("GJ05AB1234", key_override=old_key)
        self.assertTrue(tok.startswith("hmac-"))
        self.assertTrue(verify_plate_privacy_token("GJ05AB1234", tok, key_override=new_key, previous_key_override=old_key))
        self.assertFalse(verify_plate_privacy_token("MH12DE1433", tok, key_override=new_key, previous_key_override=old_key))

        bitmaps = [
            [1 if c == "1" else 0 for c in GLYPH_TEMPLATES_5X7[ch]]
            for ch in "GJ05AB1234"
        ]
        res = recognize_character_bitmaps(bitmaps)
        self.assertTrue(res.readable)
        self.assertEqual(res.masked_plate, "GJ05••••34")
        self.assertFalse(res.raw_crop_stored)
        self.assertIsNotNone(res.privacy_token)
        self.assertTrue(res.privacy_token.startswith("hmac-"))

        fallback = recognize_character_bitmaps([[0] * 35])
        self.assertFalse(fallback.readable)
        self.assertEqual(fallback.display_text, "Number plate not readable.")

    def test_gnss_nmea_parser_null_island_and_disconnected_hardware(self) -> None:
        gga = _nmea_with_checksum(
            "$GPGGA,092725.00,2111.5440,N,07246.5300,E,1,08,0.9,14.2,M,-65.0,M,,"
        )
        self.assertTrue(verify_nmea_checksum(gga))
        fix = parse_nmea_sentence(gga)
        self.assertTrue(fix.valid)
        self.assertAlmostEqual(fix.lat or 0.0, 21.1924, delta=0.001)
        self.assertAlmostEqual(fix.lng or 0.0, 72.7755, delta=0.001)

        self.assertAlmostEqual(fix.altitude_m or 0.0, 14.2, delta=0.1)

        # Reject Null-Island (0,0) uninitialized receiver fixes even with fix_quality=1
        null_gga = _nmea_with_checksum(
            "$GPGGA,092725.00,0000.0000,N,00000.0000,E,1,04,1.2,0.0,M,0.0,M,,"
        )
        null_fix = parse_nmea_sentence(null_gga)
        self.assertFalse(null_fix.valid)
        self.assertIn("Null-island", null_fix.error or "")

        adapter = HardwareGnssAdapter(serial_device="/dev/nonexistent_gnss_999")
        status = adapter.attempt_reconnect(max_attempts=2, base_delay_s=0.01)
        self.assertFalse(status["connected"])
        self.assertEqual(status["status"], "disconnected")

    def test_traffic_metrics_speed_and_provenance_fields(self) -> None:
        uncal = compute_camera_traffic_metrics(
            [
                TrafficMetricInput("car", (0.3, 0.5, 0.2, 0.2), 14.0, 2.0, 4, "uncalibrated_approx"),
                TrafficMetricInput("scooter", (0.5, 0.55, 0.08, 0.14), 11.0, 1.0, 3, "uncalibrated_approx"),
            ],
            ego_speed_mps=10.0,
        )
        self.assertFalse(uncal["speedAvailable"])
        self.assertEqual(uncal["vehicleCount"], 2)
        self.assertEqual(uncal["countsByClass"]["scooter"], 1)
        self.assertEqual(uncal["provenance"], "Camera-Estimated")
        self.assertIsNone(uncal["estimatedTrafficSpeedKmh"])
        self.assertEqual(uncal["source"], "classical_camera_cv")
        self.assertEqual(uncal["freshness"], "live")
        self.assertTrue(bool(uncal["timestampIso"]))

        cal = compute_camera_traffic_metrics(
            [TrafficMetricInput("car", (0.3, 0.5, 0.2, 0.2), 14.0, 2.0, 4, "calibrated")],
            ego_speed_mps=10.0,
        )
        self.assertTrue(cal["speedAvailable"])
        self.assertAlmostEqual(cal["estimatedTrafficSpeedKmh"], 28.8, delta=0.2)
        self.assertEqual(cal["dataStatus"], "live_camera")
        self.assertGreater(cal["confidence"], 0.7)

    def test_local_ai_detector_depth_hal_and_cross_camera_tracking(self) -> None:
        self.assertEqual(normalize_perception_class("person", 0.85), ("pedestrian", "vulnerable_user"))
        self.assertEqual(normalize_perception_class("scooter", 0.80), ("scooter", "vehicle"))
        self.assertEqual(normalize_perception_class("car", 0.20), ("unknown_object", "unknown"))
        self.assertIn(select_local_compute_device("cpu"), ("cpu",))
        self.assertGreaterEqual(len(LOCAL_AI_MODEL_REGISTRY), 2)

        mgr = LocalRoadPerceptionManager(preferred_device="cpu")
        st = mgr.status().to_dict()
        self.assertEqual(st["externalApiKeysRequired"], False)

        # Stereo disparity math + unavailable fallback
        stereo_ok = compute_stereo_distance_from_disparity(focal_px=900.0, baseline_m=0.12, disparity_px=9.0)
        self.assertTrue(stereo_ok.available)
        self.assertAlmostEqual(stereo_ok.distance_m or 0.0, 12.0, delta=0.1)
        self.assertEqual(stereo_ok.depth_source, "stereo_disparity")

        mono_cal = estimate_object_depth(
            "scooter",
            (0.4, 0.5, 0.08, 0.16),
            CameraIntrinsics(calibrated=True),
            frame_width=1280,
            frame_height=720,
        )
        self.assertTrue(mono_cal.available)
        self.assertEqual(mono_cal.depth_source, "monocular_calibrated")

        hal = probe_hardware_hal()
        self.assertTrue(hal["zeroExternalApiKeys"])
        self.assertFalse(hal["autoActuationAllowed"])

        # Cross-camera overlapping track association
        tr_front = MultiObjectTracker()
        t_res = tr_front.update(
            [RawDetection("car", "vehicle", 0.9, (0.4, 0.5, 0.15, 0.12), 18.0, 0.8, "calibrated", "pinhole_ground")],
            10.0,
        )
        t_res2 = tr_front.update(
            [RawDetection("car", "vehicle", 0.91, (0.4, 0.5, 0.15, 0.12), 15.0, 0.8, "calibrated", "pinhole_ground")],
            10.5,
        )
        self.assertEqual(t_res2[0].movement_direction, "approaching")
        self.assertGreater(t_res2[0].tracking_confidence, t_res[0].tracking_confidence)

        xlinks = associate_tracks_across_cameras({"front_main": t_res2, "front_wide": t_res2})
        self.assertEqual(len(xlinks), 1)
        self.assertEqual(xlinks[0]["cameraA"], "front_main")

    def test_zero_paid_external_cloud_api_imports_in_backend_python(self) -> None:
        forbidden_cloud = ("google.generativeai", "gemini", "openai", "anthropic", "googlemaps", "boto3")
        for py_file in BACKEND_DIR.rglob("*.py"):
            tree = ast.parse(py_file.read_text(encoding="utf-8"))
            imported = []
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imported.extend(alias.name.lower() for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imported.append(node.module.lower())
            for mod in imported:
                for bad in forbidden_cloud:
                    self.assertNotIn(bad, mod, f"Forbidden paid/cloud SDK import '{mod}' in {py_file}")


if __name__ == "__main__":
    unittest.main()
