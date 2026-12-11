# Tesla360 · Deterministic Classical Computer Vision Backend (FastAPI)

Optional local Python backend providing real-time **deterministic classical computer vision** with **ZERO mandatory external API keys** and **ZERO AI/ML runtime models**:
- OpenCV (`MOG2` background subtraction + `Canny` edges + contour geometry + HSV signal/sign analysis + `IPM` lane & shadow-rejected pothole pipeline + StereoSGBM disparity math)
- 9-camera slot manager, bounded queues, cross-camera timestamp sync & hardware HAL probes (`/api/hardware/hal`)
- Classical non-neural ANPR with perspective deskewing, 5×7 glyph template matching + Indian RTO/BH syntax validation + HMAC-SHA256 tokenization
- GNSS NMEA-0183 decoding (including `altitudeMeters` extraction) and camera traffic analytics

## Installation & Running

```bash
cd backend
python -m venv .venv
# Linux / macOS:
source .venv/bin/activate
# Windows PowerShell:
# .\.venv\Scripts\Activate.ps1

pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

## REST & WebSocket Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Service health, classical CV runtime metadata, HAL & calibration readiness |
| `GET` | `/api/hardware/hal` | Read-only host hardware probe (`V4L2`, `GNSS`, `SocketCAN`, `SOME/IP`, `OBD-II`) |
| `GET` | `/api/calibration` | Active pinhole camera intrinsics & mounting geometry |
| `POST` | `/api/calibration` | Update camera calibration parameters (`CalibrationUpdateRequest`) |
| `POST` | `/api/calibration/evaluate` | Evaluate calibrated distance RMSE on ground-truth samples |
| `WS` | `/ws/perception` | Real-time classical perception stream |
