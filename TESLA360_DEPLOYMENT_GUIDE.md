# Tesla360 Deployment & Configuration Guide

## 1. System Prerequisites
- **Node.js**: v22.x LTS (uses built-in `node:sqlite` WAL engine)
- **npm / Bun**: For dependency installation and TypeScript builds
- **Optional Python Perception Backend**: Python 3.11+ with `backend/requirements.txt` (`fastapi`, `uvicorn`, `opencv-python`, `numpy`, `pydantic`) on Linux hosts with physical camera / GNSS hardware

---

## 2. Environment Variables Configuration
Copy `.env.example` to `.env` (never commit `.env` to version control) and configure environment-specific values:

### Core Platform & Security
- `NODE_ENV=production`
- `PORT=3000`
- `APP_URL=https://your-domain.example`
- `TESLA360_ALLOWED_ORIGINS=https://your-domain.example`
- `TESLA360_ADMIN_PASSCODE` — Strong administrator passcode (minimum 8 characters; if unset, first-run `/api/auth/admin-claim` atomically sets admin access)
- `TESLA360_ANPR_HMAC_SECRET` — Minimum 16-character secret for persistent cross-restart HMAC-SHA256 license plate tokenization
- `TESLA360_ANPR_HMAC_SECRET_PREVIOUS` — Optional prior HMAC secret retained during key rotation
- `TESLA360_DB_PATH` — Optional SQLite database file path (defaults to `./tesla360_platform.db`)

### Optional External Live Traffic Providers (Server-Side Only)
- `HERE_API_KEY` — HERE Traffic API v7 key
- `TOMTOM_API_KEY` — TomTom Flow Segment v4 key

### Optional Python OpenCV Perception & GNSS Hardware
- `PERCEPTION_INTERNAL_URL` — Internal HTTP base URL for FastAPI health probes (e.g., `http://127.0.0.1:8000`)
- `PERCEPTION_PUBLIC_WS_URL` — Public `wss://` WebSocket endpoint in production
- `TESLA360_CORS_ORIGINS` — Comma-separated allowed origins for FastAPI
- `TESLA360_GNSS_SERIAL_DEVICE` — Serial NMEA-0183 device path (e.g., `/dev/ttyACM0`)
- `TESLA360_GNSS_TCP_HOST` / `TESLA360_GNSS_TCP_PORT` — Optional `gpsd` / NMEA TCP host and port (default `2947`)

---

## 3. Build & Run Commands

### Express Full-Stack Production Build
```bash
npm install
npm run lint
npm run build
NODE_ENV=production npm start
```
- `vite build` bundles the React client to `dist/`.
- `esbuild` compiles `server.ts` to `dist-server/server.mjs`.
- `npm start` serves the production bundle and API routes on port `3000` (or `PORT`) with HTTPS HSTS and production CSP enabled.

### Optional Python FastAPI Perception Service
```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

---

## 4. Operational Health Checks
1. **Express Platform Health**: `GET /api/health` → confirms SQLite WAL connection and deterministic advisor readiness.
2. **System & Security Diagnostics**: `GET /api/diagnostics/system` → confirms `neuralAiModelsUsed: false`, ANPR HMAC mode, traffic provider request/cache health, GNSS readiness, and Python CV connectivity.
3. **Production HTTPS Reminder**: Physical browser camera (`getUserMedia`) and browser Geolocation API require a secure context (`https://` or `localhost`).
