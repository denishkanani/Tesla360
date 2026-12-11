# Environment Setup

## 1. Prerequisites

- **Node.js** 20+ (tested on Node v22 with `tsx`)
- **npm** (or Bun where installed)
- **Optional Python Perception Backend**: Python 3.10+ with `pip` if you want the external OpenCV FastAPI service (`backend/requirements.txt`)

## 2. Standard Installation & Run

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on **port 3000** (`http://localhost:3000`) in both development (`tsx server.ts`) and production (`npm run build && npm run start`).

## 3. Environment Variables Reference

All variables in `.env.example` are **optional**. Core mapping, GPS, cockpit navigation, and deterministic classical CV work out of the box with zero external API keys.

### Map & Tile Configuration (Zero Mandatory Keys)
- `VITE_OSM_TILE_URL` — Custom OpenStreetMap-compatible XYZ tile template URL (`https://.../{z}/{x}/{y}.png`). Defaults to `https://tile.openstreetmap.org/{z}/{x}/{y}.png`. Respect tile provider usage limits for production traffic.
- `VITE_OSM_TILE_ATTRIBUTION` — Custom attribution HTML string matching your configured tile provider. Defaults to OpenStreetMap contributors attribution.
- `OVERPASS_API_URLS` — Comma-separated Overpass endpoints for EV charger & landmark lookup.
- `OSM_UPSTREAM_TIMEOUT_MS` — Request timeout for Nominatim, OSRM, and Overpass queries.

### Optional Live Traffic Keys (Server-Side Only)
- `HERE_API_KEY` — Optional HERE Traffic Flow v7 key (`process.env` only; never prefixed with `VITE_`).
- `TOMTOM_API_KEY` — Optional TomTom Traffic Flow v4 key (`process.env` only; never prefixed with `VITE_`).

### Security, Storage & Admin Controls
- `TESLA360_ANPR_HMAC_SECRET` — Server-side HMAC-SHA256 secret (recommended 16+ characters) for license plate tokenization. Generates an ephemeral runtime secret if unset.
- `TESLA360_ANPR_HMAC_SECRET_PREVIOUS` — Optional previous HMAC key supported during secret rotation verification.
- `TESLA360_ADMIN_PASSCODE` — Optional passcode required to register admin-role accounts.
- `TESLA360_DB_PATH` — Custom SQLite database path (defaults to `./data/tesla360.db`).
- `TESLA360_ALLOWED_ORIGINS` / `TESLA360_CORS_ORIGINS` — Comma-separated allowed CORS/proxy origins.

### Hardware GNSS & Optional Python OpenCV Service
- `TESLA360_GNSS_SERIAL_DEVICE` — Linux serial device path (e.g. `/dev/ttyACM0`) for physical NMEA GNSS receiver.
- `TESLA360_GNSS_TCP_HOST` / `TESLA360_GNSS_TCP_PORT` — Optional `gpsd` or TCP NMEA feed host/port.
- `PERCEPTION_INTERNAL_URL` — Express server check URL for the optional FastAPI service (default `http://127.0.0.1:8000`).
- `VITE_PERCEPTION_API_URL` / `VITE_PERCEPTION_WS_URL` — Optional frontend URLs for the Python OpenCV service.

## 4. Optional Python FastAPI Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

## 5. Browser Permission Notes

Browser `navigator.mediaDevices.getUserMedia` (camera) and `navigator.geolocation` (GPS) require a **secure context** (`https://...` or `http://localhost`). On mobile devices over LAN, serve behind HTTPS so camera and GPS permissions can be granted.
