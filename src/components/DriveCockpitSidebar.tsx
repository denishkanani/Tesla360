import React from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Flag,
  Locate,
  Map,
  MapPin,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  Star,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  AccelerationTelemetry,
  CameraFacingMode,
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
  TripComputerMetrics,
  TripLogEntry,
  TripWaypoint,
  VisionEngineSource,
} from '../types/trip';
import {
  CAMERA_STATUS_LABELS,
  formatHeadingWithCardinal,
  formatSensorClock,
  GPS_STATUS_LABELS,
  type GpsAccuracyEvaluation,
} from '../utils/gpsPrecision';
import { formatManeuverLabel } from '../utils/navigationEngine';
import type {
  CameraTrafficIntelligence,
  ExternalTrafficFeedSnapshot,
} from '../utils/trafficIntelligenceEngine';
import {
  formatDistanceKm,
  formatDurationSeconds,
  haversineMeters,
} from '../utils/tripEngine';
import type { CameraMetaSnapshot } from './LiveCameraFeed';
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
  realGpsReading: GpsReading | null;
  gpsError: string | null;
  lastGpsUpdatedAt: number | null;
  gpsAccuracyEval: GpsAccuracyEvaluation;
  gpsIsWatching: boolean;
  gpsSecureContext: boolean;
  cameraMeta: CameraMetaSnapshot;
  cameraFacingMode: CameraFacingMode;
  selectedCameraDeviceId: string;
  minConfidence: number;
  strictLiveness: boolean;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onSwitchCameraFacing: (next: CameraFacingMode) => void;
  onSelectCameraDevice: (deviceId: string) => void;
  onChangeMinConfidence: (val: number) => void;
  onToggleStrictLiveness: () => void;
  onOpenNavigationScreen: () => void;
  networkOnline: boolean;
  cvEngineStatus: 'idle' | 'ready' | 'fastapi';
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
  manualOrigin: RealPlace | null;
  waypoints: TripWaypoint[];
  routeSummary: RouteSummary | null;
  routeError: string | null;
  speedAdvisory: SpeedAdvisory;
  preferences: PersonalizedPreferences;
  tripLogs: TripLogEntry[];
  tripComputer?: TripComputerMetrics;
  incidents?: IncidentSnapshot[];
  onCaptureSnapshot?: () => void;
  onDeleteIncident?: (id: string) => void;
  onResetTripComputer?: () => void;
  onRequestGps: () => void;
  onStopGps: () => void;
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
  onToggleFavoritePlace: (place: RealPlace) => void;
  gnssHardwareStatus?: { connected: boolean; status: string; reason: string } | null;
  externalTraffic?: ExternalTrafficFeedSnapshot | null;
  cameraTraffic?: CameraTrafficIntelligence | null;
  onRefreshExternalTraffic?: () => void;
  approvedAlternateIndex?: number | null;
  onApproveAlternateRoute?: (altIndex: number) => void;
  onDismissAlternateProposal?: () => void;
  routeProposalDismissed?: boolean;
  onRunAdajanPalVerification?: () => void;
  adajanPalSummary?: string | null;
}

const STATUS_DISPLAY: Record<
  DrivingState,
  { title: string; subtitle: string; toneClass: string }
> = {
  driving_active: {
    title: 'Driving Active',
    subtitle: 'Live GPS & perception active',
    toneClass: 'text-sky-400',
  },
  stop_and_wait: {
    title: 'Stop & Wait',
    subtitle: 'Paused at stop · Route saved',
    toneClass: 'text-amber-300',
  },
  standby: {
    title: 'Standby · Ready',
    subtitle: 'Engages automatically in motion',
    toneClass: 'text-zinc-300',
  },
  arrived: {
    title: 'Arrived',
    subtitle: 'Destination reached',
    toneClass: 'text-emerald-400',
  },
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
  realGpsReading,
  gpsError,
  lastGpsUpdatedAt,
  gpsAccuracyEval,
  gpsIsWatching,
  gpsSecureContext,
  cameraMeta,
  cameraFacingMode,
  selectedCameraDeviceId,
  minConfidence,
  strictLiveness,
  onStartCamera,
  onStopCamera,
  onSwitchCameraFacing,
  onSelectCameraDevice,
  onChangeMinConfidence,
  onToggleStrictLiveness,
  onOpenNavigationScreen,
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
  manualOrigin,
  waypoints,
  routeSummary,
  routeError,
  speedAdvisory,
  preferences,
  tripLogs,
  tripComputer,
  incidents = [],
  onCaptureSnapshot,
  onDeleteIncident,
  onResetTripComputer,
  onRequestGps,
  onStopGps,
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
  onToggleFavoritePlace,
  gnssHardwareStatus = null,
  externalTraffic = null,
  cameraTraffic = null,
  onRefreshExternalTraffic,
  approvedAlternateIndex = null,
  onApproveAlternateRoute,
  onDismissAlternateProposal,
  routeProposalDismissed = false,
  onRunAdajanPalVerification,
  adajanPalSummary = null,
}) => {
  const currentPos: LatLngLiteral | null = gpsReading
    ? { lat: gpsReading.lat, lng: gpsReading.lng }
    : manualOrigin?.location ?? null;

  const currentSpeedKmh = gpsReading?.speedKmh ?? 0;
  const statusInfo = STATUS_DISPLAY[drivingState];
  const pendingCount = waypoints.filter((w) => !w.completed).length;

  const speedToneClass =
    drivingState === 'stop_and_wait'
      ? 'text-amber-300'
      : acceleration.state === 'accelerating'
      ? 'text-emerald-300'
      : acceleration.state === 'braking'
      ? 'text-rose-400'
      : 'text-white';

  const needsRetryGps =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'poor_accuracy' ||
    gpsStatus === 'stale' ||
    gpsStatus === 'disconnected' ||
    gpsStatus === 'invalid_data';

  return (
    <aside
      aria-label="Driver Assist & Trip Console"
      className="w-full h-full bg-[#0A0D14] border-l border-white/[0.08] flex flex-col overflow-hidden"
    >
      {/* Clean 3-Tab Switcher */}
      <nav
        aria-label="Console sections"
        className="flex items-center border-b border-white/[0.08] px-5 gap-6 shrink-0"
      >
        {(
          [
            { id: 'cockpit', label: 'Drive' },
            { id: 'places', label: 'Route' },
            { id: 'log', label: 'Trip' },
          ] as Array<{ id: CockpitViewTab; label: string }>
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              aria-pressed={isActive}
              className={`relative py-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <span>{tab.label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-white rounded-full"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Flagship Compact Driving State Header */}
      <section className="px-5 py-4 border-b border-white/[0.08] shrink-0">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div
              className="flex items-baseline gap-2"
              data-testid="speed-indicator-card"
              data-accel-state={acceleration.state}
            >
              <span
                className={`font-display text-4xl font-semibold font-mono-tabular tracking-tight leading-none transition-colors ${speedToneClass}`}
                data-testid="live-speed-readout"
              >
                {currentSpeedKmh}
              </span>
              <span className="text-xs font-medium text-zinc-500">km/h</span>
              <span
                className="text-[11px] font-mono-tabular text-zinc-400 ml-1"
                data-testid="sidebar-accel-status"
              >
                {acceleration.label}
                {acceleration.mps2 !== 0
                  ? ` ${acceleration.mps2 > 0 ? '+' : ''}${acceleration.mps2.toFixed(1)}`
                  : ''}
              </span>
            </div>

            <div className="mt-2 flex items-center gap-2 text-xs min-w-0">
              <span
                className={`font-medium whitespace-nowrap shrink-0 ${statusInfo.toneClass}`}
                data-testid="driving-state-label"
              >
                {statusInfo.title}
                {drivingState === 'stop_and_wait' && (
                  <span className="ml-1.5 font-mono-tabular text-amber-300">
                    {formatDurationSeconds(waitElapsedSec)}
                  </span>
                )}
              </span>
              <span className="text-zinc-600 shrink-0" aria-hidden="true">·</span>
              <span className="text-zinc-500 truncate">{statusInfo.subtitle}</span>
            </div>
          </div>

          <div className="flex flex-col items-end shrink-0">
            <div
              className={`w-10 h-10 rounded-full border-2 flex items-center justify-center font-mono-tabular text-xs font-bold ${
                speedAdvisory.status === 'over_advisory'
                  ? 'border-rose-500 bg-rose-950/70 text-rose-100'
                  : 'border-red-500 bg-white text-black'
              }`}
              title={`Advisory speed limit: ${speedAdvisory.advisoryMaxKmh} km/h`}
            >
              {speedAdvisory.advisoryMaxKmh}
            </div>
            <span className="text-[10px] text-zinc-500 mt-1 whitespace-nowrap">
              {speedAdvisory.factors[0]}
            </span>
          </div>
        </div>

        {/* Contextual Single Primary Action + Clean 2-Button Drive Row */}
        <div className="mt-4 space-y-2">
          {needsRetryGps ? (
            <button
              type="button"
              onClick={onRequestGps}
              data-testid="retry-gps-btn"
              className="w-full flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-black rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry GPS</span>
            </button>
          ) : gpsStatus !== 'active' ? (
            <button
              type="button"
              onClick={onRequestGps}
              data-testid="enable-precise-gps-btn"
              className="w-full flex items-center justify-center gap-2 py-2 px-4 text-xs font-semibold bg-white hover:bg-zinc-200 text-black rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Locate className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {gpsStatus === 'initializing'
                  ? 'Acquiring Precise GPS...'
                  : 'Enable Precise Location'}
              </span>
            </button>
          ) : null}

          <div className="grid grid-cols-2 gap-2">
            {drivingState === 'stop_and_wait' ? (
              <button
                type="button"
                onClick={onResumeDriving}
                data-testid="resume-drive-btn"
                className="col-span-2 flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold bg-white hover:bg-zinc-200 text-black rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Resume Driving ({formatDurationSeconds(waitElapsedSec)})</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onEnterStopAndWait}
                  data-testid="stop-and-wait-btn"
                  className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <PauseCircle className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Stop &amp; Wait</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenNavigationScreen}
                  data-testid="sidebar-open-nav-btn"
                  className="flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Map className="w-3.5 h-3.5 text-zinc-300" aria-hidden="true" />
                  <span>Navigation</span>
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Scrollable Workspace Content (Hairline-Divided — Zero Nested Cards) */}
      <div className="flex-1 min-h-0 overflow-y-auto cockpit-scroll">
        {activeTab === 'cockpit' && (
          <div className="divide-y divide-white/[0.07]">
            {/* 1. Physical Camera & Optical CV Controls */}
            <section className="px-5 py-4 space-y-3.5" data-testid="sidebar-camera-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Camera &amp; Perception
                </h2>
                <span
                  className={`text-[11px] font-mono-tabular font-medium inline-flex items-center gap-1.5 ${
                    cameraMeta.status === 'live'
                      ? 'text-emerald-400'
                      : cameraMeta.status === 'requesting'
                      ? 'text-amber-300'
                      : cameraMeta.status === 'denied' ||
                        cameraMeta.status === 'error' ||
                        cameraMeta.status === 'unavailable' ||
                        cameraMeta.status === 'disconnected'
                      ? 'text-rose-400'
                      : 'text-zinc-400'
                  }`}
                  data-testid="sidebar-camera-status"
                >
                  {cameraMeta.status === 'live' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" aria-hidden="true" />
                  )}
                  <span>{CAMERA_STATUS_LABELS[cameraMeta.status]}</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cameraMeta.status === 'live' ? onStopCamera : onStartCamera}
                  data-testid="sidebar-camera-toggle-btn"
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    cameraMeta.status === 'live'
                      ? 'bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300'
                      : 'bg-white hover:bg-zinc-200 text-black'
                  }`}
                >
                  {cameraMeta.status === 'live' ? (
                    <>
                      <CameraOff className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Stop Camera</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Start Camera</span>
                    </>
                  )}
                </button>

                <div
                  className="inline-flex items-center bg-white/[0.04] border border-white/[0.08] rounded-lg p-0.5 shrink-0"
                  role="group"
                  aria-label="Physical Camera Lens"
                >
                  <button
                    type="button"
                    onClick={() => onSwitchCameraFacing('environment')}
                    aria-pressed={cameraFacingMode === 'environment'}
                    data-testid="sidebar-lens-rear"
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                      cameraFacingMode === 'environment'
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Rear
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchCameraFacing('user')}
                    aria-pressed={cameraFacingMode === 'user'}
                    data-testid="sidebar-lens-front"
                    className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                      cameraFacingMode === 'user'
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Front
                  </button>
                </div>
              </div>

              {cameraMeta.devices.length > 0 && (
                <div className="space-y-1">
                  <label
                    htmlFor="sidebar-camera-device"
                    className="block text-[11px] text-zinc-500"
                  >
                    Camera Device
                  </label>
                  <select
                    id="sidebar-camera-device"
                    value={selectedCameraDeviceId}
                    onChange={(e) => onSelectCameraDevice(e.target.value)}
                    data-testid="sidebar-camera-device-select"
                    className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-white/30"
                  >
                    <option value="" className="bg-[#0A0D14]">
                      Auto ({cameraFacingMode === 'environment' ? 'Rear / Road' : 'Front / Cabin'})
                    </option>
                    {cameraMeta.devices.map((dev) => (
                      <option key={dev.deviceId} value={dev.deviceId} className="bg-[#0A0D14]">
                        {dev.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {cameraMeta.error && (
                <div
                  role="alert"
                  className="rounded-lg bg-rose-950/40 border border-rose-500/30 px-3 py-2 text-xs text-rose-200 leading-snug"
                  data-testid="sidebar-camera-error"
                >
                  {cameraMeta.error}
                </div>
              )}

              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Confidence Floor</span>
                  <span className="font-mono-tabular font-medium text-white">
                    {Math.round(minConfidence * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.35}
                  max={0.9}
                  step={0.05}
                  value={minConfidence}
                  onChange={(e) => onChangeMinConfidence(Number(e.target.value))}
                  aria-label="Detection confidence floor"
                  className="w-full accent-white h-1 cursor-pointer"
                />
                <label className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer hover:text-zinc-200">
                  <input
                    type="checkbox"
                    checked={strictLiveness}
                    onChange={onToggleStrictLiveness}
                    className="rounded border-zinc-600 bg-transparent text-white focus:ring-0"
                  />
                  <span>Filter static posters &amp; billboards</span>
                </label>
                <div className="text-[11px] text-zinc-500 leading-snug">
                  {cameraMeta.backendNote}
                </div>
              </div>
            </section>

            {/* 2. Precise GPS Location Telemetry (Actual Geolocation API Only) */}
            <section className="px-5 py-4 space-y-3.5" data-testid="sidebar-gps-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Precise GPS
                </h2>
                <span
                  className={`text-[11px] font-mono-tabular font-medium ${
                    gpsStatus === 'active'
                      ? 'text-emerald-400'
                      : gpsStatus === 'poor_accuracy' ||
                        gpsStatus === 'stale' ||
                        gpsStatus === 'initializing'
                      ? 'text-amber-300'
                      : gpsStatus === 'denied' ||
                        gpsStatus === 'unavailable' ||
                        gpsStatus === 'disconnected' ||
                        gpsStatus === 'invalid_data'
                      ? 'text-rose-400'
                      : 'text-zinc-400'
                  }`}
                  data-testid="sidebar-gps-status-label"
                >
                  {GPS_STATUS_LABELS[gpsStatus]}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-500">Accuracy</span>
                  <span
                    className="font-mono-tabular font-medium text-zinc-100"
                    data-testid="sidebar-gps-accuracy"
                  >
                    {realGpsReading?.accuracyMeters != null
                      ? `±${realGpsReading.accuracyMeters} m · ${gpsAccuracyEval.label}`
                      : gpsAccuracyEval.label}
                  </span>
                </div>
                <div
                  className="h-[3px] w-full bg-white/[0.08] rounded-full overflow-hidden"
                  role="progressbar"
                  aria-label="GPS accuracy strength"
                  aria-valuenow={gpsAccuracyEval.signalStrengthPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={`h-full transition-all duration-300 rounded-full ${
                      gpsStatus === 'active'
                        ? 'bg-emerald-400'
                        : gpsStatus === 'poor_accuracy' ||
                          gpsStatus === 'stale' ||
                          gpsStatus === 'initializing'
                        ? 'bg-amber-400'
                        : gpsStatus === 'denied' ||
                          gpsStatus === 'unavailable' ||
                          gpsStatus === 'disconnected' ||
                          gpsStatus === 'invalid_data'
                        ? 'bg-rose-500'
                        : 'bg-zinc-600'
                    }`}
                    style={{ width: `${gpsAccuracyEval.signalStrengthPct}%` }}
                  />
                </div>
              </div>

              {/* Clean Borderless 2x2 Tabular Coordinate Readout */}
              <div className="grid grid-cols-2 gap-y-3 gap-x-4 py-3 border-y border-white/[0.06] font-mono-tabular text-xs">
                <div>
                  <div className="text-[11px] font-sans text-zinc-500">Latitude</div>
                  <div className="text-white font-medium mt-0.5" data-testid="gps-lat-value">
                    {realGpsReading ? realGpsReading.lat.toFixed(6) : 'Unavailable'}
                  </div>
                </div>
                <div className="border-l border-white/[0.06] pl-4">
                  <div className="text-[11px] font-sans text-zinc-500">Longitude</div>
                  <div className="text-white font-medium mt-0.5" data-testid="gps-lng-value">
                    {realGpsReading ? realGpsReading.lng.toFixed(6) : 'Unavailable'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-sans text-zinc-500">Speed &amp; Heading</div>
                  <div className="text-zinc-200 font-medium mt-0.5">
                    {realGpsReading ? `${realGpsReading.speedKmh} km/h` : '--'} ·{' '}
                    {formatHeadingWithCardinal(realGpsReading?.headingDeg ?? null)}
                  </div>
                </div>
                <div className="border-l border-white/[0.06] pl-4">
                  <div className="text-[11px] font-sans text-zinc-500">Altitude &amp; Fix</div>
                  <div className="text-zinc-200 font-medium mt-0.5" data-testid="gps-last-updated">
                    {typeof realGpsReading?.altitudeMeters === 'number'
                      ? `${Math.round(realGpsReading.altitudeMeters)}m · `
                      : ''}
                    {formatSensorClock(lastGpsUpdatedAt)}
                  </div>
                </div>
              </div>

              {gnssHardwareStatus && (
                <div
                  className="flex items-center justify-between gap-2 text-[11px] text-zinc-400"
                  data-testid="gnss-hardware-status"
                >
                  <span>Dedicated GNSS Hardware</span>
                  <span
                    className={
                      gnssHardwareStatus.connected ? 'text-emerald-400 font-medium' : 'text-zinc-500'
                    }
                    title={gnssHardwareStatus.reason}
                  >
                    {gnssHardwareStatus.connected ? 'Connected (NMEA)' : 'Disconnected'}
                  </span>
                </div>
              )}

              {gpsStatus === 'denied' && (
                <div
                  role="alert"
                  data-testid="gps-denied-explanation"
                  className="rounded-lg bg-rose-950/35 border border-rose-500/30 p-3 text-xs text-rose-100 space-y-1 leading-relaxed"
                >
                  <div className="font-semibold text-rose-200">Location Permission Denied</div>
                  <p className="text-[11px] text-rose-200/90">
                    {gpsError ??
                      'Allow Location access in your browser site settings, then press Retry GPS.'}
                  </p>
                  <p className="text-[11px] text-rose-300/70">
                    Fake coordinates are never substituted as live GPS. Set a manual fallback below if needed.
                  </p>
                </div>
              )}

              {gpsStatus === 'unavailable' && (
                <div
                  role="alert"
                  data-testid="gps-unavailable-explanation"
                  className="rounded-lg bg-amber-950/35 border border-amber-500/30 p-3 text-xs text-amber-100 leading-relaxed"
                >
                  {gpsError ??
                    'GPS signal unavailable. Enable device location services or move outdoors, then tap Retry GPS.'}
                </div>
              )}

              {gpsStatus === 'poor_accuracy' && (
                <div
                  role="status"
                  data-testid="gps-poor-accuracy-notice"
                  className="rounded-lg bg-amber-950/35 border border-amber-500/30 p-3 text-xs text-amber-100 leading-relaxed"
                >
                  {gpsError ?? 'Weak GPS signal (> 50 m). Move outdoors for a tighter satellite lock.'}
                </div>
              )}

              {!gpsSecureContext && (
                <div
                  role="alert"
                  className="rounded-lg bg-rose-950/35 border border-rose-500/30 p-2.5 text-[11px] text-rose-200"
                >
                  HTTPS required for browser Geolocation and Camera APIs.
                </div>
              )}

              <div className="flex items-center gap-2">
                {gpsStatus === 'active' ? (
                  <>
                    <button
                      type="button"
                      onClick={onRequestGps}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-200 rounded-lg cursor-pointer transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Refresh Fix</span>
                    </button>
                    {gpsIsWatching && (
                      <button
                        type="button"
                        onClick={onStopGps}
                        data-testid="stop-gps-btn"
                        className="inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 rounded-lg cursor-pointer transition-colors"
                      >
                        <Square className="w-3 h-3" aria-hidden="true" />
                        <span>Stop</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onRequestGps}
                    data-testid="gps-card-action-btn"
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      needsRetryGps
                        ? 'bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200'
                        : 'bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-white'
                    }`}
                  >
                    {needsRetryGps ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Retry GPS</span>
                      </>
                    ) : (
                      <>
                        <Locate className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Enable Precise Location</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </section>

            {/* 3. Safety & Road Awareness */}
            <section className="px-5 py-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Safety &amp; Alerts
                </h2>
              </div>

              <div className="grid grid-cols-3 gap-3 py-2.5 border-y border-white/[0.06]">
                <div>
                  <div className="text-[11px] text-zinc-500">Safe Gap</div>
                  <div
                    className={`font-mono-tabular text-xs font-semibold mt-0.5 ${
                      roadSummary.safeDistanceOk ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {roadSummary.nearestLeadDistanceMeters !== null
                      ? `${roadSummary.nearestLeadDistanceMeters}m`
                      : `≥${roadSummary.recommendedSafeDistanceMeters}m`}
                  </div>
                </div>
                <div className="border-x border-white/[0.06] px-3">
                  <div className="text-[11px] text-zinc-500">Signal</div>
                  <div
                    className={`text-xs font-semibold mt-0.5 capitalize ${
                      roadSummary.signalState === 'off'
                        ? 'text-amber-300'
                        : roadSummary.signalState === 'red'
                        ? 'text-rose-400'
                        : roadSummary.signalState === 'amber'
                        ? 'text-amber-300'
                        : roadSummary.signalState === 'green'
                        ? 'text-emerald-400'
                        : 'text-zinc-400'
                    }`}
                    data-testid="signal-state-readout"
                  >
                    {roadSummary.signalState === 'off'
                      ? 'Off'
                      : roadSummary.signalState ?? 'None'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Crossing</div>
                  <div
                    className={`font-mono-tabular text-xs font-semibold mt-0.5 ${
                      roadSummary.pedestrianCrossingActive ? 'text-rose-400' : 'text-zinc-200'
                    }`}
                    data-testid="crossing-status-readout"
                  >
                    {roadSummary.pedestrianCrossingActive
                      ? 'Yield'
                      : `${detectedObjects.length} obj`}
                  </div>
                </div>
              </div>

              {roadSummary.alerts.length > 0 ? (
                <ul className="space-y-2" aria-label="Active safety alerts">
                  {roadSummary.alerts.map((alert) => (
                    <li
                      key={alert.id}
                      className={`p-2.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                        alert.severity === 'critical'
                          ? 'bg-rose-950/35 border-rose-500/35 text-rose-100'
                          : alert.severity === 'caution'
                          ? 'bg-amber-950/35 border-amber-500/35 text-amber-100'
                          : 'bg-white/[0.03] border-white/[0.08] text-zinc-200'
                      }`}
                    >
                      {alert.severity === 'critical' ? (
                        <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium leading-tight">{alert.title}</div>
                        <div className="text-[11px] opacity-80 mt-0.5">{alert.detail}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-500">No active hazards detected.</p>
              )}
            </section>

            {/* 4. Quick Destination, Manual Fallback & Demo Preview */}
            <section className="px-5 py-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Navigation &amp; Fallback
                </h2>
                {waypoints.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearTrip}
                    className="text-xs text-zinc-500 hover:text-white cursor-pointer transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 text-xs py-1">
                <span className="text-zinc-500 shrink-0">Origin</span>
                {realGpsReading && !manualOrigin ? (
                  <span className="font-mono-tabular text-emerald-400 truncate">
                    Live GPS · {realGpsReading.lat.toFixed(4)}, {realGpsReading.lng.toFixed(4)}
                  </span>
                ) : manualOrigin ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-amber-300 font-medium truncate">
                      Manual: {manualOrigin.name}
                    </span>
                    <button
                      type="button"
                      onClick={onClearManualOrigin}
                      className="text-[11px] text-zinc-400 hover:text-white shrink-0 cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>
                ) : (
                  <span className="text-zinc-500">Awaiting GPS or manual pin</span>
                )}
              </div>

              {!realGpsReading && !manualOrigin && (
                <PlaceSearchInput
                  label="Manual Location Fallback (Not Live GPS)"
                  placeholder="Search city or street..."
                  biasCenter={currentPos}
                  onSelectPlace={onSelectOrigin}
                />
              )}

              <PlaceSearchInput
                label="Destination"
                placeholder="Where to?"
                biasCenter={currentPos}
                onSelectPlace={onSetDestination}
              />

              <PlaceSearchInput
                label="Add Stop & Wait (Optional)"
                placeholder="Charger, coffee, or pickup..."
                biasCenter={currentPos}
                onSelectPlace={onAddStopAndWait}
              />

              {routeError && (
                <div
                  role="alert"
                  className="text-xs text-rose-300 bg-rose-950/35 border border-rose-500/30 rounded-lg p-2.5"
                >
                  {routeError}
                </div>
              )}

              {(routeSummary || waypoints.length > 0) && (
                <div className="pt-2 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400 font-medium">
                      Active Stops ({pendingCount})
                    </span>
                    {routeSummary && (
                      <span className="font-mono-tabular text-zinc-200">
                        {formatDistanceKm(routeSummary.distanceMeters)} ·{' '}
                        {smartEta
                          ? `${smartEta.adjustedMinutes} min`
                          : `${Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min`}
                      </span>
                    )}
                  </div>

                  <ul className="divide-y divide-white/[0.06]">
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
                                    wp.completed ? 'text-zinc-600' : 'text-emerald-400'
                                  }`}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Clock
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    wp.completed ? 'text-zinc-600' : 'text-amber-400'
                                  }`}
                                  aria-hidden="true"
                                />
                              )}
                              <span
                                className={`text-xs font-medium truncate ${
                                  wp.completed ? 'line-through text-zinc-600' : 'text-white'
                                }`}
                              >
                                {wp.kind === 'destination' ? wp.name : `Stop ${idx + 1}: ${wp.name}`}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 pl-5 mt-0.5 text-[11px] font-mono-tabular text-zinc-500">
                              {distM !== null && <span>{formatDistanceKm(distM)}</span>}
                              {wp.waitDurationSec > 0 && (
                                <span>· {formatDurationSeconds(wp.waitDurationSec)}</span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleFavoritePlace(wp)}
                              aria-label={isFav ? `Remove ${wp.name} from favorites` : `Save ${wp.name}`}
                              className="p-1 text-zinc-500 hover:text-amber-400 cursor-pointer"
                            >
                              <Star
                                className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`}
                                aria-hidden="true"
                              />
                            </button>
                            {!wp.completed && (
                              <button
                                type="button"
                                onClick={() => onCompleteWaypoint(wp.uid)}
                                aria-label={`Mark ${wp.name} completed`}
                                className="p-1 text-zinc-500 hover:text-emerald-400 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveWaypoint(wp.uid)}
                              aria-label={`Remove ${wp.name}`}
                              className="p-1 text-zinc-600 hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

            </section>

            {/* Quiet Automotive Prototype Footnote */}
            <p className="px-5 py-4 text-[11px] text-zinc-600 leading-relaxed">
              Tesla360 is an automotive awareness prototype for live camera perception and GPS telemetry. Not a certified vehicle control system.
            </p>
          </div>
        )}

        {activeTab === 'places' && (
          <div className="divide-y divide-white/[0.07]">
            {/* Live Journey Overview */}
            <section className="px-5 py-4 space-y-3.5" data-testid="live-journey-overview">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Live Journey
                </h2>
                <span
                  className={`text-[11px] font-mono-tabular font-medium ${
                    gpsSourceMode === 'live_device'
                      ? 'text-emerald-400'
                      : gpsSourceMode === 'manual_origin'
                      ? 'text-amber-300'
                      : 'text-zinc-500'
                  }`}
                >
                  {gpsSourceMode === 'live_device'
                    ? 'Live GPS'
                    : gpsSourceMode === 'manual_origin'
                    ? 'Manual Pin'
                    : 'Standby'}
                </span>
              </div>

              <div className="space-y-2.5">
                <div>
                  <div className="text-[11px] text-zinc-500">Current Road</div>
                  <div className="text-xs font-medium text-white mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                    <span className="truncate" data-testid="current-road-label">
                      {liveRoadContext.roadName ??
                        navigationProgress.currentRoadFromRoute ??
                        (manualOrigin ? manualOrigin.name : 'Enable GPS for street name')}
                    </span>
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-zinc-500">Next Turn</div>
                  <div className="text-xs font-medium text-zinc-200 mt-0.5 flex items-center justify-between gap-2">
                    <span className="truncate" data-testid="next-intersection-label">
                      {navigationProgress.nextStep
                        ? navigationProgress.nextStep.roadName ??
                          navigationProgress.nextStep.instruction
                        : 'Set a destination in Drive'}
                    </span>
                    {navigationProgress.distanceToNextTurnMeters !== null && (
                      <span className="font-mono-tabular text-xs text-white shrink-0">
                        {formatDistanceKm(navigationProgress.distanceToNextTurnMeters)}
                      </span>
                    )}
                  </div>
                  {navigationProgress.nextStep && (
                    <div className="text-[11px] text-zinc-500 mt-0.5 truncate">
                      {formatManeuverLabel(navigationProgress.nextStep.maneuver)}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-white/[0.06]">
                <div>
                  <div className="text-[11px] text-zinc-500">Traffic</div>
                  <div
                    className={`font-display text-sm font-semibold mt-0.5 ${
                      trafficDensity.level === 'heavy'
                        ? 'text-rose-400'
                        : trafficDensity.level === 'medium'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                  >
                    {trafficDensity.level === 'heavy'
                      ? 'Heavy'
                      : trafficDensity.level === 'medium'
                      ? 'Moderate'
                      : 'Light'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">ETA</div>
                  <div className="font-display text-sm font-semibold text-white font-mono-tabular mt-0.5">
                    {smartEta ? `${smartEta.adjustedMinutes} min · ${smartEta.etaClockText}` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Remaining</div>
                  <div className="font-display text-sm font-semibold text-white font-mono-tabular mt-0.5">
                    {navigationProgress.remainingDistanceMeters !== null
                      ? formatDistanceKm(navigationProgress.remainingDistanceMeters)
                      : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Surface</div>
                  <div className="font-display text-sm font-semibold text-zinc-200 capitalize mt-0.5">
                    {visionSource === 'standby'
                      ? 'Standby'
                      : roadSummary.surfaceStatus === 'dry'
                      ? 'Clear'
                      : roadSummary.surfaceStatus.replace('_', ' ')}
                  </div>
                </div>
              </div>
            </section>

            {/* Traffic & Predictive Outlook */}
            <section className="px-5 py-4 space-y-3" data-testid="traffic-intelligence-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Traffic &amp; Forecast
                </h2>
                <div className="flex items-center gap-1.5">
                  {trafficDensity.provenance && (
                    <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[10px] text-zinc-300">
                      {trafficDensity.provenance}
                    </span>
                  )}
                  <span
                    className={`text-[11px] font-medium ${
                      trafficDensity.level === 'heavy'
                        ? 'text-rose-400'
                        : trafficDensity.level === 'medium'
                        ? 'text-amber-300'
                        : 'text-emerald-400'
                    }`}
                    data-testid="traffic-density-badge"
                  >
                    {trafficDensity.label}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                  <span>{predictiveOutlook.nextHourLabel}</span>
                </span>
                <span className="capitalize text-zinc-200 font-medium">
                  {predictiveOutlook.predictedLevel} flow
                </span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">{predictiveOutlook.summary}</p>
              <div className="text-xs text-zinc-300 pt-1">
                <span className="font-medium text-white">{smartRecommendation.badge}:</span>{' '}
                {smartRecommendation.headline}
              </div>

              {/* Phase 6 Camera & External Traffic Feed Status (Honest Unavailable Fallback) */}
              <div className="pt-2 border-t border-white/[0.06] space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-zinc-400">
                  <span>Camera Traffic Flow</span>
                  <span className="font-mono-tabular text-zinc-200">
                    {cameraTraffic
                      ? `${cameraTraffic.totalVehicles} veh · ${cameraTraffic.roadOccupancyPct}% occ · Q ${cameraTraffic.estimatedQueueLengthMeters}m`
                      : 'Awaiting Live Camera'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-zinc-400">
                  <span>External Traffic API</span>
                  <span
                    className={
                      externalTraffic?.status === 'ok'
                        ? externalTraffic.freshnessStatus === 'stale'
                          ? 'text-amber-300 font-medium'
                          : 'text-emerald-400 font-medium'
                        : 'text-zinc-400'
                    }
                    data-testid="external-traffic-status"
                    title={externalTraffic?.message ?? 'Query live HERE/TomTom traffic'}
                  >
                    {externalTraffic?.status === 'ok' && externalTraffic.currentSpeedKmh !== null
                      ? `${externalTraffic.provider.toUpperCase()} · ${externalTraffic.currentSpeedKmh} km/h`
                      : externalTraffic
                      ? 'Unavailable'
                      : 'Standby'}
                  </span>
                </div>
                {externalTraffic && (
                  <p className="text-[10px] text-zinc-500 leading-snug">
                    {externalTraffic.message} ({new Date(externalTraffic.fetchedAt).toLocaleTimeString()})
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {onRefreshExternalTraffic && (
                    <button
                      type="button"
                      onClick={onRefreshExternalTraffic}
                      className="px-2 py-1 text-[10px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 rounded cursor-pointer"
                    >
                      Check Live Traffic API
                    </button>
                  )}
                  {onRunAdajanPalVerification && (
                    <button
                      type="button"
                      onClick={onRunAdajanPalVerification}
                      data-testid="verify-adajan-pal-btn"
                      className="px-2 py-1 text-[10px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-sky-300 rounded cursor-pointer"
                    >
                      Verify Adajan → Pal RTO Graph
                    </button>
                  )}
                </div>
                {adajanPalSummary && (
                  <div
                    className="p-2 rounded bg-sky-950/35 border border-sky-500/30 text-[10.5px] text-sky-100 leading-snug"
                    data-testid="adajan-pal-result"
                  >
                    {adajanPalSummary}
                  </div>
                )}
              </div>

              {/* Phase 7 Driver-Approved Route Switching (Never Auto-Switches) */}
              {smartRecommendation.hasAlternateSavings &&
                !routeProposalDismissed &&
                approvedAlternateIndex === null &&
                routeSummary?.alternates &&
                routeSummary.alternates.length > 0 && (
                  <div
                    className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 space-y-2 text-xs"
                    data-testid="driver-route-approval-card"
                  >
                    <div className="font-semibold text-amber-200">
                      Driver Approval Required · Route Switch
                    </div>
                    <p className="text-[11px] text-amber-100/90 leading-snug">
                      Alternate corridor saves ~{smartRecommendation.alternateSavingsMin} min. Switching never auto-engages without driver approval.
                    </p>
                    <div className="flex items-center gap-2">
                      {onApproveAlternateRoute && (
                        <button
                          type="button"
                          onClick={() => onApproveAlternateRoute(routeSummary.alternates![0].index)}
                          data-testid="approve-route-switch-btn"
                          className="flex-1 py-1 px-2 text-[11px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-black rounded cursor-pointer"
                        >
                          Approve Switch
                        </button>
                      )}
                      {onDismissAlternateProposal && (
                        <button
                          type="button"
                          onClick={onDismissAlternateProposal}
                          className="py-1 px-2 text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 rounded cursor-pointer"
                        >
                          Keep Current
                        </button>
                      )}
                    </div>
                  </div>
                )}
            </section>

            {/* Passed Roads & Buildings */}
            <section className="px-5 py-4 space-y-3" data-testid="passed-roads-buildings-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Passed Roads &amp; Landmarks
                </h2>
                <span className="text-[11px] font-mono-tabular text-zinc-500">
                  {passByState.passedRoads.length} roads · {passByState.passedBuildings.length} places
                </span>
              </div>

              {passByState.passingNowBuilding ? (
                <div
                  className="py-2 px-3 rounded-lg bg-emerald-950/35 border border-emerald-500/30"
                  data-testid="passing-building-now"
                >
                  <div className="text-[11px] text-emerald-400 font-medium">
                    Passing Now · {passByState.passingNowBuilding.side.toUpperCase()} ·{' '}
                    {passByState.passingNowBuilding.distanceMeters}m
                  </div>
                  <div className="text-xs font-semibold text-white mt-0.5 truncate">
                    {passByState.passingNowBuilding.name}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-zinc-500">
                  {nearbyBuildings.length > 0
                    ? `Nearby: ${nearbyBuildings
                        .slice(0, 3)
                        .map((b) => b.name)
                        .join(' · ')}`
                    : 'Roads and landmarks appear here as you travel.'}
                </p>
              )}

              {passByState.passedRoads.length > 0 && (
                <ul className="divide-y divide-white/[0.06]" data-testid="passed-roads-list">
                  {passByState.passedRoads.slice(0, 5).map((road) => (
                    <li
                      key={road.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-zinc-200 truncate">{road.roadName}</span>
                      <span className="font-mono-tabular text-[11px] text-zinc-500 shrink-0">
                        {road.passedTimeLabel}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {passByState.passedBuildings.length > 0 && (
                <ul className="divide-y divide-white/[0.06]" data-testid="passed-buildings-list">
                  {passByState.passedBuildings.slice(0, 6).map((b) => (
                    <li
                      key={b.placeId}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="text-zinc-200 truncate">{b.name}</div>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {b.categoryLabel} · {b.side.toUpperCase()}
                        </div>
                      </div>
                      <span className="font-mono-tabular text-[11px] text-zinc-500 shrink-0">
                        {b.passedTimeLabel}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Saved & Recent Places */}
            <section className="px-5 py-4 space-y-3">
              <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                Saved &amp; Recent Places
              </h2>

              {preferences.favoritePlaces.length === 0 && preferences.recentPlaces.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Destinations you search will be saved locally for quick routing.
                </p>
              ) : (
                <div className="space-y-4">
                  {preferences.favoritePlaces.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] text-zinc-500">Favorites</div>
                      <ul className="divide-y divide-white/[0.06]">
                        {preferences.favoritePlaces.map((place) => (
                          <li
                            key={place.placeId}
                            className="py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-white truncate">
                                {place.name}
                              </div>
                              <div className="text-[11px] text-zinc-500 truncate">
                                {place.address}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  onAddStopAndWait(place);
                                  onChangeTab('cockpit');
                                }}
                                className="px-2 py-1 text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 rounded-md cursor-pointer"
                              >
                                + Stop
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onSetDestination(place);
                                  onChangeTab('cockpit');
                                }}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-zinc-200 text-black rounded-md cursor-pointer"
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
                    <div className="space-y-1.5">
                      <div className="text-[11px] text-zinc-500">Recent</div>
                      <ul className="divide-y divide-white/[0.06]">
                        {preferences.recentPlaces.map((place) => (
                          <li
                            key={place.placeId}
                            className="py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-white truncate">
                                {place.name}
                              </div>
                              <div className="text-[11px] text-zinc-500 truncate">
                                {place.address}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onAddStopAndWait(place)}
                                aria-label={`Add ${place.name} as stop`}
                                className="p-1.5 text-zinc-400 hover:text-white rounded cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onSetDestination(place);
                                  onChangeTab('cockpit');
                                }}
                                className="px-2.5 py-1 text-[11px] font-medium bg-white/[0.06] hover:bg-white hover:text-black text-zinc-200 rounded-md cursor-pointer transition-colors"
                              >
                                Route
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'log' && (
          <div className="divide-y divide-white/[0.07]">
            {/* Trip Computer */}
            {tripComputer && (
              <section className="px-5 py-4 space-y-3" data-testid="trip-computer-panel">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                    Trip Computer
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {onCaptureSnapshot && (
                      <button
                        type="button"
                        data-testid="capture-snapshot-btn"
                        onClick={onCaptureSnapshot}
                        className="px-2.5 py-1 text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 rounded-md inline-flex items-center gap-1 cursor-pointer transition-colors"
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
                        className="p-1.5 text-zinc-500 hover:text-white rounded-md cursor-pointer transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 py-2.5 border-y border-white/[0.06] text-center">
                  <div>
                    <div className="text-[10px] text-zinc-500">Trip</div>
                    <div className="font-mono-tabular text-xs font-semibold text-white mt-0.5">
                      {(tripComputer.tripDistanceMeters / 1000).toFixed(2)} km
                    </div>
                  </div>
                  <div className="border-l border-white/[0.06]">
                    <div className="text-[10px] text-zinc-500">Max</div>
                    <div className="font-mono-tabular text-xs font-semibold text-emerald-400 mt-0.5">
                      {tripComputer.maxSpeedKmh}
                    </div>
                  </div>
                  <div className="border-l border-white/[0.06]">
                    <div className="text-[10px] text-zinc-500">Avg</div>
                    <div className="font-mono-tabular text-xs font-semibold text-zinc-200 mt-0.5">
                      {tripComputer.avgSpeedKmh}
                    </div>
                  </div>
                  <div className="border-l border-white/[0.06]">
                    <div className="text-[10px] text-zinc-500">Wh/km</div>
                    <div className="font-mono-tabular text-xs font-semibold text-amber-300 mt-0.5">
                      {tripComputer.estimatedWhPerKm}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Drive Profile & Automation Preferences */}
            <section className="px-5 py-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold tracking-wide text-zinc-200">
                  Drive Profile
                </span>
                <span className="font-mono-tabular text-zinc-500">
                  Max {speedAdvisory.advisoryMaxKmh} km/h
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 bg-white/[0.04] rounded-lg border border-white/[0.08]">
                {(['chill', 'standard', 'hurry'] as DriveProfile[]).map((p) => {
                  const active = preferences.driveProfile === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onChangeDriveProfile(p)}
                      aria-pressed={active}
                      className={`py-1.5 text-xs font-medium capitalize rounded-md transition-colors cursor-pointer ${
                        active ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2 pt-1 text-xs text-zinc-400">
                <label className="flex items-center gap-2 cursor-pointer hover:text-zinc-200">
                  <input
                    type="checkbox"
                    checked={preferences.autoActivateOnMotion}
                    onChange={onToggleAutoActivate}
                    className="rounded border-zinc-600 bg-transparent text-white focus:ring-0"
                  />
                  <span>Auto-engage on motion (≥ 5 km/h)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer hover:text-zinc-200">
                  <input
                    type="checkbox"
                    checked={preferences.autoResumeFromWait}
                    onChange={onToggleAutoResume}
                    className="rounded border-zinc-600 bg-transparent text-white focus:ring-0"
                  />
                  <span>Auto-resume from Stop &amp; Wait</span>
                </label>
              </div>
            </section>

            {/* Dashcam Snapshots */}
            <section className="px-5 py-4 space-y-3" data-testid="incident-vault-section">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                  Dashcam Snapshots ({incidents.length})
                </h2>
                {onCaptureSnapshot && (
                  <button
                    type="button"
                    onClick={onCaptureSnapshot}
                    className="text-xs font-medium text-zinc-300 hover:text-white cursor-pointer transition-colors"
                  >
                    Capture
                  </button>
                )}
              </div>

              {incidents.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No snapshots captured yet.
                </p>
              ) : (
                <ul className="space-y-3">
                  {incidents.map((inc) => (
                    <li key={inc.id} className="space-y-1.5">
                      {inc.imageDataUrl && (
                        <img
                          src={inc.imageDataUrl}
                          alt={`Snapshot on ${inc.roadName}`}
                          className="w-full h-28 object-cover rounded-lg border border-white/[0.08]"
                        />
                      )}
                      <div className="flex items-start justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-white truncate">{inc.roadName}</div>
                          <div className="text-[11px] text-zinc-500 font-mono-tabular">
                            {inc.speedKmh} km/h · {inc.objectsCount} obj · {inc.capturedAt}
                          </div>
                        </div>
                        {onDeleteIncident && (
                          <button
                            type="button"
                            onClick={() => onDeleteIncident(inc.id)}
                            aria-label="Delete snapshot"
                            className="p-1 text-zinc-500 hover:text-rose-400 shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Activity Log */}
            <section className="px-5 py-4 space-y-2.5">
              <h2 className="font-display text-xs font-semibold tracking-wide text-zinc-200">
                Activity Log
              </h2>
              <ul className="divide-y divide-white/[0.06]">
                {tripLogs.map((entry) => (
                  <li key={entry.id} className="py-2 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={
                          entry.severity === 'warning'
                            ? 'text-amber-300'
                            : entry.severity === 'active'
                            ? 'text-sky-400'
                            : 'text-zinc-300'
                        }
                      >
                        {entry.message}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-zinc-600 shrink-0">
                        {entry.timestamp}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </aside>
  );
};
