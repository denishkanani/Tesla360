# Tesla360 · Local AI & Computer Vision Perception Backend (FastAPI)

Optional local Python backend providing real-time **on-device AI/ML and computer vision** with **ZERO mandatory external API keys**:
- Local **ONNX Runtime (`onnxruntime`, MIT)** / optional PyTorch CUDA execution + deterministic OpenCV (`MOG2 + Canny + IPM + StereoSGBM`) hybrid pipeline
- 9-camera slot manager, bounded queues, cross-camera timestamp sync & hardware HAL probes (`/api/hardware/hal`)
- Local ANPR with perspective deskewing, 5×7 glyph template OCR + Indian RTO/BH syntax validation + HMAC-SHA256 tokenization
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

### Optional Local ONNX Model Weights (Offline)
If you want to run local YOLOX-Nano ONNX weights in Python, download an Apache-2.0 `.onnx` checkpoint and verify its SHA-256 checksum locally before setting `TESLA360_ONNX_MODEL_PATH`:

```bash
sha256sum ./models/yolox_nano.onnx
export TESLA360_ONNX_MODEL_PATH=./models/yolox_nano.onnx
```

## REST & WebSocket Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health` | Service health, local AI model registry, HAL & calibration readiness |
| `GET` | `/api/hardware/hal` | Read-only host hardware probe (`V4L2`, `GNSS`, `SocketCAN`, `SOME/IP`, `OBD-II`) |
| `GET` | `/api/calibration` | Active pinhole camera intrinsics & mounting geometry |
| `POST` | `/api/calibration` | Update camera calibration parameters (`CalibrationUpdateRequest`) |
| `POST` | `/api/calibration/evaluate` | Evaluate calibrated distance RMSE on ground-truth samples |
| `WS` | `/ws/perception` | Real-time local perception stream |
