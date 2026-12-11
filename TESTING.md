# Testing & Verification Report

This report records verified runs after all codebase repairs and neural dependency removals. Unverified environments and physical hardware dependencies are categorized explicitly rather than assumed.

## 1. Passed Automated Checks

- **TypeScript Typecheck (`npm run lint` / `tsc --noEmit`)**: Passed with 0 errors.
- **Production Bundle Build (`npm run build`)**: Passed (`vite build` + `esbuild server.ts -> dist-server/server.mjs`), updating `dist/` and `dist-server/`.
- **Node/TypeScript Unit & Express Integration Suite (`npm test`)**: **107 / 107 passed** (0 failed), covering:
  - `src/utils/osmConfig.test.ts` (configurable OSM tile URL/attribution & manual coordinate validation)
  - `src/utils/classicalVisionEngine.test.ts` (Sobel + temporal motion detector & confidence smoother)
  - `src/utils/anprEngine.test.ts` (5×7 NCC glyph match, Indian RTO/BH syntax validation, masking, multi-frame consensus)
  - `src/utils/perceptionEngine.test.ts` (pixel road analysis, visibility scoring, blind-spot, safety alerts)
  - `src/utils/navigationEngine.test.ts`, `src/utils/trafficEngine.test.ts`, `src/utils/tripEngine.test.ts`, `src/utils/gpsPrecision.test.ts`
  - `src/utils/automotiveEngine.test.ts`, `src/utils/autonomousParkingEngine.test.ts`, `src/utils/engineeringLabEngine.test.ts`, `src/utils/vehicleIntelligenceEngine.test.ts`, `src/utils/evChargerParser.test.ts`, `src/utils/validation.test.ts`
  - `server/advisor.test.ts` & `server/integration.test.ts` (Express + SQLite WAL auth, ANPR HMAC tokenization/purge, OSM/GNSS/HAL/diagnostics routes)
- **Python Backend Unit & Compliance Suite (`python3 -m unittest discover -s backend/tests -v`)**: **17 / 17 passed** (0 failed), covering pinhole calibration uncertainty, IoU tracking & TTC, road/pothole verification, 9-camera bounded queues, NMEA-0183 parsing, ANPR HMAC verification, and AST enforcement forbidding cloud AI SDKs and neural runtime packages.
- **Headless Chromium Browser Verification (Desktop `1440x900` & Mobile `390x844`)**:
  - OpenStreetMap Leaflet map rendered with `© OpenStreetMap contributors` and zero Google Maps API prompts or errors.
  - GPS `Permission Required` / `No live fix` state displayed honestly without fabricated coordinates.
  - Manual coordinate validation rejected invalid input (`Lat 999`) with an inline alert and applied valid coordinates (`21.195912, 72.793345`) cleanly, triggering live `/api/osm/reverse`, `/api/osm/buildings`, and `/api/osm/chargers` (`200 OK`).
  - Sidebar `Start Camera` button switched to the `Live Camera` view, invoked device enumeration cleanly, and displayed honest `Unavailable` (`0/9 live · 0 FPS · 0ms`) without feed cloning or UI freeze.
  - `Sensors` drawer and `System Diagnostics` modal verified `0 Required` External API Keys, `0 Active (Classical CV)` Neural/ML Runtimes, `HMAC (24h)`, `Raw Plate Storage: Disabled`, and `Auto-Actuation: Blocked`.
  - Mobile (`390x844`) confirmed `scrollWidth === innerWidth` (`390 === 390`, zero horizontal overflow).
  - Hub, Vehicle Intelligence, and Engineering Lab workspaces switched cleanly with zero `console.error`, zero warnings, and zero failed API responses.

## 2. Not Run (Missing Container Runtime Packages)

- **Live Python FastAPI + OpenCV Server (`uvicorn backend.main:app`)**: Not executed at runtime in this container because `fastapi`, `uvicorn`, `opencv-python-headless` (`cv2`), `numpy`, `pydantic`, and `httpx` are not installed in the container's `python3` environment. Pure-Python logic and AST compliance tests executed and passed cleanly via stdlib `unittest`.

## 3. Hardware-Dependent Tests (Physical Device Required)

- **Live `getUserMedia` Physical Camera Streaming & Multi-Camera USB Streams**: The headless Chromium test container has zero physical cameras attached; camera discovery and honest `Unavailable` fallback were verified, while live multi-camera frame capture requires physical webcams/phone cameras.
- **Physical Serial / TCP GNSS Receiver (`TESLA360_GNSS_SERIAL_DEVICE`)**: Tested with mock NMEA-0183 streams in unit tests and `Disconnected` probe response on API; live serial hardware requires a USB/UART GNSS receiver.
- **Vehicle SocketCAN / OBD-II Interface**: HAL enforces read-only posture (`autoActuationAllowed: false`); physical bus capture requires vehicle hardware.

## 4. External-Credential-Dependent Tests (Optional)

- **HERE Traffic v7 & TomTom Flow v4 (`HERE_API_KEY`, `TOMTOM_API_KEY`)**: Verified `unavailable` honest fallback and server-side request budgeting when keys are absent; live third-party traffic speed telemetry requires valid optional provider keys.
