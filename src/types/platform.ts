import type { LatLngLiteral, WeatherCondition } from './trip';

export type VehicleBodyStyle = 'sedan' | 'suv' | 'coupe' | 'truck';

export type VehiclePriceStatus =
  | 'official_india_ex_showroom'
  | 'estimated_import_inr'
  | 'illustrative_global_ref';

export type VehicleIndiaAvailability =
  | 'available_india'
  | 'import_only_not_launched';

export interface VehicleSpec {
  id: string;
  make: string;
  model: string;
  trim: string;
  year: number;
  bodyStyle: VehicleBodyStyle;
  priceInrLakhs: number;
  priceUsd: number;
  priceStatus: VehiclePriceStatus;
  availabilityIndia: VehicleIndiaAvailability;
  specSourceName: string;
  specSourceUrl: string;
  verifiedDate: string;
  rangeTestCycle: string;
  glbModelUrl?: string | null;
  wltpRangeKm: number;
  realWorldRangeKm: number;
  batteryKwh: number;
  peakChargeKw: number;
  zeroToHundredSec: number;
  topSpeedKmh: number;
  powerHp: number;
  drivetrain: 'RWD' | 'AWD' | 'Tri-Motor AWD';
  adasLevel: string;
  autopilotFeatures: string[];
  defaultColorHex: string;
  efficiencyWhPerKm: number;
  summary: string;
  viewsCount: number;
  isFeatured: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface PlatformUser {
  id: string;
  email: string;
  name: string;
  role: 'customer' | 'admin';
}

export interface SavedComparison {
  id: string;
  userId: string;
  title: string;
  vehicleIds: string[];
  notes: string;
  createdAt: string;
}

export interface PlatformSettings {
  heroHeadline: string;
  electricityRateInrPerKwh: number;
  featuredVehicleId: string;
  announcement: string;
}

export interface EvConnectorAvailability {
  type: string;
  maxChargeRateKw: number | null;
  count: number;
  availableCount: number | null;
  outOfServiceCount: number | null;
  availabilityLastUpdateTime: string | null;
}

export interface EvChargingStation {
  placeId: string;
  name: string;
  address: string;
  location: LatLngLiteral;
  distanceMeters: number;
  rating: number | null;
  ratingCount: number;
  connectorSummary: string;
  connectors: EvConnectorAvailability[];
  totalConnectorCount: number | null;
  availableConnectorCount: number | null;
  maxPowerKw: number | null;
  availabilityLastUpdateTime: string | null;
  businessStatus: string | null;
  providerDataVerified: boolean;
  openNow: boolean | null;
}

export interface EvDriveLog {
  id: string;
  vehicleId: string;
  distanceKm: number;
  energyConsumedKwh: number;
  actualWhPerKm: number;
  predictedWhPerKm: number;
  avgSpeedKmh: number;
  ambientTempC: number;
  terrain: 'flat' | 'city_traffic' | 'hilly' | 'highway';
  weather: WeatherCondition;
  hvacOn: boolean;
  notes: string;
  recordedAt: string;
}

export interface RangeCalibrationMetrics {
  sampleCount: number;
  maeWhPerKm: number;
  rmseWhPerKm: number;
  mapePct: number;
  residualStdWhPerKm: number;
  biasMultiplier: number;
}

export interface RangePredictionInput {
  batteryKwh: number;
  efficiencyWhPerKm: number;
  batteryPct: number;
  speedKmh: number;
  weather: WeatherCondition;
  ambientTempC: number;
  hvacOn: boolean;
  terrain: 'flat' | 'city_traffic' | 'hilly' | 'highway';
  payloadKg: number;
}

export interface RangeFactorDelta {
  label: string;
  deltaKm: number;
  impact: 'positive' | 'neutral' | 'negative';
}

export interface RangePredictionResult {
  estimatedRangeKm: number;
  rangeLowKm: number;
  rangeHighKm: number;
  confidenceLevelPct: number;
  safeArrivalRangeKm: number;
  effectiveWhPerKm: number;
  usableKwh: number;
  estimatedChargeCostInr: number;
  efficiencyRating: 'Optimal' | 'Balanced' | 'High Draw';
  modelMode: 'rule_based_physics' | 'telemetry_calibrated';
  modelDisclaimer: string;
  calibrationMetrics: RangeCalibrationMetrics | null;
  factorBreakdown: RangeFactorDelta[];
  chargingAdvice: string;
}

export interface MaintenanceInput {
  odometerKm: number;
  vehicleAgeMonths: number;
  drivingStyle: 'chill' | 'standard' | 'spirited';
  climate: 'temperate' | 'hot_humid' | 'monsoon_dusty' | 'cold';
  batterySohPct: number;
  regenBrakingLevel: 'high' | 'standard';
  lastServiceKm: number;
}

export interface MaintenanceComponentForecast {
  component: string;
  remainingLifePct: number;
  remainingKm: number;
  status: 'healthy' | 'monitor' | 'service_due';
  recommendation: string;
  estimatedCostInr: number;
}

export interface MaintenancePredictionResult {
  healthScore: number;
  riskTier: 'Healthy' | 'Service Soon' | 'Action Required';
  nextServiceInKm: number;
  estimatedNextServiceCostInr: number;
  modelBasis: string;
  varianceNote: string;
  components: MaintenanceComponentForecast[];
}

export interface ComparisonCategoryWinner {
  metric: string;
  winnerId: string;
  winnerLabel: string;
  bestValueLabel: string;
}

export interface AnalyticsSnapshot {
  kpis: {
    totalVehicles: number;
    totalViews: number;
    totalFavorites: number;
    totalComparisons: number;
    totalUsers: number;
    totalAdvisorQueries: number;
  };
  vehicleInterest: Array<{
    id: string;
    name: string;
    views: number;
    favorites: number;
    rangeKm: number;
    priceLakhs: number;
    efficiencyWh: number;
  }>;
  bodyStyleTrends: Array<{
    bodyStyle: string;
    models: number;
    avgRangeKm: number;
    views: number;
  }>;
  recentEvents: Array<{
    id: number;
    event_type: string;
    vehicle_id: string | null;
    detail: string;
    created_at: string;
  }>;
}

export interface ApiDocsSnapshot {
  openapi: string;
  info: { title: string; version: string; description: string };
  endpoints: Array<{ method: string; path: string; auth: string; summary: string }>;
}

export interface VehicleHealthReport {
  id: string;
  vehicleId: string;
  vehicleName: string;
  telemetrySource: 'simulated' | 'manual_override' | 'live_bridge';
  sohPct: number;
  batteryPct: number;
  batteryTempC: number;
  motorTempC: number;
  avgTirePsi: number;
  estimatedRangeKm: number;
  drivingEfficiencyIndex: number;
  activeFaultCodes: string[];
  summary: string;
  createdAt: string;
}

export interface CanSecurityIncident {
  id: string;
  scenarioId: string;
  attackLabel: string;
  threatScore: number;
  status: string;
  busLoadPct: number;
  flaggedFrameCount: number;
  alertsSummary: string;
  syntheticOnly: boolean;
  createdAt: string;
}

export type HubSectionTab =
  | 'discover'
  | 'assistant'
  | 'range_health'
  | 'compare'
  | 'chargers'
  | 'customer'
  | 'analytics_admin';

export type WorkspaceMode = 'cockpit' | 'intelligence' | 'lab' | 'hub';
