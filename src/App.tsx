import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Camera, X } from 'lucide-react';
import { CockpitTopBar } from './components/CockpitTopBar';
import { DriveCockpitSidebar } from './components/DriveCockpitSidebar';
import { GeocodeSync } from './components/GeocodeSync';
import { LiveCameraFeed } from './components/LiveCameraFeed';
import { RealIndiaMap } from './components/RealIndiaMap';
import { RealityView3D } from './components/RealityView3D';
import { useLiveGps } from './hooks/useLiveGps';
import {
  CameraSlot,
  CockpitLayoutMode,
  CockpitViewTab,
  DetectedPerceptionObject,
  DriveProfile,
  DrivingState,
  GpsReading,
  GpsSourceMode,
  LaneChangeDirection,
  LatLngLiteral,
  LiveRoadContext,
  PersonalizedPreferences,
  RealPlace,
  RouteSummary,
  TripLogEntry,
  TripWaypoint,
  VisionEngineSource,
  WeatherCondition,
} from './types/trip';
import { computeLiveNavigationProgress } from './utils/navigationEngine';
import {
  buildPrototypeTestScenario,
  evaluateLaneChangeAssist,
  evaluatePerceptionSafety,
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
  computeBearingDegrees,
  createDefaultPreferences,
  deriveGearState,
  evaluateDrivingTransition,
  recordPlaceVisit,
  toggleFavoritePlace,
} from './utils/tripEngine';
import { playFsdChime } from './utils/soundFx';

const PREFS_STORAGE_KEY = 'indiadrive_ai_prefs_v1';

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
      if (saved) return JSON.parse(saved) as PersonalizedPreferences;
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

  const { gpsStatus, gpsReading, gpsError, requestGps } = useLiveGps();

  const [layoutMode, setLayoutMode] = useState<CockpitLayoutMode>('split');
  const [activeTab, setActiveTab] = useState<CockpitViewTab>('cockpit');
  const [mobilePane, setMobilePane] = useState<'reality' | 'map' | 'camera' | 'controls'>('reality');
  const [weather, setWeather] = useState<WeatherCondition>('clear');
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [followVehicle, setFollowVehicle] = useState(true);
  const [realityCamAngle, setRealityCamAngle] = useState<'chase' | 'overhead'>('chase');

  const [manualOrigin, setManualOrigin] = useState<RealPlace | null>(null);
  const [waypoints, setWaypoints] = useState<TripWaypoint[]>([]);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [drivingState, setDrivingState] = useState<DrivingState>('standby');
  const [holdLocked, setHoldLocked] = useState(false);
  const [waitElapsedSec, setWaitElapsedSec] = useState(0);
  const [stationaryDurationSec, setStationaryDurationSec] = useState(0);

  // Stationary desktop route-preview stepper (strictly badged SIMULATED ROUTE PREVIEW)
  const [previewDriving, setPreviewDriving] = useState(false);
  const [previewReading, setPreviewReading] = useState<GpsReading | null>(null);
  const previewIndexRef = useRef(0);

  // Live Vision & 360 Camera state
  const [cameraSlot, setCameraSlot] = useState<CameraSlot>('front');
  const [centralRealityMode, setCentralRealityMode] = useState<'dual' | '3d' | 'camera'>('dual');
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
  const [showCamPip, setShowCamPip] = useState(false);
  const [laneChangeRequest, setLaneChangeRequest] = useState<LaneChangeDirection>(null);
  const [visionSource, setVisionSource] = useState<VisionEngineSource>('standby');
  const [detectedObjects, setDetectedObjects] = useState<DetectedPerceptionObject[]>([]);
  const [laneMeta, setLaneMeta] = useState({
    laneDetected: false,
    leftOffset: 1.75,
    rightOffset: 1.75,
  });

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
      setDetectedObjects(buildPrototypeTestScenario(phase));
      setVisionSource('prototype_test');
      setLaneMeta({ laneDetected: true, leftOffset: 1.65, rightOffset: 1.65 });
    };
    runStep();
    const timer = window.setInterval(runStep, 400);
    return () => window.clearInterval(timer);
  }, [prototypeTestActive]);

  const [tripLogs, setTripLogs] = useState<TripLogEntry[]>([
    {
      id: 'init-log',
      timestamp: formatClock(),
      category: 'gps',
      severity: 'info',
      message: 'IndiaDrive AI initialized · Live GPS & supervised camera perception ready',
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

  // Step along real Google Routes API polyline when Route Preview is active
  useEffect(() => {
    if (
      !previewDriving ||
      drivingState === 'stop_and_wait' ||
      !routeSummary ||
      routeSummary.path.length < 2
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      const path = routeSummary.path;
      const idx = previewIndexRef.current;
      if (idx >= path.length - 1) {
        setPreviewDriving(false);
        return;
      }
      const nextIdx = Math.min(path.length - 1, idx + 1);
      const currPt = path[idx];
      const nextPt = path[nextIdx];
      previewIndexRef.current = nextIdx;

      setPreviewReading({
        lat: nextPt.lat,
        lng: nextPt.lng,
        speedKmh: 38,
        headingDeg: computeBearingDegrees(currPt, nextPt),
        accuracyMeters: 5,
        timestamp: Date.now(),
        source: 'preview',
      });
    }, 700);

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

  const roadConditionSummary = useMemo(
    () =>
      evaluatePerceptionSafety({
        objects: detectedObjects,
        egoSpeedKmh: activeReading?.speedKmh ?? 0,
        weather,
        laneDetected: laneMeta.laneDetected,
        leftLaneOffsetMeters: laneMeta.leftOffset,
        rightLaneOffsetMeters: laneMeta.rightOffset,
      }),
    [detectedObjects, activeReading?.speedKmh, weather, laneMeta]
  );

  const laneChangeAdvisory = useMemo(
    () =>
      evaluateLaneChangeAssist({
        requestedDirection: laneChangeRequest,
        objects: detectedObjects,
        weather,
        egoSpeedKmh: activeReading?.speedKmh ?? 0,
      }),
    [laneChangeRequest, detectedObjects, weather, activeReading?.speedKmh]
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
    if (drivingState === 'arrived') {
      setDrivingState('standby');
      setHoldLocked(false);
    }
    pushLog('route', 'info', 'Route cleared');
  }, [drivingState, pushLog]);

  const handleRouteComputed = useCallback(
    (summary: RouteSummary | null, errorMsg: string | null) => {
      setRouteSummary(summary);
      setRouteError(errorMsg);
      previewIndexRef.current = 0;
      if (summary) {
        pushLog(
          'route',
          'info',
          `Route ready: ${(summary.distanceMeters / 1000).toFixed(1)} km · ${Math.max(
            1,
            Math.round(summary.durationMillis / 60000)
          )} min`
        );
      }
    },
    [pushLog]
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
    previewIndexRef.current = 0;
    const first = routeSummary.path[0];
    const second = routeSummary.path[1];
    setHoldLocked(false);
    setWaitElapsedSec(0);
    setPreviewReading({
      lat: first.lat,
      lng: first.lng,
      speedKmh: 38,
      headingDeg: computeBearingDegrees(first, second),
      accuracyMeters: 5,
      timestamp: Date.now(),
      source: 'preview',
    });
    setPreviewDriving(true);
    setFollowVehicle(true);
  }, [previewDriving, routeSummary, pushLog]);

  const showRealityPanel =
    layoutMode === 'split' || layoutMode === 'reality' || layoutMode === 'parking';
  const showMapPanel = layoutMode === 'split' || layoutMode === 'map';
  const showCameraFull = layoutMode === 'camera';

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#0B0D11] text-[#F8FAFC] overflow-hidden"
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
        gear={gear}
        weather={weather}
        soundEnabled={soundEnabled}
        layoutMode={layoutMode}
        mobilePane={mobilePane}
        onChangeLayout={setLayoutMode}
        onChangeMobilePane={setMobilePane}
        onChangeWeather={(w) => {
          setWeather(w);
          pushLog('speed', 'info', `Speed reactivity adjusted for ${w} weather`);
        }}
        onToggleSound={() => setSoundEnabled((s) => !s)}
      />

      {!apiKey ? (
        <main className="flex-1 flex items-center justify-center p-6 text-center">
          <div className="max-w-md border border-[#232834] bg-[#10141C] rounded-xl p-6">
            <h1 className="font-display text-lg font-semibold text-white">
              Google Maps API Key Required
            </h1>
            <p className="text-xs text-slate-400 mt-2">
              Configure VITE_GOOGLE_MAPS_API_KEY in the environment to load live India maps and route guidance.
            </p>
          </div>
        </main>
      ) : (
        <APIProvider
          apiKey={apiKey}
          language="en"
          region="IN"
          libraries={['places', 'routes', 'marker', 'geocoding']}
        >
          <GeocodeSync
            position={activeVehiclePos}
            online={networkOnline}
            onChange={setLiveRoadContext}
          />
          <main className="flex-1 min-h-0 flex relative overflow-hidden">
            {/* Desktop Split / Reality 3D + Live Camera AI / Parking Assist Viewport */}
            <section
              aria-label="Tesla FSD 3D Reality View"
              className={`${
                mobilePane === 'reality'
                  ? 'flex w-full lg:w-auto'
                  : 'hidden'
              } ${
                showRealityPanel
                  ? layoutMode === 'split'
                    ? 'lg:flex lg:w-[44%] xl:w-[46%] border-r border-[#1E2430]'
                    : 'lg:flex lg:flex-1'
                  : 'lg:hidden'
              } min-w-0 h-full relative flex-col bg-[#0B0D11]`}
            >
              {/* Central Fusion View Switcher (Dual Camera + 3D / 3D Reality / Camera AI) */}
              {!layoutMode.includes('parking') && (
                <div className="px-3 py-1.5 border-b border-[#1A202C] bg-[#0D1017] flex items-center justify-between gap-2 shrink-0">
                  <span className="text-[11px] font-medium text-slate-300 truncate">
                    {centralRealityMode === 'dual'
                      ? 'Dual Live Camera AI + 3D Reality'
                      : centralRealityMode === '3d'
                      ? '3D Photorealistic Reality View'
                      : 'Live Camera AI Perception'}
                  </span>
                  <div className="flex items-center gap-1 bg-[#141923] border border-[#232B3B] p-0.5 rounded-lg shrink-0">
                    {(
                      [
                        { id: 'dual', label: 'Dual 3D + Cam' },
                        { id: '3d', label: '3D Only' },
                        { id: 'camera', label: 'Cam AI' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setCentralRealityMode(m.id)}
                        aria-pressed={centralRealityMode === m.id}
                        className={`px-2 py-0.5 text-[10px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                          centralRealityMode === m.id
                            ? 'bg-[#2563EB] text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Top Live Camera AI Footage + Detection Bounding Boxes (in Dual or Cam AI mode) */}
              {!showCameraFull &&
                mobilePane !== 'camera' &&
                layoutMode !== 'parking' &&
                (centralRealityMode === 'dual' || centralRealityMode === 'camera') && (
                  <div
                    className={`min-h-0 p-2 pb-1 bg-[#0B0D11] ${
                      centralRealityMode === 'camera' ? 'flex-1' : 'h-[36%] min-h-[185px] shrink-0'
                    }`}
                  >
                    <LiveCameraFeed
                      embedded={centralRealityMode === 'dual'}
                      activeSlot={cameraSlot}
                      autoStartSignal={drivingState === 'driving_active'}
                      prototypeTestActive={prototypeTestActive}
                      onSelectSlot={setCameraSlot}
                      onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                      onModelStatusChange={setAiModelStatus}
                      onDetectionsUpdate={handleDetectionsUpdate}
                    />
                  </div>
                )}

              {/* Bottom / Full Photorealistic 3D Reality View */}
              {(centralRealityMode !== 'camera' || layoutMode === 'parking') && (
                <div className="relative flex-1 min-h-0">
                  <RealityView3D
                    drivingState={drivingState}
                    speedKmh={activeReading?.speedKmh ?? 0}
                    advisoryMaxKmh={speedAdvisory.advisoryMaxKmh}
                    weather={weather}
                    objects={detectedObjects}
                    visionSource={visionSource}
                    routeSummary={routeSummary}
                    laneChangeAdvisory={laneChangeAdvisory}
                    trafficDensity={trafficDensity}
                    parkingMode={layoutMode === 'parking'}
                    cameraViewMode={realityCamAngle}
                    blindSpotLeftBlocked={roadConditionSummary.blindSpotLeftBlocked}
                    blindSpotRightBlocked={roadConditionSummary.blindSpotRightBlocked}
                    onSelectCameraAngle={setRealityCamAngle}
                    onRequestLaneChange={(dir) => {
                      setLaneChangeRequest(dir);
                      if (dir) {
                        const check = evaluateLaneChangeAssist({
                          requestedDirection: dir,
                          objects: detectedObjects,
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

            {/* Full 360 Camera AI View */}
            <section
              aria-label="360 Live Camera AI Detection"
              className={`${
                mobilePane === 'camera'
                  ? 'flex w-full'
                  : showCameraFull
                  ? 'hidden lg:flex lg:flex-1'
                  : 'hidden'
              } min-w-0 h-full p-3 md:p-4 bg-[#0B0D11]`}
            >
              {(showCameraFull || mobilePane === 'camera') && (
                <LiveCameraFeed
                  activeSlot={cameraSlot}
                  autoStartSignal={drivingState === 'driving_active'}
                  prototypeTestActive={prototypeTestActive}
                  onSelectSlot={setCameraSlot}
                  onTogglePrototypeTest={() => setPrototypeTestActive((p) => !p)}
                  onModelStatusChange={setAiModelStatus}
                  onDetectionsUpdate={handleDetectionsUpdate}
                />
              )}
            </section>

            {/* Live India Google Map Viewport */}
            <section
              aria-label="Live India Google Map"
              className={`${
                mobilePane === 'map'
                  ? 'flex w-full'
                  : showMapPanel
                  ? 'hidden lg:flex lg:flex-1'
                  : 'hidden'
              } min-w-0 h-full relative`}
            >
              <RealIndiaMap
                vehiclePosition={activeVehiclePos}
                gpsReading={activeReading}
                manualOrigin={manualOrigin}
                waypoints={waypoints}
                drivingState={drivingState}
                showTrafficLayer={preferences.showTrafficLayer}
                followVehicle={followVehicle}
                onToggleTraffic={() =>
                  setPreferences((p) => ({ ...p, showTrafficLayer: !p.showTrafficLayer }))
                }
                onToggleFollowVehicle={() => setFollowVehicle((f) => !f)}
                onRouteComputed={handleRouteComputed}
              />
            </section>

            {/* Right Driver Assist, Safety Alerts & Stop-and-Wait Console */}
            <div
              className={`${
                mobilePane === 'controls'
                  ? 'flex w-full'
                  : 'hidden lg:flex lg:w-[355px] xl:w-[395px]'
              } shrink-0 h-full`}
            >
              <DriveCockpitSidebar
                activeTab={activeTab}
                onChangeTab={setActiveTab}
                drivingState={drivingState}
                waitElapsedSec={waitElapsedSec}
                gpsStatus={gpsStatus}
                gpsSourceMode={gpsSourceMode}
                gpsReading={activeReading}
                gpsError={gpsError}
                networkOnline={networkOnline}
                aiModelStatus={aiModelStatus}
                liveRoadContext={liveRoadContext}
                navigationProgress={navigationProgress}
                visionSource={visionSource}
                detectedObjects={detectedObjects}
                roadSummary={roadConditionSummary}
                trafficDensity={trafficDensity}
                smartEta={smartEta}
                predictiveOutlook={predictiveOutlook}
                smartRecommendation={smartRecommendation}
                prototypeTestActive={prototypeTestActive}
                manualOrigin={manualOrigin}
                waypoints={waypoints}
                routeSummary={routeSummary}
                routeError={routeError}
                speedAdvisory={speedAdvisory}
                preferences={preferences}
                previewDriving={previewDriving}
                tripLogs={tripLogs}
                onRequestGps={requestGps}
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
                onToggleFavoritePlace={(place) =>
                  setPreferences((p) => toggleFavoritePlace(p, place))
                }
              />
            </div>
          </main>
        </APIProvider>
      )}
    </div>
  );
}
