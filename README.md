Tesla360
AI-Powered Automotive Platform, Smart Driving Cockpit & Vehicle Intelligence System
1. Project Overview
Tesla360 is an AI-powered automotive platform designed to combine vehicle discovery, intelligent driving assistance, real-time camera monitoring, GPS tracking, navigation, EV information, and vehicle analytics in one application.

The project aims to create a unified automotive experience inspired by modern intelligent vehicle technology.

The platform combines:
- AI-powered vehicle assistance.
- Real-time camera access.
- GPS-based location tracking.
- Map-based navigation.
- Computer vision and object detection.
- 3D vehicle visualization.
- EV charging station discovery.
- Vehicle comparison.
- Driving analytics.
- Customer and admin dashboards.
Important: Tesla360 is an independent research and development project. It is not an official Tesla product and is not a certified autonomous-driving or safety system.
2. Main Objectives
No.	Objective	Description
1	AI Automotive Platform	Build an intelligent automotive application.
2	Live Camera	Access the physical device camera.
3	GPS Tracking	Track current geographical location.
4	Smart Navigation	Display maps, routes and location information.
5	Computer Vision	Detect objects using AI models.
6	Vehicle Intelligence	Provide vehicle specifications and comparisons.
7	EV Intelligence	Display charging stations and EV information.
8	AI Assistant	Answer automotive-related questions.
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
AI Integration	Google Gemini API
Computer Vision	TensorFlow.js, COCO-SSD
Python Backend	FastAPI
Object Detection	Ultralytics YOLO
Image Processing	OpenCV
Numerical Computing	NumPy
3D Graphics	Three.js
Maps	Google Maps Platform
Charts	Recharts
Animation	Motion
Icons	Lucide React
Testing	Pytest and existing TypeScript test files
Version Control	Git and GitHub


4. Project Architecture
Tesla360 contains three main application areas.
Component	Responsibility
React Frontend	User interface, cockpit, camera, maps and dashboards.
Express Backend	Authentication, vehicle data, AI assistant and application APIs.
Python FastAPI Backend	Camera-frame processing, perception, trips, incidents and telemetry.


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
  GPS          AI Assistant    Gemini API
  Maps         EV Charging
  3D View      Comparison
          |
          |
    PYTHON AI BACKEND
          |
       FastAPI
          |
     +----+-----+
     |          |
  OpenCV       YOLO
     |          |
  Frames     Detection
     |
  Perception
     |
  WebSocket

5. Complete Project Folder Structure
The following structure reflects the source project snapshot previously inspected.
Tesla360/
│
├── .env.example
├── .gitignore
├── README.md
├── package.json
├── bun.lock
├── tsconfig.json
├── vite.config.ts
├── index.html
├── metadata.json
├── server.ts
│
├── server/
│   ├── ai.ts
│   ├── auth.ts
│   └── db.ts
│
├── backend/
│   ├── README.md
│   ├── main.py
│   └── requirements.txt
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
Live Camera	LiveCameraFeed.tsx	Physical camera access and browser-side object detection.
GPS	useLiveGps.ts	Browser GPS location and tracking.
India Map	RealIndiaMap.tsx	Google Maps integration.
Map Reality	MapSyncedRealView.tsx	Synchronizes map and reality views.
3D Reality	RealityView3D.tsx	Three.js-based 3D environment.
Vehicle Viewer	VehicleViewer360.tsx	Interactive vehicle visualization.
AI Assistant	AiCarAssistant.tsx	Automotive AI assistant interface.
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
- TensorFlow.js.
- COCO-SSD.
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
AI Object Detection
      |
      v
Detection Results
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
9. Google Maps Integration
Google Maps is used for geographical visualization and navigation-related information.

Features include:
- Map display.
- Location visualization.
- Place search.
- Geocoding.
- Reverse geocoding.
- Nearby EV charger discovery.
- Map-based building information.
Google Maps is separate from the physical camera system.

Design requirement: The main driving display should use the actual physical camera when the user selects camera mode. Google Maps should remain a separate navigation view.
10. AI and Computer Vision
Tesla360 contains two computer-vision approaches.
A. Browser-Based Detection
Technology:
- TensorFlow.js.
- COCO-SSD.
Purpose:
- Object detection from browser camera frames.
- Display detected objects.
- Support visual perception experiments.
B. Python-Based Detection
Technology:
- FastAPI.
- OpenCV.
- Ultralytics YOLO.
- NumPy.
- WebSockets.
Purpose:
- Receive camera frames.
- Process images.
- Run configured object detection.
- Return perception information.
Important: Detection capabilities depend on the model being installed and configured. The presence of a YOLO integration does not mean Tesla360 includes a custom-trained autonomous-driving model.
11. Navigation and Driving Intelligence
Tesla360 includes several utility engines.
File	Purpose
automotiveEngine.ts	EV range and maintenance calculations.
navigationEngine.ts	Distance, bearing and navigation state logic.
perceptionEngine.ts	Perception-related helper logic.
trafficEngine.ts	Traffic density and ETA calculations.
tripEngine.ts	Trip and GPS calculations.
validation.ts	Input validation.
voiceAlerts.ts	Voice alert functionality.
soundFx.ts	Sound effects.


These utilities provide application logic and calculations. They should not be described as a complete autonomous-driving system.
12. Vehicle Intelligence
Vehicle-related features include:
- Vehicle discovery.
- Vehicle specifications.
- Vehicle comparison.
- Vehicle viewing.
- Vehicle-related AI assistance.
- EV range estimation.
- Maintenance information.
Some calculations are formula-based rather than produced by trained machine-learning models.
13. EV Charging System
The EV charging module is designed to display charging-related information.

Potential information includes:
- Charging station locations.
- Charger availability, if supplied by a reliable data source.
- Charging connector information, if available.
- Distance from current location.
- EV range information.
Real-time charger availability requires an appropriate live data provider. It should not be assumed from a map marker alone.
14. AI Assistant
The AI assistant uses Google's Gemini API through the server-side AI service.

Main file:

server/ai.ts

The assistant is designed to support automotive-related questions and vehicle information.

Requirements:
- Valid Gemini API key.
- Supported model access.
- Server-side API configuration.
- Proper error handling.
The Gemini API key must never be exposed in frontend code.
15. Backend Architecture
Tesla360 has two backend implementations.
A. Express Backend
Main file: server.ts

Responsibilities:
- API routing.
- Authentication.
- Vehicle management.
- Customer operations.
- AI assistant integration.
- Admin operations.
- Database communication.
- Vite development middleware.
B. Python FastAPI Backend
Main file: backend/main.py

Responsibilities:
- Health endpoint.
- Trip management.
- Incident management.
- Telemetry processing.
- Camera-frame WebSocket processing.
- Optional YOLO-based detection.
The Python backend is separate from the main Express server.
16. API Endpoints
Express API
Method	Endpoint	Purpose
GET	/api/health	Application health.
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
POST	/api/ai/assistant	AI assistant request.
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
GET	/api/health	Health check.
GET	/api/trips	Retrieve trips.
POST	/api/trips	Create trip.
GET	/api/incidents	Retrieve incidents.
POST	/api/incidents	Create incident.
DELETE	/api/incidents/{id}	Delete incident.
POST	/api/telemetry	Submit telemetry.
WebSocket	/ws/perception	Receive and process camera frames.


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
The Python backend has its own SQLite persistence for:
- Trips.
- Incidents.
- Telemetry events.
The two backends should not be assumed to share the same database automatically.
18. Environment Variables
Create a .env file in the project root.
Variable	Purpose	Required?
VITE_GOOGLE_MAPS_API_KEY	Google Maps frontend integration.	If Maps are used
GEMINI_API_KEY	Gemini AI assistant access.	If AI assistant is used
TESLA360_ADMIN_PASSCODE	Initial admin setup passcode.	Optional
TESLA360_ALLOWED_ORIGINS	Python backend CORS allowlist.	Optional
TESLA360_API_KEY	Optional Python backend API authentication.	Optional
TESLA360_DB_PATH	Python backend database path configuration.	Optional


Example
VITE_GOOGLE_MAPS_API_KEY=your_google_maps_key

GEMINI_API_KEY=your_gemini_api_key

TESLA360_ADMIN_PASSCODE=your_secure_passcode

TESLA360_ALLOWED_ORIGINS=http://localhost:3000

TESLA360_API_KEY=your_secure_api_key

TESLA360_DB_PATH=./tesla360.db

Security:
- Never commit .env to GitHub.
- Never expose private API keys using VITE_ variables.
- Restrict Google Maps API keys by website referrer and enabled APIs.
- Use strong secrets in production.
The variables VITE_PERCEPTION_API_URL, VITE_PERCEPTION_WS_URL, TESLA360_CORS_ORIGINS, TESLA360_YOLO_WEIGHTS, TESLA360_LANE_MODEL_PATH and TESLA360_HAZARD_MODEL_PATH were not referenced in the inspected source snapshot. Do not add them as supported settings unless the code is updated to read them.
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
AI assistant integration	Implemented, requires API configuration
Browser camera integration	Implemented
Browser object detection	Integrated
Browser GPS	Implemented
Google Maps integration	Integrated
3D visualization	Implemented
Vehicle comparison	Implemented
EV range calculations	Implemented
Python FastAPI backend	Implemented
Python WebSocket perception endpoint	Implemented
YOLO integration	Present, requires model configuration
Custom autonomous-driving model	Not established
Complete autonomous driving	Not implemented
Certified safety system	Not implemented
VisionDrive AI full pipeline	Not implemented; Stage 1 scaffold


24. Future Development Roadmap
Phase	Planned Development
Phase 1	Improve application architecture and code quality.
Phase 2	Improve physical camera integration.
Phase 3	Improve GPS accuracy reporting and tracking.
Phase 4	Integrate reliable object detection models.
Phase 5	Add vehicle, pedestrian and traffic-sign detection.
Phase 6	Add lane detection and road understanding.
Phase 7	Improve tracking across video frames.
Phase 8	Add distance estimation with calibrated sensors or suitable depth methods.
Phase 9	Develop risk assessment and warning systems.
Phase 10	Add trip recording and incident reporting.
Phase 11	Improve AI assistant and automotive knowledge.
Phase 12	Add monitoring, evaluation and deployment infrastructure.


25. Important Limitations
Tesla360 is a research prototype.

It must not be used as a replacement for:
- A certified ADAS system.
- A vehicle manufacturer's safety system.
- A professional navigation device.
- A validated collision-warning system.
- A certified autonomous-driving platform.
Object detection can be inaccurate. GPS can be unreliable. Camera visibility can be limited. Network services can fail.

All driving decisions must remain under the control of a qualified human driver.
26. GitHub Repository
Repository:
https://github.com/denishkanani/Tesla360

Owner:
denishkanani
27. Project Vision
Tesla360 aims to explore how artificial intelligence, computer vision, GPS, real-time camera processing, automotive software and intelligent vehicle interfaces can work together in a unified platform.

The long-term goal is to develop a modular automotive intelligence platform with reliable perception, transparent system status, measurable performance and responsible AI integration.
