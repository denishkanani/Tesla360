export type DrivingState = 'standby' | 'driving_active' | 'stop_and_wait' | 'arrived';

export type GearState = 'P' | 'R' | 'N' | 'D';

export type AccelerationState = 'idle' | 'accelerating' | 'cruising' | 'braking';

export interface AccelerationTelemetry {
  state: AccelerationState;
  mps2: number;
  label: string;
}

export type TrafficSignalState = 'green' | 'amber' | 'red' | 'off';

export type BuildingArchetype =
  | 'it_tower'
  | 'shop_complex'
  | 'apartment'
  | 'heritage'
  | 'hospital_civic'
  | 'mall_plaza';

export interface NearbyMapBuilding {
  placeId: string;
  name: string;
  primaryType: string;
  archetype: BuildingArchetype;
  location: LatLngLiteral;
}

export type BuildingPassStatus = 'approaching' | 'passing' | 'passed';

export interface TrackedMapBuilding extends NearbyMapBuilding {
  categoryLabel: string;
  side: 'left' | 'right';
  distanceMeters: number;
  alongTrackMeters: number;
  lateralMeters: number;
  status: BuildingPassStatus;
}

export interface PassedRoadRecord {
  id: string;
  roadName: string;
  neighborhood: string | null;
  city: string | null;
  passedAt: number;
  passedTimeLabel: string;
}

export interface PassedBuildingRecord {
  placeId: string;
  name: string;
  categoryLabel: string;
  archetype: BuildingArchetype;
  side: 'left' | 'right';
  distanceMeters: number;
  roadName: string | null;
  passedAt: number;
  passedTimeLabel: string;
}

export interface PassByTrackerState {
  currentRoadName: string | null;
  justPassedRoad: PassedRoadRecord | null;
  passedRoads: PassedRoadRecord[];
  trackedBuildings: TrackedMapBuilding[];
  passingNowBuilding: TrackedMapBuilding | null;
  justPassedBuilding: PassedBuildingRecord | null;
  passedBuildings: PassedBuildingRecord[];
  seenAheadIds: string[];
}

export type WeatherCondition = 'clear' | 'monsoon' | 'fog' | 'night';

export type DriveProfile = 'chill' | 'standard' | 'hurry';

export type CockpitViewTab = 'cockpit' | 'places' | 'log';

export type CockpitLayoutMode = 'split' | 'reality' | 'map' | 'camera' | 'parking';

export type CanonicalCameraPosition =
  | 'front_wide'
  | 'front_main'
  | 'front_tele'
  | 'rear_main'
  | 'left_pillar'
  | 'right_pillar'
  | 'left_repeater'
  | 'right_repeater'
  | 'cabin_interior';

export type LegacyCameraSlot = 'front' | 'rear' | 'left' | 'right';

export type CameraSlot = LegacyCameraSlot | CanonicalCameraPosition;

export type CameraFacingMode = 'environment' | 'user';

export type CameraConnectionStatus =
  | 'standby'
  | 'requesting'
  | 'live'
  | 'disconnected'
  | 'denied'
  | 'unavailable'
  | 'error';

export type GpsAccuracyTier = 'high' | 'moderate' | 'poor' | 'none';

export type VisionEngineSource =
  | 'standby'
  | 'browser_cv'
  | 'local_ai_hybrid'
  | 'fastapi_cv';

export type GpsSourceMode = 'waiting' | 'live_device' | 'manual_origin';

export type WorldRenderMode = 'auto_real' | 'live_objects_only' | 'map_corridor';

export type FloatingMiniMode = 'none' | 'camera' | '3d';

export interface SceneContextSummary {
  environmentType: 'live_objects' | 'urban_corridor' | 'open_road' | 'standby';
  label: string;
  detail: string;
  realObjectsCount: number;
  realBuildingsCount: number;
}

export interface TripComputerMetrics {
  tripDistanceMeters: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  driveSeconds: number;
  estimatedWhPerKm: number;
}

export interface IncidentSnapshot {
  id: string;
  capturedAt: string;
  timestampMs: number;
  roadName: string;
  speedKmh: number;
  visionSource: VisionEngineSource;
  summary: string;
  objectsCount: number;
  imageDataUrl: string | null;
}

export type DetectedObjectClass =
  | 'car'
  | 'motorcycle'
  | 'scooter'
  | 'bicycle'
  | 'bus'
  | 'truck'
  | 'pedestrian'
  | 'animal'
  | 'traffic_light'
  | 'stop_sign'
  | 'speed_limit_sign'
  | 'real_object'
  | 'unknown_object'
  | 'pothole'
  | 'speed_breaker'
  | 'waterlogging'
  | 'debris';

export type ResolutionPreset = '640x480' | '1280x720' | '1920x1080';
export type TargetFpsOption = 15 | 24 | 30;
export type LocalAiBackendType = 'auto' | 'webgpu' | 'webgl' | 'wasm' | 'cpu';
export type MovementDirectionLabel =
  | 'approaching'
  | 'receding'
  | 'crossing_left'
  | 'crossing_right'
  | 'stationary';

export interface CameraVisibilityEstimate {
  condition: 'clear' | 'haze_fog' | 'heavy_rain_fog' | 'low_light';
  visibilityScorePct: number;
  label: string;
  contrastScore: number;
  meanLuminance: number;
  disclaimer: string;
}

export interface BlindSpotZoneStatus {
  alertRangeMeters: number;
  leftBlocked: boolean;
  rightBlocked: boolean;
  leftNearestLabel: string | null;
  rightNearestLabel: string | null;
  leftNearestMeters: number | null;
  rightNearestMeters: number | null;
}

export type PersonAuthenticityStatus =
  | 'verified_real'
  | 'uncertain_static'
  | 'false_positive';

export type FeedRealityStatus =
  | 'real_live_camera'
  | 'standby_no_feed';

export interface PersonVerificationItem {
  id: string;
  label: string;
  confidence: number;
  distanceMeters: number;
  crossingRoad: boolean;
  status: PersonAuthenticityStatus;
  isReal: boolean;
  shortBadge: string;
  reason: string;
  trackedFrames: number;
  motionScore: number;
}

export interface RealityVerificationSummary {
  feedStatus: FeedRealityStatus;
  feedIsReal: boolean;
  feedHeadline: string;
  feedSubtext: string;
  realPeopleCount: number;
  uncertainStaticPeopleCount: number;
  falsePositivePeopleCount: number;
  totalPeopleDetected: number;
  peopleHeadline: string;
  peopleChecks: PersonVerificationItem[];
}

export interface DetectedPerceptionObject {
  id: string;
  className: DetectedObjectClass;
  label: string;
  confidence: number;
  bboxNorm: [number, number, number, number]; // [x, y, width, height] in 0..1
  laneIndex: -1 | 0 | 1; // -1 left, 0 ego lane, +1 right
  distanceMeters: number;
  relativeSpeedKmh: number; // negative = closing toward ego
  ttcSeconds: number | null;
  wrongSide: boolean;
  aggressiveWeave: boolean;
  riskLevel: 'nominal' | 'caution' | 'critical';
  cameraSlot: CameraSlot;
  source: 'live_cv';
  /** Continuous lateral road coordinate in meters (-5.4..+5.4) for crossing actors */
  lateralMeters?: number;
  /** True when a pedestrian is actively crossing across the roadway/crosswalk */
  crossingRoad?: boolean;
  /** Lateral movement direction (-1 = moving left, +1 = moving right) */
  crossingDirection?: -1 | 1;
  /** Signal aspect when className === 'traffic_light' */
  signalState?: TrafficSignalState;
  /** Parsed speed limit in km/h when className === 'speed_limit_sign' */
  speedLimitKmh?: number;
  /** Deterministic visual variant seed so actors never look like identical clones */
  appearanceSeed?: number;
  /** Consecutive frames tracked for real-vs-flicker person verification */
  trackedFrames?: number;
  /** Temporal bbox motion/stride score (0..1) used to distinguish real moving person vs static photo/poster */
  motionScore?: number;
  /** Pixel luminance variance inside ROI (0..1) for silhouette depth contrast */
  textureVariance?: number;
  /** Computed real-person vs static/false verification verdict */
  authenticity?: PersonAuthenticityStatus;
  /** Plain-language explanation for the verification verdict */
  authenticityReason?: string;
  /** Original raw class/region label for detected road objects */
  rawObjectLabel?: string;
  /** Persistent multi-frame object tracker ID (e.g., trk-1) */
  trackId?: string;
  /** 1-sigma propagated distance uncertainty in meters (±m) */
  distanceUncertaintyMeters?: number;
  /** 1-sigma propagated time-to-collision uncertainty in seconds (±s) */
  ttcUncertaintySeconds?: number | null;
  /** Whether the camera intrinsics were calibrated or using uncalibrated defaults */
  calibrationStatus?: 'calibrated' | 'uncalibrated_approx';
  /** Method used to estimate distance (e.g. pinhole_ground_plane_fusion or pinhole_height_prior) */
  distanceMethod?: string;
  /** Temporal confirmation state across consecutive frames */
  confirmationState?: 'tentative' | 'confirmed';
  /** True when the track is temporarily coasting through a brief 1-2 frame occlusion */
  occluded?: boolean;
  /** Elapsed time this track has been followed in milliseconds */
  trackingDurationMs?: number;
  /** Timestamp (ms) when this track was last observed */
  lastSeenAtMs?: number;
  /** Direction of object motion relative to ego camera frame */
  movementDirection?: MovementDirectionLabel;
  /** Estimated target speed in km/h (calibrated when available) */
  estimatedSpeedKmh?: number | null;
  /** Multi-frame tracking continuity confidence (0..1) */
  trackingConfidence?: number;
  /** Explicit depth estimation provenance */
  depthSource?: 'stereo_disparity' | 'pinhole_ground_plane_fusion' | 'pinhole_height_prior' | 'unavailable';
  /** Coarse RGB signature [0..1, 0..1, 0..1] for re-identification */
  colorSignature?: [number, number, number];
}

export interface SafetyAlert {
  id: string;
  severity: 'info' | 'caution' | 'critical';
  title: string;
  detail: string;
  source?: string;
  timestamp?: string;
  valid?: boolean;
}

export interface RoadConditionSummary {
  laneDetected: boolean;
  leftLaneOffsetMeters: number;
  rightLaneOffsetMeters: number;
  congestionLevel: 'free' | 'moderate' | 'jam';
  surfaceStatus: 'dry' | 'pothole_risk' | 'waterlogged' | 'speed_breaker';
  nearestLeadDistanceMeters: number | null;
  recommendedSafeDistanceMeters: number;
  safeDistanceOk: boolean;
  blindSpotLeftBlocked: boolean;
  blindSpotRightBlocked: boolean;
  signalState: TrafficSignalState | null;
  pedestrianCrossingActive: boolean;
  alerts: SafetyAlert[];
}

export type LaneChangeDirection = 'left' | 'right' | null;

export interface LaneChangeAdvisory {
  requestedDirection: LaneChangeDirection;
  leftLaneClear: boolean;
  rightLaneClear: boolean;
  leftBlockers: string[];
  rightBlockers: string[];
  effectiveShiftLane: -1 | 0 | 1;
  status: 'lane_keep' | 'advising_left' | 'advising_right' | 'blocked_left' | 'blocked_right';
  headline: string;
}

export interface LatLngLiteral {
  lat: number;
  lng: number;
}

export interface RealPlace {
  placeId: string;
  name: string;
  address: string;
  location: LatLngLiteral;
}

export interface TripWaypoint extends RealPlace {
  uid: string;
  kind: 'stop_and_wait' | 'destination';
  completed: boolean;
  waitDurationSec: number;
}

export interface GpsReading {
  lat: number;
  lng: number;
  altitudeMeters?: number | null;
  altitudeAccuracyMeters?: number | null;
  speedKmh: number;
  headingDeg: number | null;
  accuracyMeters: number | null;
  timestamp: number;
  source: 'gps' | 'preview';
}

export type GpsPermissionStatus =
  | 'initializing'
  | 'permission_required'
  | 'active'
  | 'stale'
  | 'disconnected'
  | 'denied'
  | 'unavailable'
  | 'poor_accuracy'
  | 'invalid_data';

export interface RouteLegSummary {
  distanceMeters: number;
  durationMillis: number;
}

export interface AlternateRouteOption {
  index: number;
  description: string;
  distanceMeters: number;
  durationMillis: number;
  staticDurationMillis: number | null;
  path?: LatLngLiteral[];
}

export interface RouteStepItem {
  id: string;
  instruction: string;
  roadName: string | null;
  maneuver: string | null;
  distanceMeters: number;
  staticDurationMillis: number | null;
  startLocation: LatLngLiteral | null;
  endLocation: LatLngLiteral | null;
  trafficLevel: TrafficDensityLevel | 'unknown';
}

export interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
  staticDurationMillis?: number | null;
  description?: string | null;
  alternates?: AlternateRouteOption[];
  steps?: RouteStepItem[];
  path: LatLngLiteral[];
  legs: RouteLegSummary[];
}

export interface LiveRoadContext {
  roadName: string | null;
  neighborhood: string | null;
  city: string | null;
  formattedAddress: string | null;
  nearbyLandmarks: string[];
  source: 'nominatim_osm' | 'google_geocoder' | 'unavailable';
  updatedAt: number | null;
}

export interface LiveNavigationProgress {
  remainingDistanceMeters: number | null;
  remainingDurationMillis: number | null;
  currentRoadFromRoute: string | null;
  nextStep: RouteStepItem | null;
  upcomingSteps: RouteStepItem[];
  distanceToNextTurnMeters: number | null;
  compassDirection: string | null;
  routeProgressRatio: number;
  offRouteMeters?: number | null;
}

export type TrafficDensityLevel = 'low' | 'medium' | 'heavy';

export type TrafficProvenanceLabel =
  | 'Camera-Estimated'
  | 'Historical'
  | 'Predicted'
  | 'Provider Live'
  | 'Traffic-Unverified';

export interface TrafficDensityStatus {
  level: TrafficDensityLevel;
  label: 'Low (Green)' | 'Moderate (Yellow)' | 'Heavy (Red)';
  delayRatio: number;
  nearbyVehiclesCount: number;
  nearbyPedestriansCount: number;
  crowdScore: number;
  crowdedAreaAlert: boolean;
  provenance?: TrafficProvenanceLabel;
}

export interface SmartEtaSummary {
  baseMinutes: number;
  adjustedMinutes: number;
  delayMinutes: number;
  etaClockText: string;
  factors: string[];
}

export interface PredictiveTrafficOutlook {
  currentHour: number;
  nextHourLabel: string;
  predictedLevel: TrafficDensityLevel;
  confidenceLabel: string;
  summary: string;
}

export interface SmartRouteRecommendation {
  badge: 'Safest & Smoothest' | 'Caution: Road Hazards' | 'Heavy Congestion' | 'Alternate Faster/Clearer';
  headline: string;
  detail: string;
  hasAlternateSavings: boolean;
  alternateSavingsMin: number;
  provenance?: TrafficProvenanceLabel;
}

export interface SpeedAdvisory {
  advisoryMaxKmh: number;
  baseUrbanCapKmh: number;
  factors: string[];
  status: 'nominal' | 'caution' | 'over_advisory';
}

export interface PersonalizedPreferences {
  driveProfile: DriveProfile;
  autoActivateOnMotion: boolean;
  autoResumeFromWait: boolean;
  showTrafficLayer: boolean;
  favoritePlaces: RealPlace[];
  recentPlaces: RealPlace[];
  placeVisitCounts: Record<string, number>;
  /** Learned hourly congestion ratio (0..2.5) keyed by corridorKey -> hour(0..23) */
  corridorCongestionHistory?: Record<string, Record<number, { avgRatio: number; samples: number }>>;
}

export interface TripLogEntry {
  id: string;
  timestamp: string;
  category: 'driving' | 'wait' | 'route' | 'gps' | 'speed' | 'perception';
  severity: 'info' | 'warning' | 'active';
  message: string;
}
