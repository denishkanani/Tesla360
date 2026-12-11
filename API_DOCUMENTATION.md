# API Documentation

## 1. Express Backend API (`http://localhost:3000/api/*`)

### Health, Diagnostics & Hardware Status
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server liveness, SQLite check, and advisor readiness. |
| `GET` | `/api/diagnostics/system` | Public | Returns zero-API-key verification (`externalApiKeysRequired: false`), `neuralAiModelsUsed: false`, `classicalCvRuntime` modules, SQLite WAL stats, ANPR HMAC policy (`rawPlatePersistenceAllowed: false`), read-only HAL flags, GNSS status, and optional Python CV availability. |
| `GET` | `/api/perception/status` | Public | Probes optional Python OpenCV service (`/api/health`) and returns honest `connected: false` when absent. |
| `GET` | `/api/gnss/status` | Public | Probes physical Serial/TCP GNSS receiver (`disconnected` when no device is attached). |
| `GET` | `/api/hardware/hal` | Public | Returns Vehicle HAL read-only status (`autoActuationAllowed: false`). |

### Navigation, Maps & Traffic
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/osm/search?q=...` | Public | Rate-limited, cached Nominatim place search. |
| `GET` | `/api/osm/reverse?lat=...&lng=...` | Public | Rate-limited, cached Nominatim reverse geocoding. |
| `GET` | `/api/osm/chargers?lat=...&lng=...` | Public | Overpass API nearby EV charging station discovery. |
| `GET` | `/api/osm/buildings?lat=...&lng=...` | Public | Overpass API nearby landmarks and road structures. |
| `POST` | `/api/osm/route` | Public | OSRM driving route + alternate corridor geometry (`{ points: LatLngLiteral[] }`). |
| `GET` | `/api/traffic/live?lat=...&lng=...` | Public | Optional server-side HERE Traffic v7 / TomTom Flow v4 speed sample; honestly reports `unavailable` when keys are unconfigured. |
| `POST` | `/api/navigation/optimize-route` | Public | Runs Dijkstra / A* corridor optimization (`adajan_pal_rto` preset supported) and enforces `requiresDriverApproval: true`. |

### Privacy-First ANPR & Audit Logs
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/anpr/tokenize` | Public | Validates plate syntax, computes keyed HMAC-SHA256 token & masked string (`GJ05**1234`), stores audit log without raw plate persistence. |
| `POST` | `/api/anpr/verify` | Public | Constant-time HMAC verification against a candidate plate, supporting current and rotated previous keys. |
| `GET` | `/api/anpr/audit-logs` | Bearer Token | Returns recent masked ANPR audit records for authenticated users. |
| `DELETE` | `/api/anpr/purge` | Admin Bearer | Purges expired or requested ANPR audit records (`role === 'admin'`). |

### Vehicles, Advisor, Analytics & Auth
| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/vehicles` | Public | Returns SQLite EV catalog (`GET /api/vehicles/:id` for single vehicle). |
| `POST` | `/api/advisor/query` | Public | Deterministic rule-based EV comparison, range, charging, and OBD-II DTC advisor. |
| `POST` | `/api/ml/predict-range` | Public | Closed-form Ridge regression / deterministic EV range estimation. |
| `POST` | `/api/auth/register` / `POST` | `/api/auth/login` | Public | User registration (`scrypt` password hashing) and login returning signed HMAC session tokens. |
| `GET` / `POST` | `/api/bookings`, `/api/test-drives`, `/api/analytics`, `/api/telemetry` | Bearer / Admin | User bookings, test-drive scheduling, telemetry logs, and platform analytics. |

## 2. Optional Python FastAPI Perception API (`http://127.0.0.1:8000`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, `neuralModelsUsed: false`, `classicalCvRuntime` summary, 9-camera slot summary, GNSS probe. |
| `GET` | `/api/cameras` / `/api/cameras/health` | 9-position camera registry status, FPS, queue drops, and connection health. |
| `POST` | `/api/cameras/{position}/bind` | Bind physical camera index or WebSocket stream to one of the 9 positions. |
| `POST` | `/api/cameras/{position}/unbind` | Disconnect and clean up a camera slot. |
| `POST` | `/api/cameras/calibration/{position}` | Store pinhole focal/extrinsic calibration parameters for a camera position. |
| `POST` | `/api/anpr/scan` | Classical edge-density + 5×7 NCC glyph ANPR scan returning masked plate + HMAC token (`Unreadable Plate` when unclear). |
| `POST` | `/api/anpr/verify` | Constant-time HMAC verification supporting key rotation. |
| `GET` | `/api/gnss/status` / `POST` | `/api/gnss/parse-nmea` | Hardware GNSS status and NMEA-0183 (`$GPGGA`, `$GNRMC`, `$GPVTG`) parsing with `(0,0)` rejection. |
| `WS` | `/ws/perception` | Real-time JPEG frame stream processed via classical MOG2/Canny detector (`Unknown Object` fallback), IPM lanes, shadow-rejected potholes, and IoU tracking. |
