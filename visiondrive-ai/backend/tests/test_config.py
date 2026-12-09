"""Unit tests for VisionDrive AI configuration validation."""

import pytest
from pydantic import ValidationError

from app.core.config import Settings


def test_default_settings_load_cleanly() -> None:
    """Verify default configuration values satisfy schema constraints."""
    settings = Settings(_env_file=None)
    assert settings.app_name == "VisionDrive AI"
    assert settings.api_v1_prefix == "/api/v1"
    assert settings.port == 8000
    assert settings.camera_width == 1280
    assert settings.camera_height == 720
    assert "http://localhost:5173" in settings.cors_origin_list


def test_api_prefix_normalization_and_validation() -> None:
    """API prefix must start with `/` and trim trailing slashes."""
    settings = Settings(_env_file=None, api_v1_prefix="/api/v1/")
    assert settings.api_v1_prefix == "/api/v1"

    with pytest.raises(ValidationError):
        Settings(_env_file=None, api_v1_prefix="api/v1")


def test_confidence_threshold_bounds_enforced() -> None:
    """Confidence thresholds outside [0.05, 0.99] must fail validation."""
    with pytest.raises(ValidationError):
        Settings(_env_file=None, detection_confidence_threshold=1.5)

    with pytest.raises(ValidationError):
        Settings(_env_file=None, detection_confidence_threshold=0.0)
