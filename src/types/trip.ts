export type DrivingState = 'standby' | 'driving_active' | 'stop_and_wait' | 'arrived';

export type GearState = 'P' | 'R' | 'N' | 'D';

export type WeatherCondition = 'clear' | 'monsoon' | 'fog' | 'night';

export type DriveProfile = 'chill' | 'standard' | 'hurry';

export type CockpitViewTab = 'cockpit' | 'places' | 'log';

export type CockpitLayoutMode = 'split' | 'reality' | 'map' | 'camera' | 'parking';

export type CameraSlot = 'front' | 'rear' | 'left' | 'right';

export type VisionEngineSource =
  | 'standby'
  | 'browser_tfjs'
  | 'fastapi_yolo'
  | 'prototype_test';

export type GpsSourceMode = 'waiting' | 'live_device' | 'manual_origin' | 'route_preview';

export type DetectedObjectClass =
  | 'car'
  | 'motorcycle'
  | 'bicycle'
  | 'bus'
  | 'truck'
  | 'pedestrian'
  | 'animal'
  | 'traffic_light'
  | 'pothole'
  | 'speed_breaker'
  | 'waterlogging'
  | 'debris';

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
  source: 'live_ai' | 'prototype_test';
}

export interface SafetyAlert {
  id: string;
  severity: 'info' | 'caution' | 'critical';
  title: string;
  detail: string;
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
  speedKmh: number;
  headingDeg: number | null;
  accuracyMeters: number | null;
  timestamp: number;
  source: 'gps' | 'preview';
}

export type GpsPermissionStatus = 'initializing' | 'active' | 'denied' | 'unavailable';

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
  trafficLevel: TrafficDensityLevel;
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
  source: 'google_geocoder' | 'unavailable';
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
}

export type TrafficDensityLevel = 'low' | 'medium' | 'heavy';

export interface TrafficDensityStatus {
  level: TrafficDensityLevel;
  label: 'Low (Green)' | 'Moderate (Yellow)' | 'Heavy (Red)';
  delayRatio: number;
  nearbyVehiclesCount: number;
  nearbyPedestriansCount: number;
  crowdScore: number;
  crowdedAreaAlert: boolean;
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
