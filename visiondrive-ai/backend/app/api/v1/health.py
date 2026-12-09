"""Health and stage-readiness endpoints for VisionDrive AI."""

import platform
import time
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.config import get_settings

router = APIRouter(tags=["Health & Architecture"])

_BOOT_MONOTONIC = time.monotonic()


class ModuleReadiness(BaseModel):
    """Honest status descriptor for each VisionDrive AI pipeline module."""

    module: str
    planned_stage: int
    status: Literal["active", "pending"]
    note: str


class HealthResponse(BaseModel):
    """Structured response returned by GET /api/v1/health."""

    status: Literal["ok"]
    service: str
    version: str
    stage: int = Field(description="Current completed/active engineering stage")
    environment: str
    python_version: str
    uptime_seconds: float
    timestamp_utc: str
    safety_notice: str
    modules: list[ModuleReadiness]


def get_module_readiness_registry() -> list[ModuleReadiness]:
    """Return honest implementation state of all 13 modules (never claim unfinished stages)."""
    return [
        ModuleReadiness(
            module="core_architecture",
            planned_stage=1,
            status="active",
            note="FastAPI app factory, typed settings, structured logging, error handlers active.",
        ),
        ModuleReadiness(
            module="camera",
            planned_stage=2,
            status="pending",
            note="Real physical camera enumeration & OpenCV capture scheduled for Stage 2.",
        ),
        ModuleReadiness(
            module="live_streaming",
            planned_stage=3,
            status="pending",
            note="Live MJPEG/WebSocket video frame streaming scheduled for Stage 3.",
        ),
        ModuleReadiness(
            module="detection",
            planned_stage=4,
            status="pending",
            note="Real-time PyTorch + Ultralytics YOLO inference scheduled for Stage 4.",
        ),
        ModuleReadiness(
            module="tracking",
            planned_stage=5,
            status="pending",
            note="Multi-object persistent ID tracking scheduled for Stage 5.",
        ),
        ModuleReadiness(
            module="distance",
            planned_stage=6,
            status="pending",
            note="Calibrated monocular distance estimation scheduled for Stage 6.",
        ),
        ModuleReadiness(
            module="lanes",
            planned_stage=7,
            status="pending",
            note="Road lane boundary & center estimation scheduled for Stage 7.",
        ),
        ModuleReadiness(
            module="traffic",
            planned_stage=8,
            status="pending",
            note="Traffic sign & traffic light recognition scheduled for Stage 8.",
        ),
        ModuleReadiness(
            module="motion",
            planned_stage=9,
            status="pending",
            note="Temporal motion direction & velocity analysis scheduled for Stage 9.",
        ),
        ModuleReadiness(
            module="risk",
            planned_stage=10,
            status="pending",
            note="Explainable multi-factor risk assessment engine scheduled for Stage 10.",
        ),
        ModuleReadiness(
            module="decision",
            planned_stage=11,
            status="pending",
            note="Centralized structured JSON AI decision engine scheduled for Stage 11.",
        ),
        ModuleReadiness(
            module="voice",
            planned_stage=12,
            status="pending",
            note="Deduplicated text-to-speech voice alert assistant scheduled for Stage 12.",
        ),
        ModuleReadiness(
            module="dashboard",
            planned_stage=13,
            status="pending",
            note="React + TypeScript + Tailwind real-time monitoring UI scheduled for Stage 13.",
        ),
        ModuleReadiness(
            module="database",
            planned_stage=14,
            status="pending",
            note="PostgreSQL + SQLAlchemy + Alembic persistence scheduled for Stage 14.",
        ),
    ]


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Service health and module stage readiness",
)
async def health_check() -> HealthResponse:
    """Verify the backend is alive and report honest module implementation status."""
    settings = get_settings()
    uptime = round(time.monotonic() - _BOOT_MONOTONIC, 3)
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        stage=1,
        environment=settings.environment,
        python_version=platform.python_version(),
        uptime_seconds=uptime,
        timestamp_utc=datetime.now(timezone.utc).isoformat(),
        safety_notice=(
            "Research, learning, and controlled experimentation platform only. "
            "Not certified for collision avoidance or direct vehicle control."
        ),
        modules=get_module_readiness_registry(),
    )
