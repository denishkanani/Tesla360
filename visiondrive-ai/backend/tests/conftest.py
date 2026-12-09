"""Shared Pytest fixtures for VisionDrive AI backend tests."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture()
def test_settings() -> Settings:
    """Isolated Settings instance that does not depend on local `.env` overrides."""
    return Settings(
        app_name="VisionDrive AI",
        app_version="0.1.0-stage1",
        environment="development",
        debug=True,
        api_v1_prefix="/api/v1",
        log_level="WARNING",
    )


@pytest.fixture()
def client(test_settings: Settings) -> Iterator[TestClient]:
    """Provide a FastAPI TestClient with full lifespan startup/shutdown execution."""
    app = create_app(settings_override=test_settings)
    with TestClient(app) as test_client:
        yield test_client
