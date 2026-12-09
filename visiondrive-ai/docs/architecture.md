# VisionDrive AI — System Architecture (Stage 1 Blueprint)

## Perception-to-Decision Pipeline

```
Physical Camera (Stage 2)
   │  OpenCV VideoCapture (USB / Webcam, auto-reconnect, FPS/resolution control)
   ▼
Live Frame Distributor (Stage 3)
   │  Thread-safe frame ring buffer + WebSocket/MJPEG stream
   ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Parallel / Staged Computer Vision & Deep Learning Pipeline           │
│  • Module 2 (Stage 4): Object Detection (PyTorch + Ultralytics YOLO) │
│  • Module 3 (Stage 5): Multi-Object Tracking (Persistent IDs)        │
│  • Module 4 (Stage 6): Monocular Distance Estimation (Calibrated)    │
│  • Module 5 (Stage 7): Road Lane Boundary & Departure Detection      │
│  • Module 6 (Stage 8): Traffic Sign & Traffic Light Recognition      │
│  • Module 7 (Stage 9): Temporal Motion & Velocity Analysis           │
└──────────────────────────────────────────────────────────────────────┘
   ▼
Module 8 (Stage 10): Explainable Risk Analysis Engine (LOW/MEDIUM/HIGH/CRITICAL)
   ▼
Module 9 (Stage 11): Centralized AI Decision Engine (Structured JSON)
   ▼
┌─────────────────────────────────┬────────────────────────────────────┐
│ Module 10 (Stage 12): Voice TTS │ Module 11 (Stage 13): React UI     │
│ Deduplicated spoken alerts      │ WebSockets + Live telemetry charts │
└─────────────────────────────────┴────────────────────────────────────┘
   ▼
Module 12 (Stage 14): PostgreSQL + SQLAlchemy + Alembic (Events, Alerts, Metrics)
```

## Design Principles
1. **No Fake Data**: Unimplemented modules explicitly report `pending` in `/api/v1/health` and HTTP `501 Not Implemented` on future routes until their stage is built.
2. **Strict Separation of Concerns**: Every perception domain lives in its own isolated Python package under `backend/app/<module>/` with typed interfaces.
3. **CPU-First, GPU-Ready**: Every inference stage runs on CPU out of the box and accelerates automatically when CUDA is detected.
4. **Honest Measurement Uncertainty**: Monocular distance estimates (Stage 6) always display calibration status and uncertainty bounds.
