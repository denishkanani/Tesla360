Tesla360

cd D:\Tesla360-main
bun install
bun pm ls | Select-String tsx
bun add -d tsx
bun run dev



Open The Project
cd D:\Tesla360
node -v
npm -v
npm install
Copy-Item .env.example .env
npm run
npm run dev
Browser in open(Local: http://localhost:3000/)

error(node -v
npm -v
Get-Content package.json)


Deterministic Automotive Perception Platform, Smart Driving Cockpit & Vehicle Intelligence System
1. Project Overview
Tesla360 is a deterministic automotive perception, navigation, and vehicle intelligence platform combining real-time camera monitoring, GPS tracking, OpenStreetMap navigation, 3D visualization, EV range & maintenance telemetry, and rule-based vehicle/DTC diagnostics in one application.

The project operates without any cloud AI APIs, LLMs, or neural-network inference models — relying strictly on classical computer vision, signal processing, calibrated pinhole geometry, geospatial algorithms, and deterministic engineering rules.

The platform combines:
- Deterministic rule-based EV & OBD-II/DTC vehicle advisor (`server/advisor.ts`).
- Real-time physical camera access (`getUserMedia`).
- GPS-based location tracking.
- OpenStreetMap-based navigation, geocoding, and route calculation.
- Classical OpenCV and browser pixel-contrast road-surface perception.
- 3D vehicle visualization.
- EV charging station discovery.
- Vehicle comparison.
- Driving analytics.
- Customer and admin dashboards.
Important: Tesla360 is an independent research and development project. It is not an official Tesla product and is not a certified autonomous-driving or safety system.
2. Main Objectives
No.	Objective	Description
1	Automotive Platform	Build a deterministic automotive cockpit and telemetry application.
2	Live Camera	Access the physical device camera.
3	GPS Tracking	Track current geographical location.
4	Smart Navigation	Display maps, routes and location information.
5	Classical Computer Vision	Detect road lanes, glare, visibility, and potholes using deterministic CV.
6	Vehicle Intelligence	Provide vehicle specifications, comparisons, and DTC fault lookups.
7	EV Intelligence	Display charging stations and physics-based EV range estimates.
8	Rule-Based Advisor	Answer EV comparison, range, maintenance, and DTC queries deterministically.
9	Analytics	Display vehicle and platform statistics.
10	3D Visualization	Display interactive vehicle models and scenes.


3. Technology Stack
Category	Technology
Frontend	React 19
Programming Language	TypeScript
Build Tool	Vite
Styling	Tailwind CSS
Backend	Node.js
Backend Framework	Express.js
Database	SQLite
Vehicle & DTC Advisor	Deterministic Rule Engine (SQLite + Automotive/Diagnostic Engines)
Browser Computer Vision	Deterministic Pixel & Contrast Road-Surface Analysis (`perceptionEngine.ts`)
Python Backend	FastAPI (Optional)
Image Processing	OpenCV (IPM Lanes & Shadow-Rejected Potholes)
Numerical Computing	NumPy, Pinhole + Ground-Plane Fusion, IoU Tracker
3D Graphics	Three.js
Maps	OpenStreetMap, Leaflet, React Leaflet, Nominatim, Overpass API, OSRM
Charts	Recharts
Animation	Motion
Icons	Lucide React
Testing	Node test runner (`tsx --test`) and Python `unittest`
Version Control	Git and GitHub


4. Project Architecture
Tesla360 contains three main application areas.
Component	Responsibility
React Frontend	User interface, cockpit, physical camera CV, maps and dashboards.
Express Backend	Authentication, vehicle data, deterministic advisor API (`/api/advisor/query`), OSM proxy, and application APIs.
Python FastAPI Backend	Optional camera-frame OpenCV processing, calibration, tracking, and road-scene pipelines.


Architecture Flow
                  TESLA360 PLATFORM
                         |
          +--------------+--------------+
          |                             |
     FRONTEND                      BACKEND
          |                             |
     React + Vite                Express + Node.js
          |                             |
     +----+------+                +-----+------+
     |           |                |            |
  Cockpit      Dashboard       Authentication  SQLite
     |           |                |            |
  Camera       Analytics       Vehicle APIs   Data
  GPS          EV Advisor      Rule Engine + DTC Lookup
  Maps         EV Charging
  3D View      Comparison
          |
          |
   PYTHON CV BACKEND (Optional)
          |
       FastAPI
          |
     +----+-----+
     |          |
  OpenCV    Calibration
     |          |
  IPM/Pothole  IoU Tracker
     |
  WebSocket / REST

5. Complete Project Folder Structure
The following structure reflects the source project snapshot previously inspected.
Tesla360/
│
├── .env.example
├── .gitignore
├── README.md
├── package.json
├── tsconfig.json
├── vite.config.ts
├── index.html
├── metadata.json
├── server.ts
│
├── server/
│   ├── advisor.ts
│   ├── advisor.test.ts
│   ├── auth.ts
│   ├── db.ts
│   └── osm.ts
│
├── backend/
│   ├── README.md
│   ├── main.py
│   ├── requirements.txt
│   ├── perception/
│   │   ├── calibration.py
│   │   ├── road_scene.py
│   │   └── tracker.py
│   └── tests/
│       └── test_perception.py
│
├── visiondrive-ai/
│   ├── README.md
│   ├── docs/
│   │   └── architecture.md
│   │
│   ├── backend/
│   │   ├── app/
│   │   │   ├── main.py
│   │   │   ├── api/
│   │   │   │   └── v1/
│   │   │   │       ├── health.py
│   │   │   │       └── router.py
│   │   │   │
│   │   │   └── core/
│   │   │       ├── config.py
│   │   │       ├── exceptions.py
│   │   │       └── logging.py
│   │   │
│   │   └── tests/
│   │       ├── conftest.py
│   │       ├── test_config.py
│   │       └── test_health_api.py
│   │
│   ├── datasets/
│   ├── frontend/
│   ├── models/
│   └── scripts/
│
├── src/
│   ├── App.tsx
│   ├── main.tsx
│   ├── index.css
│   │
│   ├── components/
│   │   ├── CockpitTopBar.tsx
│   │   ├── DriveCockpitSidebar.tsx
│   │   ├── GeocodeSync.tsx
│   │   ├── LiveCameraFeed.tsx
│   │   ├── MapSyncedRealView.tsx
│   │   ├── MovableMiniScreen.tsx
│   │   ├── PlaceSearchInput.tsx
│   │   ├── RealIndiaMap.tsx
│   │   ├── RealityVerificationBar.tsx
│   │   ├── RealityView3D.tsx
│   │   ├── Tesla360Hub.tsx
│   │   ├── VehicleViewer360.tsx
│   │   │
│   │   └── hub/
│   │       ├── AiCarAssistant.tsx
│   │       ├── AnalyticsAdminDashboard.tsx
│   │       ├── CustomerDashboard.tsx
│   │       ├── EvChargingPanel.tsx
│   │       ├── EvRangeMaintenance.tsx
│   │       ├── VehicleComparison.tsx
│   │       └── VehicleDiscovery360.tsx
│   │
│   ├── hooks/
│   │   ├── useAutocompleteSuggestions.ts
│   │   ├── useLiveGps.ts
│   │   ├── useNearbyEvChargers.ts
│   │   ├── useNearbyMapBuildings.ts
│   │   └── useReverseGeocode.ts
│   │
│   ├── services/
│   │   └── platformApi.ts
│   │
│   ├── three/
│   │   ├── proceduralTextures.ts
│   │   └── realityModels.ts
│   │
│   ├── types/
│   │   ├── platform.ts
│   │   └── trip.ts
│   │
│   ├── utils/
│   │   ├── automotiveEngine.ts
│   │   ├── automotiveEngine.test.ts
│   │   ├── navigationEngine.ts
│   │   ├── navigationEngine.test.ts
│   │   ├── perceptionEngine.ts
│   │   ├── perceptionEngine.test.ts
│   │   ├── soundFx.ts
│   │   ├── trafficEngine.ts
│   │   ├── trafficEngine.test.ts
│   │   ├── tripEngine.ts
│   │   ├── tripEngine.test.ts
│   │   ├── validation.ts
│   │   ├── validation.test.ts
│   │   └── voiceAlerts.ts
│   │
│   └── assets/
│       └── images/
│
└── public/
    └── assets/
        └── aistudio/

6. Frontend Modules
Module	File	Responsibility
Main Application	App.tsx	Main application state and screen composition.
Cockpit Header	CockpitTopBar.tsx	Top navigation and cockpit information.
Cockpit Sidebar	DriveCockpitSidebar.tsx	Driving controls and navigation.
Live Camera	LiveCameraFeed.tsx	Physical camera access and browser-side classical pixel/contrast road CV.
GPS	useLiveGps.ts	Browser GPS location and tracking.
India Map	RealIndiaMap.tsx	OpenStreetMap & React Leaflet map, EV chargers, and OSRM route display.
Map Reality	MapSyncedRealView.tsx	Tactical street-level OpenStreetMap synced with live GPS telemetry.
3D Reality	RealityView3D.tsx	Three.js-based 3D environment.
Vehicle Viewer	VehicleViewer360.tsx	Interactive vehicle visualization.
EV & DTC Advisor	AiCarAssistant.tsx	Deterministic automotive & DTC engineering advisor interface.
Vehicle Discovery	VehicleDiscovery360.tsx	Vehicle discovery interface.
Comparison	VehicleComparison.tsx	Vehicle comparison interface.
EV Charging	EvChargingPanel.tsx	EV charging information.
Range and Maintenance	EvRangeMaintenance.tsx	Range and maintenance calculations.
Customer Dashboard	CustomerDashboard.tsx	Customer information and features.
Admin Dashboard	AnalyticsAdminDashboard.tsx	Administrative analytics.


7. Live Camera System
The live camera module uses browser camera APIs.

Main technology:
- JavaScript MediaDevices API.
- getUserMedia().
- MediaStream.
- HTML video element.
- Deterministic RGBA road-surface & visibility analyzer (`analyzeRoadSurfacePixels`, `estimateCameraVisibility`).
Camera Workflow
Physical Camera
      |
      v
Browser Permission
      |
      v
getUserMedia()
      |
      v
MediaStream
      |
      v
Video Element
      |
      v
Classical Optical CV Analysis
      |
      v
Road & Visibility Results
      |
      v
Cockpit Display

Important Camera Requirements
- Camera permission must be granted.
- HTTPS or localhost is required.
- The application must use a real MediaStream to claim that the camera is live.
- Sample images must not be presented as live camera footage.
- Camera access should stop when the user disables it or leaves the camera view.
8. GPS and Location Tracking
Tesla360 uses the browser Geolocation API.

Main file:

src/hooks/useLiveGps.ts

Available location information can include:
Field	Meaning
Latitude	North-south geographical position.
Longitude	East-west geographical position.
Speed	Device-reported or calculated speed.
Heading	Direction of movement.
Accuracy	Estimated location accuracy in metres.
Timestamp	Time of location measurement.


GPS Workflow
Device Location
      |
      v
Browser Geolocation API
      |
      v
GPS Coordinates
      |
      v
Latitude + Longitude
      |
      v
Location Processing
      |
      v
Map and Cockpit

Important: Browser GPS accuracy depends on the device hardware and available location services. A laptop may provide approximate location rather than precise GPS coordinates.
9. OpenStreetMap & Leaflet Integration
OpenStreetMap, React Leaflet, Nominatim, Overpass API, and OSRM provide free, API-key-free geographical visualization and navigation-related information.

Features include:
- OpenStreetMap tile display (`© OpenStreetMap contributors`).
- Browser Geolocation API vehicle tracking.
- Nominatim place search, geocoding, and reverse geocoding (rate-limited via Express `/api/osm/*` proxy).
- OSRM driving route computation.
- Overpass API nearby EV charging station and building discovery.
OpenStreetMap and map services are strictly separate from the physical camera system.

Design requirement: The main driving display uses the actual physical camera when the user selects camera mode. OpenStreetMap navigation remains a separate view, and no fake LIVE telemetry or simulated camera footage is displayed.
10. Classical Computer Vision
Tesla360 contains two deterministic computer-vision pipelines without any neural-network models.
A. Browser-Based Optical Analysis
Technology:
- HTML5 Canvas 2D RGBA frame sampling.
- `analyzeRoadSurfacePixels` & `estimateCameraVisibility`.
Purpose:
- Real-time road-surface luminance, glare/waterlogging, pothole contrast clusters, speed-breaker strips, and visibility estimation from live browser camera frames.
B. Python-Based OpenCV Pipeline (Optional)
Technology:
- FastAPI.
- OpenCV.
- NumPy.
- WebSockets.
Purpose:
- Receive camera frames via `WS /ws/perception`.
- Run Inverse Perspective Mapping (IPM) lane polynomial fitting & geometric width gating.
- Run shadow-rejected pothole verification with temporal persistence.
- Propagate calibrated pinhole + ground-plane distance uncertainty and multi-frame IoU tracking TTC bounds.
11. Navigation and Driving Intelligence
Tesla360 includes several utility engines.
File	Purpose
automotiveEngine.ts	EV range and maintenance calculations.
navigationEngine.ts	Distance, bearing and navigation state logic.
perceptionEngine.ts	Classical pixel CV, calibrated distance, blind-spot, and safety evaluation logic.
trafficEngine.ts	Traffic density and ETA calculations.
tripEngine.ts	Trip and GPS calculations.
validation.ts	Input validation.
voiceAlerts.ts	Voice alert functionality.
soundFx.ts	Sound effects.


These utilities provide application logic and deterministic calculations. They should not be described as a certified autonomous-driving system.
12. Vehicle Intelligence
Vehicle-related features include:
- Vehicle discovery.
- Vehicle specifications.
- Vehicle comparison.
- Vehicle viewing.
- Rule-based vehicle & OBD-II/DTC engineering advisor.
- EV range estimation.
- Maintenance information.
All calculations are deterministic and formula-based rather than produced by trained machine-learning models.
13. EV Charging System
The EV charging module is designed to display charging-related information.

Potential information includes:
- Charging station locations.
- Charger availability, if supplied by a reliable data source.
- Charging connector information, if available.
- Distance from current location.
- EV range information.
Real-time charger availability requires an appropriate live data provider. It should not be assumed from a map marker alone.
14. Deterministic EV & DTC Advisor
The vehicle advisor uses deterministic TypeScript engineering rules backed by the SQLite vehicle catalog and static OBD-II/EV diagnostic lookup tables.

Main file:

server/advisor.ts

The advisor supports:
- OBD-II / EV DTC fault lookup (`P0A80`, `P0A1F`, `U0100`, etc.) + thermal threshold diagnostics.
- Side-by-side EV comparison using physics and spec scoring.
- Physics-based EV range and DC fast-charging estimation (`predictEvRange`).
- Monsoon/high-mileage wear and service forecasting (`predictVehicleMaintenance`).
- Budget and ranking queries against SQLite vehicles without any external AI API key.
15. Backend Architecture
Tesla360 has two backend implementations.
A. Express Backend
Main file: server.ts

Responsibilities:
- API routing.
- Authentication.
- Vehicle management.
- Customer operations.
- Deterministic EV & DTC advisor (`POST /api/advisor/query`).
- Admin operations.
- Database communication.
- Vite development middleware.
B. Python FastAPI Backend
Main file: backend/main.py

Responsibilities:
- Health endpoint (`/api/health`).
- Camera calibration endpoints (`/api/calibration`, `/api/calibration/evaluate`).
- Classical OpenCV camera-frame WebSocket processing (`WS /ws/perception`).
The Python backend is separate from the main Express server and is optional during local development.
## 16. API Endpoints (Updated Phases 2–8)

### Express API (`server.ts` & `server/phaseRoutes.ts`)
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| GET | `/api/health` | Application health and advisor readiness. |
| GET | `/api/diagnostics/system` | Security-safe runtime, SQLite WAL, ANPR HMAC security status, traffic provider health, GNSS, and Python backend diagnostics. |
| GET | `/api/perception/status` | Checks optional Python OpenCV perception backend availability. |
| GET | `/api/gnss/status` | Physical Serial/TCP GNSS receiver readiness (honest `disconnected` when absent). |
| GET | `/api/traffic/live` | Server-side HERE Traffic v7 / TomTom Flow v4 query with bounded retry & TTL cache (returns `unavailable` when keys absent). |
| POST | `/api/anpr/tokenize` | Computes keyed HMAC-SHA256 privacy token & masked display (`GJ05**1234`), storing only masked audit metadata (never raw plates). |
| POST | `/api/anpr/verify` | Constant-time (`timingSafeEqual`) HMAC plate verification supporting key rotation (`TESLA360_ANPR_HMAC_SECRET_PREVIOUS`). |
| GET | `/api/anpr/audit-logs` | Authenticated masked ANPR audit log feed (`rawPlatePersisted: false`). |
| POST | `/api/navigation/optimize-route` | Dijkstra / A\* directed-graph routing with delay comparison (incl. `adajan_pal_rto` preset; `requiresDriverApproval: true`). |
| GET | `/api/osm/search`, `/api/osm/reverse` | Rate-limited Nominatim search and reverse geocoding. |
| GET | `/api/osm/chargers`, `/api/osm/buildings` | Overpass API EV charger and nearby building discovery. |
| POST | `/api/osm/route` | OSRM driving route and corridor alternates. |
| POST | `/api/advisor/query` | Deterministic rule-based EV & DTC advisor query. |

### Python FastAPI (`backend/main.py`)
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| GET | `/api/health` | Health check, 9-camera summary, GNSS probe, and RoadScenePipeline status. |
| GET | `/api/cameras` / `/api/cameras/health` | 9-position camera registry, queue drop stats, FPS, and latency metrics. |
| POST | `/api/cameras/{position}/bind` | Bind hardware OpenCV index (`VideoCapture`) or browser WS adapter cleanly. |
| POST | `/api/cameras/{position}/unbind` | Disconnect and reset a camera slot. |
| POST | `/api/cameras/calibration/{position}` | Per-slot pinhole intrinsics and mount geometry calibration. |
| POST | `/api/anpr/scan` | Classical non-neural Indian ANPR scan (masked output + HMAC token + `Unreadable Plate` fallback; zero crop persistence). |
| POST | `/api/anpr/verify` | Constant-time HMAC-SHA256 verification supporting key rotation. |
| GET | `/api/gnss/status` / POST `/api/gnss/parse-nmea` | Hardware GNSS status and NMEA-0183 (`$GPGGA`, `$GNRMC`, `$GPVTG`) parser with Null-Island `(0,0)` rejection. |
| WebSocket | `/ws/perception` | Classical MOG2/Canny detector (`Unknown Object` fallback), IPM lanes, shadow-rejected potholes, IoU tracker, & traffic metrics. |

## 18. Environment Variables
- `HERE_API_KEY`: Optional server-side HERE Traffic API v7 key (never expose with `VITE_` prefix).
- `TOMTOM_API_KEY`: Optional server-side TomTom Traffic Flow v4 key (never expose with `VITE_` prefix).
- `TESLA360_ANPR_HMAC_SECRET` / `TESLA360_ANPR_HMAC_SECRET_PREVIOUS`: Optional server-side HMAC-SHA256 keys (min 16 chars) for deterministic privacy-preserving plate tokenization and key rotation (falls back to runtime random secret if unset).
- `TESLA360_GNSS_SERIAL_DEVICE`: Optional Linux serial GNSS device path (e.g. `/dev/ttyACM0`).
- `TESLA360_GNSS_TCP_HOST` / `TESLA360_GNSS_TCP_PORT`: Optional `gpsd`/NMEA TCP stream host and port.
- `TESLA360_ADMIN_PASSCODE`, `TESLA360_ALLOWED_ORIGINS`, `PERCEPTION_INTERNAL_URL`, `PERCEPTION_PUBLIC_WS_URL`, `VITE_PERCEPTION_API_URL`, `VITE_PERCEPTION_WS_URL`.

## 21. Build and Quality Checks
```bash
npm run build
npm run lint
npm test
python3 -m unittest discover -s backend/tests -v
```

## 22. Engineering & Testing Documentation
- [Audit Report](./TESLA360_AUDIT_REPORT.md)
- [Implementation Report](./TESLA360_IMPLEMENTATION_REPORT.md)
- [Test Report](./TESLA360_TEST_REPORT.md)
- [Security Report](./TESLA360_SECURITY_REPORT.md)
- [Deployment Guide](./TESLA360_DEPLOYMENT_GUIDE.md)
- [Hardware Testing Guide](./TESLA360_HARDWARE_TESTING_GUIDE.md)

## 24. Important Limitations
Tesla360 is a deterministic engineering prototype using zero neural/AI inference models. Physical hardware cameras, physical GNSS receivers, and paid HERE/TomTom traffic keys require actual hardware and user credentials; when absent, the application honestly reports `Unavailable` / `Disconnected` / `Unreadable Plate` / `Unknown Object` and never fabricates live telemetry or automatically actuates vehicle controls.

