import React, { useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Camera,
  CameraOff,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Home,
  Locate,
  Map,
  MapPin,
  Navigation,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Square,
  Star,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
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
import { parseManualCoordinates } from '../utils/osmConfig';

interface DriveCockpitSidebarProps {
  activeTab: CockpitViewTab;
  onChangeTab: (tab: CockpitViewTab) => void;
  drivingState: DrivingState;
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
  navigationViewMode: 'map' | 'streetview';
  onChangeNavigationViewMode: (mode: 'map' | 'streetview') => void;
  showEvChargers: boolean;
  onToggleEvChargers: () => void;
  followVehicle: boolean;
  onToggleFollowVehicle: () => void;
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
  onSetHomePlace: (place: RealPlace | null) => void;
  onSetWorkPlace: (place: RealPlace | null) => void;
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
  onSelectAlternateRoute?: (altIndex: number | null) => void;
  onApproveAlternateRoute?: (altIndex: number) => void;
  onDismissAlternateProposal?: () => void;
  routeProposalDismissed?: boolean;
}

import type { RoadConditionSummary } from '../types/trip';

export const DriveCockpitSidebar: React.FC<DriveCockpitSidebarProps> = ({
  activeTab,
  onChangeTab,
  drivingState,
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
  navigationViewMode,
  onChangeNavigationViewMode,
  showEvChargers,
  onToggleEvChargers,
  followVehicle,
  onToggleFollowVehicle,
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
  onSetHomePlace,
  onSetWorkPlace,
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
  onSelectAlternateRoute,
  onApproveAlternateRoute,
  onDismissAlternateProposal,
  routeProposalDismissed = false,
}) => {
  const currentPos: LatLngLiteral | null = gpsReading
    ? { lat: gpsReading.lat, lng: gpsReading.lng }
    : manualOrigin?.location ?? null;

  const pendingCount = waypoints.filter((w) => !w.completed).length;

  const needsRetryGps =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'poor_accuracy' ||
    gpsStatus === 'stale' ||
    gpsStatus === 'disconnected' ||
    gpsStatus === 'invalid_data';

  const [manualLatInput, setManualLatInput] = useState('');
  const [manualLngInput, setManualLngInput] = useState('');
  const [manualCoordError, setManualCoordError] = useState<string | null>(null);
  const [originEditorOpen, setOriginEditorOpen] = useState(false);
  const [editingAnchor, setEditingAnchor] = useState<'home' | 'work' | null>(null);
  const [showAddStop, setShowAddStop] = useState(false);

  const handleApplyManualCoords = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseManualCoordinates(manualLatInput, manualLngInput);
    if (!parsed.valid) {
      setManualCoordError(parsed.error);
      return;
    }
    setManualCoordError(null);
    onSelectOrigin({
      placeId: `manual_coords_${parsed.location.lat.toFixed(6)}_${parsed.location.lng.toFixed(6)}`,
      name: `Pin (${parsed.location.lat.toFixed(4)}, ${parsed.location.lng.toFixed(4)})`,
      address: `${parsed.location.lat.toFixed(5)}, ${parsed.location.lng.toFixed(5)}`,
      location: parsed.location,
    });
    setOriginEditorOpen(false);
  };

  const handleUseAnchorShortcut = (kind: 'home' | 'work') => {
    const place = kind === 'home' ? preferences.homePlace : preferences.workPlace;
    if (place) {
      onSetDestination(place);
    } else {
      setEditingAnchor((prev) => (prev === kind ? null : kind));
    }
  };

  const showManualOriginSection = (!realGpsReading && !manualOrigin) || originEditorOpen;

  return (
    <aside
      aria-label="Navigation Panel"
      className="w-full h-full bg-[#0B0E14] border-r border-white/[0.08] flex flex-col overflow-hidden"
    >
      {/* Clean 3-Tab Switcher */}
      <nav
        aria-label="Navigation panel sections"
        className="flex items-center border-b border-white/[0.08] px-4 gap-5 shrink-0"
      >
        {(
          [
            { id: 'cockpit', label: 'Navigate' },
            { id: 'places', label: 'Trips' },
            { id: 'log', label: 'Settings' },
          ] as Array<{ id: CockpitViewTab; label: string }>
        ).map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              aria-pressed={isActive}
              data-testid={`sidebar-tab-${tab.id}`}
              className={`relative py-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
              }`}
            >
              <span>{tab.label}</span>
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1A73E8] rounded-full"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Scrollable Navigation Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto cockpit-scroll">
        {activeTab === 'cockpit' && (
          <div className="divide-y divide-white/[0.07]">
            {/* 1. Primary Destination Search */}
            <section className="px-4 py-3.5 space-y-2.5" data-testid="nav-search-section">
              <PlaceSearchInput
                label="Search Destination"
                placeholder="Search destination, street, or place..."
                biasCenter={currentPos}
                onSelectPlace={onSetDestination}
              />

              {/* Home & Work Quick Shortcuts */}
              <div className="grid grid-cols-2 gap-2" data-testid="home-work-shortcuts">
                <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleUseAnchorShortcut('home')}
                    data-testid="shortcut-home-btn"
                    title={
                      preferences.homePlace
                        ? `Route to Home: ${preferences.homePlace.name}`
                        : 'Set Home location'
                    }
                    className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-2 text-left hover:bg-white/[0.05] cursor-pointer transition-colors"
                  >
                    <Home className="w-3.5 h-3.5 text-[#60A5FA] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-white leading-tight">Home</div>
                      <div className="text-[10px] text-zinc-500 truncate">
                        {preferences.homePlace ? preferences.homePlace.name : 'Set location'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingAnchor((p) => (p === 'home' ? null : 'home'))}
                    aria-label="Edit Home location"
                    data-testid="edit-home-btn"
                    className="px-1.5 py-2 text-zinc-500 hover:text-white cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex items-center rounded-lg border border-white/[0.08] bg-white/[0.03] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => handleUseAnchorShortcut('work')}
                    data-testid="shortcut-work-btn"
                    title={
                      preferences.workPlace
                        ? `Route to Work: ${preferences.workPlace.name}`
                        : 'Set Work location'
                    }
                    className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-2 text-left hover:bg-white/[0.05] cursor-pointer transition-colors"
                  >
                    <Briefcase className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-white leading-tight">Work</div>
                      <div className="text-[10px] text-zinc-500 truncate">
                        {preferences.workPlace ? preferences.workPlace.name : 'Set location'}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingAnchor((p) => (p === 'work' ? null : 'work'))}
                    aria-label="Edit Work location"
                    data-testid="edit-work-btn"
                    className="px-1.5 py-2 text-zinc-500 hover:text-white cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {editingAnchor && (
                <div
                  className="rounded-lg border border-white/[0.1] bg-[#10141D] p-2.5 space-y-2"
                  data-testid="anchor-editor"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-white capitalize">
                      Set {editingAnchor} Location
                    </span>
                    <div className="flex items-center gap-2">
                      {(editingAnchor === 'home' ? preferences.homePlace : preferences.workPlace) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingAnchor === 'home') onSetHomePlace(null);
                            else onSetWorkPlace(null);
                            setEditingAnchor(null);
                          }}
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditingAnchor(null)}
                        aria-label="Close editor"
                        className="text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <PlaceSearchInput
                    label={`Search ${editingAnchor === 'home' ? 'Home' : 'Work'} Address`}
                    placeholder="Type address or landmark..."
                    biasCenter={currentPos}
                    onSelectPlace={(place) => {
                      if (editingAnchor === 'home') onSetHomePlace(place);
                      else onSetWorkPlace(place);
                      setEditingAnchor(null);
                    }}
                  />
                  {currentPos && (
                    <button
                      type="button"
                      onClick={() => {
                        const anchorPlace: RealPlace = {
                          placeId: `${editingAnchor}-${currentPos.lat.toFixed(5)}-${currentPos.lng.toFixed(5)}`,
                          name:
                            liveRoadContext.roadName ||
                            manualOrigin?.name ||
                            `${editingAnchor === 'home' ? 'Home' : 'Work'} (${currentPos.lat.toFixed(4)}, ${currentPos.lng.toFixed(4)})`,
                          address:
                            liveRoadContext.formattedAddress ||
                            `${currentPos.lat.toFixed(5)}, ${currentPos.lng.toFixed(5)}`,
                          location: currentPos,
                        };
                        if (editingAnchor === 'home') onSetHomePlace(anchorPlace);
                        else onSetWorkPlace(anchorPlace);
                        setEditingAnchor(null);
                      }}
                      className="w-full py-1.5 px-2 text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 rounded cursor-pointer"
                    >
                      Use Active Position
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* 2. Origin, GPS Status & Manual Coordinate Fallback */}
            <section className="px-4 py-3 space-y-2.5" data-testid="nav-origin-section">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-zinc-500">Starting Point</div>
                  <div className="text-xs font-medium text-zinc-200 truncate mt-0.5">
                    {realGpsReading && !manualOrigin ? (
                      <span className="text-emerald-400 font-mono-tabular">
                        Device GPS (±{realGpsReading.accuracyMeters ?? '--'}m)
                      </span>
                    ) : manualOrigin ? (
                      <span className="text-sky-300">{manualOrigin.name}</span>
                    ) : (
                      <span className="text-zinc-400">{GPS_STATUS_LABELS[gpsStatus]}</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {gpsStatus !== 'active' && (
                    <button
                      type="button"
                      onClick={onRequestGps}
                      data-testid={needsRetryGps ? 'retry-gps-btn' : 'enable-precise-gps-btn'}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer transition-colors ${
                        needsRetryGps
                          ? 'bg-amber-500/20 border border-amber-500/35 text-amber-200 hover:bg-amber-500/30'
                          : 'bg-[#1A73E8] hover:bg-[#1558B0] text-white'
                      }`}
                    >
                      {needsRetryGps ? (
                        <>
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          <span>Retry GPS</span>
                        </>
                      ) : (
                        <>
                          <Locate className="w-3 h-3" aria-hidden="true" />
                          <span>{gpsStatus === 'initializing' ? 'Locating...' : 'Use GPS'}</span>
                        </>
                      )}
                    </button>
                  )}
                  {manualOrigin && (
                    <button
                      type="button"
                      onClick={onClearManualOrigin}
                      className="px-2 py-1 text-[11px] text-zinc-400 hover:text-white bg-white/[0.04] rounded-md cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setOriginEditorOpen((o) => !o)}
                    aria-expanded={showManualOriginSection}
                    aria-label="Toggle manual start coordinates"
                    className="p-1 text-zinc-400 hover:text-white rounded cursor-pointer"
                  >
                    {showManualOriginSection ? (
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {gpsStatus === 'denied' && (
                <div
                  role="alert"
                  data-testid="gps-denied-explanation"
                  className="rounded-lg bg-rose-950/35 border border-rose-500/30 p-2.5 text-[11px] text-rose-200 leading-relaxed"
                >
                  {gpsError ??
                    'Location access denied. Enable site location permission or enter a starting address or coordinates below.'}
                </div>
              )}

              {showManualOriginSection && (
                <div className="space-y-2 pt-1">
                  <PlaceSearchInput
                    label="Manual Start Location"
                    placeholder="Search starting city or street..."
                    biasCenter={currentPos}
                    onSelectPlace={(p) => {
                      onSelectOrigin(p);
                      setOriginEditorOpen(false);
                    }}
                  />
                  <form
                    onSubmit={handleApplyManualCoords}
                    className="space-y-1.5 rounded-lg border border-white/[0.08] bg-white/[0.02] p-2.5"
                    data-testid="manual-coord-fallback"
                  >
                    <div className="text-[11px] font-medium text-zinc-400">
                      Enter Coordinates (Lat, Lng)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Manual latitude"
                        placeholder="Lat (-85 to 85)"
                        value={manualLatInput}
                        onChange={(e) => setManualLatInput(e.target.value)}
                        data-testid="manual-lat-input"
                        className="w-full px-2 py-1.5 text-xs bg-[#10141D] border border-white/[0.1] rounded text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1A73E8]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label="Manual longitude"
                        placeholder="Lng (-180 to 180)"
                        value={manualLngInput}
                        onChange={(e) => setManualLngInput(e.target.value)}
                        data-testid="manual-lng-input"
                        className="w-full px-2 py-1.5 text-xs bg-[#10141D] border border-white/[0.1] rounded text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#1A73E8]"
                      />
                    </div>
                    {manualCoordError && (
                      <div className="text-[11px] text-rose-400" role="alert" data-testid="manual-coord-error">
                        {manualCoordError}
                      </div>
                    )}
                    <button
                      type="submit"
                      data-testid="apply-manual-coords-btn"
                      className="w-full py-1.5 px-2.5 text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-zinc-200 rounded cursor-pointer transition-colors"
                    >
                      Set Coordinates
                    </button>
                  </form>
                </div>
              )}
            </section>

            {/* 3. Active Route, Stops & Route Alternatives */}
            {(waypoints.length > 0 || routeSummary || routeError) && (
              <section className="px-4 py-3.5 space-y-3" data-testid="nav-route-section">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-zinc-200">
                    Active Route ({pendingCount})
                  </h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddStop((s) => !s)}
                      className="text-[11px] text-[#60A5FA] hover:text-sky-300 cursor-pointer"
                    >
                      {showAddStop ? 'Hide Stop' : '+ Add Stop'}
                    </button>
                    <button
                      type="button"
                      onClick={onClearTrip}
                      data-testid="clear-route-btn"
                      className="text-[11px] text-zinc-500 hover:text-white cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {showAddStop && (
                  <PlaceSearchInput
                    label="Add Stop & Wait"
                    placeholder="Charger, fuel, or stopover..."
                    biasCenter={currentPos}
                    onSelectPlace={(p) => {
                      onAddStopAndWait(p);
                      setShowAddStop(false);
                    }}
                  />
                )}

                {routeError && (
                  <div
                    role="alert"
                    className="text-xs text-rose-300 bg-rose-950/35 border border-rose-500/30 rounded-lg p-2.5"
                  >
                    {routeError}
                  </div>
                )}

                {waypoints.length > 0 && (
                  <ul className="divide-y divide-white/[0.06]">
                    {waypoints.map((wp, idx) => {
                      const distM = currentPos ? haversineMeters(currentPos, wp.location) : null;
                      const isFav = preferences.favoritePlaces.some(
                        (p) => p.placeId === wp.placeId
                      );
                      return (
                        <li key={wp.uid} className="py-2 flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {wp.kind === 'destination' ? (
                                <Flag
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    wp.completed ? 'text-zinc-600' : 'text-rose-400'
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
                            {distM !== null && (
                              <div className="pl-5 mt-0.5 text-[11px] font-mono-tabular text-zinc-500">
                                {formatDistanceKm(distM)}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleFavoritePlace(wp)}
                              aria-label={isFav ? `Remove ${wp.name} from saved` : `Save ${wp.name}`}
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
                )}

                {/* Route Alternatives Selector */}
                {routeSummary && (
                  <div className="space-y-1.5 pt-1" data-testid="route-alternatives-list">
                    <div className="text-[11px] font-medium text-zinc-400">
                      Route Alternatives
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectAlternateRoute?.(null)}
                      aria-pressed={approvedAlternateIndex === null}
                      data-testid="route-option-primary"
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        approvedAlternateIndex === null
                          ? 'bg-[#1A73E8]/15 border-[#1A73E8]/60 text-white'
                          : 'bg-white/[0.02] border-white/[0.07] text-zinc-300 hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">
                          {routeSummary.description || 'Primary Route'}
                        </div>
                        <div className="text-[10.5px] text-zinc-400">Recommended corridor</div>
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className="text-xs font-semibold">
                          {Math.max(1, Math.round(routeSummary.durationMillis / 60000))} min
                        </div>
                        <div className="text-[10.5px] text-zinc-400">
                          {formatDistanceKm(routeSummary.distanceMeters)}
                        </div>
                      </div>
                    </button>

                    {routeSummary.alternates?.map((alt) => {
                      const active = approvedAlternateIndex === alt.index;
                      return (
                        <button
                          key={alt.index}
                          type="button"
                          onClick={() => {
                            onSelectAlternateRoute?.(alt.index);
                            onApproveAlternateRoute?.(alt.index);
                          }}
                          aria-pressed={active}
                          data-testid={`route-option-alt-${alt.index}`}
                          className={`w-full text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-[#1A73E8]/15 border-[#1A73E8]/60 text-white'
                              : 'bg-white/[0.02] border-white/[0.07] text-zinc-300 hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate">
                              {alt.description || `Alternate ${alt.index + 1}`}
                            </div>
                            <div className="text-[10.5px] text-zinc-400">
                              Alternate corridor #{alt.index + 1}
                            </div>
                          </div>
                          <div className="text-right font-mono-tabular shrink-0">
                            <div className="text-xs font-semibold">
                              {Math.max(1, Math.round(alt.durationMillis / 60000))} min
                            </div>
                            <div className="text-[10.5px] text-zinc-400">
                              {formatDistanceKm(alt.distanceMeters)}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {smartRecommendation.hasAlternateSavings &&
                  !routeProposalDismissed &&
                  approvedAlternateIndex === null &&
                  routeSummary?.alternates &&
                  routeSummary.alternates.length > 0 && (
                    <div
                      className="p-2.5 rounded-lg bg-amber-950/35 border border-amber-500/35 space-y-2 text-xs"
                      data-testid="driver-route-approval-card"
                    >
                      <div className="font-semibold text-amber-200">
                        Faster route saves ~{smartRecommendation.alternateSavingsMin} min
                      </div>
                      <div className="flex items-center gap-2">
                        {onApproveAlternateRoute && (
                          <button
                            type="button"
                            onClick={() => onApproveAlternateRoute(routeSummary.alternates![0].index)}
                            data-testid="approve-route-switch-btn"
                            className="flex-1 py-1 px-2 text-[11px] font-semibold bg-[#1A73E8] hover:bg-[#1558B0] text-white rounded cursor-pointer"
                          >
                            Switch Route
                          </button>
                        )}
                        {onDismissAlternateProposal && (
                          <button
                            type="button"
                            onClick={onDismissAlternateProposal}
                            className="py-1 px-2 text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 rounded cursor-pointer"
                          >
                            Keep
                          </button>
                        )}
                      </div>
                    </div>
                  )}
              </section>
            )}

            {/* 4. Saved Locations & Recent Destinations */}
            <section className="px-4 py-3.5 space-y-3" data-testid="saved-recent-places">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-200">
                  Saved &amp; Recent Places
                </h2>
              </div>

              {preferences.favoritePlaces.length === 0 && preferences.recentPlaces.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  Searched and starred destinations appear here for one-tap routing.
                </p>
              ) : (
                <div className="space-y-3">
                  {preferences.favoritePlaces.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
                        Saved Locations
                      </div>
                      <ul className="divide-y divide-white/[0.06]">
                        {preferences.favoritePlaces.map((place) => (
                          <li
                            key={place.placeId}
                            className="py-1.5 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => onSetDestination(place)}
                              className="min-w-0 flex-1 text-left hover:text-sky-300 cursor-pointer"
                            >
                              <div className="text-xs font-medium text-white truncate">
                                {place.name}
                              </div>
                              <div className="text-[10.5px] text-zinc-500 truncate">
                                {place.address}
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onToggleFavoritePlace(place)}
                                aria-label={`Remove ${place.name} from saved`}
                                className="p-1 text-amber-400 hover:text-zinc-400 cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5 fill-amber-400" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetDestination(place)}
                                aria-label={`Route to ${place.name}`}
                                className="p-1 text-sky-400 hover:text-sky-300 cursor-pointer"
                              >
                                <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {preferences.recentPlaces.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
                        Recent Destinations
                      </div>
                      <ul className="divide-y divide-white/[0.06]">
                        {preferences.recentPlaces.map((place) => {
                          const isFav = preferences.favoritePlaces.some(
                            (p) => p.placeId === place.placeId
                          );
                          return (
                            <li
                              key={place.placeId}
                              className="py-1.5 flex items-center justify-between gap-2"
                            >
                              <button
                                type="button"
                                onClick={() => onSetDestination(place)}
                                className="min-w-0 flex-1 text-left hover:text-sky-300 cursor-pointer"
                              >
                                <div className="text-xs font-medium text-zinc-200 truncate">
                                  {place.name}
                                </div>
                                <div className="text-[10.5px] text-zinc-500 truncate">
                                  {place.address}
                                </div>
                              </button>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onToggleFavoritePlace(place)}
                                  aria-label={isFav ? `Remove ${place.name}` : `Save ${place.name}`}
                                  className="p-1 text-zinc-500 hover:text-amber-400 cursor-pointer"
                                >
                                  <Star
                                    className={`w-3.5 h-3.5 ${
                                      isFav ? 'fill-amber-400 text-amber-400' : ''
                                    }`}
                                    aria-hidden="true"
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onAddStopAndWait(place)}
                                  aria-label={`Add ${place.name} as stop`}
                                  className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 5. Quick Camera & Stop-and-Wait Bar */}
            <section className="px-4 py-3 space-y-2" data-testid="sidebar-camera-panel">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-300">Vehicle Camera</span>
                <span
                  className={`text-[11px] font-mono-tabular ${
                    cameraMeta.status === 'live' ? 'text-emerald-400' : 'text-zinc-500'
                  }`}
                  data-testid="sidebar-camera-status"
                >
                  {CAMERA_STATUS_LABELS[cameraMeta.status]}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cameraMeta.status === 'live' ? onStopCamera : onStartCamera}
                  data-testid="sidebar-camera-toggle-btn"
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    cameraMeta.status === 'live'
                      ? 'bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/30 text-rose-300'
                      : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.1] text-zinc-200'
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
                      <span>Open Camera</span>
                    </>
                  )}
                </button>
                {drivingState === 'stop_and_wait' ? (
                  <button
                    type="button"
                    onClick={onResumeDriving}
                    data-testid="resume-drive-btn"
                    className="inline-flex items-center gap-1.5 py-1.5 px-2.5 text-xs font-medium bg-white text-black rounded-lg cursor-pointer"
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    <span>Resume ({formatDurationSeconds(waitElapsedSec)})</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onEnterStopAndWait}
                    data-testid="stop-and-wait-btn"
                    className="inline-flex items-center gap-1.5 py-1.5 px-2.5 text-xs font-medium bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-zinc-300 rounded-lg cursor-pointer"
                  >
                    <PauseCircle className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                    <span>Wait</span>
                  </button>
                )}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'places' && (
          <div className="divide-y divide-white/[0.07]">
            {/* Live Journey Overview */}
            <section className="px-4 py-4 space-y-3" data-testid="live-journey-overview">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-200">Live Journey</h2>
                <span
                  className={`text-[11px] font-mono-tabular font-medium ${
                    gpsSourceMode === 'live_device'
                      ? 'text-emerald-400'
                      : gpsSourceMode === 'manual_origin'
                      ? 'text-sky-300'
                      : 'text-zinc-500'
                  }`}
                >
                  {gpsSourceMode === 'live_device'
                    ? 'Live GPS'
                    : gpsSourceMode === 'manual_origin'
                    ? 'Manual Start'
                    : 'Standby'}
                </span>
              </div>

              <div className="space-y-2">
                <div>
                  <div className="text-[11px] text-zinc-500">Current Road</div>
                  <div className="text-xs font-medium text-white mt-0.5 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                    <span className="truncate" data-testid="current-road-label">
                      {liveRoadContext.roadName ??
                        navigationProgress.currentRoadFromRoute ??
                        (manualOrigin ? manualOrigin.name : 'Enable GPS for road name')}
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
                        : 'Set a destination in Navigate'}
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

              <div className="grid grid-cols-2 gap-3 pt-2.5 border-t border-white/[0.06]">
                <div>
                  <div className="text-[11px] text-zinc-500">ETA</div>
                  <div className="text-sm font-semibold text-white font-mono-tabular mt-0.5">
                    {smartEta ? `${smartEta.adjustedMinutes} min · ${smartEta.etaClockText}` : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-zinc-500">Remaining</div>
                  <div className="text-sm font-semibold text-white font-mono-tabular mt-0.5">
                    {navigationProgress.remainingDistanceMeters !== null
                      ? formatDistanceKm(navigationProgress.remainingDistanceMeters)
                      : '--'}
                  </div>
                </div>
              </div>
            </section>

            {/* Traffic & Forecast */}
            <section className="px-4 py-4 space-y-2.5" data-testid="traffic-intelligence-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-200">Traffic &amp; Forecast</h2>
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

              <div className="pt-2 border-t border-white/[0.06] space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 text-zinc-400">
                  <span>Camera Flow</span>
                  <span className="font-mono-tabular text-zinc-200">
                    {cameraTraffic
                      ? `${cameraTraffic.totalVehicles} veh · ${cameraTraffic.roadOccupancyPct}% occ`
                      : 'Camera standby'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-zinc-400">
                  <span>Live Traffic Feed</span>
                  <span className="text-zinc-300" data-testid="external-traffic-status">
                    {externalTraffic?.status === 'ok' && externalTraffic.currentSpeedKmh !== null
                      ? `${externalTraffic.provider.toUpperCase()} · ${externalTraffic.currentSpeedKmh} km/h`
                      : externalTraffic
                      ? 'Unavailable'
                      : 'Not queried'}
                  </span>
                </div>
                {onRefreshExternalTraffic && currentPos && (
                  <button
                    type="button"
                    onClick={onRefreshExternalTraffic}
                    className="px-2.5 py-1 text-[10.5px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 rounded cursor-pointer"
                  >
                    Check Traffic Provider
                  </button>
                )}
              </div>
            </section>

            {/* Passed Roads & Landmarks */}
            <section className="px-4 py-4 space-y-2.5" data-testid="passed-roads-buildings-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-200">Roads &amp; Landmarks</h2>
                <span className="text-[11px] font-mono-tabular text-zinc-500">
                  {passByState.passedRoads.length} roads · {passByState.passedBuildings.length} places
                </span>
              </div>

              {passByState.passingNowBuilding ? (
                <div className="py-2 px-3 rounded-lg bg-emerald-950/35 border border-emerald-500/30">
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
                    : 'Nearby roads and landmarks appear while navigating.'}
                </p>
              )}
            </section>

            {/* Trip Computer & Snapshots */}
            {tripComputer && (
              <section className="px-4 py-4 space-y-3" data-testid="trip-computer-panel">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-zinc-200">Trip Computer</h2>
                  <div className="flex items-center gap-1.5">
                    {onCaptureSnapshot && (
                      <button
                        type="button"
                        data-testid="capture-snapshot-btn"
                        onClick={onCaptureSnapshot}
                        className="px-2 py-1 text-[11px] font-medium bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 rounded-md inline-flex items-center gap-1 cursor-pointer"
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
                        className="p-1 text-zinc-500 hover:text-white rounded cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 py-2 border-y border-white/[0.06] text-center">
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

                {incidents.length > 0 && (
                  <ul className="space-y-2" data-testid="incident-vault-section">
                    {incidents.map((inc) => (
                      <li key={inc.id} className="flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-white truncate">{inc.roadName}</div>
                          <div className="text-[10.5px] text-zinc-500 font-mono-tabular">
                            {inc.speedKmh} km/h · {inc.capturedAt}
                          </div>
                        </div>
                        {onDeleteIncident && (
                          <button
                            type="button"
                            onClick={() => onDeleteIncident(inc.id)}
                            aria-label="Delete snapshot"
                            className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}

        {activeTab === 'log' && (
          <div className="divide-y divide-white/[0.07]">
            {/* 1. Navigation & Map Display Settings */}
            <section className="px-4 py-4 space-y-3" data-testid="navigation-settings-panel">
              <h2 className="text-xs font-semibold text-zinc-200">Navigation Settings</h2>

              <div className="grid grid-cols-2 gap-1.5 p-1 bg-white/[0.04] rounded-lg border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => onChangeNavigationViewMode('map')}
                  data-testid="nav-submode-map"
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    navigationViewMode === 'map'
                      ? 'bg-[#1A73E8] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Map className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Standard Map</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeNavigationViewMode('streetview')}
                  data-testid="nav-submode-streetview"
                  className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    navigationViewMode === 'streetview'
                      ? 'bg-[#1A73E8] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Street View</span>
                </button>
              </div>

              <div className="space-y-2 text-xs text-zinc-300">
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Show EV Chargers on Map</span>
                  <input
                    type="checkbox"
                    checked={showEvChargers}
                    onChange={onToggleEvChargers}
                    className="rounded border-zinc-600 bg-transparent text-[#1A73E8] focus:ring-0"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Auto-Center on Vehicle</span>
                  <input
                    type="checkbox"
                    checked={followVehicle}
                    onChange={onToggleFollowVehicle}
                    className="rounded border-zinc-600 bg-transparent text-[#1A73E8] focus:ring-0"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Auto-engage on motion (&ge; 5 km/h)</span>
                  <input
                    type="checkbox"
                    checked={preferences.autoActivateOnMotion}
                    onChange={onToggleAutoActivate}
                    className="rounded border-zinc-600 bg-transparent text-[#1A73E8] focus:ring-0"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Auto-resume from Stop &amp; Wait</span>
                  <input
                    type="checkbox"
                    checked={preferences.autoResumeFromWait}
                    onChange={onToggleAutoResume}
                    className="rounded border-zinc-600 bg-transparent text-[#1A73E8] focus:ring-0"
                  />
                </label>
              </div>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Drive Profile</span>
                  <span className="font-mono-tabular text-zinc-500">
                    Advisory {speedAdvisory.advisoryMaxKmh} km/h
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
              </div>
            </section>

            {/* 2. Precise GPS Hardware Telemetry */}
            <section className="px-4 py-4 space-y-3" data-testid="sidebar-gps-panel">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-zinc-200">GPS &amp; Coordinates</h2>
                <span
                  className="text-[11px] font-mono-tabular text-zinc-400"
                  data-testid="sidebar-gps-status-label"
                >
                  {GPS_STATUS_LABELS[gpsStatus]}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-y-2.5 gap-x-3 py-2.5 border-y border-white/[0.06] font-mono-tabular text-xs">
                <div>
                  <div className="text-[10.5px] font-sans text-zinc-500">Latitude</div>
                  <div className="text-white mt-0.5" data-testid="gps-lat-value">
                    {realGpsReading ? realGpsReading.lat.toFixed(6) : 'Unavailable'}
                  </div>
                </div>
                <div className="border-l border-white/[0.06] pl-3">
                  <div className="text-[10.5px] font-sans text-zinc-500">Longitude</div>
                  <div className="text-white mt-0.5" data-testid="gps-lng-value">
                    {realGpsReading ? realGpsReading.lng.toFixed(6) : 'Unavailable'}
                  </div>
                </div>
                <div>
                  <div className="text-[10.5px] font-sans text-zinc-500">Accuracy</div>
                  <div className="text-zinc-200 mt-0.5" data-testid="sidebar-gps-accuracy">
                    {realGpsReading?.accuracyMeters != null
                      ? `±${realGpsReading.accuracyMeters} m · ${gpsAccuracyEval.label}`
                      : gpsAccuracyEval.label}
                  </div>
                </div>
                <div className="border-l border-white/[0.06] pl-3">
                  <div className="text-[10.5px] font-sans text-zinc-500">Heading &amp; Fix</div>
                  <div className="text-zinc-200 mt-0.5" data-testid="gps-last-updated">
                    {formatHeadingWithCardinal(realGpsReading?.headingDeg ?? null)} ·{' '}
                    {formatSensorClock(lastGpsUpdatedAt)}
                  </div>
                </div>
              </div>

              {gnssHardwareStatus && (
                <div
                  className="flex items-center justify-between text-[11px] text-zinc-400"
                  data-testid="gnss-hardware-status"
                >
                  <span>Dedicated GNSS Hardware</span>
                  <span className={gnssHardwareStatus.connected ? 'text-emerald-400' : 'text-zinc-500'}>
                    {gnssHardwareStatus.connected ? 'Connected (NMEA)' : 'Disconnected'}
                  </span>
                </div>
              )}

              {!gpsSecureContext && (
                <div role="alert" className="text-[11px] text-rose-300">
                  HTTPS required for browser Geolocation and Camera APIs.
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRequestGps}
                  data-testid="gps-card-action-btn"
                  className="flex-1 py-1.5 px-3 text-xs font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 rounded-lg cursor-pointer"
                >
                  {gpsStatus === 'active' ? 'Refresh GPS' : 'Request GPS'}
                </button>
                {gpsIsWatching && (
                  <button
                    type="button"
                    onClick={onStopGps}
                    data-testid="stop-gps-btn"
                    className="inline-flex items-center gap-1 py-1.5 px-3 text-xs font-medium bg-rose-500/10 border border-rose-500/25 text-rose-300 rounded-lg cursor-pointer"
                  >
                    <Square className="w-3 h-3" aria-hidden="true" />
                    <span>Stop</span>
                  </button>
                )}
              </div>
            </section>

            {/* 3. Camera & Optical Perception Settings */}
            <section className="px-4 py-4 space-y-3">
              <h2 className="text-xs font-semibold text-zinc-200">Camera &amp; Perception</h2>

              <div className="flex items-center gap-2">
                <div className="inline-flex flex-1 bg-white/[0.04] border border-white/[0.08] rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => onSwitchCameraFacing('environment')}
                    data-testid="sidebar-lens-rear"
                    className={`flex-1 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                      cameraFacingMode === 'environment' ? 'bg-white text-black' : 'text-zinc-400'
                    }`}
                  >
                    Rear Lens
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchCameraFacing('user')}
                    data-testid="sidebar-lens-front"
                    className={`flex-1 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                      cameraFacingMode === 'user' ? 'bg-white text-black' : 'text-zinc-400'
                    }`}
                  >
                    Front Lens
                  </button>
                </div>
              </div>

              {cameraMeta.devices.length > 0 && (
                <select
                  value={selectedCameraDeviceId}
                  onChange={(e) => onSelectCameraDevice(e.target.value)}
                  data-testid="sidebar-camera-device-select"
                  className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="" className="bg-[#0B0E14]">
                    Auto ({cameraFacingMode === 'environment' ? 'Rear' : 'Front'})
                  </option>
                  {cameraMeta.devices.map((dev) => (
                    <option key={dev.deviceId} value={dev.deviceId} className="bg-[#0B0E14]">
                      {dev.label}
                    </option>
                  ))}
                </select>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-400">Detection Confidence</span>
                  <span className="font-mono-tabular text-white">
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
                  className="w-full accent-[#1A73E8] h-1 cursor-pointer"
                />
                <label className="inline-flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={strictLiveness}
                    onChange={onToggleStrictLiveness}
                    className="rounded border-zinc-600 bg-transparent text-[#1A73E8]"
                  />
                  <span>Filter static posters &amp; billboards</span>
                </label>
              </div>

              {roadSummary.alerts.length > 0 && (
                <ul className="space-y-1.5 pt-1" aria-label="Active safety alerts">
                  {roadSummary.alerts.map((alert) => (
                    <li
                      key={alert.id}
                      className="p-2 rounded-lg border border-amber-500/30 bg-amber-950/30 text-xs flex items-start gap-2 text-amber-100"
                    >
                      {alert.severity === 'critical' ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                      )}
                      <span>{alert.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 4. Activity Log */}
            <section className="px-4 py-4 space-y-2">
              <h2 className="text-xs font-semibold text-zinc-200">Activity Log</h2>
              <ul className="divide-y divide-white/[0.06]">
                {tripLogs.slice(0, 12).map((entry) => (
                  <li key={entry.id} className="py-1.5 text-[11px] flex items-start justify-between gap-2">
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
                    <span className="font-mono-tabular text-zinc-600 shrink-0">
                      {entry.timestamp}
                    </span>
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
