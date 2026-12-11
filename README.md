Tesla360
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
16. API Endpoints
Express API
Method	Endpoint	Purpose
GET	/api/health	Application health and advisor readiness.
GET	/api/perception/status	Checks optional local Python OpenCV perception backend availability.
GET	/api/osm/search	Rate-limited Nominatim place search proxy.
GET	/api/osm/reverse	Rate-limited Nominatim reverse-geocoding proxy.
GET	/api/osm/chargers	Overpass API nearby EV charger lookup.
GET	/api/osm/buildings	Overpass API nearby building lookup.
POST	/api/osm/route	OSRM driving route calculation.
GET	/api/docs	API documentation route.
GET	/api/auth/admin-status	Admin status.
GET	/api/auth/me	Current user information.
POST	/api/auth/register	User registration.
POST	/api/auth/login	User login.
POST	/api/auth/admin-claim	Initial admin claim.
POST	/api/auth/admin-login	Admin login.
POST	/api/auth/logout	Logout.
GET	/api/vehicles	Retrieve vehicles.
POST	/api/vehicles/:id/view	Record vehicle view.
POST	/api/advisor/query	Deterministic rule-based EV & DTC advisor query.
GET	/api/customer/favorites	Retrieve favorites.
POST	/api/customer/favorites	Add favorite.
DELETE	/api/customer/favorites/:vehicleId	Remove favorite.
GET	/api/customer/comparisons	Retrieve comparisons.
POST	/api/customer/comparisons	Save comparison.
DELETE	/api/customer/comparisons/:id	Delete comparison.
GET	/api/analytics	Retrieve analytics.
GET	/api/admin/overview	Admin overview.
POST	/api/admin/vehicles	Add vehicle.
PUT	/api/admin/vehicles/:id	Update vehicle.
DELETE	/api/admin/vehicles/:id	Delete vehicle.
PUT	/api/admin/settings	Update settings.


Python FastAPI
Method	Endpoint	Purpose
GET	/api/health	Health check and RoadScenePipeline status.
GET	/api/calibration	Inspect active pinhole camera intrinsics.
POST	/api/calibration	Update camera calibration parameters.
POST	/api/calibration/evaluate	Evaluate distance RMSE on ground-truth samples.
WebSocket	/ws/perception	Receive and process camera frames with classical OpenCV CV.


17. Database Architecture
The main application uses SQLite through Node.js.

Main file:

server/db.ts

The database supports application records such as:
- Users.
- Sessions.
- Vehicles.
- Favorites.
- Comparisons.
- Platform settings.
- Application events.
The Express server stores users, sessions, vehicles, favorites, comparisons, platform settings, and application events in local SQLite (`server/db.ts`).
18. Environment Variables
The application runs out of the box with zero AI API keys, paid map keys, or external perception environment variables required. Optional server variables can be placed in a .env file in the project root.
Variable	Purpose	Required?
TESLA360_ADMIN_PASSCODE	Initial admin setup passcode.	Optional
TESLA360_CORS_ORIGINS	Python backend CORS allowlist.	Optional
PERCEPTION_API_URL	Optional local Python OpenCV perception URL.	Optional


Example
TESLA360_ADMIN_PASSCODE=your_secure_passcode

TESLA360_CORS_ORIGINS=http://localhost:3000

Security & Optional Backends:
- Never commit .env to GitHub.
- Never expose private API keys using VITE_ variables.
- Maps, geocoding, EV chargers, and routing use free OpenStreetMap services (Leaflet, Nominatim, Overpass API, OSRM) with no API key required.
- The Python perception REST/WebSocket backend is completely optional during local development. When unavailable, the UI clearly displays "Optical CV Perception Backend Not Connected" and falls back cleanly to browser-local classical road-surface CV without fake telemetry.
- Use strong secrets in production.
19. Installation
Requirements
Install:
- Node.js.
- Python 3.11 or compatible version.
- Git.
- npm or Bun.
Clone Repository
git clone https://github.com/denishkanani/Tesla360.git

cd Tesla360

Install Frontend Dependencies
npm install

Configure Environment
Create .env using .env.example as a reference.

Add the required API keys.
Start Main Application
npm run dev

The Express server and Vite development middleware are started through the configured development script.

Open:
http://localhost:3000

Use the actual address printed by the terminal if the configured port is different.
20. Run Python Backend
Open another PowerShell terminal.
cd backend

Create virtual environment:
python -m venv .venv

Activate:
.venv\Scripts\Activate.ps1

Install dependencies:
pip install -r requirements.txt

Start backend:
uvicorn main:app --reload

FastAPI documentation:
http://127.0.0.1:8000/docs

21. Build and Quality Checks
Frontend production build:
npm run build

TypeScript checking:
npm run lint

The project snapshot contains TypeScript test files, but does not define a dedicated frontend test script in package.json.

Python tests for the separate visiondrive-ai scaffold can be run from its configured project environment:
pytest

22. Security and Privacy
Tesla360 should follow these principles:
1. Protect API keys.
2. Hash passwords securely.
3. Use authenticated sessions.
4. Validate user inputs.
5. Restrict API access.
6. Configure CORS carefully.
7. Request camera permission explicitly.
8. Request location permission explicitly.
9. Avoid storing unnecessary camera footage.
10. Protect personal and vehicle-related data.
Camera and GPS access should be transparent to users.
23. Current Implementation Status
The following table distinguishes existing source-code features from features that still require further development.
Feature	Status in inspected source
React frontend	Implemented
Express backend	Implemented
SQLite database	Implemented
User authentication	Implemented
Vehicle APIs	Implemented
Deterministic EV & DTC Advisor	Implemented (rule-based, zero external APIs)
Browser camera integration	Implemented
Browser classical optical CV	Implemented
Browser GPS	Implemented
OpenStreetMap & Leaflet integration	Implemented
3D visualization	Implemented
Vehicle comparison	Implemented
EV range calculations	Implemented
Python FastAPI backend	Optional (shows clear status when disconnected)
Python WebSocket perception endpoint	Optional (classical OpenCV IPM & pothole CV)
Custom autonomous-driving model	Not applicable (deterministic system)
Complete autonomous driving	Not implemented
Certified safety system	Not implemented
VisionDrive AI full pipeline	Legacy unused directory; not part of Tesla360 runtime


24. Important Limitations
Tesla360 is a research prototype.

It must not be used as a replacement for:
- A certified ADAS system.
- A vehicle manufacturer's safety system.
- A professional navigation device.
- A validated collision-warning system.
- A certified autonomous-driving platform.
Computer vision and sensor heuristics can be inaccurate. GPS can be unreliable. Camera visibility can be limited. Network services can fail.

All driving decisions must remain under the control of a qualified human driver.
25. GitHub Repository
Repository:
https://github.com/denishkanani/Tesla360

Owner:
denishkanani
26. Project Vision
Tesla360 explores how deterministic classical computer vision, GPS, real-time camera processing, automotive engineering formulas, and intelligent vehicle interfaces can work together transparently without black-box neural dependencies.
