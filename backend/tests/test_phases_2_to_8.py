import ast
import sys
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from perception.anpr import (
    GLYPH_TEMPLATES_5X7,
    mask_plate_number,
    recognize_character_bitmaps,
    validate_indian_plate,
)
from perception.calibration import CameraIntrinsics
from perception.camera_manager import (
    CANONICAL_CAMERA_POSITIONS,
    BoundedFrameQueue,
    MultiCameraManager,
)
from perception.classical_detector import classify_contour_geometry, evaluate_hsv_signal_counts
from perception.gnss_adapter import HardwareGnssAdapter, parse_nmea_sentence, verify_nmea_checksum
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

    def test_classical_contour_classifier_and_unknown_fallback(self) -> None:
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

    def test_non_neural_anpr_indian_validation_and_privacy(self) -> None:
        self.assertTrue(validate_indian_plate("MH12DE1433").valid)
        self.assertTrue(validate_indian_plate("23BH1234AB").valid)
        self.assertFalse(validate_indian_plate("XX99AB1234").valid)
        self.assertEqual(mask_plate_number("GJ05AB1234"), "GJ05••••34")

        bitmaps = [
            [1 if c == "1" else 0 for c in GLYPH_TEMPLATES_5X7[ch]]
            for ch in "GJ05AB1234"
        ]
        res = recognize_character_bitmaps(bitmaps)
        self.assertTrue(res.readable)
        self.assertEqual(res.masked_plate, "GJ05••••34")
        self.assertFalse(res.raw_crop_stored)

        fallback = recognize_character_bitmaps([[0] * 35])
        self.assertFalse(fallback.readable)
        self.assertEqual(fallback.display_text, "Unreadable Plate")

    def test_gnss_nmea_parser_and_disconnected_hardware(self) -> None:
        gga = _nmea_with_checksum(
            "$GPGGA,092725.00,2111.5440,N,07246.5300,E,1,08,0.9,14.2,M,-65.0,M,,"
        )
        self.assertTrue(verify_nmea_checksum(gga))
        fix = parse_nmea_sentence(gga)
        self.assertTrue(fix.valid)
        self.assertAlmostEqual(fix.lat or 0.0, 21.1924, delta=0.001)
        self.assertAlmostEqual(fix.lng or 0.0, 72.7755, delta=0.001)

        adapter = HardwareGnssAdapter(serial_device="/dev/nonexistent_gnss_999")
        status = adapter.probe_status()
        self.assertFalse(status["connected"])
        self.assertEqual(status["status"], "disconnected")

    def test_traffic_metrics_speed_requires_calibration_and_multi_frame_track(self) -> None:
        uncal = compute_camera_traffic_metrics(
            [TrafficMetricInput("car", (0.3, 0.5, 0.2, 0.2), 14.0, 2.0, 4, "uncalibrated_approx")],
            ego_speed_mps=10.0,
        )
        self.assertFalse(uncal["speedAvailable"])
        self.assertIsNone(uncal["estimatedTrafficSpeedKmh"])

        cal = compute_camera_traffic_metrics(
            [TrafficMetricInput("car", (0.3, 0.5, 0.2, 0.2), 14.0, 2.0, 4, "calibrated")],
            ego_speed_mps=10.0,
        )
        self.assertTrue(cal["speedAvailable"])
        self.assertAlmostEqual(cal["estimatedTrafficSpeedKmh"], 28.8, delta=0.2)

    def test_zero_ai_or_ml_imports_across_all_backend_python_modules(self) -> None:
        forbidden = ("ultralytics", "yolo", "torch", "tensorflow", "gemini", "google.generativeai", "easyocr", "paddleocr")
        for py_file in BACKEND_DIR.rglob("*.py"):
            tree = ast.parse(py_file.read_text(encoding="utf-8"))
            imported = []
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imported.extend(alias.name.lower() for alias in node.names)
                elif isinstance(node, ast.ImportFrom) and node.module:
                    imported.append(node.module.lower())
            for mod in imported:
                for bad in forbidden:
                    self.assertNotIn(bad, mod, f"Forbidden AI/ML import '{mod}' in {py_file}")


if __name__ == "__main__":
    unittest.main()
