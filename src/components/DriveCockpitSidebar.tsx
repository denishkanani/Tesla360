import React from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Flag,
  FlaskConical,
  Gauge,
  Locate,
  MapPin,
  Navigation,
  PauseCircle,
  Play,
  Plus,
  RotateCcw,
  Route,
  ShieldAlert,
  Star,
  Trash2,
  TrendingUp,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AccelerationTelemetry,
  CockpitViewTab,
  DetectedPerceptionObject,
  DriveProfile,
  DrivingState,
  GpsPermissionStatus,
  GpsReading,
  GpsSourceMode,
  IncidentSnapshot,
  LatLngLiteral,
  LiveNavigationProgress,
  LiveRoadContext,
  NearbyMapBuilding,
  PassByTrackerState,
  PersonalizedPreferences,
  PredictiveTrafficOutlook,
  RealPlace,
  RoadConditionSummary,
  RouteSummary,
  SmartEtaSummary,
  SmartRouteRecommendation,
  SpeedAdvisory,
  TrafficDensityStatus,
  TrafficSignalState,
  TripComputerMetrics,
  TripLogEntry,
  TripWaypoint,
  VisionEngineSource,
} from '../types/trip';
import { formatManeuverLabel } from '../utils/navigationEngine';
import {
  formatDistanceKm,
  formatDurationSeconds,
  haversineMeters,
} from '../utils/tripEngine';
import { PlaceSearchInput } from './PlaceSearchInput';

interface DriveCockpitSidebarProps {
  activeTab: CockpitViewTab;
  onChangeTab: (tab: CockpitViewTab) => void;
  drivingState: DrivingState;
  acceleration: AccelerationTelemetry;
  waitElapsedSec: number;
  gpsStatus: GpsPermissionStatus;
  gpsSourceMode: GpsSourceMode;
  gpsReading: GpsReading | null;
  gpsError: string | null;
  networkOnline: boolean;
  aiModelStatus: 'idle' | 'loading' | 'ready' | 'fastapi';
  liveRoadContext: LiveRoadContext;
  nearbyBuildings?: NearbyMapBuilding[];
  passByState: PassByTrackerState;
  navigationProgress: LiveNavigationProgress;
  visionSource: VisionEngineSource;
  detectedObjects: DetectedPerceptionObject[];
  roadSummary: RoadConditionSummary;
  trafficDensity: TrafficDensityStatus;
  smartEta: SmartEtaSummary | null;
  predictiveOutlook: PredictiveTrafficOutlook;
  smartRecommendation: SmartRouteRecommendation;
  prototypeTestActive: boolean;
  testSignalOverride?: TrafficSignalState;
  onChangeTestSignalOverride?: (next: TrafficSignalState | undefined) => void;
  manualOrigin: RealPlace | null;
  waypoints: TripWaypoint[];
  routeSummary: RouteSummary | null;
  routeError: string | null;
  speedAdvisory: SpeedAdvisory;
  preferences: PersonalizedPreferences;
  previewDriving: boolean;
  tripLogs: TripLogEntry[];
  tripComputer?: TripComputerMetrics;
  incidents?: IncidentSnapshot[];
  onCaptureSnapshot?: () => void;
  onDeleteIncident?: (id: string) => void;
  onResetTripComputer?: () => void;
  onRequestGps: () => void;
  onTogglePrototypeTest: () => void;
  onSelectOrigin: (place: RealPlace) => void;
  onClearManualOrigin: () => void;
  onAddStopAndWait: (place: RealPlace) => void;
  onSetDestination: (place: RealPlace) => void;
  onCompleteWaypoint: (uid: string) => void;
  onRemoveWaypoint: (uid: string) => void;
  onClearTrip: () => void;
  onEnterStopAndWait: () => void;
  onResumeDriving: () => void;
  onToggleAutoActivate: () => void;
  onToggleAutoResume: () => void;
  onChangeDriveProfile: (profile: DriveProfile) => void;
  onTogglePreviewDriving: () => void;
  onQuickDriveIndianRoad: () => void;
  onToggleFavoritePlace: (place: RealPlace) => void;
}

const STATUS_DISPLAY: Record<
  DrivingState,
  { title: string; subtitle: string; badgeClass: string }
> = {
  driving_active: {
    title: 'Driving Activated',
    subtitle: 'Live GPS & perception active · Supervised assist',
    badgeClass: 'text-[#38BDF8]',
  },
  stop_and_wait: {
    title: 'Stop & Wait Hold',
    subtitle: 'Paused at stop · Route & remaining legs saved',
    badgeClass: 'text-amber-400',
  },
  standby: {
    title: 'Standby · Ready',
    subtitle: 'Auto-activates when travel begins (≥ 5 km/h)',
    badgeClass: 'text-slate-300',
  },
  arrived: {
    title: 'Arrived at Destination',
    subtitle: 'Trip complete · Ready for next route',
    badgeClass: 'text-emerald-400',
  },
};

const GPS_PROVENANCE_TEXT: Record<GpsSourceMode, string> = {
  live_device: 'LIVE DEVICE GPS',
  manual_origin: 'MANUAL ORIGIN PIN',
  route_preview: 'SIMULATED ROUTE PREVIEW',
  waiting: 'GPS WAITING',
};

const VISION_PROVENANCE_TEXT: Record<VisionEngineSource, string> = {
  fastapi_yolo: 'FASTAPI YOLOv8 LIVE',
  browser_tfjs: 'LIVE CAMERA TF.JS',
  prototype_test: 'PROTOTYPE TEST DATA',
  standby: 'CAMERA STANDBY',
};

export const DriveCockpitSidebar: React.FC<DriveCockpitSidebarProps> = ({
  activeTab,
  onChangeTab,
  drivingState,
  acceleration,
  waitElapsedSec,
  gpsStatus,
  gpsSourceMode,
  gpsReading,
  gpsError,
  networkOnline,
  aiModelStatus,
  liveRoadContext,
  nearbyBuildings = [],
  passByState,
  navigationProgress,
  visionSource,
  detectedObjects,
  roadSummary,
  trafficDensity,
  smartEta,
  predictiveOutlook,
  smartRecommendation,
  prototypeTestActive,
  testSignalOverride,
  onChangeTestSignalOverride,
  manualOrigin,
  waypoints,
  routeSummary,
  routeError,
  speedAdvisory,
  preferences,
  previewDriving,
  tripLogs,
  tripComputer,
  incidents = [],
  onCaptureSnapshot,
  onDeleteIncident,
  onResetTripComputer,
  onRequestGps,
  onTogglePrototypeTest,
  onSelectOrigin,
  onClearManualOrigin,
  onAddStopAndWait,
  onSetDestination,
  onCompleteWaypoint,
  onRemoveWaypoint,
  onClearTrip,
  onEnterStopAndWait,
  onResumeDriving,
  onToggleAutoActivate,
  onToggleAutoResume,
  onChangeDriveProfile,
  onTogglePreviewDriving,
  onQuickDriveIndianRoad,
  onToggleFavoritePlace,
}) => {
  const currentPos: LatLngLiteral | null = gpsReading
    ? { lat: gpsReading.lat, lng: gpsReading.lng }
    : manualOrigin?.location ?? null;

  const currentSpeedKmh = gpsReading?.speedKmh ?? 0;
  const statusInfo = STATUS_DISPLAY[drivingState];
  const pendingCount = waypoints.filter((w) => !w.completed).length;

  const speedVisual =
    drivingState === 'stop_and_wait'
      ? {
          containerClass: 'border-amber-500/50 bg-amber-950/25 cockpit-pulse-hold',
          valueClass: 'text-amber-300',
          chipClass: 'text-amber-200 bg-amber-950/70 border-amber-500/50',
        }
      : acceleration.state === 'accelerating'
      ? {
          containerClass: 'border-emerald-500/55 bg-emerald-950/25 cockpit-pulse-accel',
          valueClass: 'text-emerald-300',
          chipClass: 'text-emerald-200 bg-emerald-950/70 border-emerald-500/50',
        }
      : acceleration.state === 'braking'
      ? {
          containerClass: 'border-rose-500/65 bg-rose-950/30 cockpit-pulse-brake',
          valueClass: 'text-rose-300',
          chipClass: 'text-rose-200 bg-rose-950/75 border-rose-500/55',
        }
      : acceleration.state === 'cruising'
      ? {
          containerClass: 'border-sky-500/45 bg-sky-950/20 cockpit-pulse-cruise',
          valueClass: 'text-sky-200',
          chipClass: 'text-sky-200 bg-sky-950/65 border-sky-500/45',
        }
      : {
          containerClass: 'border-[#222938] bg-[#0C1018]',
          valueClass: 'text-white',
          chipClass: 'text-slate-300 bg-[#151B27] border-[#263042]',
        };

  return (
    <aside
      aria-label="Driver Assist & Trip Console"
      className="w-full h-full bg-[#10141C] border-l border-[#232834] flex flex-col overflow-hidden"
    >
      {/* Internal Section Switcher */}
      <div className="flex border-b border-[#1D2330] px-4 py-2 gap-5 shrink-0">
        {(['cockpit', 'places', 'log'] as CockpitViewTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => onChangeTab(tab)}
            aria-pressed={activeTab === tab}
            className={`text-xs font-medium py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === tab
                ? 'text-white border-[#3B82F6]'
                : 'text-slate-400 border-transparent hover:text-slate-200'
            }`}
          >
            {tab === 'cockpit' ? 'Drive & Alerts' : tab === 'places' ? 'Saved Places' : 'Trip Log'}
          </button>
        ))}
      </div>

      {/* Live Telemetry & Sensor Provenance Header */}
      <section className="p-4 border-b border-[#1D2330] shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <div
                className={`inline-flex items-baseline gap-1.5 px-2.5 py-1.5 rounded-xl border transition-colors duration-300 ${speedVisual.containerClass}`}
                data-testid="speed-indicator-card"
                data-accel-state={acceleration.state}
              >
                <span
                  className={`font-display text-3xl font-bold font-mono-tabular leading-none transition-colors duration-300 ${speedVisual.valueClass}`}
                  data-testid="live-speed-readout"
                >
                  {currentSpeedKmh}
                </span>
                <span className="text-[11px] font-medium text-slate-400">km/h</span>
              </div>

              <span
                className={`px-2 py-0.5 text-[10px] font-mono-tabular font-semibold rounded border transition-colors duration-300 ${speedVisual.chipClass}`}
                data-testid="sidebar-accel-status"
              >
                {acceleration.label}
                {acceleration.mps2 !== 0
                  ? ` · ${acceleration.mps2 > 0 ? '+' : ''}${acceleration.mps2.toFixed(1)} m/s²`
                  : ''}
              </span>
            </div>
            <div
              className={`text-xs font-semibold mt-1.5 ${statusInfo.badgeClass}`}
              data-testid="driving-state-label"
            >
              {statusInfo.title}
              {drivingState === 'stop_and_wait' && (
                <span className="ml-2 font-mono-tabular text-amber-300">
                  {formatDurationSeconds(waitElapsedSec)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">{statusInfo.subtitle}</p>
          </div>

          <div className="flex flex-col items-end shrink-0">
            <div
              className={`w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono-tabular text-xs font-bold ${
                speedAdvisory.status === 'over_advisory'
                  ? 'border-[#EF4444] bg-red-950/70 text-red-100'
                  : 'border-[#EF4444] bg-white text-[#0B0D11]'
              }`}
              title={`Advisory speed limit: ${speedAdvisory.advisoryMaxKmh} km/h`}
            >
              {speedAdvisory.advisoryMaxKmh}
            </div>
            <span className="text-[10px] text-slate-400 mt-1 whitespace-nowrap">
              {speedAdvisory.factors[0]}
            </span>
          </div>
        </div>

        {/* Hardware & Network Connection Indicators (GPS · Camera · Internet · AI) */}
        <div
          className="mt-2.5 grid grid-cols-4 gap-1.5 text-[10px] font-mono-tabular py-1.5 px-2 bg-[#0C1018] border border-[#1E2534] rounded-md"
          data-testid="connection-status-strip"
        >
          <div className="min-w-0">
            <div className="text-slate-500">GPS</div>
            <div
              className={`truncate font-semibold ${
                gpsSourceMode === 'live_device'
                  ? 'text-emerald-400'
                  : gpsSourceMode === 'route_preview'
                  ? 'text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              {gpsSourceMode === 'live_device'
                ? gpsReading?.accuracyMeters
                  ? `Live ±${Math.round(gpsReading.accuracyMeters)}m`
                  : 'Live'
                : gpsSourceMode === 'route_preview'
                ? 'Preview'
                : gpsSourceMode === 'manual_origin'
                ? 'Pinned'
                : 'Waiting'}
            </div>
          </div>

          <div className="min-w-0 border-l border-[#1E2534] pl-1.5">
            <div className="text-slate-500">Camera</div>
            <div
              className={`truncate font-semibold ${
                visionSource === 'fastapi_yolo' || visionSource === 'browser_tfjs'
                  ? 'text-emerald-400'
                  : visionSource === 'prototype_test'
                  ? 'text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              {visionSource === 'fastapi_yolo' || visionSource === 'browser_tfjs'
                ? 'Live AI'
                : visionSource === 'prototype_test'
                ? 'Test'
                : 'Standby'}
            </div>
          </div>

          <div className="min-w-0 border-l border-[#1E2534] pl-1.5">
            <div className="text-slate-500">Internet</div>
            <div
              className={`truncate font-semibold inline-flex items-center gap-1 ${
                networkOnline ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {networkOnline ? (
                <Wifi className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              ) : (
                <WifiOff className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              )}
              <span>{networkOnline ? 'Online' : 'Offline'}</span>
            </div>
          </div>

          <div className="min-w-0 border-l border-[#1E2534] pl-1.5">
            <div className="text-slate-500">AI Engine</div>
            <div
              className={`truncate font-semibold ${
                aiModelStatus === 'fastapi' || aiModelStatus === 'ready'
                  ? 'text-emerald-400'
                  : aiModelStatus === 'loading'
                  ? 'text-amber-300'
                  : visionSource === 'prototype_test'
                  ? 'text-amber-300'
                  : 'text-slate-400'
              }`}
            >
              {aiModelStatus === 'fastapi'
                ? 'YOLOv8'
                : aiModelStatus === 'ready'
                ? 'TF.js'
                : aiModelStatus === 'loading'
                ? 'Loading'
                : visionSource === 'prototype_test'
                ? 'Test Mode'
                : 'Standby'}
            </div>
          </div>
        </div>

        {/* Stop & Wait / Resume / GPS Controls */}
        <div className="grid grid-cols-2 gap-2 mt-3">
          {drivingState === 'stop_and_wait' ? (
            <button
              type="button"
              onClick={onResumeDriving}
              data-testid="resume-drive-btn"
              className="col-span-2 flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Resume Driving ({formatDurationSeconds(waitElapsedSec)})</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onEnterStopAndWait}
              data-testid="stop-and-wait-btn"
              className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold bg-amber-600 hover:bg-amber-500 text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Stop &amp; Wait</span>
            </button>
          )}

          {drivingState !== 'stop_and_wait' && (
            <button
              type="button"
              onClick={onRequestGps}
              className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-[#171C27] hover:bg-[#1F2636] border border-[#2A3346] text-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Locate className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
              <span>{gpsStatus === 'active' ? 'Live GPS On' : 'Enable GPS'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onQuickDriveIndianRoad}
            data-testid="quick-drive-road-btn"
            className={`col-span-2 flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              previewDriving
                ? 'bg-emerald-950/80 hover:bg-emerald-900/80 border-emerald-500/70 text-emerald-200'
                : 'bg-[#132036] hover:bg-[#1A2C4A] border-[#2C456E] text-sky-200'
            }`}
          >
            <Navigation className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
            <span>
              {previewDriving
                ? 'Stop Road Drive Preview'
                : routeSummary
                ? 'Drive Active Route (Pass Roads & Buildings)'
                : 'Drive Real Indian Road (MG Rd → Indiranagar)'}
            </span>
          </button>
        </div>

        <div className="mt-2.5 flex flex-col gap-1 text-[11px] text-slate-300">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.autoActivateOnMotion}
              onChange={onToggleAutoActivate}
              className="rounded border-slate-600 bg-[#141821] text-[#3B82F6] focus:ring-0"
            />
            <span>Auto-activate on motion (≥ 5 km/h) &amp; standby when stopped</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={preferences.autoResumeFromWait}
              onChange={onToggleAutoResume}
              className="rounded border-slate-600 bg-[#141821] text-[#3B82F6] focus:ring-0"
            />
            <span>Auto-resume from Stop &amp; Wait when moving</span>
          </label>
        </div>

        {gpsError && <p className="mt-1.5 text-[11px] text-amber-300 leading-snug">{gpsError}</p>}
      </section>

      {/* Scrollable Workspace Content */}
      <div className="flex-1 min-h-0 overflow-y-auto cockpit-scroll p-4 space-y-5">
        {activeTab === 'cockpit' && (
          <>
            {/* Live Journey Overview (Location, Road, Next Intersection, 4 Core Live Metrics) */}
            <section
              className="bg-[#121722] border border-[#232B3B] rounded-xl p-3.5 space-y-3"
              data-testid="live-journey-overview"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-slate-200 uppercase">
                  Live Journey Overview
                </h2>
                <span
                  className={`text-[10px] font-mono-tabular font-semibold ${
                    gpsSourceMode === 'route_preview' || visionSource === 'prototype_test'
                      ? 'text-amber-300'
                      : gpsSourceMode === 'live_device'
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  {gpsSourceMode === 'route_preview'
                    ? 'SIMULATED ROUTE'
                    : visionSource === 'prototype_test'
                    ? 'PROTOTYPE TEST'
                    : gpsSourceMode === 'live_device'
                    ? 'LIVE TELEMETRY'
                    : 'AWAITING SENSORS'}
                </span>
              </div>

              <div className="space-y-2 border-b border-[#202736] pb-3">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                    Current Location &amp; Road
                  </div>
                  <div className="text-xs font-semibold text-white mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
                    <span className="truncate" data-testid="current-road-label">
                      {liveRoadContext.roadName ??
                        navigationProgress.currentRoadFromRoute ??
                        (manualOrigin ? manualOrigin.name : 'Current street unavailable · Enable GPS')}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 pl-5 truncate font-mono-tabular">
                    {liveRoadContext.neighborhood || liveRoadContext.city
                      ? `${[liveRoadContext.neighborhood, liveRoadContext.city].filter(Boolean).join(', ')}${
                          navigationProgress.compassDirection
                            ? ` · Heading ${navigationProgress.compassDirection}`
                            : ''
                        }`
                      : currentPos
                      ? `${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(5)}${
                          navigationProgress.compassDirection
                            ? ` · Heading ${navigationProgress.compassDirection}`
                            : ''
                        }`
                      : 'No live GPS coordinates yet'}
                  </div>
                </div>

                <div>
                  <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                    Next Intersection &amp; Turn
                  </div>
                  <div className="text-xs font-medium text-slate-100 mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate" data-testid="next-intersection-label">
                      {navigationProgress.nextStep
                        ? navigationProgress.nextStep.roadName ??
                          navigationProgress.nextStep.instruction
                        : 'Set a destination below for live turns'}
                    </span>
                    {navigationProgress.distanceToNextTurnMeters !== null && (
                      <span className="font-mono-tabular text-[11px] text-[#38BDF8] shrink-0">
                        {formatDistanceKm(navigationProgress.distanceToNextTurnMeters)}
                      </span>
                    )}
                  </div>
                  {navigationProgress.nextStep && (
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      {formatManeuverLabel(navigationProgress.nextStep.maneuver)} ·{' '}
                      {navigationProgress.nextStep.instruction}
                    </div>
                  )}
                </div>
              </div>

              {/* 4 Core Live Metrics matching user specification */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                <div>
                  <div
                    className={`font-display text-base font-bold leading-tight ${
                      trafficDensity.level === 'heavy'
                        ? 'text-red-400'
                        : trafficDensity.level === 'medium'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                  >
                    {trafficDensity.level === 'heavy'
                      ? 'Heavy'
                      : trafficDensity.level === 'medium'
                      ? 'Moderate'
                      : 'Low'}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    Traffic density · {trafficDensity.delayRatio.toFixed(2)}x
                  </div>
                </div>

                <div>
                  <div className="font-display text-base font-bold text-white font-mono-tabular leading-tight">
                    {smartEta ? `${smartEta.adjustedMinutes} min` : 'Unavailable'}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                    {smartEta
                      ? `ETA ${smartEta.etaClockText}${
                          smartEta.delayMinutes > 0 ? ` (+${smartEta.delayMinutes}m delay)` : ''
                        }`
                      : 'Estimated arrival (no route)'}
                  </div>
                </div>

                <div>
                  <div className="font-display text-base font-bold text-white font-mono-tabular leading-tight">
                    {navigationProgress.remainingDistanceMeters !== null
                      ? formatDistanceKm(navigationProgress.remainingDistanceMeters)
                      : 'Unavailable'}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {routeSummary
                      ? `Distance remaining of ${formatDistanceKm(routeSummary.distanceMeters)}`
                      : 'Distance remaining'}
                  </div>
                </div>

                <div>
                  <div
                    className={`font-display text-base font-bold leading-tight capitalize ${
                      visionSource === 'standby'
                        ? 'text-slate-300'
                        : roadSummary.surfaceStatus === 'dry'
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {visionSource === 'standby'
                      ? 'Standby'
                      : roadSummary.surfaceStatus === 'dry'
                      ? 'Good'
                      : roadSummary.surfaceStatus.replace('_', ' ')}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {visionSource === 'standby' ? 'Road scan needs camera' : 'Road condition'}
                  </div>
                </div>
              </div>

              {/* Nearby Google Maps Buildings & Upcoming Roads Strip */}
              {(nearbyBuildings.length > 0 ||
                liveRoadContext.nearbyLandmarks.length > 0 ||
                navigationProgress.upcomingSteps.length > 0) && (
                <div className="pt-2.5 border-t border-[#202736] space-y-2">
                  {nearbyBuildings.length > 0 && (
                    <div className="text-[11px] text-sky-200 truncate" data-testid="synced-map-buildings">
                      <span className="text-slate-500">3D Map Buildings ({nearbyBuildings.length}): </span>
                      {nearbyBuildings
                        .slice(0, 3)
                        .map((b) => b.name)
                        .join(' · ')}
                    </div>
                  )}
                  {liveRoadContext.nearbyLandmarks.length > 0 && (
                    <div className="text-[11px] text-slate-300 truncate">
                      <span className="text-slate-500">Nearby: </span>
                      {liveRoadContext.nearbyLandmarks.join(' · ')}
                    </div>
                  )}

                  {navigationProgress.upcomingSteps.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                        Upcoming Roads &amp; Traffic Density
                      </div>
                      <ul className="space-y-1">
                        {navigationProgress.upcomingSteps.slice(0, 3).map((step) => (
                          <li
                            key={step.id}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0 text-slate-200 truncate">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${
                                  step.trafficLevel === 'heavy'
                                    ? 'bg-red-500'
                                    : step.trafficLevel === 'medium'
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="truncate">
                                {step.roadName ?? step.instruction}
                              </span>
                            </span>
                            <span className="font-mono-tabular text-[10px] text-slate-400 shrink-0">
                              {formatDistanceKm(step.distanceMeters)} ·{' '}
                              {step.trafficLevel === 'heavy'
                                ? 'Red'
                                : step.trafficLevel === 'medium'
                                ? 'Yellow'
                                : 'Green'}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Live Passed Roads & Passed Buildings Tracker */}
            <section
              className="bg-[#121722] border border-[#232B3B] rounded-xl p-3.5 space-y-2.5"
              data-testid="passed-roads-buildings-panel"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-slate-200 uppercase inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                  <span>Passed Roads &amp; Buildings</span>
                </h2>
                <span className="text-[10px] font-mono-tabular text-slate-400">
                  {passByState.passedRoads.length} roads · {passByState.passedBuildings.length} bldgs
                </span>
              </div>

              {/* Currently Passing Building Live Spotlight */}
              {passByState.passingNowBuilding ? (
                <div
                  className="rounded-lg bg-emerald-950/55 border border-emerald-500/60 px-2.5 py-2"
                  data-testid="passing-building-now"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] uppercase tracking-wider text-emerald-300 font-semibold">
                    <span>Passing Building Now</span>
                    <span className="font-mono-tabular">
                      {passByState.passingNowBuilding.side.toUpperCase()} ·{' '}
                      {passByState.passingNowBuilding.distanceMeters}m
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-white mt-0.5 truncate">
                    {passByState.passingNowBuilding.name}
                  </div>
                  <div className="text-[10px] text-emerald-200/80">
                    {passByState.passingNowBuilding.categoryLabel}
                    {passByState.currentRoadName ? ` · on ${passByState.currentRoadName}` : ''}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg bg-[#0E131D] border border-[#1E2636] px-2.5 py-2 text-[11px] text-slate-400">
                  {(() => {
                    const nextAhead = passByState.trackedBuildings.find(
                      (b) => b.status === 'approaching'
                    );
                    if (nextAhead) {
                      return `Approaching ${nextAhead.name} (${nextAhead.side.toUpperCase()}, ${nextAhead.distanceMeters}m)`;
                    }
                    if (passByState.justPassedBuilding) {
                      return `Just passed ${passByState.justPassedBuilding.name} (${passByState.justPassedBuilding.side.toUpperCase()})`;
                    }
                    return 'Move vehicle or start Drive Real Indian Road to detect passing roads & buildings live.';
                  })()}
                </div>
              )}

              {/* Passed Roads Trail */}
              <div className="space-y-1">
                <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                  Passed Roads Trail
                </div>
                {passByState.passedRoads.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    {passByState.currentRoadName
                      ? `Currently driving on ${passByState.currentRoadName} — previous roads appear here as you pass intersections.`
                      : 'No roads passed yet.'}
                  </p>
                ) : (
                  <ul className="space-y-1 max-h-24 overflow-y-auto pr-0.5" data-testid="passed-roads-list">
                    {passByState.passedRoads.slice(0, 6).map((road) => (
                      <li
                        key={road.id}
                        className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-[#0E131D] border border-[#1E2636]"
                      >
                        <span className="inline-flex items-center gap-1.5 min-w-0 text-slate-200">
                          <CheckCircle2 className="w-3 h-3 text-[#38BDF8] shrink-0" aria-hidden="true" />
                          <span className="truncate font-medium">{road.roadName}</span>
                        </span>
                        <span className="font-mono-tabular text-[10px] text-slate-400 shrink-0">
                          Passed {road.passedTimeLabel}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Passed Buildings Out-Log */}
              <div className="space-y-1 pt-1 border-t border-[#1E2636]">
                <div className="text-[10px] text-slate-400 uppercase tracking-wider">
                  Passed Buildings ({passByState.passedBuildings.length})
                </div>
                {passByState.passedBuildings.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    Buildings you pass along the road will be logged here with name, type, and side.
                  </p>
                ) : (
                  <ul
                    className="space-y-1 max-h-32 overflow-y-auto pr-0.5"
                    data-testid="passed-buildings-list"
                  >
                    {passByState.passedBuildings.slice(0, 8).map((b) => (
                      <li
                        key={b.placeId}
                        className="flex items-center justify-between gap-2 text-[11px] px-2 py-1.5 rounded bg-[#0E131D] border border-[#1E2636]"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                            <span className="text-slate-100 font-medium truncate">{b.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 pl-4 truncate">
                            {b.categoryLabel} · {b.side.toUpperCase()} side
                            {b.roadName ? ` · ${b.roadName}` : ''}
                          </div>
                        </div>
                        <span className="font-mono-tabular text-[10px] text-slate-400 shrink-0">
                          {b.passedTimeLabel}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Real-Time Safety Alerts & Road Conditions */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-white">
                  Safety &amp; Road Perception
                </h2>
                <button
                  type="button"
                  onClick={onTogglePrototypeTest}
                  aria-pressed={prototypeTestActive}
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                    prototypeTestActive
                      ? 'bg-amber-950/80 border-amber-600 text-amber-200'
                      : 'bg-[#141923] border-[#263042] text-slate-300 hover:text-white'
                  }`}
                >
                  <FlaskConical className="w-3 h-3" aria-hidden="true" />
                  <span>{prototypeTestActive ? 'Stop Test' : 'Test Perception'}</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center bg-[#141923] border border-[#222938] rounded-lg p-2.5">
                <div>
                  <div className="text-[10px] text-slate-400">Safe Gap</div>
                  <div
                    className={`font-mono-tabular text-xs font-semibold mt-0.5 ${
                      roadSummary.safeDistanceOk ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {roadSummary.nearestLeadDistanceMeters !== null
                      ? `${roadSummary.nearestLeadDistanceMeters}m / ${roadSummary.recommendedSafeDistanceMeters}m`
                      : `Clear (≥${roadSummary.recommendedSafeDistanceMeters}m)`}
                  </div>
                </div>
                <div className="border-x border-[#222938] px-1">
                  <div className="text-[10px] text-slate-400">Signal</div>
                  <div
                    className={`text-xs font-semibold mt-0.5 uppercase ${
                      roadSummary.signalState === 'off'
                        ? 'text-amber-300'
                        : roadSummary.signalState === 'red'
                        ? 'text-red-400'
                        : roadSummary.signalState === 'amber'
                        ? 'text-amber-300'
                        : roadSummary.signalState === 'green'
                        ? 'text-emerald-400'
                        : 'text-slate-400'
                    }`}
                    data-testid="signal-state-readout"
                  >
                    {roadSummary.signalState === 'off'
                      ? 'Signal Off'
                      : roadSummary.signalState ?? 'None'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">Crossing</div>
                  <div
                    className={`font-mono-tabular text-xs font-semibold mt-0.5 ${
                      roadSummary.pedestrianCrossingActive ? 'text-rose-400' : 'text-[#38BDF8]'
                    }`}
                    data-testid="crossing-status-readout"
                  >
                    {roadSummary.pedestrianCrossingActive
                      ? 'Yield Ped'
                      : `${detectedObjects.length} tracked`}
                  </div>
                </div>
              </div>

              {prototypeTestActive && onChangeTestSignalOverride && (
                <div className="flex items-center justify-between gap-1.5 bg-[#121722] border border-[#222B3C] rounded-lg px-2.5 py-1.5 text-[10px]">
                  <span className="text-slate-400 font-medium">Test Signal:</span>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: undefined, label: 'Auto' },
                        { id: 'off', label: 'Off' },
                        { id: 'red', label: 'Red' },
                        { id: 'green', label: 'Green' },
                      ] as Array<{ id: TrafficSignalState | undefined; label: string }>
                    ).map((opt) => {
                      const active = testSignalOverride === opt.id;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => onChangeTestSignalOverride(opt.id)}
                          aria-pressed={active}
                          className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer transition-colors ${
                            active
                              ? opt.id === 'off'
                                ? 'bg-amber-600 text-white'
                                : opt.id === 'red'
                                ? 'bg-red-600 text-white'
                                : opt.id === 'green'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#2563EB] text-white'
                              : 'bg-[#19202F] text-slate-300 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {roadSummary.alerts.length > 0 ? (
                <ul className="space-y-1.5" aria-label="Active safety alerts">
                  {roadSummary.alerts.map((alert) => (
                    <li
                      key={alert.id}
                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                        alert.severity === 'critical'
                          ? 'bg-red-950/45 border-red-800/70 text-red-100'
                          : alert.severity === 'caution'
                          ? 'bg-amber-950/45 border-amber-800/70 text-amber-100'
                          : 'bg-[#141A26] border-[#253044] text-slate-200'
                      }`}
                    >
                      {alert.severity === 'critical' ? (
                        <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold leading-tight">{alert.title}</div>
                        <div className="text-[11px] opacity-85 mt-0.5">{alert.detail}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[11px] text-slate-400">
                  No active hazards reported. Start live camera or run Prototype Test to inspect alerts.
                </p>
              )}
            </section>

            {/* Live Traffic Density, Crowd Detection, Smart ETA & Predictive Outlook */}
            <section className="pt-4 border-t border-[#1D2330] space-y-2.5" data-testid="traffic-intelligence-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-white">
                  Live Traffic &amp; Predictive ETA
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                    trafficDensity.level === 'heavy'
                      ? 'text-red-400'
                      : trafficDensity.level === 'medium'
                      ? 'text-amber-300'
                      : 'text-emerald-400'
                  }`}
                  data-testid="traffic-density-badge"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      trafficDensity.level === 'heavy'
                        ? 'bg-red-500'
                        : trafficDensity.level === 'medium'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                    }`}
                    aria-hidden="true"
                  />
                  {trafficDensity.label}
                </span>
              </div>

              {/* Crowd & Density Telemetry Grid */}
              <div className="grid grid-cols-2 gap-2 bg-[#141923] border border-[#222938] rounded-lg p-2.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Users className="w-3 h-3 text-[#38BDF8]" aria-hidden="true" />
                    <span>Surrounding Crowd</span>
                  </div>
                  <div className="font-mono-tabular text-xs font-semibold text-white mt-0.5">
                    {trafficDensity.nearbyVehiclesCount} veh · {trafficDensity.nearbyPedestriansCount} ped/animal
                  </div>
                  <div
                    className={`text-[10px] mt-0.5 ${
                      trafficDensity.crowdedAreaAlert ? 'text-amber-300 font-medium' : 'text-slate-400'
                    }`}
                  >
                    {trafficDensity.crowdedAreaAlert
                      ? 'Crowded zone alert · Slow scan'
                      : `Flow ratio ${trafficDensity.delayRatio.toFixed(2)}x`}
                  </div>
                </div>

                <div className="min-w-0 border-l border-[#222938] pl-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Activity className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                    <span>Smart Journey ETA</span>
                  </div>
                  {smartEta ? (
                    <>
                      <div className="font-mono-tabular text-xs font-semibold text-white mt-0.5">
                        {smartEta.adjustedMinutes} min · {smartEta.etaClockText}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate mt-0.5">
                        {smartEta.delayMinutes > 0
                          ? `+${smartEta.delayMinutes}m (${smartEta.factors[0]})`
                          : smartEta.factors[0]}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-xs font-medium text-slate-300 mt-0.5">Set destination</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">Live Google Routes ETA</div>
                    </>
                  )}
                </div>
              </div>

              {/* Predictive Next-Hour Corridor Forecast */}
              <div className="bg-[#131822] border border-[#222938] rounded-lg p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                    <TrendingUp className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                    Predictive ({predictiveOutlook.nextHourLabel})
                  </span>
                  <span
                    className={`font-semibold capitalize ${
                      predictiveOutlook.predictedLevel === 'heavy'
                        ? 'text-red-400'
                        : predictiveOutlook.predictedLevel === 'medium'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                  >
                    {predictiveOutlook.predictedLevel} flow
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">{predictiveOutlook.summary}</p>
                <p className="text-[10px] text-slate-500">{predictiveOutlook.confidenceLabel}</p>
              </div>

              {/* Smart Route Recommendation */}
              <div
                className={`rounded-lg p-2.5 border text-xs ${
                  smartRecommendation.badge === 'Caution: Road Hazards' ||
                  smartRecommendation.badge === 'Heavy Congestion'
                    ? 'bg-amber-950/35 border-amber-800/60 text-amber-100'
                    : smartRecommendation.hasAlternateSavings
                    ? 'bg-[#111E33] border-[#2563EB]/60 text-blue-100'
                    : 'bg-[#121D1A] border-emerald-900/50 text-emerald-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                    <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                    {smartRecommendation.badge}
                  </span>
                  {smartRecommendation.hasAlternateSavings && (
                    <span className="font-mono-tabular text-[11px] text-[#38BDF8] font-semibold">
                      -{smartRecommendation.alternateSavingsMin} min alt
                    </span>
                  )}
                </div>
                <div className="font-medium mt-0.5 leading-snug">{smartRecommendation.headline}</div>
                <div className="text-[11px] opacity-80 mt-0.5 leading-snug">{smartRecommendation.detail}</div>
              </div>
            </section>

            {/* Real-Place Destination & Stop-and-Wait Planner */}
            <section className="pt-4 border-t border-[#1D2330] space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-white">
                  India Navigation &amp; Stops
                </h2>
                {waypoints.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearTrip}
                    className="text-xs text-slate-400 hover:text-white cursor-pointer"
                  >
                    Clear Route
                  </button>
                )}
              </div>

              <div className="py-2 px-3 bg-[#141923] border border-[#222938] rounded-lg">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-400 shrink-0">Starting Point</span>
                  {gpsReading && !manualOrigin ? (
                    <span className="font-mono-tabular text-[#38BDF8] truncate">
                      GPS {gpsReading.lat.toFixed(4)}, {gpsReading.lng.toFixed(4)}
                    </span>
                  ) : manualOrigin ? (
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-white font-medium truncate">{manualOrigin.name}</span>
                      <button
                        type="button"
                        onClick={onClearManualOrigin}
                        className="text-[11px] text-slate-400 hover:text-white shrink-0 cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  ) : (
                    <span className="text-slate-500">Waiting for GPS or search below</span>
                  )}
                </div>
              </div>

              {!gpsReading && !manualOrigin && (
                <PlaceSearchInput
                  label="Set Starting Location (India)"
                  placeholder="Search city, railway station, or street..."
                  biasCenter={currentPos}
                  onSelectPlace={onSelectOrigin}
                />
              )}

              <PlaceSearchInput
                label="Destination"
                placeholder="Search any real place in India..."
                biasCenter={currentPos}
                onSelectPlace={onSetDestination}
              />

              <PlaceSearchInput
                label="Add Stop & Wait Point (Optional)"
                placeholder="Add mid-route halt, charger, or pickup..."
                biasCenter={currentPos}
                onSelectPlace={onAddStopAndWait}
              />
            </section>

            {/* Route Summary & Active Waypoints */}
            {(routeSummary || routeError || waypoints.length > 0) && (
              <section className="pt-4 border-t border-[#1D2330] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Route &amp; Stops ({pendingCount} active)
                  </h3>
                  {routeSummary && (
                    <div className="text-xs font-mono-tabular text-slate-300">
                      {formatDistanceKm(routeSummary.distanceMeters)} ·{' '}
                      {smartEta
                        ? `${smartEta.adjustedMinutes} min (${smartEta.etaClockText})`
                        : `${Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min`}
                    </div>
                  )}
                </div>

                {routeSummary?.alternates && routeSummary.alternates.length > 0 && (
                  <div className="text-[11px] text-slate-400 bg-[#131822] border border-[#222938] rounded-md px-2.5 py-1.5">
                    Alt Corridor: {routeSummary.alternates[0].description} ·{' '}
                    {formatDistanceKm(routeSummary.alternates[0].distanceMeters)} ·{' '}
                    {Math.max(1, Math.round(routeSummary.alternates[0].durationMillis / 60000))} min
                  </div>
                )}

                {routeError && (
                  <div
                    role="alert"
                    className="text-xs text-red-300 bg-red-950/40 border border-red-900/50 rounded-lg p-2.5"
                  >
                    {routeError}
                  </div>
                )}

                {routeSummary && routeSummary.path.length > 2 && (
                  <button
                    type="button"
                    onClick={onTogglePreviewDriving}
                    aria-pressed={previewDriving}
                    data-testid="route-preview-btn"
                    className={`w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                      previewDriving
                        ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                        : 'bg-[#151A24] border-[#273042] text-slate-200 hover:bg-[#1B2230]'
                    }`}
                  >
                    <Route className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {previewDriving
                        ? 'Stop Simulated Route Preview'
                        : 'Simulate Driving Along Route'}
                    </span>
                  </button>
                )}

                <ul className="divide-y divide-[#1C222E]">
                  {waypoints.map((wp, idx) => {
                    const distM = currentPos ? haversineMeters(currentPos, wp.location) : null;
                    const isFav = preferences.favoritePlaces.some(
                      (p) => p.placeId === wp.placeId
                    );
                    return (
                      <li key={wp.uid} className="py-2.5 flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            {wp.kind === 'destination' ? (
                              <Flag
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  wp.completed ? 'text-slate-500' : 'text-emerald-400'
                                }`}
                                aria-hidden="true"
                              />
                            ) : (
                              <Clock
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  wp.completed ? 'text-slate-500' : 'text-amber-400'
                                }`}
                                aria-hidden="true"
                              />
                            )}
                            <span
                              className={`text-xs font-medium truncate ${
                                wp.completed ? 'line-through text-slate-500' : 'text-white'
                              }`}
                            >
                              {wp.kind === 'destination' ? 'Destination' : `Stop ${idx + 1}`}:{' '}
                              {wp.name}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 truncate pl-5 mt-0.5">
                            {wp.address}
                          </p>
                          <div className="flex items-center gap-2 pl-5 mt-1 text-[11px] font-mono-tabular text-slate-400">
                            {distM !== null && <span>{formatDistanceKm(distM)} away</span>}
                            {wp.waitDurationSec > 0 && (
                              <span>· Waited {formatDurationSeconds(wp.waitDurationSec)}</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onToggleFavoritePlace(wp)}
                            aria-label={
                              isFav ? `Remove ${wp.name} from favorites` : `Save ${wp.name}`
                            }
                            className="p-1.5 text-slate-400 hover:text-amber-400 cursor-pointer"
                          >
                            <Star
                              className={`w-3.5 h-3.5 ${
                                isFav ? 'fill-amber-400 text-amber-400' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>

                          {!wp.completed && (
                            <button
                              type="button"
                              onClick={() => onCompleteWaypoint(wp.uid)}
                              aria-label={`Mark ${wp.name} completed`}
                              className="p-1.5 text-slate-400 hover:text-emerald-400 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onRemoveWaypoint(wp.uid)}
                            aria-label={`Remove ${wp.name}`}
                            className="p-1.5 text-slate-500 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Tesla360 Automotive Trip Computer & Dashcam Snapshot */}
            {tripComputer && (
              <section
                className="pt-4 border-t border-[#1D2330] space-y-2.5"
                data-testid="trip-computer-panel"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-semibold text-white inline-flex items-center gap-1.5">
                    <Gauge className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
                    <span>Trip Computer &amp; Dashcam</span>
                  </h2>
                  <div className="flex items-center gap-1">
                    {onCaptureSnapshot && (
                      <button
                        type="button"
                        data-testid="capture-snapshot-btn"
                        onClick={onCaptureSnapshot}
                        className="px-2 py-1 text-[10.5px] font-medium bg-[#142033] hover:bg-[#1C2D47] border border-[#38BDF8]/50 text-[#7DD3FC] rounded-md inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Camera className="w-3 h-3" aria-hidden="true" />
                        <span>Snapshot</span>
                      </button>
                    )}
                    {onResetTripComputer && (
                      <button
                        type="button"
                        onClick={onResetTripComputer}
                        aria-label="Reset trip computer"
                        className="p-1 text-slate-400 hover:text-white bg-[#141923] border border-[#222938] rounded-md cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-1.5 bg-[#141923] border border-[#222938] rounded-lg p-2 text-center">
                  <div>
                    <div className="text-[9.5px] text-slate-400">Trip</div>
                    <div className="font-mono-tabular text-xs font-semibold text-white mt-0.5">
                      {(tripComputer.tripDistanceMeters / 1000).toFixed(2)} km
                    </div>
                  </div>
                  <div className="border-l border-[#222938]">
                    <div className="text-[9.5px] text-slate-400">Max</div>
                    <div className="font-mono-tabular text-xs font-semibold text-emerald-300 mt-0.5">
                      {tripComputer.maxSpeedKmh}
                    </div>
                  </div>
                  <div className="border-l border-[#222938]">
                    <div className="text-[9.5px] text-slate-400">Avg</div>
                    <div className="font-mono-tabular text-xs font-semibold text-[#38BDF8] mt-0.5">
                      {tripComputer.avgSpeedKmh}
                    </div>
                  </div>
                  <div className="border-l border-[#222938]">
                    <div className="text-[9.5px] text-slate-400">Wh/km</div>
                    <div className="font-mono-tabular text-xs font-semibold text-amber-300 mt-0.5">
                      {tripComputer.estimatedWhPerKm}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Personalized Drive Profile */}
            <section className="pt-4 border-t border-[#1D2330] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-300">Speed Reactivity Profile</span>
                <span className="font-mono-tabular text-slate-400">
                  Max {speedAdvisory.advisoryMaxKmh} km/h
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#141923] rounded-lg border border-[#222938]">
                {(['chill', 'standard', 'hurry'] as DriveProfile[]).map((p) => {
                  const active = preferences.driveProfile === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onChangeDriveProfile(p)}
                      aria-pressed={active}
                      className={`py-1.5 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                        active ? 'bg-[#3B82F6] text-white' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}

        {activeTab === 'places' && (
          <section className="space-y-4">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Saved &amp; Recent Places
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Real places you searched and visited are remembered locally on this device.
              </p>
            </div>

            {preferences.favoritePlaces.length === 0 && preferences.recentPlaces.length === 0 ? (
              <div className="py-6 text-center border border-[#1E2534] rounded-lg px-4">
                <Navigation className="w-5 h-5 text-slate-500 mx-auto mb-2" aria-hidden="true" />
                <p className="text-xs text-slate-300">No saved destinations yet</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Search any destination in the Drive &amp; Alerts tab to add it to your route.
                </p>
              </div>
            ) : (
              <>
                {preferences.favoritePlaces.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-medium text-slate-300">Favorites</h3>
                    <ul className="divide-y divide-[#1C222E]">
                      {preferences.favoritePlaces.map((place) => (
                        <li
                          key={place.placeId}
                          className="py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-white truncate">
                              {place.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {place.address}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onAddStopAndWait(place);
                                onChangeTab('cockpit');
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#171C27] hover:bg-[#1F2636] border border-[#293244] text-amber-300 rounded cursor-pointer"
                            >
                              + Stop
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onSetDestination(place);
                                onChangeTab('cockpit');
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded cursor-pointer"
                            >
                              Go
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {preferences.recentPlaces.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-[#1D2330]">
                    <h3 className="text-xs font-medium text-slate-300">Recent Searches</h3>
                    <ul className="divide-y divide-[#1C222E]">
                      {preferences.recentPlaces.map((place) => (
                        <li
                          key={place.placeId}
                          className="py-2 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-white truncate">
                              {place.name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {place.address} · {preferences.placeVisitCounts[place.placeId] ?? 1}x
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onAddStopAndWait(place)}
                              aria-label={`Add ${place.name} as stop`}
                              className="p-1.5 text-amber-400 hover:bg-[#171C27] rounded cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onSetDestination(place);
                                onChangeTab('cockpit');
                              }}
                              className="px-2 py-1 text-[11px] font-medium bg-[#171C27] hover:bg-[#2563EB] text-white border border-[#293244] rounded cursor-pointer"
                            >
                              Route
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {activeTab === 'log' && (
          <section className="space-y-4">
            {/* Dashcam Incident Snapshots Vault */}
            <div className="space-y-2" data-testid="incident-vault-section">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-white">
                  Dashcam Snapshots ({incidents.length})
                </h2>
                {onCaptureSnapshot && (
                  <button
                    type="button"
                    onClick={onCaptureSnapshot}
                    className="px-2 py-1 text-[10.5px] font-medium bg-[#142033] hover:bg-[#1C2D47] border border-[#38BDF8]/50 text-[#7DD3FC] rounded inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3 h-3" aria-hidden="true" />
                    <span>Capture Now</span>
                  </button>
                )}
              </div>
              {incidents.length === 0 ? (
                <p className="text-[11px] text-slate-400 bg-[#121722] border border-[#1E2534] rounded-lg p-2.5">
                  No dashcam snapshots saved yet. Click Snapshot to save the current frame, road name, speed, and detected objects.
                </p>
              ) : (
                <ul className="space-y-2">
                  {incidents.map((inc) => (
                    <li
                      key={inc.id}
                      className="rounded-lg border border-[#222B3B] bg-[#121722] p-2 space-y-1.5"
                    >
                      {inc.imageDataUrl && (
                        <img
                          src={inc.imageDataUrl}
                          alt={`Snapshot on ${inc.roadName}`}
                          className="w-full h-24 object-cover rounded border border-[#1E293B]"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{inc.roadName}</div>
                          <div className="text-[10px] text-slate-400">
                            {inc.speedKmh} km/h · {inc.objectsCount} objs · {inc.capturedAt}
                          </div>
                          <div className="text-[10px] text-slate-300 mt-0.5">{inc.summary}</div>
                        </div>
                        {onDeleteIncident && (
                          <button
                            type="button"
                            onClick={() => onDeleteIncident(inc.id)}
                            aria-label="Delete snapshot"
                            className="p-1 text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-3 border-t border-[#1D2330] space-y-2">
              <h2 className="font-display text-sm font-semibold text-white">
                Live Trip &amp; Perception Log
              </h2>
              <ul className="divide-y divide-[#1C222E]">
                {tripLogs.map((entry) => (
                  <li key={entry.id} className="py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={
                          entry.severity === 'warning'
                            ? 'text-amber-300 font-medium'
                            : entry.severity === 'active'
                            ? 'text-[#38BDF8] font-medium'
                            : 'text-slate-200'
                        }
                      >
                        {entry.message}
                      </span>
                      <span className="font-mono-tabular text-[10px] text-slate-500 shrink-0">
                        {entry.timestamp}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        )}
      </div>
    </aside>
  );
};
