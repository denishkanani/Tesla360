# Tesla360 · FastAPI Perception & SQLite Persistence Backend

Optional local Python backend that accelerates camera perception with **Ultralytics YOLOv8 + OpenCV** and persists trip summaries, dashcam incident snapshots, and telemetry in a local **SQLite** database.

## Features
- **WebSocket Perception (`WS /ws/perception`)**: Accepts base64 JPEG frames (`<= 1.5 MB`, paced up to `15 fps`) and returns detected vehicles, pedestrians, animals, traffic lights, stop signs, everyday real-world objects (`chair`, `laptop`, `bottle`, `backpack`, etc.), and OpenCV road potholes/lane lines.
- **SQLite Persistence**: Automatically initializes `trips`, `incidents`, and `telemetry_events` tables in WAL mode using strictly parameterized SQL queries.
- **Security Hardening**:
  - Explicit CORS allowlist via `TESLA360_ALLOWED_ORIGINS` (defaults to `http://localhost:3000,http://127.0.0.1:3000`).
  - Optional `X-API-Key` authentication via `TESLA360_API_KEY` (verified with constant-time `hmac.compare_digest`).
  - Sliding-window per-client REST rate limiting (`120 req/min`).
  - Security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options`).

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
| `GET` | `/api/health` | Service health, YOLOv8 model status, and SQLite readiness |
| `GET` | `/api/trips` | List saved trips (latest first) |
| `POST` | `/api/trips` | Save validated trip summary (`TripCreate`) |
| `GET` | `/api/incidents` | List saved dashcam incident snapshots |
| `POST` | `/api/incidents` | Persist a dashcam incident record (`IncidentCreate`) |
| `DELETE` | `/api/incidents/{id}` | Remove an incident record by ID |
| `POST` | `/api/telemetry` | Record GPS speed & object count telemetry point |
| `WS` | `/ws/perception` | Real-time video frame perception stream |

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `TESLA360_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed browser origins |
| `TESLA360_API_KEY` | *(empty — local dev open)* | Optional shared key required via `X-API-Key` header |
| `TESLA360_DB_PATH` | `./tesla360.db` | Local SQLite database file path |
