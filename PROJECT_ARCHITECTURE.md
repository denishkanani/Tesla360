# Tesla360 Architecture

## 1. System Topology

Tesla360 uses a three-tier local-first architecture designed to run reliably without external API keys or neural AI runtimes:

1. **Frontend Client (`src/`, React 19 + TypeScript + Vite + Tailwind CSS)**
   - **Live Driving Cockpit (`App.tsx`, `DriveCockpitSidebar.tsx`, `CockpitTopBar.tsx`, `CockpitTelemetryBar.tsx`)**: Navigation map, live camera workspace, split view, 3D scene (`RealityView3D.tsx`), parking simulator, telemetry bar, and trip/safety console.
   - **Maps & Routing (`RealIndiaMap.tsx`, `MapSyncedRealView.tsx`, `PlaceSearchInput.tsx`, `src/utils/osmConfig.ts`)**: Configurable OpenStreetMap Leaflet rendering, OSRM corridor rendering with offline `localStorage` fallback cache, driver-approved alternate routes, EV charger markers, and landmark pass-by tracking.
   - **Camera & Classical CV (`LiveCameraFeed.tsx`, `src/utils/classicalVisionEngine.ts`, `src/utils/perceptionEngine.ts`, `src/utils/anprEngine.ts`)**: Real `getUserMedia` capture, 9-position camera registry, optical CV object/motion tracking, road surface/visibility scoring, and classical 5×7 NCC glyph ANPR.
   - **Vehicle Hub, Intelligence Centre & Engineering Lab (`src/components/hub/`, `src/components/intelligence/`, `src/components/lab/`)**: 3D EV showroom (`VehicleViewer3D.tsx`), vehicle comparison, deterministic range/SOH/fault analytics (`automotiveEngine.ts`, `vehicleIntelligenceEngine.ts`), and physics/V2X/parking modules (`engineeringLabEngine.ts`, `autonomousParkingEngine.ts`).

2. **Primary Backend (`server.ts`, `server/`, Express 4 + SQLite WAL)**
   - Serves Vite middleware in development (`tsx server.ts`) and built static bundle (`dist/`) in production (`dist-server/server.mjs`), enforcing CSP headers cleanly derived from configured tile and perception origins.
   - Persists vehicle catalog, users, sessions, bookings, test drives, saved places, ANPR masked audit logs, and telemetry in SQLite WAL (`server/db.ts`).
   - Proxies Nominatim, Overpass, and OSRM requests through rate-limited, cached endpoints (`server/osm.ts`) and enforces strict coordinate validation and timeout bounds.
   - Hosts deterministic EV & OBD-II/DTC engineering advisor (`server/advisor.ts`), optional HERE/TomTom live traffic adapter (`server/trafficProviders.ts`), HMAC-SHA256 ANPR tokenization (`server/anprSecurity.ts`), Dijkstra/A* routing optimizer, and read-only HAL status (`server/phaseRoutes.ts`).

3. **Optional Perception Backend (`backend/main.py`, `backend/perception/`, Python FastAPI + OpenCV)**
   - Separate local perception service (`http://127.0.0.1:8000` / `http://localhost:8000`) when running with OpenCV + NumPy + FastAPI.
   - Uses strict AST-verified deterministic classical vision only (`ClassicalObjectDetector`, IPM lane fitting, shadow-rejected pothole detection, pinhole calibration, IoU tracker, NMEA-0183 GNSS parser, and non-neural ANPR).

## 2. Deterministic Perception & ANPR Pipeline

| Stage | Browser Implementation | Optional Python OpenCV Implementation |
| :--- | :--- | :--- |
| Object Detection | Sobel horizontal/vertical gradient saliency + temporal frame differencing + `TemporalConfidenceSmoother` | MOG2 background subtraction + Canny contour aspect/geometry classifier (`Unknown Object` fallback) |
| Road Surface & Lanes | Canvas RGBA luminance, wet specular glare ratio, dark pothole contrast clustering, horizontal bar detection | Perspective IPM trapezoidal lane polynomial fitting, lane width gating, shadow-rejected pothole surface roughness |
| Distance & Motion | Calibrated pinhole scaling with explicit `±m` uncertainty band | Pinhole + ground-plane fusion + multi-frame IoU tracker closing velocity and TTC |
| ANPR & Privacy | Aspect-ratio candidate filtering + 5×7 normalized cross-correlation glyph template match + Indian RTO/BH syntax rules | Classical edge-density plate candidate + 5×7 template matching + HMAC-SHA256 tokenization |

## 3. Security & Safety Guardrails

- **No Automatic Actuation**: `autoActuationAllowed` is hardcoded `false`; route switches require explicit driver approval (`requiresDriverApproval: true`).
- **Privacy-Preserving ANPR**: Raw plate numbers are never stored in SQLite; only keyed HMAC-SHA256 tokens, masked prefixes/suffixes (`GJ05**1234`), and bounded retention timestamps are persisted.
- **CSP & Origin Isolation**: Production CSP restricts `script-src 'self'` without `wasm-unsafe-eval`, allows `img-src` for default OSM and validated configured tile origin, and validates WebSocket/HTTP origins.
