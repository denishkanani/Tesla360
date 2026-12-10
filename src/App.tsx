import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Camera, Map, Navigation2, X } from 'lucide-react';
import { CockpitTelemetryBar } from './components/CockpitTelemetryBar';
import { CockpitTopBar } from './components/CockpitTopBar';
import { DriveCockpitSidebar } from './components/DriveCockpitSidebar';
import { GeocodeSync } from './components/GeocodeSync';
import {
  LiveCameraFeed,
  type CameraControlHandle,
  type CameraMetaSnapshot,
} from './components/LiveCameraFeed';
import { MapSyncedRealView } from './components/MapSyncedRealView';
import { MovableMiniScreen } from './components/MovableMiniScreen';
import { RealIndiaMap } from './components/RealIndiaMap';
import { RealityVerificationBar } from './components/RealityVerificationBar';
import { RealityView3D } from './components/RealityView3D';
import { Tesla360Hub } from './components/Tesla360Hub';
import { VehicleIntelligenceCentre } from './components/intelligence/VehicleIntelligenceCentre';
import { Tesla360EngineeringLab } from './components/lab/Tesla360EngineeringLab';
import { useLiveGps } from './hooks/useLiveGps';
import { platformApi } from './services/platformApi';
import type {
  EvChargingStation,
  HubSectionTab,
  PlatformUser,
  SavedComparison,
  VehicleSpec,
  WorkspaceMode,
} from './types/platform';
import {
  AccelerationTelemetry,
  CameraFacingMode,
  CameraSlot,
  CockpitLayoutMode,
  CockpitViewTab,
  DetectedPerceptionObject,
  DriveProfile,
  DrivingState,
  FloatingMiniMode,
  GpsReading,
  GpsSourceMode,
  IncidentSnapshot,
  LaneChangeDirection,
  LatLngLiteral,
  LiveRoadContext,
  NearbyMapBuilding,
  PassByTrackerState,
  PersonalizedPreferences,
  RealPlace,
  RouteSummary,
  TrafficSignalState,
  TripComputerMetrics,
  TripLogEntry,
  TripWaypoint,
  VisionEngineSource,
  WeatherCondition,
  WorldRenderMode,
} from './types/trip';
import {
  computeLiveNavigationProgress,
  createInitialPassByState,
  sampleRoutePointAtDistance,
  updateRoadAndBuildingPassTracker,
} from './utils/navigationEngine';
import {
  buildPrototypeTestScenario,
  classifyLiveSceneContext,
  evaluateLaneChangeAssist,
  evaluatePerceptionSafety,
  summarizeRealityVerification,
} from './utils/perceptionEngine';
import {
  classifyTrafficDensity,
  computeSmartJourneyEta,
  evaluateSmartRouteRecommendation,
  predictTrafficOutlook,
  recordCorridorCongestion,
} from './utils/trafficEngine';
import {
  calculateAdvisorySpeed,
  checkWaypointArrival,
  computeAccelerationTelemetry,
  computeBearingDegrees,
  createDefaultPreferences,
  deriveGearState,
  evaluateDrivingTransition,
  haversineMeters,
  recordPlaceVisit,
  toggleFavoritePlace,
} from './utils/tripEngine';
import { playFsdChime } from './utils/soundFx';
import {
  sanitizeIncidentSnapshot,
  sanitizeStoredPreferences,
  validateConfidenceFloor,
} from './utils/validation';
import { announceSafetyAlert, cancelVoiceAlerts } from './utils/voiceAlerts';

const PREFS_STORAGE_KEY = 'indiadrive_ai_prefs_v1';
const INCIDENTS_STORAGE_KEY = 'tesla360_incidents_v1';

// Authentic real-world Bengaluru city corridor for 1-click live road & building pass-by review
const DEMO_INDIAN_ORIGIN: RealPlace = {
  placeId: 'demo-mg-road-blr',
  name: 'MG Road Metro Station',
  address: 'Mahatma Gandhi Road, Ashok Nagar, Bengaluru, Karnataka',
  location: { lat: 12.9756, lng: 77.6066 },
};
const DEMO_INDIAN_DEST: RealPlace = {
  placeId: 'demo-indiranagar-100ft-blr',
  name: 'Indiranagar 100 Feet Road',
  address: '100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru, Karnataka',
  location: { lat: 12.9784, lng: 77.6408 },
};

function formatClock(): string {
  return new Date().toTimeString().slice(0, 8);
}

export default function App() {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY ?? '';

  // Tier 2 Top-Level Quota Banner State
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const [preferences, setPreferences] = useState<PersonalizedPreferences>(() => {
    try {
      const saved = localStorage.getItem(PREFS_STORAGE_KEY);
      if (saved) return sanitizeStoredPreferences(JSON.parse(saved));
    } catch {
      // ignore localStorage read failure
    }
    return createDefaultPreferences();
  });

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(preferences));
    } catch {
      // ignore localStorage write failure
    }
  }, [preferences]);

  const {
    gpsStatus,
    gpsReading,
    gpsError,
    lastUpdatedAt: lastGpsUpdatedAt,
    accuracyEval: gpsAccuracyEval,
    isWatching: gpsIsWatching,
    isSecureContext: gpsSecureContext,
    requestGps,
    stopGps,
  } = useLiveGps();

  // Default main driving screen is the real physical camera; Google Maps lives in the separate Navigation Map screen
  const [layoutMode, setLayoutMode] = useState<CockpitLayoutMode>('camera');
  const [navigationViewMode, setNavigationViewMode] = useState<'map' | 'streetview'>('map');
  const [activeTab, setActiveTab] = useState<CockpitViewTab>('cockpit');
  const [mobilePane, setMobilePane] = useState<'reality' | 'map' | 'camera' | 'controls'>('camera');
  const [weather, setWeather] = useState<WeatherCondition>('clear');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [voiceAlertsEnabled, setVoiceAlertsEnabled] = useState(false);
  const [floatingMiniMode, setFloatingMiniMode] = useState<FloatingMiniMode>('none');
  const [swapMainPanes, setSwapMainPanes] = useState(false);
  const [worldMode, setWorldMode] = useState<WorldRenderMode>('auto_real');
  const [followVehicle, setFollowVehicle] = useState(true);
  const [realityCamAngle, setRealityCamAngle] = useState<'chase' | 'overhead'>('chase');

  const [incidents, setIncidents] = useState<IncidentSnapshot[]>(() => {
    try {
      const saved = localStorage.getItem(INCIDENTS_STORAGE_KEY);
      if (saved) {
        const arr = JSON.parse(saved);
        if (Array.isArray(arr)) {
          return arr
            .map(sanitizeIncidentSnapshot)
            .filter((x): x is IncidentSnapshot => x !== null)
            .slice(0, 12);
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(INCIDENTS_STORAGE_KEY, JSON.stringify(incidents.slice(0, 12)));
    } catch {
      // ignore storage quota errors
    }
  }, [incidents]);

  const cameraSnapshotterRef = useRef<(() => string | null) | null>(null);
  const handleRegisterSnapshotter = useCallback((fn: (() => string | null) | null) => {
    cameraSnapshotterRef.current = fn;
  }, []);

  const [tripComputer, setTripComputer] = useState<TripComputerMetrics>({
    tripDistanceMeters: 0,
    maxSpeedKmh: 0,
    avgSpeedKmh: 0,
    driveSeconds: 0,
    estimatedWhPerKm: 148,
  });
  const lastTripPosRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);

  // Never silently seed demo coordinates as live GPS — starts null until real GPS or explicit manual fallback
  const [manualOrigin, setManualOrigin] = useState<RealPlace | null>(null);
  const [waypoints, setWaypoints] = useState<TripWaypoint[]>([]);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Tesla360 Platform State (Workspace, Hub Tabs, SQLite Catalog, Auth strictly in memory, EV Chargers)
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('cockpit');
  const [hubTab, setHubTab] = useState<HubSectionTab>('discover');
  const [vehicles, setVehicles] = useState<VehicleSpec[]>([]);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<PlatformUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(['tesla-model-3-highland-lr']);
  const [compareIds, setCompareIds] = useState<string[]>([
    'tesla-model-3-highland-lr',
    'hyundai-ioniq-5-awd',
    'tata-curvv-ev-empowered',
  ]);
  const [savedComparisons, setSavedComparisons] = useState<SavedComparison[]>([]);
  const [batteryPct, setBatteryPct] = useState<number>(82);
  const [predictedRangeKm, setPredictedRangeKm] = useState<number>(465);
  const [showEvChargers, setShowEvChargers] = useState<boolean>(true);
  const [chargerScanNonce, setChargerScanNonce] = useState<number>(0);
  const [chargerState, setChargerState] = useState<{
    chargers: EvChargingStation[];
    loading: boolean;
    error: string | null;
  }>({ chargers: [], loading: false, error: null });

  const refreshVehicles = useCallback(async () => {
    try {
      const res = await platformApi.getVehicles();
      setVehicles(res.vehicles);
      setSelectedVehicleId((prev) => prev ?? res.vehicles[0]?.id ?? null);
    } catch {
      // Backend might be restarting; gracefully keep current list
    }
  }, []);

  useEffect(() => {
    void refreshVehicles();
  }, [refreshVehicles]);

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.id === selectedVehicleId) ?? vehicles[0] ?? null,
    [vehicles, selectedVehicleId]
  );

  const handleSelectVehicle = useCallback((v: VehicleSpec) => {
    setSelectedVehicleId(v.id);
    platformApi.trackVehicleView(v.id).catch(() => {});
  }, []);

  const handleAuthSuccess = useCallback(async (user: PlatformUser, token: string) => {
    setAuthUser(user);
    setAuthToken(token);
    try {
      const [favRes, cmpRes] = await Promise.all([
        platformApi.getFavorites(token),
        platformApi.getComparisons(token),
      ]);
      setFavoriteIds(favRes.favoriteIds);
      setSavedComparisons(cmpRes.comparisons);
    } catch {
      // keep existing client state on transient error
    }
  }, []);

  const handleLogout = useCallback(async () => {
    if (authToken) {
      await platformApi.logout(authToken).catch(() => {});
    }
    setAuthUser(null);
    setAuthToken(null);
  }, [authToken]);

  const handleToggleFavoriteVehicle = useCallback(
    async (vehicleId: string) => {
      const isFav = favoriteIds.includes(vehicleId);
      setFavoriteIds((prev) =>
        isFav ? prev.filter((id) => id !== vehicleId) : [vehicleId, ...prev]
      );
      if (authToken) {
        try {
          if (isFav) await platformApi.removeFavorite(vehicleId, authToken);
          else await platformApi.addFavorite(vehicleId, authToken);
        } catch {
          // ignore transient error
        }
      }
    },
    [favoriteIds, authToken]
  );

  const handleToggleCompareId = useCallback((vehicleId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(vehicleId)) {
        return prev.length > 2 ? prev.filter((id) => id !== vehicleId) : prev;
      }
      return [vehicleId, ...prev].slice(0, 3);
    });
  }, []);

  const handleSaveComparison = useCallback(
    async (title: string, vehicleIds: string[]) => {
      if (authToken) {
        const res = await platformApi.saveComparison({ title, vehicleIds, notes: '' }, authToken);
        setSavedComparisons((prev) => [res.comparison, ...prev]);
      } else {
        setSavedComparisons((prev) => [
          {
            id: `local-${Date.now()}`,
            userId: 'guest',
            title,
            vehicleIds,
            notes: '',
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
    },
    [authToken]
  );

  const handleDeleteComparison = useCallback(
    async (id: string) => {
      if (authToken && !id.startsWith('local-')) {
        await platformApi.deleteComparison(id, authToken);
      }
      setSavedComparisons((prev) => prev.filter((c) => c.id !== id));
    },
    [authToken]
  );

  const [drivingState, setDrivingState] = useState<DrivingState>('standby');
  const [holdLocked, setHoldLocked] = useState(false);
  const [waitElapsedSec, setWaitElapsedSec] = useState(0);
  const [stationaryDurationSec, setStationaryDurationSec] = useState(0);

  // Stationary desktop route-preview stepper (strictly badged SIMULATED ROUTE PREVIEW)
  const [previewDriving, setPreviewDriving] = useState(false);
  const [previewReading, setPreviewReading] = useState<GpsReading | null>(null);
  const previewIndexRef = useRef(0);

  // Live Vision & Physical Camera state (defaults to rear/environment-facing camera on mobile)
  const [cameraSlot, setCameraSlot] = useState<CameraSlot>('front');
  const [cameraFacingMode, setCameraFacingMode] = useState<CameraFacingMode>('environment');
  const [selectedCameraDeviceId, setSelectedCameraDeviceId] = useState<string>('');
  const cameraControlRef = useRef<CameraControlHandle | null>(null);
  const [cameraMeta, setCameraMeta] = useState<CameraMetaSnapshot>({
    status: 'standby',
    error: null,
    facingMode: 'environment',
    selectedDeviceId: '',
    activeDeviceLabel: null,
    devices: [],
    backendNote: 'Ready · FastAPI YOLOv8 with TF.js COCO-SSD fallback',
    lastDetectionAt: null,
  });
  const [centralRealityMode, setCentralRealityMode] = useState<'map_real' | 'dual' | '3d' | 'camera'>('3d');
  const [aiModelStatus, setAiModelStatus] = useState<'idle' | 'loading' | 'ready' | 'fastapi'>('idle');
  const [networkOnline, setNetworkOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [liveRoadContext, setLiveRoadContext] = useState<LiveRoadContext>({
    roadName: null,
    neighborhood: null,
    city: null,
    formattedAddress: null,
    nearbyLandmarks: [],
    source: 'unavailable',
    updatedAt: null,
  });
  const [nearbyBuildings, setNearbyBuildings] = useState<NearbyMapBuilding[]>([]);

  useEffect(() => {
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const [prototypeTestActive, setPrototypeTestActive] = useState(false);
  const [testSignalOverride, setTestSignalOverride] = useState<TrafficSignalState | undefined>(undefined);
  const [showCamPip, setShowCamPip] = useState(false);
  const [laneChangeRequest, setLaneChangeRequest] = useState<LaneChangeDirection>(null);
  const [visionSource, setVisionSource] = useState<VisionEngineSource>('standby');
  const [detectedObjects, setDetectedObjects] = useState<DetectedPerceptionObject[]>([]);
  const [laneMeta, setLaneMeta] = useState({
    laneDetected: false,
    leftOffset: 1.75,
    rightOffset: 1.75,
  });

  // Adjustable main-screen pane split percentages, sidebar width, 3D camera angle & Real-vs-Not settings
  const [cameraSplitPct, setCameraSplitPct] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('indiadrive_cam_split_v1');
      if (saved) {
        const n = Number(saved);
        if (Number.isFinite(n) && n >= 24 && n <= 62) return n;
      }
    } catch {
      // ignore
    }
    return 36;
  });
  const [leftPaneSplitPct, setLeftPaneSplitPct] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('indiadrive_left_split_v1');
      if (saved) {
        const n = Number(saved);
        if (Number.isFinite(n) && n >= 26 && n <= 74) return n;
      }
    } catch {
      // ignore
    }
    return 48;
  });
  const [sidebarWidthPx, setSidebarWidthPx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('indiadrive_sidebar_w_v1');
      if (saved) {
        const n = Number(saved);
        if (Number.isFinite(n) && n >= 280 && n <= 520) return n;
      }
    } catch {
      // ignore
    }
    return 370;
  });
  const [sidebarVisible, setSidebarVisible] = useState<boolean>(true);
  const [cameraElevationPct, setCameraElevationPct] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('indiadrive_cam_elev_v1');
      if (saved) {
        const n = Number(saved);
        if (Number.isFinite(n) && n >= 0 && n <= 100) return n;
      }
    } catch {
      // ignore
    }
    return 28;
  });
  const [minConfidence, setMinConfidence] = useState<number>(0.45);
  const [strictLiveness, setStrictLiveness] = useState<boolean>(true);
  const [adjustBarExpanded, setAdjustBarExpanded] = useState<boolean>(false);

  const mainWorkspaceRef = useRef<HTMLElement | null>(null);
  const realitySectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('indiadrive_cam_split_v1', String(cameraSplitPct));
      localStorage.setItem('indiadrive_left_split_v1', String(leftPaneSplitPct));
      localStorage.setItem('indiadrive_sidebar_w_v1', String(sidebarWidthPx));
      localStorage.setItem('indiadrive_cam_elev_v1', String(cameraElevationPct));
    } catch {
      // ignore
    }
  }, [cameraSplitPct, leftPaneSplitPct, sidebarWidthPx, cameraElevationPct]);

  const startVerticalDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const section = realitySectionRef.current;
    if (!section) return;
    const rect = section.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const relY = ev.clientY - rect.top - 72;
      const avail = Math.max(240, rect.height - 72);
      const pct = Math.round(Math.max(24, Math.min(62, (relY / avail) * 100)));
      setCameraSplitPct(pct);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const startHorizontalDrag = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const container = mainWorkspaceRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const activeSidebarW = sidebarVisible ? sidebarWidthPx : 0;
      const availW = Math.max(400, rect.width - activeSidebarW);
      const onMove = (ev: PointerEvent) => {
        const relX = ev.clientX - rect.left;
        const rawPct = (relX / availW) * 100;
        const adjusted = swapMainPanes ? 100 - rawPct : rawPct;
        const pct = Math.round(Math.max(26, Math.min(74, adjusted)));
        setLeftPaneSplitPct(pct);
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [sidebarVisible, sidebarWidthPx, swapMainPanes]
  );

  const startSidebarDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = mainWorkspaceRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(Math.max(280, Math.min(520, rect.right - ev.clientX)));
      setSidebarWidthPx(nextW);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, []);

  const handleResetMainLayout = useCallback(() => {
    setLayoutMode('camera');
    setCentralRealityMode('3d');
    setNavigationViewMode('map');
    setCameraSplitPct(36);
    setLeftPaneSplitPct(48);
    setSidebarWidthPx(370);
    setSidebarVisible(true);
    setSwapMainPanes(false);
    setFloatingMiniMode('none');
    setWorldMode('auto_real');
    setCameraElevationPct(28);
    setRealityCamAngle('chase');
    setMinConfidence(0.45);
    setStrictLiveness(true);
  }, []);

  const handleToggleCameraScreen = useCallback(() => {
    setCentralRealityMode((prev) => (prev === 'dual' ? '3d' : 'dual'));
  }, []);

  const handleToggle3DScreen = useCallback(() => {
    setCentralRealityMode((prev) => (prev === 'dual' ? 'camera' : 'dual'));
  }, []);

  const handleToggleMapScreen = useCallback(() => {
    setLayoutMode((prev) => (prev === 'split' ? 'reality' : 'split'));
  }, []);

  // Explicitly tagged PROTOTYPE TEST loop (works across all cockpit layouts even when PIP is collapsed)
  useEffect(() => {
    if (!prototypeTestActive) {
      setDetectedObjects((prev) => (prev.some((o) => o.source === 'prototype_test') ? [] : prev));
      setVisionSource((prev) => (prev === 'prototype_test' ? 'standby' : prev));
      return;
    }

    const start = Date.now();
    const runStep = () => {
      const phase = (Date.now() - start) / 1000;
      setDetectedObjects(buildPrototypeTestScenario(phase, testSignalOverride));
      setVisionSource('prototype_test');
      setLaneMeta({ laneDetected: true, leftOffset: 1.65, rightOffset: 1.65 });
    };
    runStep();
    const timer = window.setInterval(runStep, 400);
    return () => window.clearInterval(timer);
  }, [prototypeTestActive, testSignalOverride]);

  const [tripLogs, setTripLogs] = useState<TripLogEntry[]>([
    {
      id: 'init-log',
      timestamp: formatClock(),
      category: 'gps',
      severity: 'info',
      message: 'Tesla360 initialized · Real-time perception & live India navigation ready',
    },
  ]);

  const pushLog = useCallback(
    (category: TripLogEntry['category'], severity: TripLogEntry['severity'], message: string) => {
      setTripLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatClock(),
          category,
          severity,
          message,
        },
        ...prev.slice(0, 24),
      ]);
    },
    []
  );

  const activeReading = previewDriving && previewReading ? previewReading : gpsReading;
  const activeVehiclePos: LatLngLiteral | null = activeReading
    ? { lat: activeReading.lat, lng: activeReading.lng }
    : manualOrigin?.location ?? null;

  const gpsSourceMode: GpsSourceMode = previewDriving
    ? 'route_preview'
    : gpsReading
    ? 'live_device'
    : manualOrigin
    ? 'manual_origin'
    : 'waiting';

  // Wait timer increments every second while in STOP & WAIT
  useEffect(() => {
    if (drivingState !== 'stop_and_wait') return;
    const timer = window.setInterval(() => {
      setWaitElapsedSec((s) => s + 1);
      setWaypoints((prev) => {
        const activeIdx = prev.findIndex((w) => !w.completed);
        if (activeIdx < 0) return prev;
        return prev.map((wp, idx) =>
          idx === activeIdx ? { ...wp, waitDurationSec: wp.waitDurationSec + 1 } : wp
        );
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [drivingState]);

  // Track stationary duration when vehicle stops moving (< 2 km/h) so driving switches to standby
  useEffect(() => {
    if (drivingState !== 'driving_active') {
      setStationaryDurationSec(0);
      return;
    }
    if ((activeReading?.speedKmh ?? 0) >= 2) {
      setStationaryDurationSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setStationaryDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [drivingState, activeReading?.speedKmh]);

  const previewSpeedRef = useRef(18);
  const previewDistanceRef = useRef(0);
  const autoStartDemoDriveRef = useRef(false);
  const hazardYieldRef = useRef(false);
  const [passByState, setPassByState] = useState<PassByTrackerState>(() =>
    createInitialPassByState()
  );
  const lastLoggedRoadRef = useRef<string | null>(null);
  const lastLoggedBuildingRef = useRef<string | null>(null);

  // Smooth constant-velocity driving along real Google Routes API polyline (passes real roads & buildings smoothly)
  useEffect(() => {
    if (
      !previewDriving ||
      drivingState === 'stop_and_wait' ||
      !routeSummary ||
      routeSummary.path.length < 2
    ) {
      return;
    }
    const tickMs = 300;
    const timer = window.setInterval(() => {
      const path = routeSummary.path;
      const dist = previewDistanceRef.current;

      // Realistic Indian urban road dynamics: accelerate smoothly, cruise ~42 km/h, yield-brake for hazards
      const cycleSec = (dist / 12) % 24;
      let targetSpeed = 44;
      if (hazardYieldRef.current) {
        targetSpeed = 12;
      } else if (cycleSec < 4) {
        targetSpeed = 24 + cycleSec * 5;
      } else if (cycleSec < 16) {
        targetSpeed = 44;
      } else if (cycleSec < 20) {
        targetSpeed = 30;
      } else {
        targetSpeed = 38;
      }
      const curSpd = previewSpeedRef.current;
      const delta = Math.max(-5, Math.min(5, targetSpeed - curSpd));
      const nextSpeed = Math.max(10, Math.round(curSpd + delta));
      previewSpeedRef.current = nextSpeed;

      const stepMeters = (nextSpeed / 3.6) * (tickMs / 1000) * 1.45;
      const nextDist = dist + stepMeters;
      previewDistanceRef.current = nextDist;

      const sampled = sampleRoutePointAtDistance(path, nextDist);
      if (sampled.reachedEnd) {
        setPreviewDriving(false);
      }

      setPreviewReading({
        lat: sampled.position.lat,
        lng: sampled.position.lng,
        speedKmh: sampled.reachedEnd ? 0 : nextSpeed,
        headingDeg: sampled.headingDeg,
        accuracyMeters: 5,
        timestamp: Date.now(),
        source: 'preview',
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [previewDriving, drivingState, routeSummary]);

  // Auto-activate Driving on motion, switch to Standby when stopped, and detect arrivals
  useEffect(() => {
    if (!activeReading) return;

    const transition = evaluateDrivingTransition({
      currentState: drivingState,
      speedKmh: activeReading.speedKmh,
      holdLocked,
      autoActivateOnMotion: preferences.autoActivateOnMotion,
      autoResumeFromWait: preferences.autoResumeFromWait,
      hasActiveRoute: waypoints.some((w) => !w.completed),
      stationaryDurationSec,
    });

    if (transition.nextState !== drivingState) {
      setDrivingState(transition.nextState);
      setHoldLocked(transition.nextHoldLocked);
      if (transition.nextState === 'driving_active') {
        setWaitElapsedSec(0);
        playFsdChime('engage', soundEnabled);
      }
      if (transition.transitionReason) {
        pushLog('driving', 'active', transition.transitionReason);
      }
    }

    if (waypoints.some((w) => !w.completed)) {
      const arrival = checkWaypointArrival({
        position: { lat: activeReading.lat, lng: activeReading.lng },
        waypoints,
      });
      if (arrival.event === 'reached_stop' && arrival.reachedWaypoint) {
        const reachedId = arrival.reachedWaypoint.uid;
        setWaypoints((prev) =>
          prev.map((wp) => (wp.uid === reachedId ? { ...wp, completed: true } : wp))
        );
        setDrivingState('stop_and_wait');
        setHoldLocked(true);
        setWaitElapsedSec(0);
        setPreviewDriving(false);
        playFsdChime('parked', soundEnabled);
        pushLog('wait', 'warning', `Reached Stop & Wait: ${arrival.reachedWaypoint.name}`);
      } else if (arrival.event === 'arrived_destination' && arrival.reachedWaypoint) {
        const reachedId = arrival.reachedWaypoint.uid;
        setWaypoints((prev) =>
          prev.map((wp) => (wp.uid === reachedId ? { ...wp, completed: true } : wp))
        );
        setDrivingState('arrived');
        setHoldLocked(true);
        setPreviewDriving(false);
        playFsdChime('parked', soundEnabled);
        pushLog('route', 'active', `Arrived at destination: ${arrival.reachedWaypoint.name}`);
      }
    }
  }, [
    activeReading,
    drivingState,
    holdLocked,
    stationaryDurationSec,
    preferences.autoActivateOnMotion,
    preferences.autoResumeFromWait,
    waypoints,
    soundEnabled,
    pushLog,
  ]);

  const speedAdvisory = useMemo(
    () =>
      calculateAdvisorySpeed({
        currentSpeedKmh: activeReading?.speedKmh ?? 0,
        weather,
        driveProfile: preferences.driveProfile,
      }),
    [activeReading?.speedKmh, weather, preferences.driveProfile]
  );

  const visibleObjects = useMemo(
    () =>
      detectedObjects.filter(
        (o) => o.className === 'traffic_light' || o.confidence >= minConfidence
      ),
    [detectedObjects, minConfidence]
  );

  const realityVerificationSummary = useMemo(
    () =>
      summarizeRealityVerification({
        visionSource,
        objects: detectedObjects,
        minConfidence,
        strictLiveness,
      }),
    [visionSource, detectedObjects, minConfidence, strictLiveness]
  );

  const sceneContext = useMemo(
    () =>
      classifyLiveSceneContext({
        visionSource,
        objects: visibleObjects,
        nearbyBuildingsCount:
          passByState.trackedBuildings.length > 0
            ? passByState.trackedBuildings.length
            : nearbyBuildings.length,
        speedKmh: activeReading?.speedKmh ?? 0,
      }),
    [
      visionSource,
      visibleObjects,
      passByState.trackedBuildings.length,
      nearbyBuildings.length,
      activeReading?.speedKmh,
    ]
  );

  const roadConditionSummary = useMemo(
    () =>
      evaluatePerceptionSafety({
        objects: visibleObjects,
        egoSpeedKmh: activeReading?.speedKmh ?? 0,
        weather,
        laneDetected: laneMeta.laneDetected,
        leftLaneOffsetMeters: laneMeta.leftOffset,
        rightLaneOffsetMeters: laneMeta.rightOffset,
      }),
    [visibleObjects, activeReading?.speedKmh, weather, laneMeta]
  );

  const laneChangeAdvisory = useMemo(
    () =>
      evaluateLaneChangeAssist({
        requestedDirection: laneChangeRequest,
        objects: visibleObjects,
        weather,
        egoSpeedKmh: activeReading?.speedKmh ?? 0,
      }),
    [laneChangeRequest, visibleObjects, weather, activeReading?.speedKmh]
  );

  const activeCorridorKey = useMemo(() => {
    const dest = waypoints.find((w) => !w.completed && w.kind === 'destination');
    if (dest) return `dest:${dest.placeId}`;
    if (routeSummary?.description) return `corridor:${routeSummary.description}`;
    if (activeVehiclePos) {
      return `area:${activeVehiclePos.lat.toFixed(2)},${activeVehiclePos.lng.toFixed(2)}`;
    }
    return null;
  }, [waypoints, routeSummary?.description, activeVehiclePos]);

  const trafficDensity = useMemo(
    () =>
      classifyTrafficDensity({
        durationMillis: routeSummary?.durationMillis,
        staticDurationMillis: routeSummary?.staticDurationMillis,
        objects: detectedObjects,
      }),
    [routeSummary?.durationMillis, routeSummary?.staticDurationMillis, detectedObjects]
  );

  const smartEta = useMemo(
    () =>
      computeSmartJourneyEta({
        routeSummary,
        weather,
        roadSummary: roadConditionSummary,
        trafficDensity,
      }),
    [routeSummary, weather, roadConditionSummary, trafficDensity]
  );

  const predictiveOutlook = useMemo(
    () =>
      predictTrafficOutlook({
        prefs: preferences,
        corridorKey: activeCorridorKey,
        currentHour: new Date().getHours(),
        liveDelayRatio: trafficDensity.delayRatio,
      }),
    [preferences, activeCorridorKey, trafficDensity.delayRatio]
  );

  const smartRecommendation = useMemo(
    () =>
      evaluateSmartRouteRecommendation({
        routeSummary,
        roadSummary: roadConditionSummary,
        trafficDensity,
      }),
    [routeSummary, roadConditionSummary, trafficDensity]
  );

  const navigationProgress = useMemo(
    () =>
      computeLiveNavigationProgress({
        vehiclePosition: activeVehiclePos,
        headingDeg: activeReading?.headingDeg,
        routeSummary,
      }),
    [activeVehiclePos, activeReading?.headingDeg, routeSummary]
  );

  // Track active road, passed roads, passing buildings, and passed buildings in real time
  useEffect(() => {
    const activeRoadName =
      liveRoadContext.roadName ?? navigationProgress.currentRoadFromRoute ?? null;
    if (!activeVehiclePos && !activeRoadName) return;

    setPassByState((prev) =>
      updateRoadAndBuildingPassTracker(prev, {
        vehiclePos: activeVehiclePos,
        headingDeg: activeReading?.headingDeg,
        activeRoadName,
        neighborhood: liveRoadContext.neighborhood,
        city: liveRoadContext.city,
        nearbyBuildings,
      })
    );
  }, [
    activeVehiclePos?.lat,
    activeVehiclePos?.lng,
    activeReading?.headingDeg,
    liveRoadContext.roadName,
    liveRoadContext.neighborhood,
    liveRoadContext.city,
    navigationProgress.currentRoadFromRoute,
    nearbyBuildings,
  ]);

  // Live Automotive Trip Computer Odometer, Avg/Max Speed & Efficiency Tracker
  useEffect(() => {
    if (!activeReading) return;
    const prev = lastTripPosRef.current;
    const now = activeReading.timestamp;
    if (prev && activeReading.speedKmh >= 2) {
      const segM = haversineMeters(
        { lat: prev.lat, lng: prev.lng },
        { lat: activeReading.lat, lng: activeReading.lng }
      );
      const dtSec = Math.max(0.2, Math.min(10, (now - prev.ts) / 1000));
      if (segM > 0.2 && segM < 500) {
        setTripComputer((tc) => {
          const nextDist = tc.tripDistanceMeters + segM;
          const nextSecs = tc.driveSeconds + dtSec;
          const nextMax = Math.max(tc.maxSpeedKmh, Math.round(activeReading.speedKmh));
          const nextAvg = nextSecs > 0 ? Math.round(((nextDist / nextSecs) * 3.6)) : 0;
          const whBase = weather === 'monsoon' || weather === 'night' ? 162 : 144;
          const whSpeedFactor = activeReading.speedKmh > 60 ? 18 : activeReading.speedKmh < 18 ? 10 : 0;
          return {
            tripDistanceMeters: nextDist,
            maxSpeedKmh: nextMax,
            avgSpeedKmh: nextAvg,
            driveSeconds: nextSecs,
            estimatedWhPerKm: whBase + whSpeedFactor,
          };
        });
      }
    }
    lastTripPosRef.current = { lat: activeReading.lat, lng: activeReading.lng, ts: now };
  }, [activeReading, weather]);

  // Voice Safety Alerts for critical road events (crossing pedestrians, unlit/red signal, hazards)
  useEffect(() => {
    if (!voiceAlertsEnabled) {
      cancelVoiceAlerts();
      return;
    }
    const topCritical = roadConditionSummary.alerts.find((a) => a.severity === 'critical');
    if (topCritical) {
      announceSafetyAlert(`crit-${topCritical.title}`, topCritical.title, voiceAlertsEnabled, 9000);
    }
  }, [voiceAlertsEnabled, roadConditionSummary.alerts]);

  // Log newly passed roads and newly passed buildings into the Trip Log (+ optional Voice Announcement)
  useEffect(() => {
    if (
      passByState.justPassedRoad &&
      passByState.justPassedRoad.id !== lastLoggedRoadRef.current
    ) {
      lastLoggedRoadRef.current = passByState.justPassedRoad.id;
      const roadMsg = `Passed road: ${passByState.justPassedRoad.roadName}${
        passByState.currentRoadName ? ` → Entered ${passByState.currentRoadName}` : ''
      }`;
      pushLog('route', 'info', roadMsg);
      if (voiceAlertsEnabled && passByState.currentRoadName) {
        announceSafetyAlert(
          `road-${passByState.currentRoadName}`,
          `Entering ${passByState.currentRoadName}`,
          voiceAlertsEnabled,
          12000
        );
      }
    }
  }, [passByState.justPassedRoad, passByState.currentRoadName, pushLog, voiceAlertsEnabled]);

  useEffect(() => {
    if (
      passByState.justPassedBuilding &&
      passByState.justPassedBuilding.placeId !== lastLoggedBuildingRef.current
    ) {
      lastLoggedBuildingRef.current = passByState.justPassedBuilding.placeId;
      pushLog(
        'route',
        'active',
        `Passed building: ${passByState.justPassedBuilding.name} (${passByState.justPassedBuilding.categoryLabel}, ${passByState.justPassedBuilding.side.toUpperCase()})`
      );
      if (voiceAlertsEnabled) {
        announceSafetyAlert(
          `bldg-${passByState.justPassedBuilding.placeId}`,
          `Passing ${passByState.justPassedBuilding.name} on your ${passByState.justPassedBuilding.side}`,
          voiceAlertsEnabled,
          10000
        );
      }
    }
  }, [passByState.justPassedBuilding, pushLog, voiceAlertsEnabled]);

  const lastLearnedRouteKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !activeCorridorKey ||
      !routeSummary ||
      !routeSummary.staticDurationMillis ||
      routeSummary.staticDurationMillis <= 0
    ) {
      return;
    }
    const sig = `${activeCorridorKey}:${routeSummary.durationMillis}:${routeSummary.staticDurationMillis}`;
    if (lastLearnedRouteKeyRef.current === sig) return;
    lastLearnedRouteKeyRef.current = sig;

    const observedRatio = routeSummary.durationMillis / routeSummary.staticDurationMillis;
    setPreferences((prev) =>
      recordCorridorCongestion(prev, {
        corridorKey: activeCorridorKey,
        hourOfDay: new Date().getHours(),
        delayRatio: observedRatio,
      })
    );
  }, [activeCorridorKey, routeSummary]);

  const gear = deriveGearState(drivingState);

  const hazardBrakingActive =
    roadConditionSummary.pedestrianCrossingActive ||
    !roadConditionSummary.safeDistanceOk ||
    roadConditionSummary.signalState === 'red';
  hazardYieldRef.current = hazardBrakingActive;

  const prevSpeedSampleRef = useRef<{ speedKmh: number; ts: number }>({
    speedKmh: 0,
    ts: Date.now(),
  });
  const [acceleration, setAcceleration] = useState<AccelerationTelemetry>({
    state: 'idle',
    mps2: 0,
    label: 'Standby',
  });

  useEffect(() => {
    const currentSpeed = activeReading?.speedKmh ?? 0;
    const now = activeReading?.timestamp ?? Date.now();
    const dtSec = Math.max(0.25, (now - prevSpeedSampleRef.current.ts) / 1000);
    const nextAccel = computeAccelerationTelemetry({
      prevSpeedKmh: prevSpeedSampleRef.current.speedKmh,
      currentSpeedKmh: currentSpeed,
      dtSec,
      drivingState,
      hazardBraking: hazardBrakingActive,
    });
    prevSpeedSampleRef.current = { speedKmh: currentSpeed, ts: now };
    setAcceleration(nextAccel);
  }, [activeReading?.speedKmh, activeReading?.timestamp, drivingState, hazardBrakingActive]);

  const handleDetectionsUpdate = useCallback(
    (
      objs: DetectedPerceptionObject[],
      source: VisionEngineSource,
      nextLaneMeta: { laneDetected: boolean; leftOffset: number; rightOffset: number }
    ) => {
      setDetectedObjects(objs);
      setVisionSource(source);
      setLaneMeta(nextLaneMeta);
    },
    []
  );

  const handleEnterStopAndWait = useCallback(() => {
    setDrivingState('stop_and_wait');
    setHoldLocked(true);
    setWaitElapsedSec(0);
    setPreviewDriving(false);
    playFsdChime('alert', soundEnabled);
    pushLog('wait', 'warning', 'Entered Stop & Wait hold · Timer started');
  }, [pushLog, soundEnabled]);

  const handleResumeDriving = useCallback(() => {
    setHoldLocked(false);
    setWaitElapsedSec(0);
    if ((activeReading?.speedKmh ?? 0) >= 5 || previewDriving) {
      setDrivingState('driving_active');
    } else {
      setDrivingState('standby');
    }
    playFsdChime('engage', soundEnabled);
    pushLog('driving', 'active', 'Wait hold released · Ready to resume');
  }, [activeReading?.speedKmh, previewDriving, pushLog, soundEnabled]);

  const handleSelectOrigin = useCallback(
    (place: RealPlace) => {
      setManualOrigin(place);
      setPreviewDriving(false);
      setPreviewReading(null);
      previewIndexRef.current = 0;
      setPreferences((prev) => recordPlaceVisit(prev, place));
      pushLog('route', 'info', `Origin set: ${place.name}`);
    },
    [pushLog]
  );

  const handleSetDestination = useCallback(
    (place: RealPlace) => {
      const destWp: TripWaypoint = {
        ...place,
        uid: `dest-${Date.now()}`,
        kind: 'destination',
        completed: false,
        waitDurationSec: 0,
      };
      setWaypoints((prev) => [...prev.filter((w) => w.kind !== 'destination'), destWp]);
      if (drivingState === 'arrived') {
        setDrivingState('standby');
        setHoldLocked(false);
      }
      previewIndexRef.current = 0;
      setPreferences((prev) => recordPlaceVisit(prev, place));
      playFsdChime('engage', soundEnabled);
      pushLog('route', 'info', `Destination set: ${place.name}`);
    },
    [drivingState, pushLog, soundEnabled]
  );

  const handleAddStopAndWait = useCallback(
    (place: RealPlace) => {
      const stopWp: TripWaypoint = {
        ...place,
        uid: `stop-${Date.now()}`,
        kind: 'stop_and_wait',
        completed: false,
        waitDurationSec: 0,
      };
      setWaypoints((prev) => {
        const dest = prev.find((w) => w.kind === 'destination');
        const others = prev.filter((w) => w.kind !== 'destination');
        return dest ? [...others, stopWp, dest] : [...others, stopWp];
      });
      previewIndexRef.current = 0;
      setPreferences((prev) => recordPlaceVisit(prev, place));
      pushLog('wait', 'info', `Added Stop & Wait waypoint: ${place.name}`);
    },
    [pushLog]
  );

  const handleCompleteWaypoint = useCallback(
    (uid: string) => {
      setWaypoints((prev) =>
        prev.map((w) => (w.uid === uid ? { ...w, completed: true } : w))
      );
      pushLog('route', 'info', 'Stop marked completed');
    },
    [pushLog]
  );

  const handleRemoveWaypoint = useCallback((uid: string) => {
    setWaypoints((prev) => prev.filter((w) => w.uid !== uid));
  }, []);

  const handleClearTrip = useCallback(() => {
    setWaypoints([]);
    setRouteSummary(null);
    setRouteError(null);
    setPreviewDriving(false);
    setPreviewReading(null);
    previewIndexRef.current = 0;
    previewDistanceRef.current = 0;
    autoStartDemoDriveRef.current = false;
    setPassByState(createInitialPassByState());
    if (drivingState === 'arrived') {
      setDrivingState('standby');
      setHoldLocked(false);
    }
    pushLog('route', 'info', 'Route cleared');
  }, [drivingState, pushLog]);

  const startDriveOnSummary = useCallback(
    (summary: RouteSummary) => {
      if (summary.path.length < 2) return;
      previewIndexRef.current = 0;
      previewDistanceRef.current = 0;
      previewSpeedRef.current = 20;
      const first = summary.path[0];
      const second = summary.path[1];
      setHoldLocked(false);
      setWaitElapsedSec(0);
      setPreviewReading({
        lat: first.lat,
        lng: first.lng,
        speedKmh: 20,
        headingDeg: computeBearingDegrees(first, second),
        accuracyMeters: 5,
        timestamp: Date.now(),
        source: 'preview',
      });
      setPreviewDriving(true);
      setFollowVehicle(true);
      pushLog('driving', 'active', 'Started simulated road drive preview along Google route');
    },
    [pushLog]
  );

  const handleRouteComputed = useCallback(
    (summary: RouteSummary | null, errorMsg: string | null) => {
      setRouteSummary(summary);
      setRouteError(errorMsg);
      previewIndexRef.current = 0;
      previewDistanceRef.current = 0;
      if (summary) {
        pushLog(
          'route',
          'info',
          `Route ready: ${(summary.distanceMeters / 1000).toFixed(1)} km · ${Math.max(
            1,
            Math.round(summary.durationMillis / 60000)
          )} min`
        );
        if (autoStartDemoDriveRef.current && summary.path.length >= 2) {
          autoStartDemoDriveRef.current = false;
          startDriveOnSummary(summary);
        }
      } else {
        autoStartDemoDriveRef.current = false;
      }
    },
    [pushLog, startDriveOnSummary]
  );

  const handleTogglePreviewDriving = useCallback(() => {
    if (previewDriving) {
      setPreviewDriving(false);
      setPreviewReading(null);
      setDrivingState('standby');
      pushLog('gps', 'info', 'Simulated route preview stopped');
      return;
    }
    if (!routeSummary || routeSummary.path.length < 2) return;
    startDriveOnSummary(routeSummary);
  }, [previewDriving, routeSummary, pushLog, startDriveOnSummary]);

  const handleQuickDriveIndianRoad = useCallback(() => {
    if (previewDriving) {
      setPreviewDriving(false);
      setPreviewReading(null);
      setDrivingState('standby');
      autoStartDemoDriveRef.current = false;
      pushLog('gps', 'info', 'Road drive preview stopped');
      return;
    }
    if (routeSummary && routeSummary.path.length >= 2) {
      startDriveOnSummary(routeSummary);
      return;
    }
    // Load genuine MG Road -> Indiranagar 100 Feet Road Bengaluru corridor and auto-drive once Google Routes computes
    autoStartDemoDriveRef.current = true;
    setPassByState(createInitialPassByState());
    setManualOrigin(DEMO_INDIAN_ORIGIN);
    setWaypoints([
      {
        ...DEMO_INDIAN_DEST,
        uid: `dest-demo-${Date.now()}`,
        kind: 'destination',
        completed: false,
        waitDurationSec: 0,
      },
    ]);
    setFollowVehicle(true);
    pushLog(
      'route',
      'active',
      'Loading real Indian road corridor: MG Road → Indiranagar 100 Feet Road, Bengaluru'
    );
  }, [previewDriving, routeSummary, startDriveOnSummary, pushLog]);

  const handleCaptureSnapshot = useCallback(() => {
    const imgData = cameraSnapshotterRef.current?.() ?? null;
    const activeRoad =
      passByState.currentRoadName ?? liveRoadContext.roadName ?? 'Active Perception Stage';
    const topAlert = roadConditionSummary.alerts[0]?.title;
    const summaryText =
      topAlert ??
      (visibleObjects.length > 0
        ? `${visibleObjects.length} tracked (${visibleObjects
            .slice(0, 3)
            .map((o) => o.label)
            .join(', ')})`
        : 'Clear surroundings snapshot');
    const snap = sanitizeIncidentSnapshot({
      id: `snap-${Date.now()}`,
      capturedAt: formatClock(),
      timestampMs: Date.now(),
      roadName: activeRoad,
      speedKmh: activeReading?.speedKmh ?? 0,
      visionSource,
      summary: summaryText,
      objectsCount: visibleObjects.length,
      imageDataUrl: imgData,
    });
    if (snap) {
      setIncidents((prev) => [snap, ...prev.slice(0, 11)]);
      playFsdChime('engage', soundEnabled);
      pushLog('perception', 'active', `Dashcam snapshot saved (${activeRoad})`);
    }
  }, [
    passByState.currentRoadName,
    liveRoadContext.roadName,
    roadConditionSummary.alerts,
    visibleObjects,
    activeReading?.speedKmh,
    visionSource,
    soundEnabled,
    pushLog,
  ]);

  const handleDeleteIncident = useCallback((id: string) => {
    setIncidents((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleResetTripComputer = useCallback(() => {
    setTripComputer({
      tripDistanceMeters: 0,
      maxSpeedKmh: 0,
      avgSpeedKmh: 0,
      driveSeconds: 0,
      estimatedWhPerKm: 148,
    });
    pushLog('driving', 'info', 'Trip computer odometer reset');
  }, [pushLog]);

  const showRealityPanel =
    layoutMode === 'split' || layoutMode === 'reality' || layoutMode === 'parking';
  const showMapPanel = layoutMode === 'split' || layoutMode === 'map';
  const showCameraFull = layoutMode === 'camera';

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#06080C] text-[#F4F6FA] overflow-hidden"
      data-driving-state={drivingState}
      data-speed={activeReading?.speedKmh ?? 0}
      data-vision-source={visionSource}
    >
      {/* Tier 2 Top-Level Quota Warning Banner */}
      {quotaExceeded && (
        <div
          role="alert"
          className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm shrink-0"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <CockpitTopBar
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={setWorkspaceMode}
        authUser={authUser}
        onOpenAccount={() => {
          setWorkspaceMode('hub');
          setHubTab('customer');
        }}
        gear={gear}
        drivingState={drivingState}
        acceleration={acceleration}
        weather={weather}
        soundEnabled={soundEnabled}
        voiceAlertsEnabled={voiceAlertsEnabled}
        floatingMiniMode={floatingMiniMode}
        swapMainPanes={swapMainPanes}
        layoutMode={layoutMode}
        sidebarVisible={sidebarVisible}
        mobilePane={mobilePane}
        gpsStatus={gpsStatus}
        gpsAccuracyMeters={gpsReading?.accuracyMeters ?? null}
        cameraStatus={cameraMeta.status}
        networkOnline={networkOnline}
        onChangeLayout={(mode) => {
          setLayoutMode(mode);
          if (mode === 'camera') setMobilePane('camera');
          else if (mode === 'map') setMobilePane('map');
          else if (mode === 'reality' || mode === 'parking') setMobilePane('reality');
        }}
        onToggleSidebar={() => setSidebarVisible((v) => !v)}
        onToggleFloatingMini={() =>
          setFloatingMiniMode((prev) => (prev === 'none' ? 'camera' : 'none'))
        }
        onToggleSwapPanes={() => setSwapMainPanes((s) => !s)}
        onToggleVoiceAlerts={() => {
          setVoiceAlertsEnabled((v) => {
            const next = !v;
            if (!next) cancelVoiceAlerts();
            else announceSafetyAlert('voice-on', 'Tesla 360 voice alerts enabled', true, 1000);
            return next;
          });
        }}
        onChangeMobilePane={setMobilePane}
        onChangeWeather={(w) => {
          setWeather(w);
          pushLog('speed', 'info', `Speed reactivity adjusted for ${w} weather`);
        }}
        onToggleSound={() => setSoundEnabled((s) => !s)}
      />

      <APIProvider
        apiKey={apiKey}
        language="en"
        region="IN"
        libraries={['places', 'routes', 'marker', 'geocoding', 'streetView']}
      >
          <GeocodeSync
            position={activeVehiclePos}
            online={networkOnline}
            skipGeocode={previewDriving && Boolean(routeSummary?.steps?.length)}
            evChargersEnabled={showEvChargers || workspaceMode === 'hub'}
            chargerScanNonce={chargerScanNonce}
            onChange={setLiveRoadContext}
            onNearbyBuildingsChange={setNearbyBuildings}
            onNearbyChargersChange={setChargerState}
          />
          {workspaceMode === 'hub' ? (
            <Tesla360Hub
              activeTab={hubTab}
              onChangeTab={setHubTab}
              vehicles={vehicles}
              selectedVehicle={selectedVehicle}
              onSelectVehicle={handleSelectVehicle}
              favoriteIds={favoriteIds}
              onToggleFavorite={(id) => void handleToggleFavoriteVehicle(id)}
              compareIds={compareIds}
              onChangeCompareIds={setCompareIds}
              onToggleCompareId={handleToggleCompareId}
              comparisons={savedComparisons}
              onSaveComparison={handleSaveComparison}
              onDeleteComparison={handleDeleteComparison}
              user={authUser}
              authToken={authToken}
              onAuthSuccess={(u, t) => void handleAuthSuccess(u, t)}
              onLogout={handleLogout}
              onRefreshVehicles={refreshVehicles}
              batteryPct={batteryPct}
              onChangeBatteryPct={setBatteryPct}
              predictedRangeKm={predictedRangeKm}
              onPredictedRangeChange={setPredictedRangeKm}
              chargers={chargerState.chargers}
              chargersLoading={chargerState.loading}
              chargersError={chargerState.error}
              activeLocationLabel={
                passByState.currentRoadName ??
                liveRoadContext.roadName ??
                manualOrigin?.name ??
                'Bengaluru, India'
              }
              activeRoadName={passByState.currentRoadName ?? liveRoadContext.roadName ?? null}
              speedKmh={activeReading?.speedKmh ?? 0}
              weather={weather}
              onRescanChargers={() => setChargerScanNonce((n) => n + 1)}
              onRouteToCharger={(charger) => {
                handleSetDestination({
                  placeId: charger.placeId,
                  name: charger.name,
                  address: charger.address,
                  location: charger.location,
                });
                setWorkspaceMode('cockpit');
                setLayoutMode('map');
                setMobilePane('map');
                setNavigationViewMode('map');
                setShowEvChargers(true);
              }}
            />
          ) : workspaceMode === 'intelligence' ? (
            <VehicleIntelligenceCentre
              vehicles={vehicles}
              selectedVehicle={selectedVehicle}
              onSelectVehicle={handleSelectVehicle}
              batteryPct={batteryPct}
              onChangeBatteryPct={setBatteryPct}
              tripComputer={tripComputer}
              weather={weather}
            />
          ) : workspaceMode === 'lab' ? (
            <Tesla360EngineeringLab
              activePosition={activeVehiclePos}
              activeRoadName={passByState.currentRoadName ?? liveRoadContext.roadName ?? null}
            />
          ) : (
          <main ref={mainWorkspaceRef} className="flex-1 min-h-0 flex relative overflow-hidden">
            {/* Adjustable & Swappable Main Content Flex Container (Reality/Cam <-> India Map on Desktop) */}
            <div
              data-testid="main-split-workspace"
              data-swapped={swapMainPanes ? 'true' : 'false'}
              className={`flex-1 min-w-0 h-full flex relative overflow-hidden ${
                swapMainPanes && layoutMode === 'split' ? 'lg:flex-row-reverse' : 'lg:flex-row'
              }`}
            >
              {/* Desktop Split / Reality 3D + Live Camera AI / Parking Assist Viewport */}
              <section
                ref={realitySectionRef}
                aria-label="Tesla FSD 3D Reality View"
                style={
                  showRealityPanel && layoutMode === 'split'
                    ? ({ '--split-basis': `${leftPaneSplitPct}%` } as React.CSSProperties)
                    : undefined
                }
                className={`${
                  mobilePane === 'reality' ? 'flex flex-1 w-full' : 'hidden'
                } ${
                  showRealityPanel
                    ? layoutMode === 'split'
                      ? 'lg:flex lg:flex-[0_0_var(--split-basis)] lg:w-auto'
                      : 'lg:flex lg:flex-1'
                    : 'lg:hidden'
                } min-w-0 h-full relative flex-col bg-[#0B0D11]`}
              >
                {/* Central Fusion View Switcher (1:1 Map Real View / Dual Camera + 3D / 3D Reality / Camera AI) */}
                {!layoutMode.includes('parking') && (
                  <div className="px-4 py-2 border-b border-white/[0.08] bg-[#080B10] flex items-center justify-between gap-2 shrink-0">
                    <span className="hidden sm:inline text-xs font-medium text-zinc-400 truncate">
                      {centralRealityMode === 'map_real'
                        ? '1:1 Map-Synced Real View'
                        : centralRealityMode === 'dual'
                        ? 'Dual Camera + 3D Perception'
                        : centralRealityMode === '3d'
                        ? '3D Spatial Perception'
                        : 'Live Optical Camera AI'}
                    </span>
                    <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.08] p-0.5 rounded-full shrink-0 w-full sm:w-auto justify-between sm:justify-start">
                      {(
                        [
                          { id: 'map_real', label: 'Map 1:1' },
                          { id: 'dual', label: 'Dual 3D' },
                          { id: '3d', label: '3D Only' },
                          { id: 'camera', label: 'Cam AI' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setCentralRealityMode(m.id)}
                          aria-pressed={centralRealityMode === m.id}
                          data-testid={`central-mode-${m.id}`}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                            centralRealityMode === m.id
                              ? 'bg-white text-black'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Real-vs-Not Feed & People Authenticity Bar + Adjustable All-Screens Controls */}
                {!layoutMode.includes('parking') && (
                  <RealityVerificationBar
                    summary={realityVerificationSummary}
                    expanded={adjustBarExpanded}
                    onToggleExpanded={() => setAdjustBarExpanded((v) => !v)}
                    showDualSplitControl={centralRealityMode === 'dual'}
                    showMapSplitControl={layoutMode === 'split'}
                    cameraScreenVisible={centralRealityMode === 'dual' || centralRealityMode === 'camera'}
                    reality3DScreenVisible={centralRealityMode === 'dual' || centralRealityMode === '3d'}
                    mapScreenVisible={showMapPanel}
                    sidebarVisible={sidebarVisible}
                    cameraSplitPct={cameraSplitPct}
                    leftPaneSplitPct={leftPaneSplitPct}
                    sidebarWidthPx={sidebarWidthPx}
                    cameraElevationPct={cameraElevationPct}
                    minConfidence={minConfidence}
                    strictLiveness={strictLiveness}
                    onToggleCameraScreen={handleToggleCameraScreen}
                    onToggle3DScreen={handleToggle3DScreen}
                    onToggleMapScreen={handleToggleMapScreen}
                    onToggleSidebarScreen={() => setSidebarVisible((v) => !v)}
                    onChangeCameraSplit={setCameraSplitPct}
                    onChangeLeftPaneSplit={setLeftPaneSplitPct}
                    onChangeSidebarWidth={setSidebarWidthPx}
                    onChangeCameraElevation={(val) => {
                      setCameraElevationPct(val);
                      if (realityCamAngle === 'overhead') setRealityCamAngle('chase');
                    }}
                    onChangeMinConfidence={(val) => setMinConfidence(validateConfidenceFloor(val))}
                    onToggleStrictLiveness={() => setStrictLiveness((s) => !s)}
                    onResetLayout={handleResetMainLayout}
                  />
                )}

                {/* Top Live Camera AI Footage + Detection Bounding Boxes (hidden here if floated into MovableMiniScreen) */}
                {!showCameraFull &&
                  mobilePane !== 'camera' &&
                  layoutMode !== 'parking' &&
                  floatingMiniMode !== 'camera' &&
                  (centralRealityMode === 'dual' || centralRealityMode === 'camera') && (
                    <div
                      style={
                        centralRealityMode === 'dual'
                          ? { height: `${cameraSplitPct}%` }
                          : undefined
                      }
                      className={`min-h-0 p-2 pb-1 bg-[#0B0D11] ${
                        centralRealityMode === 'camera' ? 'flex-1' : 'min-h-[140px] shrink-0'
                      }`}
                    >
                      <LiveCameraFeed
                        embedded={centralRealityMode === 'dual'}
                        activeSlot={cameraSlot}
                        autoStartSignal={drivingState === 'driving_active'}
                        prototypeTestActive={prototypeTestActive}
                        minConfidence={minConfidence}
                        strictLiveness={strictLiveness}
                        onSelectSlot={setCameraSlot}
                        onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                        onModelStatusChange={setAiModelStatus}
                        onRegisterSnapshotter={handleRegisterSnapshotter}
                        onDetectionsUpdate={handleDetectionsUpdate}
                      />
                    </div>
                  )}

                {/* Draggable Vertical Resize Divider between Camera AI and 3D Reality */}
                {!showCameraFull &&
                  mobilePane !== 'camera' &&
                  layoutMode !== 'parking' &&
                  floatingMiniMode !== 'camera' &&
                  centralRealityMode === 'dual' && (
                    <div
                      role="separator"
                      aria-orientation="horizontal"
                      aria-label="Resize Camera AI and 3D Reality heights"
                      aria-valuemin={24}
                      aria-valuemax={62}
                      aria-valuenow={cameraSplitPct}
                      tabIndex={0}
                      data-testid="vertical-split-handle"
                      onPointerDown={startVerticalDrag}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp') setCameraSplitPct((p) => Math.max(24, p - 4));
                        if (e.key === 'ArrowDown') setCameraSplitPct((p) => Math.min(62, p + 4));
                      }}
                      className="h-2 bg-[#080B10] hover:bg-white/[0.06] border-y border-white/[0.08] cursor-row-resize flex items-center justify-center shrink-0 transition-colors group"
                    >
                      <span className="w-8 h-0.5 rounded-full bg-zinc-700 group-hover:bg-white transition-colors" />
                    </div>
                  )}

                {/* 1:1 Map-Synced Real Street View & Tilted Satellite Aerial View */}
                {!layoutMode.includes('parking') && centralRealityMode === 'map_real' && (
                  <div className="relative flex-1 min-h-0">
                    <MapSyncedRealView
                      position={activeVehiclePos}
                      headingDeg={activeReading?.headingDeg ?? 78}
                      speedKmh={activeReading?.speedKmh ?? 0}
                      liveRoadContext={liveRoadContext}
                      passByState={passByState}
                      nearestCharger={chargerState.chargers[0] ?? null}
                      onSyncLocationFromStreetView={(pos) => {
                        if (!previewDriving) {
                          setManualOrigin({
                            placeId: `sv-${pos.lat.toFixed(5)}-${pos.lng.toFixed(5)}`,
                            name: 'Street View Synced Location',
                            address: `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`,
                            location: pos,
                          });
                        }
                      }}
                      onQuickStartDemo={handleQuickDriveIndianRoad}
                    />
                  </div>
                )}

                {/* Bottom / Full Real-Life 3D Reality View */}
                {((centralRealityMode !== 'camera' && centralRealityMode !== 'map_real') ||
                  layoutMode === 'parking') && (
                  <div className="relative flex-1 min-h-0">
                    <RealityView3D
                      drivingState={drivingState}
                      acceleration={acceleration}
                      speedKmh={activeReading?.speedKmh ?? 0}
                      advisoryMaxKmh={speedAdvisory.advisoryMaxKmh}
                      weather={weather}
                      objects={visibleObjects}
                      visionSource={visionSource}
                      routeSummary={routeSummary}
                      liveRoadContext={liveRoadContext}
                      nearbyBuildings={nearbyBuildings}
                      passByState={passByState}
                      signalState={roadConditionSummary.signalState}
                      pedestrianCrossingActive={roadConditionSummary.pedestrianCrossingActive}
                      laneChangeAdvisory={laneChangeAdvisory}
                      trafficDensity={trafficDensity}
                      parkingMode={layoutMode === 'parking'}
                      cameraViewMode={realityCamAngle}
                      cameraElevationPct={cameraElevationPct}
                      worldMode={worldMode}
                      sceneContext={sceneContext}
                      blindSpotLeftBlocked={roadConditionSummary.blindSpotLeftBlocked}
                      blindSpotRightBlocked={roadConditionSummary.blindSpotRightBlocked}
                      onSelectCameraAngle={setRealityCamAngle}
                      onChangeWorldMode={setWorldMode}
                      onRequestLaneChange={(dir) => {
                        setLaneChangeRequest(dir);
                        if (dir) {
                          const check = evaluateLaneChangeAssist({
                            requestedDirection: dir,
                            objects: visibleObjects,
                            weather,
                            egoSpeedKmh: activeReading?.speedKmh ?? 0,
                          });
                          playFsdChime(check.effectiveShiftLane === 0 ? 'alert' : 'engage', soundEnabled);
                          pushLog(
                            'perception',
                            check.effectiveShiftLane === 0 ? 'warning' : 'active',
                            check.headline
                          );
                        }
                      }}
                    />

                    {/* Collapsible Camera AI PIP when 3D-Only is selected */}
                    {!showCameraFull && mobilePane !== 'camera' && centralRealityMode === '3d' && (
                      <div className="hidden md:block absolute bottom-3 right-3 z-20">
                        {showCamPip ? (
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() => setShowCamPip(false)}
                              aria-label="Collapse camera preview"
                              className="absolute -top-2 -right-2 z-30 w-6 h-6 rounded-full bg-[#182030] border border-[#2E3B54] text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <LiveCameraFeed
                              compact
                              activeSlot={cameraSlot}
                              autoStartSignal={drivingState === 'driving_active'}
                              prototypeTestActive={prototypeTestActive}
                              minConfidence={minConfidence}
                              strictLiveness={strictLiveness}
                              onSelectSlot={setCameraSlot}
                              onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                              onModelStatusChange={setAiModelStatus}
                              onDetectionsUpdate={handleDetectionsUpdate}
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowCamPip(true)}
                            className="px-3 py-1.5 bg-[#0D1119]/92 hover:bg-[#151C29] border border-[#263044] text-xs font-medium text-slate-200 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Camera className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                            <span>
                              {visionSource === 'prototype_test'
                                ? 'Camera PIP · Test'
                                : visionSource === 'browser_tfjs' || visionSource === 'fastapi_yolo'
                                ? 'Camera PIP · Live'
                                : 'Open Camera PIP'}
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Draggable Horizontal Resize Divider between Perception/3D and Live India Map */}
              {showRealityPanel && showMapPanel && layoutMode === 'split' && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize Reality View and Google Map widths"
                  aria-valuemin={26}
                  aria-valuemax={74}
                  aria-valuenow={leftPaneSplitPct}
                  tabIndex={0}
                  title="Drag to resize Reality View and India Map"
                  data-testid="horizontal-split-handle"
                  onPointerDown={startHorizontalDrag}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') setLeftPaneSplitPct((p) => Math.max(26, p - 4));
                    if (e.key === 'ArrowRight') setLeftPaneSplitPct((p) => Math.min(74, p + 4));
                  }}
                  className="hidden lg:flex w-1.5 bg-[#080B10] hover:bg-white/[0.06] border-x border-white/[0.07] cursor-col-resize items-center justify-center shrink-0 transition-colors group"
                >
                  <span className="h-8 w-0.5 rounded-full bg-zinc-700 group-hover:bg-white transition-colors" />
                </div>
              )}

              {/* Main Driving Screen: Edge-to-Edge Real Physical Camera Feed + Bottom Telemetry Bar */}
              <section
                aria-label="Physical Live Camera Driving Screen"
                data-testid="main-camera-screen"
                className={`${
                  mobilePane === 'camera' ? 'flex w-full' : 'hidden'
                } ${
                  showCameraFull ? 'lg:flex lg:flex-1 lg:w-auto' : 'lg:hidden'
                } min-w-0 h-full flex-col bg-[#06080C] overflow-hidden`}
              >
                {(showCameraFull || mobilePane === 'camera') && (
                  <>
                    <div className="flex-1 min-h-0 flex">
                      <LiveCameraFeed
                        activeSlot={cameraSlot}
                        autoStartSignal={false}
                        prototypeTestActive={prototypeTestActive}
                        minConfidence={minConfidence}
                        strictLiveness={strictLiveness}
                        facingMode={cameraFacingMode}
                        selectedDeviceId={selectedCameraDeviceId}
                        onChangeFacingMode={setCameraFacingMode}
                        onChangeSelectedDeviceId={setSelectedCameraDeviceId}
                        cameraControlRef={cameraControlRef}
                        onCameraMetaChange={setCameraMeta}
                        onSelectSlot={setCameraSlot}
                        onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                        onModelStatusChange={setAiModelStatus}
                        onRegisterSnapshotter={handleRegisterSnapshotter}
                        onDetectionsUpdate={handleDetectionsUpdate}
                      />
                    </div>
                    <CockpitTelemetryBar
                      gpsStatus={gpsStatus}
                      gpsReading={gpsReading}
                      accuracyEval={gpsAccuracyEval}
                      lastGpsUpdatedAt={lastGpsUpdatedAt}
                      onRequestGps={requestGps}
                      cameraStatus={cameraMeta.status}
                      visionSource={visionSource}
                      detectedObjects={visibleObjects}
                      laneDetected={laneMeta.laneDetected}
                      lastDetectionAt={cameraMeta.lastDetectionAt}
                      previewDriving={previewDriving}
                    />
                  </>
                )}
              </section>

              {/* Separate Navigation Screen: Google Maps, Satellite, Street View, Routes & EV Chargers */}
              <section
                aria-label="Google Maps Navigation Screen"
                data-testid="navigation-map-screen"
                className={`${
                  mobilePane === 'map' ? 'flex w-full' : 'hidden'
                } ${
                  showMapPanel ? 'lg:flex lg:flex-1 lg:w-auto' : 'lg:hidden'
                } min-w-0 h-full flex-col relative bg-[#06080C]`}
              >
                {/* Clean Obsidian Navigation Sub-Bar */}
                <div className="px-4 py-2 border-b border-white/[0.08] bg-[#080B10] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1 bg-white/[0.04] border border-white/[0.08] p-0.5 rounded-full">
                    <button
                      type="button"
                      onClick={() => setNavigationViewMode('map')}
                      aria-pressed={navigationViewMode === 'map'}
                      data-testid="nav-submode-map"
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        navigationViewMode === 'map'
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Map className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Map &amp; Routes</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNavigationViewMode('streetview')}
                      aria-pressed={navigationViewMode === 'streetview'}
                      data-testid="nav-submode-streetview"
                      className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        navigationViewMode === 'streetview'
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      <Navigation2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Street View &amp; Satellite</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setLayoutMode('camera');
                      setMobilePane('camera');
                    }}
                    data-testid="return-to-camera-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-zinc-200 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Live Camera</span>
                  </button>
                </div>

                {!apiKey ? (
                  <div className="flex-1 flex items-center justify-center p-6 text-center">
                    <div className="max-w-md border border-[#232834] bg-[#10141C] rounded-xl p-6">
                      <h2 className="font-display text-base font-semibold text-white">
                        Google Maps API Key Required for Navigation
                      </h2>
                      <p className="text-xs text-slate-400 mt-2">
                        Configure VITE_GOOGLE_MAPS_API_KEY to load interactive Google Maps, EV charging stations, and Street View. Your physical camera and GPS remain fully operational in the Live Camera screen.
                      </p>
                    </div>
                  </div>
                ) : navigationViewMode === 'streetview' ? (
                  <div className="relative flex-1 min-h-0">
                    <MapSyncedRealView
                      position={activeVehiclePos}
                      headingDeg={activeReading?.headingDeg ?? 78}
                      speedKmh={activeReading?.speedKmh ?? 0}
                      liveRoadContext={liveRoadContext}
                      passByState={passByState}
                      nearestCharger={chargerState.chargers[0] ?? null}
                      onSyncLocationFromStreetView={(pos) => {
                        if (!previewDriving) {
                          setManualOrigin({
                            placeId: `sv-${pos.lat.toFixed(5)}-${pos.lng.toFixed(5)}`,
                            name: 'Manual Fallback (Street View Pin)',
                            address: `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`,
                            location: pos,
                          });
                        }
                      }}
                      onQuickStartDemo={handleQuickDriveIndianRoad}
                    />
                  </div>
                ) : (
                  <div className="relative flex-1 min-h-0">
                    <RealIndiaMap
                      vehiclePosition={activeVehiclePos}
                      gpsReading={activeReading}
                      manualOrigin={manualOrigin}
                      waypoints={waypoints}
                      nearbyBuildings={nearbyBuildings}
                      trackedBuildings={passByState.trackedBuildings}
                      evChargers={chargerState.chargers}
                      showEvChargers={showEvChargers}
                      drivingState={drivingState}
                      showTrafficLayer={preferences.showTrafficLayer}
                      followVehicle={followVehicle}
                      onToggleTraffic={() =>
                        setPreferences((p) => ({ ...p, showTrafficLayer: !p.showTrafficLayer }))
                      }
                      onToggleEvChargers={() => setShowEvChargers((s) => !s)}
                      onToggleFollowVehicle={() => setFollowVehicle((f) => !f)}
                      onMapClickSelectLocation={(pos) => {
                        if (previewDriving) setPreviewDriving(false);
                        setPreviewReading(null);
                        setManualOrigin({
                          placeId: `map-click-${pos.lat.toFixed(5)}-${pos.lng.toFixed(5)}`,
                          name: 'Manual Fallback Pin',
                          address: `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`,
                          location: pos,
                        });
                        setFollowVehicle(true);
                        pushLog(
                          'gps',
                          'active',
                          `Manual fallback pin set on Navigation Map (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`
                        );
                      }}
                      onRouteToCharger={(charger) => {
                        handleSetDestination({
                          placeId: charger.placeId,
                          name: charger.name,
                          address: charger.address,
                          location: charger.location,
                        });
                      }}
                      onRouteComputed={handleRouteComputed}
                    />
                  </div>
                )}
              </section>
            </div>

            {/* Draggable Horizontal Resize Divider for Right Drive Console */}
            {sidebarVisible && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="Resize Drive Console sidebar width"
                aria-valuemin={280}
                aria-valuemax={520}
                aria-valuenow={sidebarWidthPx}
                tabIndex={0}
                title="Drag to resize Drive Console"
                data-testid="sidebar-split-handle"
                onPointerDown={startSidebarDrag}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') setSidebarWidthPx((w) => Math.min(520, w + 16));
                  if (e.key === 'ArrowRight') setSidebarWidthPx((w) => Math.max(280, w - 16));
                }}
                className="hidden lg:flex w-1.5 bg-[#080B10] hover:bg-white/[0.06] border-l border-white/[0.07] cursor-col-resize items-center justify-center shrink-0 transition-colors group"
              >
                <span className="h-8 w-0.5 rounded-full bg-zinc-700 group-hover:bg-white transition-colors" />
              </div>
            )}

            {/* Right Driver Assist, Safety Alerts & Stop-and-Wait Console (Adjustable Width & Collapsible) */}
            <div
              data-testid="drive-console-pane"
              style={
                mobilePane !== 'controls' && sidebarVisible
                  ? { width: `${sidebarWidthPx}px` }
                  : undefined
              }
              className={`${
                mobilePane === 'controls'
                  ? 'flex w-full'
                  : sidebarVisible
                  ? 'hidden lg:flex'
                  : 'hidden'
              } shrink-0 h-full`}
            >
              <DriveCockpitSidebar
                activeTab={activeTab}
                onChangeTab={setActiveTab}
                drivingState={drivingState}
                acceleration={acceleration}
                waitElapsedSec={waitElapsedSec}
                gpsStatus={gpsStatus}
                gpsSourceMode={gpsSourceMode}
                gpsReading={activeReading}
                realGpsReading={gpsReading}
                gpsError={gpsError}
                lastGpsUpdatedAt={lastGpsUpdatedAt}
                gpsAccuracyEval={gpsAccuracyEval}
                gpsIsWatching={gpsIsWatching}
                gpsSecureContext={gpsSecureContext}
                cameraMeta={cameraMeta}
                cameraFacingMode={cameraFacingMode}
                selectedCameraDeviceId={selectedCameraDeviceId}
                minConfidence={minConfidence}
                strictLiveness={strictLiveness}
                onStartCamera={() => {
                  setLayoutMode('camera');
                  setMobilePane('camera');
                  void cameraControlRef.current?.startCamera();
                }}
                onStopCamera={() => cameraControlRef.current?.stopCamera()}
                onSwitchCameraFacing={(next) => {
                  setCameraFacingMode(next);
                  cameraControlRef.current?.switchFacing(next);
                }}
                onSelectCameraDevice={(deviceId) => {
                  setSelectedCameraDeviceId(deviceId);
                  cameraControlRef.current?.selectDevice(deviceId);
                }}
                onChangeMinConfidence={(val) => setMinConfidence(validateConfidenceFloor(val))}
                onToggleStrictLiveness={() => setStrictLiveness((s) => !s)}
                onOpenNavigationScreen={() => {
                  setLayoutMode('map');
                  setMobilePane('map');
                }}
                networkOnline={networkOnline}
                aiModelStatus={aiModelStatus}
                liveRoadContext={liveRoadContext}
                nearbyBuildings={nearbyBuildings}
                passByState={passByState}
                navigationProgress={navigationProgress}
                visionSource={visionSource}
                detectedObjects={detectedObjects}
                roadSummary={roadConditionSummary}
                trafficDensity={trafficDensity}
                smartEta={smartEta}
                predictiveOutlook={predictiveOutlook}
                smartRecommendation={smartRecommendation}
                prototypeTestActive={prototypeTestActive}
                testSignalOverride={testSignalOverride}
                onChangeTestSignalOverride={setTestSignalOverride}
                manualOrigin={manualOrigin}
                waypoints={waypoints}
                routeSummary={routeSummary}
                routeError={routeError}
                speedAdvisory={speedAdvisory}
                preferences={preferences}
                previewDriving={previewDriving}
                tripLogs={tripLogs}
                tripComputer={tripComputer}
                incidents={incidents}
                onCaptureSnapshot={handleCaptureSnapshot}
                onDeleteIncident={handleDeleteIncident}
                onResetTripComputer={handleResetTripComputer}
                onRequestGps={requestGps}
                onStopGps={stopGps}
                onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                onSelectOrigin={handleSelectOrigin}
                onClearManualOrigin={() => setManualOrigin(null)}
                onAddStopAndWait={handleAddStopAndWait}
                onSetDestination={handleSetDestination}
                onCompleteWaypoint={handleCompleteWaypoint}
                onRemoveWaypoint={handleRemoveWaypoint}
                onClearTrip={handleClearTrip}
                onEnterStopAndWait={handleEnterStopAndWait}
                onResumeDriving={handleResumeDriving}
                onToggleAutoActivate={() =>
                  setPreferences((p) => ({
                    ...p,
                    autoActivateOnMotion: !p.autoActivateOnMotion,
                  }))
                }
                onToggleAutoResume={() =>
                  setPreferences((p) => ({
                    ...p,
                    autoResumeFromWait: !p.autoResumeFromWait,
                  }))
                }
                onChangeDriveProfile={(driveProfile: DriveProfile) => {
                  setPreferences((p) => ({ ...p, driveProfile }));
                  pushLog('speed', 'info', `Drive profile set to ${driveProfile}`);
                }}
                onTogglePreviewDriving={handleTogglePreviewDriving}
                onQuickDriveIndianRoad={handleQuickDriveIndianRoad}
                onToggleFavoritePlace={(place) =>
                  setPreferences((p) => toggleFavoritePlace(p, place))
                }
              />
            </div>

            {/* Freely Movable & Resizable Floating Mini-Screen (Live Camera AI or 3D Reality) */}
            {floatingMiniMode !== 'none' && (
              <MovableMiniScreen
                mode={floatingMiniMode}
                title={
                  floatingMiniMode === 'camera'
                    ? 'Live Camera AI · Movable'
                    : '3D Spatial View · Movable'
                }
                onSwitchMode={setFloatingMiniMode}
                onClose={() => setFloatingMiniMode('none')}
              >
                {floatingMiniMode === 'camera' ? (
                  <LiveCameraFeed
                    embedded
                    activeSlot={cameraSlot}
                    autoStartSignal={drivingState === 'driving_active'}
                    prototypeTestActive={prototypeTestActive}
                    minConfidence={minConfidence}
                    strictLiveness={strictLiveness}
                    onSelectSlot={setCameraSlot}
                    onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                    onModelStatusChange={setAiModelStatus}
                    onRegisterSnapshotter={handleRegisterSnapshotter}
                    onDetectionsUpdate={handleDetectionsUpdate}
                  />
                ) : (
                  <RealityView3D
                    compactMini
                    drivingState={drivingState}
                    acceleration={acceleration}
                    speedKmh={activeReading?.speedKmh ?? 0}
                    advisoryMaxKmh={speedAdvisory.advisoryMaxKmh}
                    weather={weather}
                    objects={visibleObjects}
                    visionSource={visionSource}
                    routeSummary={routeSummary}
                    liveRoadContext={liveRoadContext}
                    nearbyBuildings={nearbyBuildings}
                    passByState={passByState}
                    signalState={roadConditionSummary.signalState}
                    pedestrianCrossingActive={roadConditionSummary.pedestrianCrossingActive}
                    laneChangeAdvisory={laneChangeAdvisory}
                    trafficDensity={trafficDensity}
                    parkingMode={false}
                    cameraViewMode={realityCamAngle}
                    cameraElevationPct={cameraElevationPct}
                    worldMode={worldMode}
                    sceneContext={sceneContext}
                    blindSpotLeftBlocked={roadConditionSummary.blindSpotLeftBlocked}
                    blindSpotRightBlocked={roadConditionSummary.blindSpotRightBlocked}
                  />
                )}
              </MovableMiniScreen>
            )}
          </main>
          )}
        </APIProvider>
    </div>
  );
}
