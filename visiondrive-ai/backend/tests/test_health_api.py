"""Integration tests for Stage 1 REST API endpoints and error handling."""

from fastapi.testclient import TestClient


def test_root_endpoint_returns_service_links(client: TestClient) -> None:
    """Root endpoint should expose service metadata and health/docs URLs."""
    response = client.get("/")
    assert response.status_code == 200
    payload = response.json()
    assert payload["service"] == "VisionDrive AI"
    assert payload["health"] == "/api/v1/health"
    assert payload["docs"] == "/docs"


def test_health_endpoint_reports_honest_stage1_readiness(client: TestClient) -> None:
    """GET /api/v1/health must return active Stage 1 core and pending future stages."""
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()

    assert data["status"] == "ok"
    assert data["stage"] == 1
    assert "safety_notice" in data
    assert isinstance(data["uptime_seconds"], float)

    modules = {item["module"]: item for item in data["modules"]}
    assert modules["core_architecture"]["status"] == "active"
    assert modules["camera"]["status"] == "pending"
    assert modules["detection"]["status"] == "pending"


def test_unimplemented_stage_endpoints_return_structured_501(client: TestClient) -> None:
    """Future stage endpoints must honestly return HTTP 501 rather than fake data."""
    cam_resp = client.get("/api/v1/cameras")
    assert cam_resp.status_code == 501
    cam_err = cam_resp.json()["error"]
    assert cam_err["code"] == "STAGE_NOT_IMPLEMENTED"
    assert cam_err["details"]["planned_stage"] == 2

    det_resp = client.get("/api/v1/detections")
    assert det_resp.status_code == 501
    det_err = det_resp.json()["error"]
    assert det_err["code"] == "STAGE_NOT_IMPLEMENTED"
    assert det_err["details"]["planned_stage"] == 4
