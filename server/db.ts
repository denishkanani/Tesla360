import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { getAnprRetentionHours } from './anprSecurity.ts';

export type VehiclePriceStatus =
  | 'official_india_ex_showroom'
  | 'estimated_import_inr'
  | 'illustrative_global_ref';

export type VehicleIndiaAvailability =
  | 'available_india'
  | 'import_only_not_launched';

export interface VehicleRecord {
  id: string;
  make: string;
  model: string;
  trim: string;
  year: number;
  bodyStyle: 'sedan' | 'suv' | 'coupe' | 'truck';
  priceInrLakhs: number;
  priceUsd: number;
  priceStatus: VehiclePriceStatus;
  availabilityIndia: VehicleIndiaAvailability;
  specSourceName: string;
  specSourceUrl: string;
  verifiedDate: string;
  rangeTestCycle: string;
  glbModelUrl: string | null;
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
  createdAt: string;
  updatedAt: string;
}

export interface EvDriveLogRecord {
  id: string;
  vehicleId: string;
  distanceKm: number;
  energyConsumedKwh: number;
  actualWhPerKm: number;
  predictedWhPerKm: number;
  avgSpeedKmh: number;
  ambientTempC: number;
  terrain: 'flat' | 'city_traffic' | 'hilly' | 'highway';
  weather: 'clear' | 'monsoon' | 'fog' | 'night';
  hvacOn: boolean;
  notes: string;
  recordedAt: string;
}

export interface VehicleHealthReportRecord {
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

export interface RoadQualityReportRecord {
  id: string;
  roadName: string;
  city: string;
  lat: number;
  lng: number;
  damageType: 'pothole' | 'alligator_crack' | 'rutting' | 'waterlogging' | 'broken_edge' | 'unmarked_speed_breaker';
  depthCm: number;
  areaSqM: number;
  trafficVolume: 'low' | 'medium' | 'high' | 'arterial';
  monsoonActive: boolean;
  severityScore: number;
  severityTier: 'low' | 'moderate' | 'high' | 'critical';
  priorityCode: 'P1' | 'P2' | 'P3' | 'P4';
  priorityLabel: string;
  estimatedIriMPerKm: number;
  estimatedRepairInr: number;
  source: 'camera_cv' | 'field_survey' | 'simulated_sample';
  notes: string;
  createdAt: string;
}

export interface CanSecurityIncidentRecord {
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

export interface UserRow {
  id: string;
  email: string;
  name: string;
  role: 'customer' | 'admin';
  passwordHash: string;
  createdAt: string;
}

export interface ComparisonRecord {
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

export interface AnprAuditLogRecord {
  id: string;
  privacyToken: string;
  maskedPlate: string;
  stateCode: string | null;
  formatType: string;
  confidence: number;
  cameraSlot: string;
  createdAt: string;
}

const DB_PATH = path.resolve(
  process.cwd(),
  process.env.TESLA360_DB_PATH || 'tesla360_platform.db'
);

let dbInstance: DatabaseSync | null = null;

const SEED_VEHICLES: Array<Omit<VehicleRecord, 'viewsCount' | 'createdAt' | 'updatedAt'>> = [
  {
    id: 'tesla-model-3-highland-lr',
    make: 'Tesla',
    model: 'Model 3 Highland',
    trim: 'Long Range AWD',
    year: 2025,
    bodyStyle: 'sedan',
    priceInrLakhs: 56.5,
    priceUsd: 47490,
    priceStatus: 'estimated_import_inr',
    availabilityIndia: 'import_only_not_launched',
    specSourceName: 'Tesla Europe / US Official Specs',
    specSourceUrl: 'https://www.tesla.com/model3',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'WLTP',
    glbModelUrl: null,
    wltpRangeKm: 629,
    realWorldRangeKm: 548,
    batteryKwh: 78.1,
    peakChargeKw: 250,
    zeroToHundredSec: 4.4,
    topSpeedKmh: 201,
    powerHp: 498,
    drivetrain: 'AWD',
    adasLevel: 'Autopilot / FSD (Supervised) Hardware 4',
    autopilotFeatures: [
      '360° Vision Occupancy Network',
      'Auto Lane Change & Navigate on Autopilot',
      'Acoustic 360° Glass Cabin',
      'Ventilated Front Seats + Rear 8" Display',
    ],
    defaultColorHex: '#E5E7EB',
    efficiencyWhPerKm: 138,
    summary:
      'Global reference EV sedan (not officially launched in India; INR price is an illustrative import estimate based on US/EU pricing).',
    isFeatured: true,
  },
  {
    id: 'tesla-model-y-juniper-perf',
    make: 'Tesla',
    model: 'Model Y',
    trim: 'Long Range / Performance AWD Ref',
    year: 2025,
    bodyStyle: 'suv',
    priceInrLakhs: 64.9,
    priceUsd: 52490,
    priceStatus: 'estimated_import_inr',
    availabilityIndia: 'import_only_not_launched',
    specSourceName: 'Tesla Official Specs',
    specSourceUrl: 'https://www.tesla.com/modely',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'WLTP',
    glbModelUrl: null,
    wltpRangeKm: 568,
    realWorldRangeKm: 495,
    batteryKwh: 81.0,
    peakChargeKw: 250,
    zeroToHundredSec: 3.7,
    topSpeedKmh: 250,
    powerHp: 534,
    drivetrain: 'AWD',
    adasLevel: 'Autopilot / FSD (Supervised) Hardware 4',
    autopilotFeatures: [
      'Adaptive Damping Suspension',
      '360° Camera Blind-Spot & Sentry Mode',
      'Panoramic UV-Shielded Glass Roof',
      '2,158L Versatile Cargo Volume',
    ],
    defaultColorHex: '#C81E2B',
    efficiencyWhPerKm: 158,
    summary:
      'Mid-size global electric SUV reference configuration (not officially sold in India; INR figure is an illustrative import estimate).',
    isFeatured: true,
  },
  {
    id: 'tesla-model-s-plaid',
    make: 'Tesla',
    model: 'Model S',
    trim: 'Plaid Tri-Motor',
    year: 2025,
    bodyStyle: 'coupe',
    priceInrLakhs: 118.0,
    priceUsd: 89990,
    priceStatus: 'illustrative_global_ref',
    availabilityIndia: 'import_only_not_launched',
    specSourceName: 'Tesla US Official Specs',
    specSourceUrl: 'https://www.tesla.com/models',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'WLTP',
    glbModelUrl: null,
    wltpRangeKm: 600,
    realWorldRangeKm: 535,
    batteryKwh: 100.0,
    peakChargeKw: 250,
    zeroToHundredSec: 2.1,
    topSpeedKmh: 322,
    powerHp: 1020,
    drivetrain: 'Tri-Motor AWD',
    adasLevel: 'Autopilot / FSD (Supervised) Hardware 4',
    autopilotFeatures: [
      'Tri-Motor Carbon-Sleeved Rotors',
      'Adaptive Air Suspension with Predictive Road Scan',
      '17" Tiltable Cinematic Display',
      'Active Road Noise Cancellation',
    ],
    defaultColorHex: '#1D4ED8',
    efficiencyWhPerKm: 175,
    summary:
      'Global flagship grand-touring EV reference (LHD global configuration; not officially launched in India, INR price is illustrative).',
    isFeatured: true,
  },
  {
    id: 'tesla-cybertruck-awd',
    make: 'Tesla',
    model: 'Cybertruck',
    trim: 'Dual Motor AWD',
    year: 2025,
    bodyStyle: 'truck',
    priceInrLakhs: 98.5,
    priceUsd: 79990,
    priceStatus: 'illustrative_global_ref',
    availabilityIndia: 'import_only_not_launched',
    specSourceName: 'Tesla US Official Specs',
    specSourceUrl: 'https://www.tesla.com/cybertruck',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'EPA',
    glbModelUrl: null,
    wltpRangeKm: 547,
    realWorldRangeKm: 470,
    batteryKwh: 123.0,
    peakChargeKw: 325,
    zeroToHundredSec: 4.3,
    topSpeedKmh: 180,
    powerHp: 600,
    drivetrain: 'AWD',
    adasLevel: 'Autopilot + Steer-by-Wire',
    autopilotFeatures: [
      '48V Architecture & Rear-Wheel Steering',
      '30X Cold-Rolled Stainless Exoskeleton',
      'Powershare 11.5 kW Vehicle-to-Home Backup',
      '406mm Adaptive Ground Clearance',
    ],
    defaultColorHex: '#94A3B8',
    efficiencyWhPerKm: 242,
    summary:
      'North America 800V electric pickup reference (not homologated or sold in India; INR price is illustrative only).',
    isFeatured: false,
  },
  {
    id: 'mahindra-xev-9e-pack3',
    make: 'Mahindra',
    model: 'XEV 9e',
    trim: 'Pack Three 79 kWh',
    year: 2025,
    bodyStyle: 'suv',
    priceInrLakhs: 30.5,
    priceUsd: 36500,
    priceStatus: 'official_india_ex_showroom',
    availabilityIndia: 'available_india',
    specSourceName: 'Mahindra Electric SUVs India',
    specSourceUrl: 'https://www.mahindraelectricsuv.com/esuv/xev-9e/MX9E.html',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'MIDC (ARAI)',
    glbModelUrl: null,
    wltpRangeKm: 656,
    realWorldRangeKm: 515,
    batteryKwh: 79.0,
    peakChargeKw: 175,
    zeroToHundredSec: 6.8,
    topSpeedKmh: 200,
    powerHp: 282,
    drivetrain: 'RWD',
    adasLevel: 'Level 2+ ADAS (5 Radars + Vision)',
    autopilotFeatures: [
      'Indian Urban Pedestrian & Obstacle Detection',
      'Coast-to-Coast Triple 12.3" Displays',
      'AR Heads-Up Display & Auto Park',
      '20–80% DC Fast Charge in 20 Minutes',
    ],
    defaultColorHex: '#0F766E',
    efficiencyWhPerKm: 152,
    summary:
      'Officially launched India-engineered INGLO electric coupe-SUV with official ex-showroom pricing and 656 km MIDC certified range.',
    isFeatured: true,
  },
  {
    id: 'tata-curvv-ev-empowered',
    make: 'Tata',
    model: 'Curvv.ev',
    trim: 'Empowered+ A 55',
    year: 2025,
    bodyStyle: 'suv',
    priceInrLakhs: 21.99,
    priceUsd: 26400,
    priceStatus: 'official_india_ex_showroom',
    availabilityIndia: 'available_india',
    specSourceName: 'Tata.ev Official India',
    specSourceUrl: 'https://ev.tatamotors.com/curvv/ev.html',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'MIDC (ARAI)',
    glbModelUrl: null,
    wltpRangeKm: 502,
    realWorldRangeKm: 410,
    batteryKwh: 55.0,
    peakChargeKw: 70,
    zeroToHundredSec: 8.6,
    topSpeedKmh: 160,
    powerHp: 165,
    drivetrain: 'RWD',
    adasLevel: 'Level 2 ADAS (20 Safety Features)',
    autopilotFeatures: [
      'Vehicle-to-Load (V2L) & Vehicle-to-Vehicle',
      '360° Surround View Camera & Blind Spot Monitor',
      'IP67 Waterproof Battery Pack for Indian Monsoons',
      'Arcade.ev & Multi-Mode Regen Paddles',
    ],
    defaultColorHex: '#E2E8F0',
    efficiencyWhPerKm: 134,
    summary:
      'Officially launched Indian coupe SUV on the acti.ev platform with ₹21.99L ex-showroom pricing and 502 km MIDC certified range.',
    isFeatured: false,
  },
  {
    id: 'hyundai-ioniq-5-awd',
    make: 'Hyundai',
    model: 'IONIQ 5',
    trim: 'RWD 72.6 kWh India Spec',
    year: 2025,
    bodyStyle: 'suv',
    priceInrLakhs: 46.05,
    priceUsd: 55000,
    priceStatus: 'official_india_ex_showroom',
    availabilityIndia: 'available_india',
    specSourceName: 'Hyundai Motor India',
    specSourceUrl: 'https://www.hyundai.com/in/en/find-a-car/ioniq5/highlights',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'ARAI',
    glbModelUrl: null,
    wltpRangeKm: 631,
    realWorldRangeKm: 500,
    batteryKwh: 72.6,
    peakChargeKw: 235,
    zeroToHundredSec: 7.6,
    topSpeedKmh: 185,
    powerHp: 214,
    drivetrain: 'RWD',
    adasLevel: 'Hyundai SmartSense Level 2 ADAS',
    autopilotFeatures: [
      '800V Ultra-Fast Charging (10–80% in 18 min on 350 kW)',
      'Sliding Universal Island Console',
      'Zero-Gravity Relaxation Driver Seat',
      '3.6 kW Interior & Exterior V2L Power',
    ],
    defaultColorHex: '#334155',
    efficiencyWhPerKm: 146,
    summary:
      'Officially sold India CKD specification featuring 800V ultra-fast charging, 72.6 kWh battery, and 631 km ARAI certified range.',
    isFeatured: false,
  },
  {
    id: 'byd-seal-excellence',
    make: 'BYD',
    model: 'Seal',
    trim: 'Performance AWD',
    year: 2025,
    bodyStyle: 'sedan',
    priceInrLakhs: 53.0,
    priceUsd: 63500,
    priceStatus: 'official_india_ex_showroom',
    availabilityIndia: 'available_india',
    specSourceName: 'BYD India Official',
    specSourceUrl: 'https://bydautoindia.com/bydseal',
    verifiedDate: '2025-05-01',
    rangeTestCycle: 'NEDC / WLTP Ref',
    glbModelUrl: null,
    wltpRangeKm: 580,
    realWorldRangeKm: 505,
    batteryKwh: 82.56,
    peakChargeKw: 150,
    zeroToHundredSec: 3.8,
    topSpeedKmh: 180,
    powerHp: 523,
    drivetrain: 'AWD',
    adasLevel: 'DiPilot Level 2 ADAS',
    autopilotFeatures: [
      'Cell-to-Body (CTB) Blade LFP Battery',
      'iTAC Intelligent Torque Adaptation Control',
      '15.6" Rotating Center Infotainment',
      'Head-Up Display & 360° Holographic View',
    ],
    defaultColorHex: '#0284C7',
    efficiencyWhPerKm: 155,
    summary:
      'Officially sold in India with ex-showroom pricing, Cell-to-Body Blade LFP battery, and 523 hp dual-motor AWD acceleration.',
    isFeatured: false,
  },
];

function ensureVehicleProvenanceColumns(db: DatabaseSync): void {
  const cols = db.prepare('PRAGMA table_info(vehicles)').all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));

  const migrations: Array<[string, string]> = [
    ['price_status', "TEXT NOT NULL DEFAULT 'estimated_import_inr'"],
    ['availability_india', "TEXT NOT NULL DEFAULT 'import_only_not_launched'"],
    ['spec_source_name', "TEXT NOT NULL DEFAULT 'Manufacturer Specifications'"],
    ['spec_source_url', "TEXT NOT NULL DEFAULT ''"],
    ['verified_date', "TEXT NOT NULL DEFAULT '2025-05-01'"],
    ['range_test_cycle', "TEXT NOT NULL DEFAULT 'WLTP'"],
    ['glb_model_url', 'TEXT'],
  ];

  for (const [colName, colDef] of migrations) {
    if (!existing.has(colName)) {
      db.exec(`ALTER TABLE vehicles ADD COLUMN ${colName} ${colDef};`);
    }
  }

  // Backfill verified metadata on seeded vehicles when upgrading an existing database
  const backfill = db.prepare(`
    UPDATE vehicles
    SET price_status = ?,
        availability_india = ?,
        spec_source_name = ?,
        spec_source_url = ?,
        verified_date = ?,
        range_test_cycle = ?,
        year = ?,
        trim = ?,
        drivetrain = ?,
        power_hp = ?,
        zero_to_hundred_sec = ?,
        summary = ?
    WHERE id = ? AND (spec_source_url = '' OR spec_source_url IS NULL)
  `);

  for (const v of SEED_VEHICLES) {
    backfill.run(
      v.priceStatus,
      v.availabilityIndia,
      v.specSourceName,
      v.specSourceUrl,
      v.verifiedDate,
      v.rangeTestCycle,
      v.year,
      v.trim,
      v.drivetrain,
      v.powerHp,
      v.zeroToHundredSec,
      v.summary,
      v.id
    );
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      make TEXT NOT NULL,
      model TEXT NOT NULL,
      trim TEXT NOT NULL,
      year INTEGER NOT NULL,
      body_style TEXT NOT NULL,
      price_inr_lakhs REAL NOT NULL,
      price_usd REAL NOT NULL,
      price_status TEXT NOT NULL DEFAULT 'estimated_import_inr',
      availability_india TEXT NOT NULL DEFAULT 'import_only_not_launched',
      spec_source_name TEXT NOT NULL DEFAULT 'Manufacturer Specifications',
      spec_source_url TEXT NOT NULL DEFAULT '',
      verified_date TEXT NOT NULL DEFAULT '2025-05-01',
      range_test_cycle TEXT NOT NULL DEFAULT 'WLTP',
      glb_model_url TEXT,
      wltp_range_km INTEGER NOT NULL,
      real_world_range_km INTEGER NOT NULL,
      battery_kwh REAL NOT NULL,
      peak_charge_kw INTEGER NOT NULL,
      zero_to_hundred_sec REAL NOT NULL,
      top_speed_kmh INTEGER NOT NULL,
      power_hp INTEGER NOT NULL,
      drivetrain TEXT NOT NULL,
      adas_level TEXT NOT NULL,
      autopilot_features_json TEXT NOT NULL,
      default_color_hex TEXT NOT NULL,
      efficiency_wh_per_km INTEGER NOT NULL,
      summary TEXT NOT NULL,
      views_count INTEGER NOT NULL DEFAULT 12,
      is_featured INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ev_drive_logs (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL,
      distance_km REAL NOT NULL,
      energy_consumed_kwh REAL NOT NULL,
      actual_wh_per_km REAL NOT NULL,
      predicted_wh_per_km REAL NOT NULL,
      avg_speed_kmh REAL NOT NULL,
      ambient_temp_c REAL NOT NULL,
      terrain TEXT NOT NULL,
      weather TEXT NOT NULL,
      hvac_on INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_health_reports (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL,
      vehicle_name TEXT NOT NULL,
      telemetry_source TEXT NOT NULL DEFAULT 'simulated',
      soh_pct REAL NOT NULL,
      battery_pct REAL NOT NULL,
      battery_temp_c REAL NOT NULL,
      motor_temp_c REAL NOT NULL,
      avg_tire_psi REAL NOT NULL,
      estimated_range_km INTEGER NOT NULL,
      driving_efficiency_index INTEGER NOT NULL,
      active_fault_codes_json TEXT NOT NULL DEFAULT '[]',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS road_quality_reports (
      id TEXT PRIMARY KEY,
      road_name TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Bengaluru',
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      damage_type TEXT NOT NULL,
      depth_cm REAL NOT NULL,
      area_sqm REAL NOT NULL,
      traffic_volume TEXT NOT NULL DEFAULT 'high',
      monsoon_active INTEGER NOT NULL DEFAULT 0,
      severity_score INTEGER NOT NULL,
      severity_tier TEXT NOT NULL,
      priority_code TEXT NOT NULL,
      priority_label TEXT NOT NULL,
      estimated_iri REAL NOT NULL,
      estimated_repair_inr INTEGER NOT NULL,
      source TEXT NOT NULL DEFAULT 'field_survey',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS can_security_incidents (
      id TEXT PRIMARY KEY,
      scenario_id TEXT NOT NULL,
      attack_label TEXT NOT NULL,
      threat_score INTEGER NOT NULL,
      status TEXT NOT NULL,
      bus_load_pct INTEGER NOT NULL,
      flagged_frame_count INTEGER NOT NULL,
      alerts_summary TEXT NOT NULL DEFAULT '',
      synthetic_only INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_claim (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      password_hash TEXT NOT NULL,
      claimed_by_email TEXT NOT NULL,
      claimed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS favorites (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      vehicle_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, vehicle_id)
    );

    CREATE TABLE IF NOT EXISTS comparisons (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      vehicle_ids_json TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analytics_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      vehicle_id TEXT,
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS anpr_audit_logs (
      id TEXT PRIMARY KEY,
      privacy_token TEXT NOT NULL,
      masked_plate TEXT NOT NULL,
      state_code TEXT,
      format_type TEXT NOT NULL DEFAULT 'unknown',
      confidence REAL NOT NULL DEFAULT 0,
      camera_slot TEXT NOT NULL DEFAULT 'front_center',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_favorites_user_id ON favorites(user_id);
    CREATE INDEX IF NOT EXISTS idx_comparisons_user_id ON comparisons(user_id);
    CREATE INDEX IF NOT EXISTS idx_drive_logs_vehicle_recorded ON ev_drive_logs(vehicle_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_health_reports_vehicle_created ON vehicle_health_reports(vehicle_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_road_quality_severity_created ON road_quality_reports(severity_score, created_at);
    CREATE INDEX IF NOT EXISTS idx_can_incidents_created ON can_security_incidents(created_at);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_type_created ON analytics_events(event_type, created_at);
    CREATE INDEX IF NOT EXISTS idx_anpr_audit_created ON anpr_audit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_anpr_audit_token ON anpr_audit_logs(privacy_token);
  `);

  ensureVehicleProvenanceColumns(db);

  const rqCount = db.prepare('SELECT COUNT(*) as cnt FROM road_quality_reports').get() as { cnt: number };
  if (rqCount.cnt === 0) {
    const now = new Date().toISOString();
    const seedRq = db.prepare(`
      INSERT INTO road_quality_reports (
        id, road_name, city, lat, lng, damage_type, depth_cm, area_sqm,
        traffic_volume, monsoon_active, severity_score, severity_tier,
        priority_code, priority_label, estimated_iri, estimated_repair_inr,
        source, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const sampleCorridor = [
      ['rq-seed-1', 'Outer Ring Rd · Bellandur Ecospace', 'Bengaluru', 12.9279, 77.6762, 'pothole', 11.5, 1.9, 'arterial', 1, 96, 'critical', 'P1', 'P1 · Urgent Dispatch (24–48h)', 10.9, 20100, 'simulated_sample', 'Illustrative sample pin · deep asphalt crater near service lane merge'],
      ['rq-seed-2', 'Old Airport Rd · HAL Underpass', 'Bengaluru', 12.9592, 77.6654, 'waterlogging', 8.0, 6.5, 'arterial', 1, 92, 'critical', 'P1', 'P1 · Urgent Dispatch (24–48h)', 10.6, 55300, 'simulated_sample', 'Illustrative sample pin · clogged storm drain ponding during rain'],
      ['rq-seed-3', '100 Feet Rd · Indiranagar 12th Main', 'Bengaluru', 12.9718, 77.6412, 'alligator_crack', 3.2, 4.2, 'high', 0, 59, 'high', 'P2', 'P2 · Priority Patching (7d)', 7.5, 15400, 'simulated_sample', 'Illustrative sample pin · fatigue cracking along bus lane wheel track'],
      ['rq-seed-4', 'Mahatma Gandhi Rd · Trinity Circle', 'Bengaluru', 12.9746, 77.6175, 'unmarked_speed_breaker', 9.0, 3.0, 'high', 0, 66, 'high', 'P2', 'P2 · Priority Patching (7d)', 8.2, 18200, 'simulated_sample', 'Illustrative sample pin · faded paint on high-profile hump'],
      ['rq-seed-5', 'Residency Rd · Richmond Junction', 'Bengaluru', 12.9688, 77.6032, 'rutting', 2.8, 2.4, 'medium', 0, 42, 'moderate', 'P3', 'P3 · Scheduled Resurfacing (30d)', 6.0, 11900, 'simulated_sample', 'Illustrative sample pin · longitudinal thermal rutting'],
    ];
    for (const s of sampleCorridor) {
      seedRq.run(...s, now);
    }
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM vehicles').get() as { cnt: number };
  if (countRow.cnt === 0) {
    const now = new Date().toISOString();
    const insert = db.prepare(`
      INSERT INTO vehicles (
        id, make, model, trim, year, body_style, price_inr_lakhs, price_usd,
        price_status, availability_india, spec_source_name, spec_source_url, verified_date, range_test_cycle, glb_model_url,
        wltp_range_km, real_world_range_km, battery_kwh, peak_charge_kw,
        zero_to_hundred_sec, top_speed_kmh, power_hp, drivetrain, adas_level,
        autopilot_features_json, default_color_hex, efficiency_wh_per_km,
        summary, views_count, is_featured, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    SEED_VEHICLES.forEach((v, idx) => {
      insert.run(
        v.id,
        v.make,
        v.model,
        v.trim,
        v.year,
        v.bodyStyle,
        v.priceInrLakhs,
        v.priceUsd,
        v.priceStatus,
        v.availabilityIndia,
        v.specSourceName,
        v.specSourceUrl,
        v.verifiedDate,
        v.rangeTestCycle,
        v.glbModelUrl,
        v.wltpRangeKm,
        v.realWorldRangeKm,
        v.batteryKwh,
        v.peakChargeKw,
        v.zeroToHundredSec,
        v.topSpeedKmh,
        v.powerHp,
        v.drivetrain,
        v.adasLevel,
        JSON.stringify(v.autopilotFeatures),
        v.defaultColorHex,
        v.efficiencyWhPerKm,
        v.summary,
        42 - idx * 3,
        v.isFeatured ? 1 : 0,
        now,
        now
      );
    });
  }

  const settingsCount = db.prepare('SELECT COUNT(*) as cnt FROM platform_settings').get() as {
    cnt: number;
  };
  if (settingsCount.cnt === 0) {
    const now = new Date().toISOString();
    const upsert = db.prepare(
      'INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)'
    );
    upsert.run('heroHeadline', 'Deterministic EV Mobility & Live Road Intelligence', now);
    upsert.run('electricityRateInrPerKwh', '9.5', now);
    upsert.run('featuredVehicleId', 'mahindra-xev-9e-pack3', now);
    upsert.run(
      'announcement',
      'Verified India EV specs, GLB 3D showroom & real-trip range calibration active',
      now
    );
  }

  dbInstance = db;
  return db;
}

export function mapVehicleRow(row: Record<string, unknown>): VehicleRecord {
  let features: string[] = [];
  try {
    const parsed = JSON.parse(String(row.autopilot_features_json ?? '[]'));
    if (Array.isArray(parsed)) features = parsed.map((x) => String(x));
  } catch {
    features = [];
  }
  return {
    id: String(row.id),
    make: String(row.make),
    model: String(row.model),
    trim: String(row.trim),
    year: Number(row.year),
    bodyStyle: String(row.body_style) as VehicleRecord['bodyStyle'],
    priceInrLakhs: Number(row.price_inr_lakhs),
    priceUsd: Number(row.price_usd),
    priceStatus: (String(row.price_status || 'estimated_import_inr') as VehiclePriceStatus),
    availabilityIndia: (String(
      row.availability_india || 'import_only_not_launched'
    ) as VehicleIndiaAvailability),
    specSourceName: String(row.spec_source_name || 'Manufacturer Specifications'),
    specSourceUrl: String(row.spec_source_url || ''),
    verifiedDate: String(row.verified_date || '2025-05-01'),
    rangeTestCycle: String(row.range_test_cycle || 'WLTP'),
    glbModelUrl: row.glb_model_url ? String(row.glb_model_url) : null,
    wltpRangeKm: Number(row.wltp_range_km),
    realWorldRangeKm: Number(row.real_world_range_km),
    batteryKwh: Number(row.battery_kwh),
    peakChargeKw: Number(row.peak_charge_kw),
    zeroToHundredSec: Number(row.zero_to_hundred_sec),
    topSpeedKmh: Number(row.top_speed_kmh),
    powerHp: Number(row.power_hp),
    drivetrain: String(row.drivetrain) as VehicleRecord['drivetrain'],
    adasLevel: String(row.adas_level),
    autopilotFeatures: features,
    defaultColorHex: String(row.default_color_hex),
    efficiencyWhPerKm: Number(row.efficiency_wh_per_km),
    summary: String(row.summary),
    viewsCount: Number(row.views_count ?? 0),
    isFeatured: Boolean(row.is_featured),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapDriveLogRow(row: Record<string, unknown>): EvDriveLogRecord {
  return {
    id: String(row.id),
    vehicleId: String(row.vehicle_id),
    distanceKm: Number(row.distance_km),
    energyConsumedKwh: Number(row.energy_consumed_kwh),
    actualWhPerKm: Number(row.actual_wh_per_km),
    predictedWhPerKm: Number(row.predicted_wh_per_km),
    avgSpeedKmh: Number(row.avg_speed_kmh),
    ambientTempC: Number(row.ambient_temp_c),
    terrain: String(row.terrain) as EvDriveLogRecord['terrain'],
    weather: String(row.weather) as EvDriveLogRecord['weather'],
    hvacOn: Boolean(row.hvac_on),
    notes: String(row.notes ?? ''),
    recordedAt: String(row.recorded_at),
  };
}

export function mapHealthReportRow(row: Record<string, unknown>): VehicleHealthReportRecord {
  let activeFaultCodes: string[] = [];
  try {
    const parsed = JSON.parse(String(row.active_fault_codes_json ?? '[]'));
    if (Array.isArray(parsed)) activeFaultCodes = parsed.map((c) => String(c));
  } catch {
    activeFaultCodes = [];
  }
  return {
    id: String(row.id),
    vehicleId: String(row.vehicle_id),
    vehicleName: String(row.vehicle_name),
    telemetrySource: String(row.telemetry_source || 'simulated') as VehicleHealthReportRecord['telemetrySource'],
    sohPct: Number(row.soh_pct),
    batteryPct: Number(row.battery_pct),
    batteryTempC: Number(row.battery_temp_c),
    motorTempC: Number(row.motor_temp_c),
    avgTirePsi: Number(row.avg_tire_psi),
    estimatedRangeKm: Number(row.estimated_range_km),
    drivingEfficiencyIndex: Number(row.driving_efficiency_index),
    activeFaultCodes,
    summary: String(row.summary ?? ''),
    createdAt: String(row.created_at),
  };
}

export function mapRoadQualityRow(row: Record<string, unknown>): RoadQualityReportRecord {
  return {
    id: String(row.id),
    roadName: String(row.road_name),
    city: String(row.city || 'Bengaluru'),
    lat: Number(row.lat),
    lng: Number(row.lng),
    damageType: String(row.damage_type) as RoadQualityReportRecord['damageType'],
    depthCm: Number(row.depth_cm),
    areaSqM: Number(row.area_sqm),
    trafficVolume: String(row.traffic_volume || 'high') as RoadQualityReportRecord['trafficVolume'],
    monsoonActive: Boolean(row.monsoon_active),
    severityScore: Number(row.severity_score),
    severityTier: String(row.severity_tier) as RoadQualityReportRecord['severityTier'],
    priorityCode: String(row.priority_code) as RoadQualityReportRecord['priorityCode'],
    priorityLabel: String(row.priority_label),
    estimatedIriMPerKm: Number(row.estimated_iri),
    estimatedRepairInr: Number(row.estimated_repair_inr),
    source: String(row.source || 'field_survey') as RoadQualityReportRecord['source'],
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
  };
}

export function mapCanIncidentRow(row: Record<string, unknown>): CanSecurityIncidentRecord {
  return {
    id: String(row.id),
    scenarioId: String(row.scenario_id),
    attackLabel: String(row.attack_label),
    threatScore: Number(row.threat_score),
    status: String(row.status),
    busLoadPct: Number(row.bus_load_pct),
    flaggedFrameCount: Number(row.flagged_frame_count),
    alertsSummary: String(row.alerts_summary ?? ''),
    syntheticOnly: Boolean(row.synthetic_only),
    createdAt: String(row.created_at),
  };
}

export function getPlatformSettings(): PlatformSettings {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM platform_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, string> = {};
  rows.forEach((r) => {
    map[r.key] = r.value;
  });
  return {
    heroHeadline:
      map.heroHeadline || 'Deterministic EV Mobility & Live Road Intelligence',
    electricityRateInrPerKwh: Number(map.electricityRateInrPerKwh || 9.5),
    featuredVehicleId: map.featuredVehicleId || 'mahindra-xev-9e-pack3',
    announcement:
      map.announcement ||
      'Verified India EV specs, GLB 3D showroom & real-trip range calibration active',
  };
}

export function logAnalyticsEvent(
  eventType: string,
  vehicleId: string | null,
  detail: string
): void {
  const db = getDb();
  db.prepare(
    'INSERT INTO analytics_events (event_type, vehicle_id, detail, created_at) VALUES (?, ?, ?, ?)'
  ).run(
    eventType.slice(0, 48),
    vehicleId ? vehicleId.slice(0, 80) : null,
    detail.slice(0, 220),
    new Date().toISOString()
  );
}

export function purgeExpiredAnprLogs(retentionHours?: number): {
  deletedCount: number;
  retentionHours: number;
} {
  const db = getDb();
  const hours =
    typeof retentionHours === 'number' && Number.isFinite(retentionHours)
      ? Math.max(1, Math.min(720, Math.round(retentionHours)))
      : getAnprRetentionHours();
  const cutoffIso = new Date(Date.now() - hours * 3_600_000).toISOString();
  const res = db
    .prepare('DELETE FROM anpr_audit_logs WHERE created_at < ?')
    .run(cutoffIso);
  return {
    deletedCount: Number(res.changes ?? 0),
    retentionHours: hours,
  };
}

export function purgeAllAnprLogs(): number {
  const db = getDb();
  const res = db.prepare('DELETE FROM anpr_audit_logs').run();
  return Number(res.changes ?? 0);
}

export function getEvDriveLogsForMl(vehicleId?: string): EvDriveLogRecord[] {
  const db = getDb();
  const rows = vehicleId
    ? (db
        .prepare('SELECT * FROM ev_drive_logs WHERE vehicle_id = ? ORDER BY recorded_at DESC LIMIT 200')
        .all(vehicleId) as Array<Record<string, unknown>>)
    : (db
        .prepare('SELECT * FROM ev_drive_logs ORDER BY recorded_at DESC LIMIT 200')
        .all() as Array<Record<string, unknown>>);
  return rows.map(mapDriveLogRow);
}

export function logAnprAuditEvent(entry: {
  id: string;
  privacyToken: string;
  maskedPlate: string;
  stateCode?: string | null;
  formatType?: string;
  confidence?: number;
  cameraSlot?: string;
}): AnprAuditLogRecord {
  const db = getDb();
  purgeExpiredAnprLogs();
  const createdAt = new Date().toISOString();
  const safeMasked = entry.maskedPlate.replace(/[^A-Z0-9*._ -]/gi, '').slice(0, 32);
  const safeState = entry.stateCode ? entry.stateCode.replace(/[^A-Z]/gi, '').slice(0, 4) : null;
  const safeFormat = (entry.formatType || 'unknown').slice(0, 32);
  const safeConf = Number.isFinite(entry.confidence) ? Number(Number(entry.confidence).toFixed(3)) : 0;
  const safeSlot = (entry.cameraSlot || 'front_center').slice(0, 40);

  db.prepare(`
    INSERT INTO anpr_audit_logs (
      id, privacy_token, masked_plate, state_code, format_type, confidence, camera_slot, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.id.slice(0, 80),
    entry.privacyToken.slice(0, 80),
    safeMasked,
    safeState,
    safeFormat,
    safeConf,
    safeSlot,
    createdAt
  );

  return {
    id: entry.id,
    privacyToken: entry.privacyToken,
    maskedPlate: safeMasked,
    stateCode: safeState,
    formatType: safeFormat,
    confidence: safeConf,
    cameraSlot: safeSlot,
    createdAt,
  };
}

export function listAnprAuditEvents(limit = 30): AnprAuditLogRecord[] {
  const db = getDb();
  purgeExpiredAnprLogs();
  const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
  const rows = db
    .prepare('SELECT * FROM anpr_audit_logs ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as Array<Record<string, unknown>>;
  return rows.map((row) => ({
    id: String(row.id),
    privacyToken: String(row.privacy_token),
    maskedPlate: String(row.masked_plate),
    stateCode: row.state_code ? String(row.state_code) : null,
    formatType: String(row.format_type || 'unknown'),
    confidence: Number(row.confidence ?? 0),
    cameraSlot: String(row.camera_slot || 'front_center'),
    createdAt: String(row.created_at),
  }));
}

export function runInTransaction<T>(fn: () => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore secondary rollback failure
    }
    throw err;
  }
}

export function closeDb(): void {
  if (!dbInstance) return;
  try {
    dbInstance.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // Ignore checkpoint error during forced teardown
  }
  try {
    dbInstance.close();
  } finally {
    dbInstance = null;
  }
}

