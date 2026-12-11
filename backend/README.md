# Tesla360 · FastAPI Classical Computer Vision Perception Backend

Optional local Python backend that processes dashcam video frames using **deterministic classical OpenCV algorithms** (Inverse Perspective Mapping lane detection, shadow-rejected pothole verification, calibrated pinhole + ground-plane fusion, and multi-frame IoU + alpha-beta tracking). Zero machine-learning or neural-network dependencies are required.

## Features
- **WebSocket Perception (`WS /ws/perception`)**: Accepts base64 JPEG frames and returns detected road hazards, fitted lane lines, lane deviation percentage, calibrated distance bounds, relative velocity, and TTC uncertainty.
- **Camera Calibration (`GET /api/calibration`, `POST /api/calibration`, `POST /api/calibration/evaluate`)**: Inspects or updates camera intrinsics/mounting geometry and evaluates distance RMSE against ground-truth samples.
- **Health Check (`GET /api/health`)**: Reports OpenCV pipeline readiness, calibration state, and `RoadScenePipeline` mode (`classical_ipm_poly`, `classical_shadow_rejected`).

## Installation & Running

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

## REST & WebSocket Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Service health, OpenCV `RoadScenePipeline` readiness, and calibration status |
| `GET` | `/api/calibration` | Active pinhole camera intrinsics & mounting geometry |
| `POST` | `/api/calibration` | Update camera calibration parameters (`CalibrationUpdateRequest`) |
| `POST` | `/api/calibration/evaluate` | Evaluate calibrated distance RMSE on ground-truth samples |
| `WS` | `/ws/perception` | Real-time classical OpenCV lane & hazard perception stream |

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `TESLA360_CORS_ORIGINS` | `*` | Comma-separated allowed browser origins |
| `TESLA360_CAM_FX` | `920.0` | Horizontal focal length (px) |
| `TESLA360_CAM_FY` | `920.0` | Vertical focal length (px) |
| `TESLA360_CAM_HEIGHT_M` | `1.32` | Camera mount height above road plane (m) |
| `TESLA360_CAM_PITCH_DEG` | `4.0` | Downward camera pitch angle (degrees) |
