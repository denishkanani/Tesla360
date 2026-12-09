"""Centralized typed configuration for VisionDrive AI.

Loads environment variables from `.env` using `pydantic-settings`.
Never hardcode secrets, database passwords, or API keys in source code.
"""

from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application runtime configuration validated at startup."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # Application metadata
    app_name: str = Field(default="VisionDrive AI", description="Display name of the service")
    app_version: str = Field(default="0.1.0-stage1", description="Current semantic/stage version")
    environment: Literal["development", "staging", "production"] = Field(
        default="development",
        description="Execution environment",
    )
    debug: bool = Field(default=False, description="Enable verbose debug behaviors")
    api_v1_prefix: str = Field(default="/api/v1", description="Base URL prefix for REST v1 API")

    # Server networking
    host: str = Field(default="127.0.0.1", description="Bind host for Uvicorn")
    port: int = Field(default=8000, ge=1, le=65535, description="Bind port for Uvicorn")
    cors_origins: str = Field(
        default="http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000",
        description="Comma-separated list of allowed frontend CORS origins",
    )

    # Logging
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = Field(
        default="INFO",
        description="Minimum log severity level",
    )

    # Camera defaults (activated in Stage 2)
    default_camera_index: int = Field(default=0, ge=0, description="Default OS camera device index")
    camera_width: int = Field(default=1280, ge=320, le=3840, description="Target capture width (px)")
    camera_height: int = Field(default=720, ge=240, le=2160, description="Target capture height (px)")
    camera_fps: int = Field(default=30, ge=5, le=120, description="Target camera capture FPS")

    # AI Pipeline defaults (activated in Stage 4+)
    detection_confidence_threshold: float = Field(
        default=0.45,
        ge=0.05,
        le=0.99,
        description="Minimum detection confidence score",
    )
    device: Literal["auto", "cpu", "cuda"] = Field(
        default="auto",
        description="Preferred inference accelerator (CPU fallback always supported)",
    )

    @field_validator("api_v1_prefix")
    @classmethod
    def validate_api_prefix(cls, value: str) -> str:
        """Ensure API prefix starts with `/` and has no trailing slash."""
        cleaned = value.strip()
        if not cleaned.startswith("/"):
            raise ValueError("api_v1_prefix must start with '/'")
        return cleaned.rstrip("/") or "/api/v1"

    @property
    def cors_origin_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached Settings singleton so `.env` is parsed once per process."""
    return Settings()
