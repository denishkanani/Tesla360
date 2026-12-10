import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

export interface VehicleRecord {
  id: string;
  make: string;
  model: string;
  trim: string;
  year: number;
  bodyStyle: 'sedan' | 'suv' | 'coupe' | 'truck';
  priceInrLakhs: number;
  priceUsd: number;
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
    year: 2026,
    bodyStyle: 'sedan',
    priceInrLakhs: 56.5,
    priceUsd: 47490,
    wltpRangeKm: 629,
    realWorldRangeKm: 548,
    batteryKwh: 78.1,
    peakChargeKw: 250,
    zeroToHundredSec: 4.4,
    topSpeedKmh: 201,
    powerHp: 498,
    drivetrain: 'AWD',
    adasLevel: 'FSD Supervised Ready (HW4)',
    autopilotFeatures: [
      '360° Vision Occupancy Network',
      'Auto Lane Change & Navigate on Autopilot',
      'Acoustic 360° Glass Cabin',
      'Ventilated Front Seats + Rear 8" Display',
    ],
    defaultColorHex: '#E5E7EB',
    efficiencyWhPerKm: 138,
    summary:
      'Aerodynamic benchmark EV sedan with HW4 vision cameras, ultra-low 0.219 Cd drag coefficient, and class-leading highway efficiency.',
    isFeatured: true,
  },
  {
    id: 'tesla-model-y-juniper-perf',
    make: 'Tesla',
    model: 'Model Y Juniper',
    trim: 'Performance AWD',
    year: 2026,
    bodyStyle: 'suv',
    priceInrLakhs: 64.9,
    priceUsd: 52490,
    wltpRangeKm: 568,
    realWorldRangeKm: 495,
    batteryKwh: 81.0,
    peakChargeKw: 250,
    zeroToHundredSec: 3.7,
    topSpeedKmh: 250,
    powerHp: 534,
    drivetrain: 'AWD',
    adasLevel: 'FSD Supervised Ready (HW4)',
    autopilotFeatures: [
      'Adaptive Damping Suspension',
      '360° Camera Blind-Spot & Sentry Mode',
      'Panoramic UV-Shielded Glass Roof',
      '2,158L Versatile Cargo Volume',
    ],
    defaultColorHex: '#C81E2B',
    efficiencyWhPerKm: 158,
    summary:
      'Refreshed mid-size electric SUV balancing family cargo versatility with sports-car acceleration and rapid 250 kW Supercharging.',
    isFeatured: true,
  },
  {
    id: 'tesla-model-s-plaid',
    make: 'Tesla',
    model: 'Model S',
    trim: 'Plaid Tri-Motor',
    year: 2026,
    bodyStyle: 'coupe',
    priceInrLakhs: 118.0,
    priceUsd: 89990,
    wltpRangeKm: 600,
    realWorldRangeKm: 535,
    batteryKwh: 100.0,
    peakChargeKw: 250,
    zeroToHundredSec: 2.1,
    topSpeedKmh: 322,
    powerHp: 1020,
    drivetrain: 'Tri-Motor AWD',
    adasLevel: 'FSD Supervised Ready (HW4)',
    autopilotFeatures: [
      'Tri-Motor Carbon-Sleeved Rotors',
      'Adaptive Air Suspension with Predictive Road Scan',
      '17" Tiltable Cinematic Display',
      'Active Road Noise Cancellation',
    ],
    defaultColorHex: '#1D4ED8',
    efficiencyWhPerKm: 175,
    summary:
      'Flagship grand-touring electric fastback delivering 1,020 hp, sub-2.1s sprint performance, and long-distance executive comfort.',
    isFeatured: true,
  },
  {
    id: 'tesla-cybertruck-awd',
    make: 'Tesla',
    model: 'Cybertruck',
    trim: 'Dual Motor AWD',
    year: 2026,
    bodyStyle: 'truck',
    priceInrLakhs: 98.5,
    priceUsd: 79990,
    wltpRangeKm: 547,
    realWorldRangeKm: 470,
    batteryKwh: 123.0,
    peakChargeKw: 325,
    zeroToHundredSec: 4.3,
    topSpeedKmh: 180,
    powerHp: 600,
    drivetrain: 'AWD',
    adasLevel: 'FSD Supervised + Steer-by-Wire',
    autopilotFeatures: [
      '48V Architecture & Rear-Wheel Steering',
      '30X Cold-Rolled Stainless Exoskeleton',
      'Powershare 11.5 kW Vehicle-to-Home Backup',
      '406mm Adaptive Ground Clearance',
    ],
    defaultColorHex: '#94A3B8',
    efficiencyWhPerKm: 242,
    summary:
      '800V architectural electric pickup with steer-by-wire agility, ultra-hard stainless bodywork, and bidirectional Powershare utility.',
    isFeatured: false,
  },
  {
    id: 'mahindra-xev-9e-pack3',
    make: 'Mahindra',
    model: 'XEV 9e',
    trim: 'Pack Three 79 kWh',
    year: 2026,
    bodyStyle: 'suv',
    priceInrLakhs: 30.5,
    priceUsd: 36500,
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
      'Indian Urban Pedestrian & Cattle Detection',
      'Coast-to-Coast Triple 12.3" Displays',
      'AR Heads-Up Display & Auto Park',
      '20–80% DC Fast Charge in 20 Minutes',
    ],
    defaultColorHex: '#0F766E',
    efficiencyWhPerKm: 152,
    summary:
      'India-engineered INGLO electric coupe-SUV tuned for monsoon roads, high ground clearance, and rapid 175 kW LFP charging.',
    isFeatured: true,
  },
  {
    id: 'tata-curvv-ev-empowered',
    make: 'Tata',
    model: 'Curvv.ev',
    trim: 'Empowered+ A 55',
    year: 2026,
    bodyStyle: 'suv',
    priceInrLakhs: 21.99,
    priceUsd: 26400,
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
      'High-value Indian coupe SUV built on the acti.ev platform with proven monsoon water-wading durability and low running cost.',
    isFeatured: false,
  },
  {
    id: 'hyundai-ioniq-5-awd',
    make: 'Hyundai',
    model: 'IONIQ 5',
    trim: 'Long Range 800V',
    year: 2026,
    bodyStyle: 'suv',
    priceInrLakhs: 46.05,
    priceUsd: 49800,
    wltpRangeKm: 631,
    realWorldRangeKm: 510,
    batteryKwh: 72.6,
    peakChargeKw: 235,
    zeroToHundredSec: 5.2,
    topSpeedKmh: 185,
    powerHp: 320,
    drivetrain: 'AWD',
    adasLevel: 'SmartSense Level 2 ADAS',
    autopilotFeatures: [
      '800V Ultra-Fast Charging (10–80% in 18 min)',
      'Sliding Universal Island Console',
      'Zero-Gravity Relaxation Driver Seat',
      '3.6 kW Interior & Exterior V2L Power',
    ],
    defaultColorHex: '#334155',
    efficiencyWhPerKm: 146,
    summary:
      'Award-winning retro-modern crossover featuring 800V ultra-fast charging architecture and lounge-grade flat-floor interior.',
    isFeatured: false,
  },
  {
    id: 'byd-seal-excellence',
    make: 'BYD',
    model: 'Seal',
    trim: 'Performance AWD',
    year: 2026,
    bodyStyle: 'sedan',
    priceInrLakhs: 53.0,
    priceUsd: 54900,
    wltpRangeKm: 580,
    realWorldRangeKm: 505,
    batteryKwh: 82.5,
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
      'Low-slung sport EV sedan combining Cell-to-Body Blade battery safety with 523 hp dual-motor grip and sculpted styling.',
    isFeatured: false,
  },
];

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
  `);

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM vehicles').get() as { cnt: number };
  if (countRow.cnt === 0) {
    const now = new Date().toISOString();
    const insert = db.prepare(`
      INSERT INTO vehicles (
        id, make, model, trim, year, body_style, price_inr_lakhs, price_usd,
        wltp_range_km, real_world_range_km, battery_kwh, peak_charge_kw,
        zero_to_hundred_sec, top_speed_kmh, power_hp, drivetrain, adas_level,
        autopilot_features_json, default_color_hex, efficiency_wh_per_km,
        summary, views_count, is_featured, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    upsert.run('heroHeadline', 'AI-Powered Electric Mobility & Live Road Intelligence', now);
    upsert.run('electricityRateInrPerKwh', '9.5', now);
    upsert.run('featuredVehicleId', 'tesla-model-3-highland-lr', now);
    upsert.run(
      'announcement',
      'Live Google Street View 1:1 Map Sync & EV Charging Locator active across India',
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
      map.heroHeadline || 'AI-Powered Electric Mobility & Live Road Intelligence',
    electricityRateInrPerKwh: Number(map.electricityRateInrPerKwh || 9.5),
    featuredVehicleId: map.featuredVehicleId || 'tesla-model-3-highland-lr',
    announcement:
      map.announcement ||
      'Live Google Street View 1:1 Map Sync & EV Charging Locator active across India',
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
  ).run(eventType.slice(0, 48), vehicleId ? vehicleId.slice(0, 80) : null, detail.slice(0, 220), new Date().toISOString());
}
