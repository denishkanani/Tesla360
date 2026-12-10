"""Consolidated Tesla360 computer vision perception package.

Combines camera intrinsic calibration, multi-frame object tracking with
relative velocity & TTC uncertainty propagation, and a model-first road-scene
pipeline for lane geometry and shadow-rejected pothole verification.
"""

from .calibration import (
    CameraIntrinsics,
    DistanceEstimate,
    GroundTruthSample,
    evaluate_distance_calibration,
    estimate_calibrated_distance,
)
from .tracker import MultiObjectTracker, TrackedDetection
from .road_scene import RoadScenePipeline, RoadSceneResult

__all__ = [
    "CameraIntrinsics",
    "DistanceEstimate",
    "GroundTruthSample",
    "evaluate_distance_calibration",
    "estimate_calibrated_distance",
    "MultiObjectTracker",
    "TrackedDetection",
    "RoadScenePipeline",
    "RoadSceneResult",
]
