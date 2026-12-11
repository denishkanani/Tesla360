# Tesla360 Complete Source Code Audit Report (Phase 0)

**Audit Scope:** Full-stack inspection of frontend (`src/`), Node/Express backend (`server.ts`, `server/`), Python FastAPI/OpenCV backend (`backend/`), configuration files (`package.json`, `backend/requirements.txt`, `vite.config.ts`, `index.html`, `.env.example`), existing tests, and repository structure prior to Phase 1–10 code modifications.

**Strict Architecture Baseline Verified:**
- **Zero AI/ML Models in Runtime Code:** No TensorFlow, PyTorch, YOLO, Ultralytics, COCO-SSD, Gemini, OpenAI, or neural OCR dependencies exist in `package.json`, `backend/requirements.txt`, `src/`, `server/`, or `backend/`.
- **Zero Auto-Actuation:** Route optimization and cockpit guidance strictly enforce `requiresDriverApproval = true` and `autoActuationAllowed = false`.
- **No Fabricated Hardware/Traffic:** Unavailable cameras, GNSS hardware, and external traffic keys report explicit unavailable states rather than mock streams or fake speeds.

---

## 1. Current Architecture Overview

Tesla360 runs a three-tier local/hybrid architecture:

1. **Frontend SPA (`src/` — React 19, TypeScript, Vite, Tailwind CSS, Leaflet, Three.js)**
   - **Cockpit & Navigation:** `App.tsx`, `CockpitTopBar.tsx`, `DriveCockpitSidebar.tsx`, `CockpitTelemetryBar.tsx`, `RealIndiaMap.tsx`, `MapSyncedRealView.tsx`, `RealityView3D.tsx`, `RealityVerificationBar.tsx`, `PlaceSearchInput.tsx`, `GeocodeSync.tsx`, `MovableMiniScreen.tsx`, `VehicleViewer360.tsx`.
   - **Perception, GPS & Routing Engines (`src/utils/`, `src/hooks/`):**
     - Phase 2 Multi-Camera: `multiCameraManager.ts` (9-camera slot bindings, bounded 3-frame queues, drift calculation).
     - Phase 3 Classical CV: `classicalVisionEngine.ts`, `perceptionEngine.ts`, `perceptionConfig.ts` (ROI luminance/edge clustering, deterministic classification, distance estimation, lane edge scanning, traffic-light HSV blobs, IoU tracker).
     - Phase 4 ANPR: `anprEngine.ts` (ROI localization, vertical projection character segmentation, 5x7 template correlation, Indian RTO regex validation, masked plate rendering).
     - Phase 5 GPS: `useLiveGps.ts`, `gpsPrecision.ts` (browser `navigator.geolocation` watchPosition, speed/accuracy/heading normalization).
     - Phase 6 Traffic Intelligence: `trafficIntelligenceEngine.ts` (deterministic density/queue/occupancy metrics, honest unavailable status).
     - Phase 7 Route Graph: `routeGraphEngine.ts` (directed graph, Dijkstra & A*, Adajan-to-Pal RTO corridor scenario, alternative route comparison, driver approval gating).
     - EV & Lab Modules: `automotiveEngine.ts`, `journeyPlannerEngine.ts`, `roadQualityEngine.ts`, `autonomousParkingEngine.ts`, `engineeringLabEngine.ts`, `navigationEngine.ts`, `evChargerParser.ts`.
   - **Platform Subsystems:** `Tesla360Hub.tsx`, `hub/*` (`CustomerDashboard`, `AnalyticsAdminDashboard`, `EvChargingPanel`, `EvRangeMaintenance`, `VehicleComparison`, `VehicleDiscovery360`, `AiCarAssistant` deterministic rule advisor), `intelligence/*` (`VehicleIntelligenceCentre`, `BatteryHealthPanel`, `BehaviourAndReportsPanel`, `DiagnosticsFaultsPanel`, `DigitalTwinViewer3D`, `SmartJourneyPlannerPanel`), `lab/*` (`Tesla360EngineeringLab`, `AutomotivePhysicsLabPanel`, `AutonomousParkingSimulator`, `RoadQualityIntelligencePanel`, `V2xAndCanSecurityPanel`).

2. **Node.js / Express Backend (`server.ts`, `server/`)**
   - **`server.ts`:** Express server on port `3000` mounting Vite middleware in dev (`dist/` static in production), security middleware (`helmet` disabled CSP/crossOriginEmbedderPolicy + custom headers, `cors`, `express-rate-limit`), auth routes, deterministic vehicle advisor routes, EV catalog & admin CRUD, telemetry drive logs, intelligence health reports, road quality reports, CAN security incidents, and analytics events.
   - **`server/db.ts`:** Native `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;`, schema creation & idempotent seeding (`vehicles`, `users`, `sessions`, `favorites`, `comparisons`, `analytics_events`, `ev_drive_logs`, `vehicle_health_reports`, `road_quality_reports`, `can_security_incidents`).
   - **`server/auth.ts`:** Node `crypto.scryptSync` + `timingSafeEqual` password verification, `crypto.randomBytes(32)` session tokens stored as SHA-256 hashes in `sessions`, Bearer token extraction.
   - **`server/osm.ts`:** OpenStreetMap Nominatim/Overpass/OSRM lookup adapters.
   - **`server/trafficProviders.ts`:** TomTom Flow Segment Data v4 and HERE Traffic Flow v7 external adapters (`AbortSignal.timeout(6000)`), returning `unavailable` cleanly when API keys are missing.
   - **`server/phaseRoutes.ts`:** Phase 5–8 API endpoints (`/api/traffic/corridor`, `/api/routes/optimize`, `/api/diagnostics/system`, `/api/gps/nmea/parse`, `/api/perception/telemetry`).
   - **`server/advisor.ts`:** Rule-based deterministic automotive advisor (no external LLM calls).

3. **Python FastAPI / OpenCV Backend (`backend/`)**
   - **`backend/main.py`:** FastAPI REST + `/ws/perception` WebSocket endpoints (`/health`, `/api/cameras/status`, `/api/cameras/{slot}/bind`, `/api/anpr/scan`, `/api/gnss/status`, `/api/gnss/nmea`, `/api/traffic/metrics`, `/api/diagnostics`).
   - **`backend/perception/camera_manager.py`:** 9-camera `CameraManager` with OpenCV `VideoCapture` / `GStreamer` / `V4L2` adapter hooks, bounded `deque(maxlen=3)` queues, frame age & multi-camera drift stats.
   - **`backend/perception/classical_detector.py`:** Classical OpenCV Mog2/Canny/contour vehicle/object detector, Sobel/Hough lane detector, HSV traffic-light state classifier.
   - **`backend/perception/tracker.py`:** Kalman/centroid-velocity multi-object tracker.
   - **`backend/perception/calibration.py`:** Intrinsics/extrinsics pinhole distance estimation & homography config.
   - **`backend/perception/road_scene.py`:** Classical road-scene analyzer combining calibration, tracker, and classical detection.
   - **`backend/perception/anpr.py`:** Sobel-X gradient plate localization, projection segmentation, template correlation OCR, Indian RTO regex validation, salted SHA-256 privacy hashing.
   - **`backend/perception/gnss_adapter.py`:** NMEA `$GPRMC` / `$GNRMC` / `$GPGGA` / `$GNGGA` parser & `HardwareGnssAdapter` (`pyserial` hook when installed).
   - **`backend/perception/traffic_metrics.py`:** Deterministic density, queue length, occupancy, and average speed calculation.

---

## 2. Module Dependency Map

```
Frontend UI (App.tsx, LiveCameraFeed.tsx, CockpitTopBar.tsx, DriveCockpitSidebar.tsx, Hub/*, Intelligence/*, Lab/*)
 ├── src/services/platformApi.ts ──────────────────────► Express API (/api/* in server.ts & server/phaseRoutes.ts)
 ├── src/hooks/useLiveGps.ts + gpsPrecision.ts ────────► Browser Geolocation API + /api/gps/nmea/parse
 ├── src/utils/multiCameraManager.ts ──────────────────► MediaDevices API (getUserMedia / enumerateDevices)
 ├── src/utils/classicalVisionEngine.ts ───────────────► Canvas ImageData (Classical CV + Tracker)
 ├── src/utils/anprEngine.ts ──────────────────────────► Canvas ImageData + /api/anpr/tokenize & Python /api/anpr/scan
 ├── src/utils/trafficIntelligenceEngine.ts ───────────► /api/traffic/corridor ──► server/trafficProviders.ts (TomTom / HERE)
 └── src/utils/routeGraphEngine.ts ────────────────────► /api/routes/optimize  ──► Dijkstra / A* + OSM

Express Backend (server.ts)
 ├── server/db.ts (node:sqlite WAL)
 ├── server/auth.ts (scrypt + SHA-256 session tokens)
 ├── server/phaseRoutes.ts ──► server/trafficProviders.ts, backend/ (via proxy/telemetry), routeGraphEngine
 ├── server/osm.ts ──► External OSM Nominatim / Overpass / OSRM
 └── server/advisor.ts ──► Deterministic rules + EV catalog

Python Perception Service (backend/main.py - FastAPI)
 ├── backend/perception/camera_manager.py (OpenCV VideoCapture / GStreamer / V4L2)
 ├── backend/perception/road_scene.py ──► classical_detector.py + tracker.py + calibration.py
 ├── backend/perception/anpr.py
 ├── backend/perception/gnss_adapter.py (NMEA + serial)
 └── backend/perception/traffic_metrics.py
```

---

## 3. Existing Implementation Status & Incomplete Functionality

| Subsystem | Current State | Incomplete / Weak Areas Found |
|---|---|---|
| **Phase 1: DB & Express Foundation** | Working SQLite WAL schema, scrypt auth, rate limiting, deterministic advisor, EV catalog & telemetry APIs. | No explicit SQLite indexes on foreign keys/timestamps; no `runInTransaction` wrapper for multi-step mutations; no `SIGTERM`/`SIGINT` `WAL` checkpoint `closeDb()` shutdown handler; unauthenticated `DELETE` endpoints on 4 telemetry/intelligence tables allow deleting any record (including seeded `rq-seed-*`). |
| **Phase 2: Multi-Camera** | 9-slot definitions, browser `enumerateDevices`/`getUserMedia`, bounded queues (`maxlen=3`), Python `CameraManager`. | Lacks explicit `disconnected` runtime status on track `onended` events, monotonic/future-skew timestamp validation, bounded auto-reconnect backoff tracking, and explicit `dispose()` lifecycle teardown on component unmount. |
| **Phase 3: Classical CV** | Working contour/edge/luminance detection, lane scanning, HSV lights, IoU tracker. | Lacks explicit multi-frame temporal confirmation (`confirmed` vs `tentative` detections), upper-sky (`y < 0.22`) false-positive filtering, dark shadow luminance rejection, coordinate `[0..1]` clamping, and explicit `occluded` tracker state handling. |
| **Phase 4: ANPR & Privacy** | Working Sobel/projection localization, template OCR, Indian regex validation, masked output. | **Critical:** `src/utils/anprEngine.ts` uses non-cryptographic `FNV-1a` (`stablePrivacyToken`); `backend/perception/anpr.py` uses `sha256(salt:plate)` instead of keyed `HMAC-SHA256` with rotation + `hmac.compare_digest`; no SQLite privacy audit log (`anpr_audit_logs`); adaptive local binarization / smoothing / deskew and strict distorted-plate rejection need strengthening. |
| **Phase 5: GPS & GNSS** | Working browser `watchPosition`, signal status, NMEA parser, OSM street sync. | Missing invalid coordinate rejection (`NaN`, out-of-range, `(0, 0)` null-island, >1km/s teleport jump), 15s active-to-`stale` timeout transition, `disconnected`/`invalid_data` states, and Python GNSS disconnect/reconnect attempt tracking. |
| **Phase 6: Traffic Intelligence** | Working TomTom/HERE fetchers and honest `unavailable` reporting. | Missing bounded retry/backoff, `429 Retry-After` handling, strict provider payload validation, bounded in-memory TTL cache with explicit `freshnessStatus` (`live`/`cached_fresh`/`stale`/`unavailable`), HERE->TomTom automatic fallback, and provider health counters on `/api/diagnostics/system`. |
| **Phase 7: Route Optimization** | Working directed graph, Dijkstra/A*, Adajan->Pal corridor, driver approval flags. | Missing duplicate-edge protection, invalid node/edge validation, explicit `failureReason` for disconnected routes, calculation timeout guard, LRU route cache (auto-invalidated on traffic updates), edge-overlap similarity cap on alternatives, and traffic freshness propagation. |
| **Phase 8: Security & Diagnostics** | Helmet baseline, `scrypt`, session hashes, `cors`, `/api/diagnostics/system`. | Missing `Content-Security-Policy`, `Strict-Transport-Security`, `Cache-Control: no-store` on auth/sensitive routes, stack-trace redaction error middleware; Python FastAPI defaults `TESLA360_CORS_ORIGINS` to `*`, has no security headers middleware, and lacks base64 frame payload size bounds. |
| **Phase 10: Cockpit UI Status & Diagnostics** | Full cockpit, 9-camera panel, map, top bar, 3D reality, Hub, Intelligence, Lab. | Status badge semantics inconsistent (`unavailable` rendered red instead of gray; missing `disconnected`/`stale`/`invalid_data` distinction); no dedicated System Diagnostics & Calibration modal in top bar; raw plate reveal lacks explicit session-local non-persistence notice. |

---

## 4. Security Vulnerabilities Summary

1. **Non-Cryptographic ANPR Tokenization (Client-Side FNV-1a):** `src/utils/anprEngine.ts` (`stablePrivacyToken`) uses predictable 32-bit FNV-1a instead of server-side keyed HMAC-SHA256 with `timingSafeEqual` verification, enabling collision/brute-force reversal across India's constrained RTO plate keyspace.
2. **Permissive Unauthenticated `DELETE` Routes (IDOR / Record Tampering):** `DELETE /api/telemetry/drive-logs/:id`, `/api/intelligence/reports/:id`, `/api/road-quality/reports/:id`, and `/api/engineering-lab/can-incidents/:id` in `server.ts` accept unauthenticated `DELETE` requests for any ID (including seeded baseline records `rq-seed-*`).
3. **Missing Content-Security-Policy, Cache-Control, and Error Redaction (`server.ts`):** `contentSecurityPolicy` is set to `false` in `helmet`; `/api/auth/*` lacks `Cache-Control: no-store`; unhandled Express errors could emit raw error objects.
4. **Python FastAPI Default Wildcard CORS & Unbounded Base64 Frame Decoding (`backend/main.py`):** `TESLA360_CORS_ORIGINS` defaults to `*` when unset; `/api/anpr/scan` and `/ws/perception` lack decoded byte-length caps prior to image decoding.
5. **Client `localStorage` Check (Safe Today, Maintain Guardrails):** Checked all occurrences (`App.tsx`, `MovableMiniScreen.tsx`, `validation.ts`, `trafficEngine.ts`); zero auth tokens or plates are stored in browser storage, and auth tokens remain strictly in memory (`App.tsx`). Must preserve this invariant and keep `anpr_audit_logs` strictly free of raw plate text.

---

## 5. Performance Bottlenecks & Code Cleanup Findings

- **Missing SQLite Secondary Indexes (`server/db.ts`):** Queries filtering/ordering `sessions`, `ev_drive_logs`, `vehicle_health_reports`, `road_quality_reports`, `can_security_incidents`, and `analytics_events` perform full table scans as data grows.
- **Unbounded Route Graph Re-computation (`routeGraphEngine.ts`):** Repeated corridor optimizations traverse the full graph without an invalidated LRU cache or timeout guard.
- **Uncached External Traffic Polling (`trafficProviders.ts`):** Every `/api/traffic/corridor` call triggers outbound provider HTTP requests without TTL caching or circuit-breaker fallback.
- **Orphaned Legacy Directory (`/visiondrive-ai/`):** Inspection via repository search confirmed zero imports from `/visiondrive-ai/` in `src/`, `server/`, `backend/`, `server.ts`, or `vite.config.ts`. It represents unreferenced historical scaffolding left behind during prior refactoring and should remain excluded from runtime compilation (and clearly documented).
- **npm/Vite Build Ecosystem Advisory:** `bun audit` identifies 1 low-severity advisory in `esbuild` (`dev` server Windows file-read advisory) which does not affect production builds and does not warrant breaking dependency upgrades.

---

## 6. Missing Tests Identified

1. **ANPR Security & Accuracy Tests:** HMAC-SHA256 generation, `timingSafeEqual` / `hmac.compare_digest` verification, key rotation (`TESLA360_ANPR_HMAC_SECRET_PREVIOUS`), audit log raw-plate exclusion, and skewed/blurred plate rejection returning `"Number plate not readable."`.
2. **DB Reliability & Security Integration Tests:** WAL active verification, explicit `BEGIN IMMEDIATE` rollback on error, graceful `closeDb()` checkpointing, security headers (`CSP`, `no-store`, `X-Content-Type-Options`), and blocked unauthorized `DELETE` calls.
3. **Multi-Camera & Classical CV Tests:** Out-of-order / future-skew timestamp rejection, disconnect -> bounded reconnect exhaustion, `dispose()` resource release, temporal confirmation (`>=2` frames), sky/shadow rejection, occlusion persistence.
4. **GPS, Traffic & Route Optimization Tests:** Null-island `(0,0)` and teleport jump rejection, stale-fix transition, HTTP `429 Retry-After` + TTL cache freshness labels, HERE->TomTom fallback, duplicate-edge validation, LRU cache hit/invalidation, and disconnected-graph `failureReason`.

---

## 7. Files Requiring Modification

- **Security & Database (Phase 1 & 8):** `server/anprSecurity.ts` (new), `server/db.ts`, `server/auth.ts`, `server.ts`, `server/phaseRoutes.ts`, `src/services/platformApi.ts`, `.env.example`
- **Multi-Camera & Classical CV (Phase 2 & 3):** `src/types/trip.ts`, `src/utils/multiCameraManager.ts`, `backend/perception/camera_manager.py`, `src/utils/classicalVisionEngine.ts`, `backend/perception/classical_detector.py`, `backend/perception/tracker.py`
- **ANPR & FastAPI Hardening (Phase 4 & 8):** `src/utils/anprEngine.ts`, `backend/perception/anpr.py`, `backend/main.py`
- **GPS, Traffic & Routing (Phase 5, 6 & 7):** `src/utils/gpsPrecision.ts`, `src/hooks/useLiveGps.ts`, `backend/perception/gnss_adapter.py`, `server/trafficProviders.ts`, `src/utils/trafficIntelligenceEngine.ts`, `backend/perception/traffic_metrics.py`, `src/utils/routeGraphEngine.ts`
- **Cockpit UI & Record Ownership Tokens (Phase 10):** `src/components/CockpitTopBar.tsx`, `src/components/LiveCameraFeed.tsx`, `src/components/DriveCockpitSidebar.tsx`, `src/App.tsx`, `src/components/hub/EvRangeMaintenance.tsx`, `src/components/intelligence/VehicleIntelligenceCentre.tsx`, `src/components/lab/RoadQualityIntelligencePanel.tsx`, `src/components/lab/V2xAndCanSecurityPanel.tsx`
- **Tests & Documentation (Phase 9):** `server/integration.test.ts`, `src/utils/*.test.ts`, `backend/tests/test_phases_2_to_8.py`, `TESLA360_IMPLEMENTATION_REPORT.md`, `TESLA360_TEST_REPORT.md`, `TESLA360_SECURITY_REPORT.md`, `TESLA360_DEPLOYMENT_GUIDE.md`, `TESLA360_HARDWARE_TESTING_GUIDE.md`, `README.md`
