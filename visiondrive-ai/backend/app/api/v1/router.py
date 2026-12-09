"""Version 1 API router aggregating all REST endpoints."""

from fastapi import APIRouter

from app.api.v1.health import router as health_router
from app.core.exceptions import ModuleNotImplementedStageError

api_v1_router = APIRouter()
api_v1_router.include_router(health_router)


# Honest 501 placeholders for upcoming stage contracts (never fake detections or camera feeds)
@api_v1_router.get("/cameras", tags=["Camera (Stage 2)"])
async def list_cameras_placeholder() -> None:
    """Placeholder for Stage 2 camera enumeration endpoint."""
    raise ModuleNotImplementedStageError(module_name="camera", planned_stage=2)


@api_v1_router.get("/detections", tags=["Detection (Stage 4)"])
async def get_detections_placeholder() -> None:
    """Placeholder for Stage 4 real-time YOLO detections endpoint."""
    raise ModuleNotImplementedStageError(module_name="detection", planned_stage=4)
