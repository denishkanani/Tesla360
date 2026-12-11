import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import {
  attachUser,
  createSession,
  extractBearerToken,
  getAdminClaimStatus,
  hashPassword,
  requireAdmin,
  requireAuth,
  revokeSession,
  verifyAdminPasscode,
  verifyPassword,
  type AuthedRequest,
} from './server/auth.ts';
import {
  closeDb,
  getDb,
  getEvDriveLogsForMl,
  getPlatformSettings,
  listAnprAuditEvents,
  logAnalyticsEvent,
  logAnprAuditEvent,
  mapCanIncidentRow,
  mapDriveLogRow,
  mapHealthReportRow,
  mapRoadQualityRow,
  mapVehicleRow,
  purgeAllAnprLogs,
  purgeExpiredAnprLogs,
  runInTransaction,
  type VehicleIndiaAvailability,
  type VehiclePriceStatus,
  type VehicleRecord,
} from './server/db.ts';
import {
  createRecordOwnershipToken,
  verifyRecordOwnershipToken,
} from './server/anprSecurity.ts';
import { classifyRoadDamageAndPriority, type RoadDamageType, type TrafficVolumeTier } from './src/utils/roadQualityEngine.ts';
import {
  generateDeterministicAdvisorReply,
  type AdvisorChatTurn,
} from './server/advisor.ts';
import {
  OsmTimeoutError,
  fetchNearbyBuildingsOverpass,
  fetchNearbyChargersOverpass,
  fetchOsrmRoute,
  reverseGeocodeNominatim,
  searchPlacesNominatim,
} from './server/osm.ts';
import { registerPhaseRoutes } from './server/phaseRoutes.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Sliding-window in-memory rate limiter with periodic key pruning
const rateBuckets = new Map<string, number[]>();
function isRateLimited(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateBuckets.size > 500) {
    for (const [k, timestamps] of rateBuckets.entries()) {
      const active = timestamps.filter((ts) => now - ts < windowMs);
      if (active.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, active);
    }
  }
  const list = (rateBuckets.get(bucketKey) ?? []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    rateBuckets.set(bucketKey, list);
    return true;
  }
  list.push(now);
  rateBuckets.set(bucketKey, list);
  return false;
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0']);
function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return true;
  }
}

function resolveServerPerceptionTarget(): {
  internalHealthUrl: string | null;
  publicWsUrl: string | null;
} {
  const envInternal = (process.env.PERCEPTION_INTERNAL_URL ?? '').trim().replace(/\/+$/, '');
  const envPublicWs = (process.env.PERCEPTION_PUBLIC_WS_URL ?? '').trim();

  if (IS_PROD) {
    if (!envInternal || !envPublicWs) {
      return { internalHealthUrl: null, publicWsUrl: null };
    }
    try {
      const parsedInternal = new URL(envInternal);
      const parsedPublicWs = new URL(envPublicWs);
      if (
        (parsedInternal.protocol !== 'http:' && parsedInternal.protocol !== 'https:') ||
        parsedPublicWs.protocol !== 'wss:' ||
        isLoopbackUrl(envPublicWs)
      ) {
        return { internalHealthUrl: null, publicWsUrl: null };
      }
      return {
        internalHealthUrl: `${parsedInternal.toString().replace(/\/+$/, '')}/api/health`,
        publicWsUrl: parsedPublicWs.toString(),
      };
    } catch {
      return { internalHealthUrl: null, publicWsUrl: null };
    }
  }

  // Local development convenience fallback (never used when NODE_ENV=production)
  const devBase = envInternal || 'http://127.0.0.1:8000';
  const devWs = envPublicWs || 'ws://127.0.0.1:8000/ws/perception';
  return {
    internalHealthUrl: `${devBase.replace(/\/+$/, '')}/api/health`,
    publicWsUrl: devWs,
  };
}

function cleanText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 120;
}

function isValidHexColor(hex: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(hex);
}

function slugifyId(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function validateVehiclePayload(body: Record<string, unknown>): {
  error?: string;
  data?: Omit<VehicleRecord, 'id' | 'viewsCount' | 'createdAt' | 'updatedAt'>;
} {
  const make = cleanText(body.make, 40);
  const model = cleanText(body.model, 60);
  const trim = cleanText(body.trim, 60);
  const year = Number(body.year);
  const bodyStyle = String(body.bodyStyle ?? 'sedan') as VehicleRecord['bodyStyle'];
  const priceInrLakhs = Number(body.priceInrLakhs);
  const priceUsd = Number(body.priceUsd || Math.round(priceInrLakhs * 1200));
  const wltpRangeKm = Number(body.wltpRangeKm);
  const realWorldRangeKm = Number(body.realWorldRangeKm || Math.round(wltpRangeKm * 0.85));
  const batteryKwh = Number(body.batteryKwh);
  const peakChargeKw = Number(body.peakChargeKw);
  const zeroToHundredSec = Number(body.zeroToHundredSec);
  const topSpeedKmh = Number(body.topSpeedKmh || 200);
  const powerHp = Number(body.powerHp || 300);
  const drivetrain = String(body.drivetrain ?? 'AWD') as VehicleRecord['drivetrain'];
  const adasLevel = cleanText(body.adasLevel || 'Level 2+ ADAS', 80);
  const defaultColorHex = String(body.defaultColorHex ?? '#E5E7EB');
  const efficiencyWhPerKm = Number(
    body.efficiencyWhPerKm || Math.round((batteryKwh * 1000) / Math.max(100, realWorldRangeKm))
  );
  const summary = cleanText(body.summary, 320);
  const isFeatured = Boolean(body.isFeatured);
  const priceStatusRaw = String(body.priceStatus ?? 'official_india_ex_showroom');
  const priceStatus: VehiclePriceStatus = [
    'official_india_ex_showroom',
    'estimated_import_inr',
    'illustrative_global_ref',
  ].includes(priceStatusRaw)
    ? (priceStatusRaw as VehiclePriceStatus)
    : 'estimated_import_inr';
  const availabilityRaw = String(body.availabilityIndia ?? 'available_india');
  const availabilityIndia: VehicleIndiaAvailability = [
    'available_india',
    'import_only_not_launched',
  ].includes(availabilityRaw)
    ? (availabilityRaw as VehicleIndiaAvailability)
    : 'import_only_not_launched';
  const specSourceName = cleanText(body.specSourceName || `${make} Official Specs`, 100);
  const rawSourceUrl = cleanText(body.specSourceUrl || '', 260);
  const specSourceUrl = /^https?:\/\//i.test(rawSourceUrl) ? rawSourceUrl : '';
  const verifiedDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.verifiedDate ?? ''))
    ? String(body.verifiedDate)
    : new Date().toISOString().slice(0, 10);
  const rangeTestCycle = cleanText(body.rangeTestCycle || 'WLTP', 32);
  const rawGlbUrl = cleanText(body.glbModelUrl || '', 300);
  const glbModelUrl =
    rawGlbUrl && (/^https?:\/\//i.test(rawGlbUrl) || rawGlbUrl.startsWith('/assets/'))
      ? rawGlbUrl
      : null;

  const rawFeatures = Array.isArray(body.autopilotFeatures)
    ? body.autopilotFeatures.map((f) => cleanText(f, 80)).filter(Boolean).slice(0, 8)
    : String(body.autopilotFeatures ?? '')
        .split(',')
        .map((f) => cleanText(f, 80))
        .filter(Boolean)
        .slice(0, 8);

  if (make.length < 2 || model.length < 1 || trim.length < 1) {
    return { error: 'Make, model, and trim are required.' };
  }
  if (!Number.isFinite(year) || year < 2018 || year > 2030) {
    return { error: 'Year must be between 2018 and 2030.' };
  }
  if (!['sedan', 'suv', 'coupe', 'truck'].includes(bodyStyle)) {
    return { error: 'Body style must be sedan, suv, coupe, or truck.' };
  }
  if (!['RWD', 'AWD', 'Tri-Motor AWD'].includes(drivetrain)) {
    return { error: 'Drivetrain must be RWD, AWD, or Tri-Motor AWD.' };
  }
  if (!Number.isFinite(priceInrLakhs) || priceInrLakhs <= 1 || priceInrLakhs > 500) {
    return { error: 'Price (INR Lakhs) must be between 1 and 500.' };
  }
  if (!Number.isFinite(wltpRangeKm) || wltpRangeKm < 100 || wltpRangeKm > 1500) {
    return { error: 'WLTP range must be between 100 and 1500 km.' };
  }
  if (!Number.isFinite(batteryKwh) || batteryKwh < 15 || batteryKwh > 250) {
    return { error: 'Battery capacity must be between 15 and 250 kWh.' };
  }
  if (!Number.isFinite(peakChargeKw) || peakChargeKw < 10 || peakChargeKw > 600) {
    return { error: 'Peak charge kW must be between 10 and 600.' };
  }
  if (!Number.isFinite(zeroToHundredSec) || zeroToHundredSec < 1.5 || zeroToHundredSec > 20) {
    return { error: '0–100 km/h time must be between 1.5s and 20s.' };
  }
  if (!isValidHexColor(defaultColorHex)) {
    return { error: 'Default color must be a valid 6-digit hex code.' };
  }

  return {
    data: {
      make,
      model,
      trim,
      year: Math.round(year),
      bodyStyle,
      priceInrLakhs: Number(priceInrLakhs.toFixed(2)),
      priceUsd: Math.round(priceUsd),
      priceStatus,
      availabilityIndia,
      specSourceName,
      specSourceUrl,
      verifiedDate,
      rangeTestCycle,
      glbModelUrl,
      wltpRangeKm: Math.round(wltpRangeKm),
      realWorldRangeKm: Math.round(realWorldRangeKm),
      batteryKwh: Number(batteryKwh.toFixed(1)),
      peakChargeKw: Math.round(peakChargeKw),
      zeroToHundredSec: Number(zeroToHundredSec.toFixed(1)),
      topSpeedKmh: Math.round(topSpeedKmh),
      powerHp: Math.round(powerHp),
      drivetrain,
      adasLevel,
      autopilotFeatures:
        rawFeatures.length > 0 ? rawFeatures : ['360° Vision Assist', 'Adaptive Cruise Control'],
      defaultColorHex,
      efficiencyWhPerKm: Math.round(efficiencyWhPerKm),
      summary: summary || `${year} ${make} ${model} ${trim} electric vehicle.`,
      isFeatured,
    },
  };
}

async function startServer() {
  const db = getDb();
  const app = express();
  const bootedAt = Date.now();

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  // Baseline security headers (avoid X-Frame-Options/frame-ancestors 'none' so AI Studio preview iframe works cleanly)
  const scriptSrcDirective = IS_PROD
    ? "script-src 'self'"
    : "script-src 'self' 'unsafe-inline'";
  let customTileOrigin = '';
  try {
    const tileEnv = (process.env.VITE_OSM_TILE_URL ?? '').trim();
    if (tileEnv) {
      const parsed = new URL(tileEnv.replace(/\{[zxy]\}/g, '0'));
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        customTileOrigin = ` ${parsed.origin}`;
      }
    }
  } catch {
    customTileOrigin = '';
  }
  const devPerceptionConnect = IS_PROD
    ? ''
    : ' http://localhost:8000 ws://localhost:8000 http://127.0.0.1:8000 ws://127.0.0.1:8000';
  const cspHeader = [
    "default-src 'self'",
    scriptSrcDirective,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: https://*.tile.openstreetmap.org https://*.openstreetmap.org${customTileOrigin}`,
    `connect-src 'self' ws: wss:${devPerceptionConnect} https://nominatim.openstreetmap.org https://overpass-api.de https://router.project-osrm.org`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', cspHeader);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self)');
    if (IS_PROD || req.secure) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (
      req.path.startsWith('/api/auth') ||
      req.path.startsWith('/api/anpr') ||
      req.path.startsWith('/api/admin')
    ) {
      res.setHeader('Cache-Control', 'no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
    }
    next();
  });

  // Explicit allowlisted CORS only (never default to localhost in production)
  const rawCors = (process.env.TESLA360_ALLOWED_ORIGINS ?? '').trim();
  const appUrlOrigin = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
  const defaultCors = IS_PROD ? '' : 'http://localhost:3000,http://127.0.0.1:3000';
  const allowedOrigins = new Set(
    [
      ...(rawCors || defaultCors).split(','),
      appUrlOrigin,
    ]
      .map((s) => s.trim())
      .filter(Boolean)
  );
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Record-Token');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', attachUser);

  const canModifyScopedRecord = (
    req: AuthedRequest,
    scope: string,
    id: string,
    protectedSeedPrefix?: string
  ): { allowed: boolean; status: 401 | 403; error: string } => {
    if (protectedSeedPrefix && id.startsWith(protectedSeedPrefix)) {
      if (req.user?.role === 'admin') {
        return { allowed: true, status: 401, error: '' };
      }
      return {
        allowed: false,
        status: 403,
        error: 'Administrator privileges are required to delete seeded baseline corridor records.',
      };
    }
    if (req.user) {
      return { allowed: true, status: 401, error: '' };
    }
    if (verifyRecordOwnershipToken(scope, id, req.header('x-record-token'))) {
      return { allowed: true, status: 401, error: '' };
    }
    return {
      allowed: false,
      status: 401,
      error: 'Authentication or a valid record ownership token is required to delete this record.',
    };
  };

  // 1. Health & Deployment Monitoring
  app.get('/api/health', (_req, res) => {
    const vehicleCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM vehicles').get() as { cnt: number }
    ).cnt;
    const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    res.json({
      status: 'healthy',
      service: 'Tesla360 Automotive Platform API',
      uptimeSeconds: Math.round((Date.now() - bootedAt) / 1000),
      database: { engine: 'SQLite WAL', vehicles: vehicleCount, users: userCount },
      deterministicAdvisorReady: true,
      advisorEngine: 'deterministic_rule_based_v1',
      timestamp: new Date().toISOString(),
    });
  });

  // 1b. Optional Python Optical CV Perception Backend Probe (environment-configured in prod; never leaks 127.0.0.1)
  app.get('/api/perception/status', async (_req, res) => {
    const target = resolveServerPerceptionTarget();
    if (!target.internalHealthUrl || !target.publicWsUrl) {
      res.json({
        available: false,
        healthUrl: null,
        wsUrl: null,
        message: 'Optical CV Perception Backend Not Connected',
      });
      return;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 450);
    try {
      const probe = await fetch(target.internalHealthUrl, { signal: ctrl.signal });
      if (probe.ok) {
        res.json({
          available: true,
          healthUrl: IS_PROD ? null : target.internalHealthUrl,
          wsUrl: target.publicWsUrl,
          message: 'Connected to OpenCV Perception backend',
        });
        return;
      }
    } catch {
      // Optional Python FastAPI backend is not running
    } finally {
      clearTimeout(timer);
    }
    res.json({
      available: false,
      healthUrl: null,
      wsUrl: null,
      message: 'Optical CV Perception Backend Not Connected',
    });
  });

  registerPhaseRoutes(app, {
    bootedAtMs: bootedAt,
    isRateLimited,
    getDbMetrics: () => {
      const vehicles = (
        db.prepare('SELECT COUNT(*) as cnt FROM vehicles').get() as { cnt: number }
      ).cnt;
      const users = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
      const driveLogs = (
        db.prepare('SELECT COUNT(*) as cnt FROM ev_drive_logs').get() as { cnt: number }
      ).cnt;
      return { vehicles, users, driveLogs };
    },
    getPerceptionHealth: async () => {
      const target = resolveServerPerceptionTarget();
      if (!target.internalHealthUrl) {
        return { available: false, message: 'Optical CV Perception Backend Not Connected' };
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 450);
      try {
        const probe = await fetch(target.internalHealthUrl, { signal: ctrl.signal });
        if (probe.ok) {
          return { available: true, message: 'Connected to OpenCV Perception backend' };
        }
      } catch {
        // Optional Python FastAPI server is not running
      } finally {
        clearTimeout(timer);
      }
      return { available: false, message: 'Optical CV Perception Backend Not Connected' };
    },
    recordAnprAudit: logAnprAuditEvent,
    listAnprAudits: listAnprAuditEvents,
    purgeAnprAudits: (opts) => {
      if (opts?.all) {
        return { deletedCount: purgeAllAnprLogs(), retentionHours: 0 };
      }
      return purgeExpiredAnprLogs(opts?.retentionHours);
    },
    getDriveLogsForMl: getEvDriveLogsForMl,
  });

  // 1c. Free OpenStreetMap Nominatim, Overpass & OSRM Routes (Rate-limited & Cached)
  app.get('/api/osm/search', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`osm-search:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Place search rate limit reached. Please pause briefly.' });
      return;
    }
    const query = cleanText(req.query.q, 120);
    if (query.length < 3) {
      res.json({ places: [] });
      return;
    }
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const countrycodes = cleanText(req.query.countrycodes ?? '', 24) || null;
    const biasCenter =
      Number.isFinite(lat) && lat >= -90 && lat <= 90 && Number.isFinite(lng) && lng >= -180 && lng <= 180
        ? { lat, lng }
        : null;
    try {
      const places = await searchPlacesNominatim({ query, biasCenter, countrycodes });
      res.json({ places });
    } catch (err) {
      const status = err instanceof OsmTimeoutError ? 504 : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Nominatim search temporarily unavailable.',
        places: [],
      });
    }
  });

  app.get('/api/osm/reverse', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`osm-reverse:${ip}`, 45, 60_000)) {
      res.status(429).json({ error: 'Reverse geocoding rate limit reached. Please pause briefly.' });
      return;
    }
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      return;
    }
    try {
      const context = await reverseGeocodeNominatim(lat, lng);
      res.json({ context });
    } catch (err) {
      const status = err instanceof OsmTimeoutError ? 504 : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Nominatim reverse geocode unavailable.',
      });
    }
  });

  app.get('/api/osm/chargers', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`osm-chargers:${ip}`, 20, 60_000)) {
      res.status(429).json({ error: 'EV charger lookup rate limit reached. Please pause briefly.', chargers: [] });
      return;
    }
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      return;
    }
    try {
      const chargers = await fetchNearbyChargersOverpass(lat, lng);
      res.json({ chargers });
    } catch (err) {
      const status = err instanceof OsmTimeoutError ? 504 : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'OpenStreetMap Overpass EV charger lookup unavailable.',
        chargers: [],
      });
    }
  });

  app.get('/api/osm/buildings', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`osm-buildings:${ip}`, 20, 60_000)) {
      res.status(429).json({ error: 'Building lookup rate limit reached. Please pause briefly.', buildings: [] });
      return;
    }
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
      return;
    }
    try {
      const buildings = await fetchNearbyBuildingsOverpass(lat, lng);
      res.json({ buildings });
    } catch (err) {
      const status = err instanceof OsmTimeoutError ? 504 : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'OpenStreetMap Overpass building lookup unavailable.',
        buildings: [],
      });
    }
  });

  app.post('/api/osm/route', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`osm-route:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Routing rate limit reached. Please pause briefly.' });
      return;
    }
    const rawPoints = Array.isArray(req.body?.points) ? req.body.points : [];
    if (rawPoints.length < 2 || rawPoints.length > 10) {
      res.status(400).json({ error: 'Provide between 2 and 10 route coordinates.' });
      return;
    }
    const points: Array<{ lat: number; lng: number }> = [];
    for (const pt of rawPoints) {
      const lat = Number(pt?.lat);
      const lng = Number(pt?.lng);
      if (
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        !Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180
      ) {
        res.status(400).json({ error: 'Every route point must have valid lat and lng coordinates.' });
        return;
      }
      points.push({ lat, lng });
    }
    try {
      const route = await fetchOsrmRoute(points);
      res.json({ route });
    } catch (err) {
      const status = err instanceof OsmTimeoutError ? 504 : 502;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'OSRM routing service unavailable.',
      });
    }
  });

  // 2. Structured REST API Documentation
  app.get('/api/docs', (_req, res) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'Tesla360 Automotive Experience Platform API',
        version: '2.0.0',
        description:
          'Full-stack EV discovery, deterministic rule-based EV & DTC advisor, customer favorites & comparison history, analytics, and RBAC admin management.',
      },
      endpoints: [
        { method: 'GET', path: '/api/health', auth: 'Public', summary: 'Server, SQLite, and deterministic advisor health metrics' },
        { method: 'GET', path: '/api/vehicles', auth: 'Public', summary: 'List all EVs with optional search & bodyStyle filter' },
        { method: 'POST', path: '/api/vehicles/:id/view', auth: 'Public', summary: 'Record vehicle discovery view for analytics' },
        { method: 'POST', path: '/api/advisor/query', auth: 'Public (Rate-limited)', summary: 'Query deterministic rule-based EV range, charging, maintenance, and OBD-II DTC advisor' },
        { method: 'POST', path: '/api/auth/register', auth: 'Public', summary: 'Register customer account (scrypt hashed password)' },
        { method: 'POST', path: '/api/auth/login', auth: 'Public', summary: 'Sign in and receive Bearer session token' },
        { method: 'GET', path: '/api/auth/me', auth: 'Bearer', summary: 'Fetch active authenticated profile & role' },
        { method: 'POST', path: '/api/auth/admin-claim', auth: 'First-run only', summary: 'Atomically claim admin access when env passcode is unset' },
        { method: 'POST', path: '/api/auth/admin-login', auth: 'Public', summary: 'Authenticate as platform administrator' },
        { method: 'GET/POST/DELETE', path: '/api/customer/favorites', auth: 'Bearer', summary: 'Manage customer favorite vehicles' },
        { method: 'GET/POST/DELETE', path: '/api/customer/comparisons', auth: 'Bearer', summary: 'Manage saved vehicle comparison history' },
        { method: 'GET/POST/DELETE', path: '/api/telemetry/drive-logs', auth: 'Public (Rate-limited)', summary: 'Record real EV trip consumption logs for online range-model calibration & MAE/RMSE evaluation' },
        { method: 'GET/POST/DELETE', path: '/api/intelligence/reports', auth: 'Public (Rate-limited)', summary: 'Persist and retrieve timestamped Digital Twin & Vehicle Health Snapshot Reports' },
        { method: 'GET', path: '/api/analytics', auth: 'Public', summary: 'Vehicle interest trends, top favorites, and activity feed' },
        { method: 'POST/PUT/DELETE', path: '/api/admin/vehicles', auth: 'Admin Bearer', summary: 'Create, update, or remove EV catalog entries with verified provenance & optional GLB URL' },
        { method: 'GET/PUT', path: '/api/admin/overview & /api/admin/settings', auth: 'Admin Bearer', summary: 'Inspect customers & configure platform settings' },
      ],
    });
  });

  // 3. Authentication & Role-Based Access Control
  app.get('/api/auth/admin-status', (_req, res) => {
    res.json(getAdminClaimStatus());
  });

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    res.json({ user: req.user ?? null });
  });

  app.post('/api/auth/register', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`auth:${ip}`, 25, 60_000)) {
      res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
      return;
    }
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const name = cleanText(req.body?.name, 60);
    const password = String(req.body?.password ?? '');

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (name.length < 2) {
      res.status(400).json({ error: 'Name must be at least 2 characters.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
      return;
    }

    const id = `usr-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, email, name, 'customer', hashPassword(password), createdAt);

    const token = createSession(id, 'customer');
    logAnalyticsEvent('customer_register', null, `New customer registered: ${name}`);
    res.status(201).json({
      token,
      user: { id, email, name, role: 'customer' as const },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`auth:${ip}`, 25, 60_000)) {
      res.status(429).json({ error: 'Too many sign-in attempts. Please wait a minute.' });
      return;
    }
    const email = cleanText(req.body?.email, 120).toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const row = db
      .prepare('SELECT id, email, name, role, password_hash FROM users WHERE email = ?')
      .get(email) as
      | { id: string; email: string; name: string; role: 'customer' | 'admin'; password_hash: string }
      | undefined;

    if (!row || !verifyPassword(password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createSession(row.id, row.role);
    res.json({
      token,
      user: { id: row.id, email: row.email, name: row.name, role: row.role },
    });
  });

  app.post('/api/auth/admin-claim', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`admin-claim:${ip}`, 10, 60_000)) {
      res.status(429).json({ error: 'Too many requests.' });
      return;
    }
    const status = getAdminClaimStatus();
    if (status.envConfigured || status.claimed) {
      res.status(403).json({
        error: 'Admin access has already been configured. Please sign in with the Admin Passcode.',
      });
      return;
    }

    const email = cleanText(req.body?.email || 'admin@tesla360.local', 120).toLowerCase();
    const name = cleanText(req.body?.name || 'Tesla360 Admin', 60);
    const passcode = String(req.body?.passcode ?? '');
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Provide a valid administrator email.' });
      return;
    }
    if (passcode.length < 8 || passcode.length > 128) {
      res.status(400).json({ error: 'Admin passcode must be at least 8 characters.' });
      return;
    }

    const now = new Date().toISOString();
    const hashed = hashPassword(passcode);
    let adminUser: { id: string; email: string; name: string };
    let token: string;
    try {
      const txResult = runInTransaction(() => {
        db.prepare(
          'INSERT INTO admin_claim (id, password_hash, claimed_by_email, claimed_at) VALUES (1, ?, ?, ?)'
        ).run(hashed, email, now);

        let userRow = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(email) as
          | { id: string; email: string; name: string }
          | undefined;

        if (!userRow) {
          const id = `adm-${crypto.randomUUID()}`;
          db.prepare(
            'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(id, email, name, 'admin', hashed, now);
          userRow = { id, email, name };
        } else {
          db.prepare('UPDATE users SET role = ? WHERE id = ?').run('admin', userRow.id);
        }

        const sessionToken = createSession(userRow.id, 'admin');
        logAnalyticsEvent('admin_claimed', null, `Platform admin claimed by ${email}`);
        return { adminUser: userRow, token: sessionToken };
      });
      adminUser = txResult.adminUser;
      token = txResult.token;
    } catch {
      res.status(409).json({ error: 'Admin access was already claimed.' });
      return;
    }

    res.status(201).json({
      token,
      user: { id: adminUser.id, email: adminUser.email, name: adminUser.name, role: 'admin' as const },
    });
  });

  app.post('/api/auth/admin-login', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`admin-login:${ip}`, 15, 60_000)) {
      res.status(429).json({ error: 'Too many admin sign-in attempts. Please wait.' });
      return;
    }
    const status = getAdminClaimStatus();
    if (!status.claimed) {
      res.status(400).json({ error: 'Admin passcode is not set yet. Complete first-run Admin Claim.' });
      return;
    }
    const passcode = String(req.body?.passcode ?? '');
    if (!passcode || !verifyAdminPasscode(passcode)) {
      res.status(401).json({ error: 'Invalid admin passcode.' });
      return;
    }

    const adminEmail =
      status.claimedByEmail && status.claimedByEmail.includes('@')
        ? status.claimedByEmail
        : 'admin@tesla360.local';
    let adminUser = db.prepare('SELECT id, email, name FROM users WHERE role = ? LIMIT 1').get('admin') as
      | { id: string; email: string; name: string }
      | undefined;

    if (!adminUser) {
      const id = `adm-${crypto.randomUUID()}`;
      db.prepare(
        'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, adminEmail, 'Tesla360 Admin', 'admin', hashPassword(passcode), new Date().toISOString());
      adminUser = { id, email: adminEmail, name: 'Tesla360 Admin' };
    }

    const token = createSession(adminUser.id, 'admin');
    res.json({
      token,
      user: { id: adminUser.id, email: adminUser.email, name: adminUser.name, role: 'admin' as const },
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) revokeSession(token);
    res.json({ ok: true });
  });

  // 4. Vehicle Catalog & Discovery
  app.get('/api/vehicles', (req, res) => {
    const q = cleanText(req.query.q ?? '', 80).toLowerCase();
    const bodyStyle = cleanText(req.query.bodyStyle ?? '', 20).toLowerCase();
    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY is_featured DESC, views_count DESC, make ASC')
      .all() as Array<Record<string, unknown>>;

    let vehicles = rows.map(mapVehicleRow);
    if (bodyStyle && ['sedan', 'suv', 'coupe', 'truck'].includes(bodyStyle)) {
      vehicles = vehicles.filter((v) => v.bodyStyle === bodyStyle);
    }
    if (q) {
      vehicles = vehicles.filter((v) =>
        `${v.make} ${v.model} ${v.trim} ${v.adasLevel} ${v.summary}`.toLowerCase().includes(q)
      );
    }
    res.json({ vehicles, settings: getPlatformSettings() });
  });

  app.post('/api/vehicles/:id/view', (req, res) => {
    const id = cleanText(req.params.id, 80);
    const existing = db.prepare('SELECT id, make, model FROM vehicles WHERE id = ?').get(id) as
      | { id: string; make: string; model: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    db.prepare('UPDATE vehicles SET views_count = views_count + 1 WHERE id = ?').run(id);
    logAnalyticsEvent('vehicle_view', id, `Inspected ${existing.make} ${existing.model}`);
    res.json({ ok: true });
  });

  // 5. Server-Side Deterministic Rule-Based EV & DTC Advisor
  app.post('/api/advisor/query', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`advisor:${ip}`, 40, 60_000)) {
      res.status(429).json({ error: 'Advisor rate limit reached. Please wait a moment.' });
      return;
    }
    const question = cleanText(req.body?.question, 800);
    if (question.length < 2) {
      res.status(400).json({ error: 'Please enter a question about an EV, range, maintenance, or DTC code.' });
      return;
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history: AdvisorChatTurn[] = rawHistory
      .slice(-6)
      .map((item: unknown) => {
        const obj = item as { role?: unknown; content?: unknown };
        return {
          role: obj?.role === 'assistant' ? 'assistant' : 'user',
          content: cleanText(obj?.content, 600),
        };
      })
      .filter((h: AdvisorChatTurn) => h.content.length > 0);

    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY is_featured DESC, views_count DESC')
      .all() as Array<Record<string, unknown>>;
    const vehicles = rows.map(mapVehicleRow);
    const settings = getPlatformSettings();

    const result = generateDeterministicAdvisorReply({
      question,
      history,
      vehicles,
      context: req.body?.context,
      electricityRateInrPerKwh: settings.electricityRateInrPerKwh,
    });
    logAnalyticsEvent(
      'advisor_query',
      req.body?.context?.selectedVehicleId ? cleanText(req.body.context.selectedVehicleId, 80) : null,
      question.slice(0, 120)
    );
    res.json(result);
  });

  // 6. Customer Dashboard Persistence (Favorites & Comparison History)
  app.get('/api/customer/favorites', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare('SELECT vehicle_id, created_at FROM favorites WHERE user_id = ? ORDER BY created_at DESC')
      .all(req.user!.id) as Array<{ vehicle_id: string; created_at: string }>;
    res.json({
      favoriteIds: rows.map((r) => r.vehicle_id),
      favorites: rows,
    });
  });

  app.post('/api/customer/favorites', requireAuth, (req: AuthedRequest, res) => {
    const vehicleId = cleanText(req.body?.vehicleId, 80);
    const vehicle = db.prepare('SELECT id, make, model FROM vehicles WHERE id = ?').get(vehicleId) as
      | { id: string; make: string; model: string }
      | undefined;
    if (!vehicle) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    db.prepare(
      'INSERT OR IGNORE INTO favorites (id, user_id, vehicle_id, created_at) VALUES (?, ?, ?, ?)'
    ).run(`fav-${crypto.randomUUID()}`, req.user!.id, vehicleId, new Date().toISOString());
    logAnalyticsEvent('favorite_added', vehicleId, `Saved ${vehicle.make} ${vehicle.model}`);
    res.status(201).json({ ok: true, vehicleId });
  });

  app.delete('/api/customer/favorites/:vehicleId', requireAuth, (req: AuthedRequest, res) => {
    const vehicleId = cleanText(req.params.vehicleId, 80);
    db.prepare('DELETE FROM favorites WHERE user_id = ? AND vehicle_id = ?').run(
      req.user!.id,
      vehicleId
    );
    res.json({ ok: true });
  });

  app.get('/api/customer/comparisons', requireAuth, (req: AuthedRequest, res) => {
    const rows = db
      .prepare(
        'SELECT id, user_id, title, vehicle_ids_json, notes, created_at FROM comparisons WHERE user_id = ? ORDER BY created_at DESC LIMIT 30'
      )
      .all(req.user!.id) as Array<Record<string, unknown>>;
    const comparisons = rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      title: String(r.title),
      vehicleIds: JSON.parse(String(r.vehicle_ids_json || '[]')) as string[],
      notes: String(r.notes || ''),
      createdAt: String(r.created_at),
    }));
    res.json({ comparisons });
  });

  app.post('/api/customer/comparisons', requireAuth, (req: AuthedRequest, res) => {
    const vehicleIds: string[] = Array.isArray(req.body?.vehicleIds)
      ? Array.from(new Set<string>(req.body.vehicleIds.map((x: unknown) => cleanText(x, 80))))
          .filter(Boolean)
          .slice(0, 3)
      : [];
    if (vehicleIds.length < 2) {
      res.status(400).json({ error: 'Select at least 2 vehicles to save a comparison.' });
      return;
    }
    const title = cleanText(req.body?.title || 'EV Comparison', 90);
    const notes = cleanText(req.body?.notes || '', 280);
    const id = `cmp-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    db.prepare(
      'INSERT INTO comparisons (id, user_id, title, vehicle_ids_json, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, req.user!.id, title, JSON.stringify(vehicleIds), notes, createdAt);
    logAnalyticsEvent('comparison_saved', vehicleIds[0], `Compared ${title}`);
    res.status(201).json({
      comparison: { id, userId: req.user!.id, title, vehicleIds, notes, createdAt },
    });
  });

  app.delete('/api/customer/comparisons/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    db.prepare('DELETE FROM comparisons WHERE id = ? AND user_id = ?').run(id, req.user!.id);
    res.json({ ok: true });
  });

  // 6b. EV Real-World Drive Consumption Telemetry Logs (for Range Calibration & Residual Evaluation)
  app.get('/api/telemetry/drive-logs', (req, res) => {
    const vehicleId = cleanText(req.query.vehicleId ?? '', 80);
    const rows = vehicleId
      ? (db
          .prepare('SELECT * FROM ev_drive_logs WHERE vehicle_id = ? ORDER BY recorded_at DESC LIMIT 60')
          .all(vehicleId) as Array<Record<string, unknown>>)
      : (db
          .prepare('SELECT * FROM ev_drive_logs ORDER BY recorded_at DESC LIMIT 60')
          .all() as Array<Record<string, unknown>>);
    res.json({ logs: rows.map(mapDriveLogRow) });
  });

  app.post('/api/telemetry/drive-logs', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`telemetry:${ip}`, 40, 60_000)) {
      res.status(429).json({ error: 'Too many telemetry submissions. Please wait a moment.' });
      return;
    }

    const vehicleId = cleanText(req.body?.vehicleId, 80);
    const distanceKm = Number(req.body?.distanceKm);
    const energyConsumedKwh = Number(req.body?.energyConsumedKwh);
    const predictedWhPerKm = Number(req.body?.predictedWhPerKm);
    const avgSpeedKmh = Number(req.body?.avgSpeedKmh ?? 60);
    const ambientTempC = Number(req.body?.ambientTempC ?? 28);
    const terrainRaw = String(req.body?.terrain ?? 'flat');
    const weatherRaw = String(req.body?.weather ?? 'clear');
    const hvacOn = Boolean(req.body?.hvacOn ?? true);
    const notes = cleanText(req.body?.notes ?? '', 180);

    const vehicleExists = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(vehicleId);
    if (!vehicleExists) {
      res.status(404).json({ error: 'Selected vehicle not found.' });
      return;
    }
    if (!Number.isFinite(distanceKm) || distanceKm < 2 || distanceKm > 2000) {
      res.status(400).json({ error: 'Trip distance must be between 2 and 2,000 km.' });
      return;
    }
    if (!Number.isFinite(energyConsumedKwh) || energyConsumedKwh < 0.3 || energyConsumedKwh > 350) {
      res.status(400).json({ error: 'Energy consumed must be between 0.3 and 350 kWh.' });
      return;
    }
    const actualWhPerKm = Number(((energyConsumedKwh * 1000) / distanceKm).toFixed(1));
    if (actualWhPerKm < 55 || actualWhPerKm > 600) {
      res.status(400).json({
        error: 'Computed consumption (Wh/km) is outside realistic EV bounds (55–600 Wh/km).',
      });
      return;
    }
    if (!Number.isFinite(predictedWhPerKm) || predictedWhPerKm < 55 || predictedWhPerKm > 600) {
      res.status(400).json({ error: 'Predicted consumption (Wh/km) is invalid.' });
      return;
    }
    if (!Number.isFinite(avgSpeedKmh) || avgSpeedKmh < 5 || avgSpeedKmh > 220) {
      res.status(400).json({ error: 'Average speed must be between 5 and 220 km/h.' });
      return;
    }
    if (!Number.isFinite(ambientTempC) || ambientTempC < -25 || ambientTempC > 55) {
      res.status(400).json({ error: 'Ambient temperature must be between -25°C and 55°C.' });
      return;
    }
    const terrain = ['flat', 'city_traffic', 'hilly', 'highway'].includes(terrainRaw)
      ? terrainRaw
      : 'flat';
    const weather = ['clear', 'monsoon', 'fog', 'night'].includes(weatherRaw)
      ? weatherRaw
      : 'clear';

    const id = `drv-${crypto.randomUUID()}`;
    const recordedAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO ev_drive_logs (
        id, vehicle_id, distance_km, energy_consumed_kwh, actual_wh_per_km,
        predicted_wh_per_km, avg_speed_kmh, ambient_temp_c, terrain, weather,
        hvac_on, notes, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      vehicleId,
      Number(distanceKm.toFixed(1)),
      Number(energyConsumedKwh.toFixed(2)),
      actualWhPerKm,
      Number(predictedWhPerKm.toFixed(1)),
      Math.round(avgSpeedKmh),
      Math.round(ambientTempC),
      terrain,
      weather,
      hvacOn ? 1 : 0,
      notes,
      recordedAt
    );

    const inserted = db.prepare('SELECT * FROM ev_drive_logs WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    logAnalyticsEvent(
      'ev_drive_logged',
      vehicleId,
      `Logged ${distanceKm.toFixed(0)} km trip (${actualWhPerKm} Wh/km actual vs ${predictedWhPerKm.toFixed(0)} predicted)`
    );
    res.status(201).json({
      log: mapDriveLogRow(inserted),
      recordToken: createRecordOwnershipToken('drive_log', id),
    });
  });

  app.delete('/api/telemetry/drive-logs/:id', (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    const guard = canModifyScopedRecord(req, 'drive_log', id);
    if (!guard.allowed) {
      res.status(guard.status).json({ error: guard.error });
      return;
    }
    db.prepare('DELETE FROM ev_drive_logs WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // 6c. Vehicle Intelligence Centre — Historical Vehicle Health Reports (SQLite persisted)
  app.get('/api/intelligence/reports', (req, res) => {
    const vehicleId = cleanText(req.query.vehicleId ?? '', 80);
    const rows = vehicleId
      ? (db
          .prepare('SELECT * FROM vehicle_health_reports WHERE vehicle_id = ? ORDER BY created_at DESC LIMIT 40')
          .all(vehicleId) as Array<Record<string, unknown>>)
      : (db
          .prepare('SELECT * FROM vehicle_health_reports ORDER BY created_at DESC LIMIT 40')
          .all() as Array<Record<string, unknown>>);
    res.json({ reports: rows.map(mapHealthReportRow) });
  });

  app.post('/api/intelligence/reports', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`health-report:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Too many report saves. Please wait a moment.' });
      return;
    }

    const vehicleId = cleanText(req.body?.vehicleId, 80);
    const vehicleName = cleanText(req.body?.vehicleName, 90);
    const sourceRaw = String(req.body?.telemetrySource ?? 'simulated');
    const telemetrySource = ['simulated', 'manual_override', 'live_bridge'].includes(sourceRaw)
      ? sourceRaw
      : 'simulated';
    const sohPct = Number(req.body?.sohPct);
    const batteryPct = Number(req.body?.batteryPct);
    const batteryTempC = Number(req.body?.batteryTempC);
    const motorTempC = Number(req.body?.motorTempC);
    const avgTirePsi = Number(req.body?.avgTirePsi);
    const estimatedRangeKm = Number(req.body?.estimatedRangeKm);
    const drivingEfficiencyIndex = Number(req.body?.drivingEfficiencyIndex ?? 80);
    const summary = cleanText(req.body?.summary ?? '', 260);
    const activeFaultCodes: string[] = Array.isArray(req.body?.activeFaultCodes)
      ? Array.from(
          new Set<string>(
            req.body.activeFaultCodes
              .map((c: unknown) => cleanText(c, 16).toUpperCase().replace(/[^A-Z0-9_-]/g, ''))
              .filter(Boolean)
          )
        ).slice(0, 10)
      : [];

    if (!vehicleId || !vehicleName) {
      res.status(400).json({ error: 'Vehicle ID and name are required to save a health report.' });
      return;
    }
    if (!Number.isFinite(sohPct) || sohPct < 40 || sohPct > 100) {
      res.status(400).json({ error: 'State of Health (SOH) must be between 40% and 100%.' });
      return;
    }
    if (!Number.isFinite(batteryPct) || batteryPct < 0 || batteryPct > 100) {
      res.status(400).json({ error: 'Battery charge percentage must be between 0% and 100%.' });
      return;
    }
    if (!Number.isFinite(batteryTempC) || batteryTempC < -20 || batteryTempC > 95) {
      res.status(400).json({ error: 'Battery temperature is out of valid bounds.' });
      return;
    }
    if (!Number.isFinite(motorTempC) || motorTempC < -20 || motorTempC > 165) {
      res.status(400).json({ error: 'Motor temperature is out of valid bounds.' });
      return;
    }
    if (!Number.isFinite(avgTirePsi) || avgTirePsi < 10 || avgTirePsi > 65) {
      res.status(400).json({ error: 'Average tyre pressure must be between 10 and 65 PSI.' });
      return;
    }
    if (!Number.isFinite(estimatedRangeKm) || estimatedRangeKm < 0 || estimatedRangeKm > 1500) {
      res.status(400).json({ error: 'Estimated range must be between 0 and 1,500 km.' });
      return;
    }
    if (!Number.isFinite(drivingEfficiencyIndex) || drivingEfficiencyIndex < 0 || drivingEfficiencyIndex > 100) {
      res.status(400).json({ error: 'Driving efficiency index must be between 0 and 100.' });
      return;
    }

    const id = `vhr-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO vehicle_health_reports (
        id, vehicle_id, vehicle_name, telemetry_source, soh_pct, battery_pct,
        battery_temp_c, motor_temp_c, avg_tire_psi, estimated_range_km,
        driving_efficiency_index, active_fault_codes_json, summary, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      vehicleId,
      vehicleName,
      telemetrySource,
      Number(sohPct.toFixed(1)),
      Number(batteryPct.toFixed(1)),
      Number(batteryTempC.toFixed(1)),
      Number(motorTempC.toFixed(1)),
      Number(avgTirePsi.toFixed(1)),
      Math.round(estimatedRangeKm),
      Math.round(drivingEfficiencyIndex),
      JSON.stringify(activeFaultCodes),
      summary || `${vehicleName} health snapshot · SOH ${sohPct.toFixed(1)}% · ${activeFaultCodes.length} active DTCs`,
      createdAt
    );

    const inserted = db
      .prepare('SELECT * FROM vehicle_health_reports WHERE id = ?')
      .get(id) as Record<string, unknown>;
    logAnalyticsEvent(
      'health_report_saved',
      vehicleId,
      `Saved Vehicle Health Report (${sohPct.toFixed(1)}% SOH, ${activeFaultCodes.length} DTCs)`
    );
    res.status(201).json({
      report: mapHealthReportRow(inserted),
      recordToken: createRecordOwnershipToken('health_report', id),
    });
  });

  app.delete('/api/intelligence/reports/:id', (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    const guard = canModifyScopedRecord(req, 'health_report', id);
    if (!guard.allowed) {
      res.status(guard.status).json({ error: guard.error });
      return;
    }
    db.prepare('DELETE FROM vehicle_health_reports WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // 6d. Road Quality Intelligence — GPS Road Damage & Maintenance Priority (SQLite persisted)
  app.get('/api/road-quality/reports', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM road_quality_reports ORDER BY severity_score DESC, created_at DESC LIMIT 100')
      .all() as Array<Record<string, unknown>>;
    res.json({ reports: rows.map(mapRoadQualityRow) });
  });

  app.post('/api/road-quality/reports', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`road-quality:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Too many road quality submissions. Please wait a moment.' });
      return;
    }

    const roadName = cleanText(req.body?.roadName, 110);
    const city = cleanText(req.body?.city ?? 'Bengaluru', 60) || 'Bengaluru';
    const lat = Number(req.body?.lat);
    const lng = Number(req.body?.lng);
    const damageTypeRaw = String(req.body?.damageType ?? 'pothole');
    const validTypes: RoadDamageType[] = [
      'pothole',
      'alligator_crack',
      'rutting',
      'waterlogging',
      'broken_edge',
      'unmarked_speed_breaker',
    ];
    const damageType: RoadDamageType = validTypes.includes(damageTypeRaw as RoadDamageType)
      ? (damageTypeRaw as RoadDamageType)
      : 'pothole';
    const depthCm = Number(req.body?.depthCm ?? 6);
    const areaSqM = Number(req.body?.areaSqM ?? 1.2);
    const trafficRaw = String(req.body?.trafficVolume ?? 'high');
    const trafficVolume: TrafficVolumeTier = ['low', 'medium', 'high', 'arterial'].includes(trafficRaw)
      ? (trafficRaw as TrafficVolumeTier)
      : 'high';
    const monsoonActive = Boolean(req.body?.monsoonActive);
    const sourceRaw = String(req.body?.source ?? 'field_survey');
    const source = ['camera_cv', 'field_survey', 'simulated_sample'].includes(sourceRaw)
      ? sourceRaw
      : 'field_survey';
    const notes = cleanText(req.body?.notes ?? '', 240);

    if (!roadName) {
      res.status(400).json({ error: 'Road or corridor name is required.' });
      return;
    }
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      res.status(400).json({ error: 'Valid GPS coordinates (latitude and longitude) are required.' });
      return;
    }
    if (!Number.isFinite(depthCm) || depthCm < 0.5 || depthCm > 50) {
      res.status(400).json({ error: 'Damage depth must be between 0.5 cm and 50 cm.' });
      return;
    }
    if (!Number.isFinite(areaSqM) || areaSqM < 0.1 || areaSqM > 100) {
      res.status(400).json({ error: 'Damage area must be between 0.1 m² and 100 m².' });
      return;
    }

    const scored = classifyRoadDamageAndPriority({
      damageType,
      depthCm,
      areaSqM,
      trafficVolume,
      monsoonActive,
    });

    const id = `rq-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO road_quality_reports (
        id, road_name, city, lat, lng, damage_type, depth_cm, area_sqm,
        traffic_volume, monsoon_active, severity_score, severity_tier,
        priority_code, priority_label, estimated_iri, estimated_repair_inr,
        source, notes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      roadName,
      city,
      Number(lat.toFixed(5)),
      Number(lng.toFixed(5)),
      damageType,
      Number(depthCm.toFixed(1)),
      Number(areaSqM.toFixed(2)),
      trafficVolume,
      monsoonActive ? 1 : 0,
      scored.severityScore,
      scored.severityTier,
      scored.priorityCode,
      scored.priorityLabel,
      scored.estimatedIriMPerKm,
      scored.estimatedRepairInr,
      source,
      notes,
      createdAt
    );

    const inserted = db
      .prepare('SELECT * FROM road_quality_reports WHERE id = ?')
      .get(id) as Record<string, unknown>;
    logAnalyticsEvent('road_quality_logged', null, `Logged ${scored.priorityCode} ${damageType} on ${roadName}`);
    res.status(201).json({
      report: mapRoadQualityRow(inserted),
      recordToken: createRecordOwnershipToken('road_quality', id),
    });
  });

  app.delete('/api/road-quality/reports/:id', (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    const guard = canModifyScopedRecord(req, 'road_quality', id, 'rq-seed-');
    if (!guard.allowed) {
      res.status(guard.status).json({ error: guard.error });
      return;
    }
    db.prepare('DELETE FROM road_quality_reports WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // 6e. Engineering Lab — Synthetic CAN Bus Security Incident Logs (SQLite persisted)
  app.get('/api/engineering-lab/can-incidents', (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM can_security_incidents ORDER BY created_at DESC LIMIT 30')
      .all() as Array<Record<string, unknown>>;
    res.json({ incidents: rows.map(mapCanIncidentRow) });
  });

  app.post('/api/engineering-lab/can-incidents', (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`can-incident:${ip}`, 30, 60_000)) {
      res.status(429).json({ error: 'Too many security incident saves. Please wait a moment.' });
      return;
    }

    const scenarioId = cleanText(req.body?.scenarioId, 50);
    const attackLabel = cleanText(req.body?.attackLabel, 100);
    const threatScore = Number(req.body?.threatScore);
    const status = cleanText(req.body?.status ?? 'Intrusion Detected', 40);
    const busLoadPct = Number(req.body?.busLoadPct ?? 50);
    const flaggedFrameCount = Number(req.body?.flaggedFrameCount ?? 0);
    const alertsSummary = cleanText(req.body?.alertsSummary ?? '', 300);

    if (!scenarioId || !attackLabel) {
      res.status(400).json({ error: 'Scenario ID and attack label are required.' });
      return;
    }
    if (!Number.isFinite(threatScore) || threatScore < 0 || threatScore > 100) {
      res.status(400).json({ error: 'Threat score must be between 0 and 100.' });
      return;
    }

    const id = `can-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    db.prepare(`
      INSERT INTO can_security_incidents (
        id, scenario_id, attack_label, threat_score, status, bus_load_pct,
        flagged_frame_count, alerts_summary, synthetic_only, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      id,
      scenarioId,
      attackLabel,
      Math.round(threatScore),
      status,
      Math.max(0, Math.min(100, Math.round(busLoadPct))),
      Math.max(0, Math.min(500, Math.round(flaggedFrameCount))),
      alertsSummary,
      createdAt
    );

    const inserted = db
      .prepare('SELECT * FROM can_security_incidents WHERE id = ?')
      .get(id) as Record<string, unknown>;
    res.status(201).json({
      incident: mapCanIncidentRow(inserted),
      recordToken: createRecordOwnershipToken('can_incident', id),
    });
  });

  app.delete('/api/engineering-lab/can-incidents/:id', (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    const guard = canModifyScopedRecord(req, 'can_incident', id);
    if (!guard.allowed) {
      res.status(guard.status).json({ error: guard.error });
      return;
    }
    db.prepare('DELETE FROM can_security_incidents WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // 7. Analytics Dashboard Aggregations
  app.get('/api/analytics', (_req, res) => {
    const vehicleRows = db
      .prepare('SELECT * FROM vehicles ORDER BY views_count DESC')
      .all() as Array<Record<string, unknown>>;
    const vehicles = vehicleRows.map(mapVehicleRow);

    const favCounts = db
      .prepare('SELECT vehicle_id, COUNT(*) as cnt FROM favorites GROUP BY vehicle_id')
      .all() as Array<{ vehicle_id: string; cnt: number }>;
    const favMap: Record<string, number> = {};
    favCounts.forEach((f) => {
      favMap[f.vehicle_id] = Number(f.cnt);
    });

    const totalComparisons = (
      db.prepare('SELECT COUNT(*) as cnt FROM comparisons').get() as { cnt: number }
    ).cnt;
    const totalFavorites = (
      db.prepare('SELECT COUNT(*) as cnt FROM favorites').get() as { cnt: number }
    ).cnt;
    const totalUsers = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
    const totalAdvisorQueries = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM analytics_events WHERE event_type IN ('advisor_query', 'ai_question')")
        .get() as { cnt: number }
    ).cnt;

    const recentEvents = db
      .prepare('SELECT id, event_type, vehicle_id, detail, created_at FROM analytics_events ORDER BY id DESC LIMIT 12')
      .all() as Array<{
      id: number;
      event_type: string;
      vehicle_id: string | null;
      detail: string;
      created_at: string;
    }>;

    const bodyStyleMap: Record<string, { bodyStyle: string; count: number; avgRange: number; totalViews: number }> = {};
    vehicles.forEach((v) => {
      const cur = bodyStyleMap[v.bodyStyle] ?? {
        bodyStyle: v.bodyStyle.toUpperCase(),
        count: 0,
        avgRange: 0,
        totalViews: 0,
      };
      cur.count += 1;
      cur.avgRange += v.realWorldRangeKm;
      cur.totalViews += v.viewsCount;
      bodyStyleMap[v.bodyStyle] = cur;
    });
    const bodyStyleTrends = Object.values(bodyStyleMap).map((b) => ({
      bodyStyle: b.bodyStyle,
      models: b.count,
      avgRangeKm: Math.round(b.avgRange / Math.max(1, b.count)),
      views: b.totalViews,
    }));

    res.json({
      kpis: {
        totalVehicles: vehicles.length,
        totalViews: vehicles.reduce((acc, v) => acc + v.viewsCount, 0),
        totalFavorites,
        totalComparisons,
        totalUsers,
        totalAdvisorQueries,
      },
      vehicleInterest: vehicles.slice(0, 8).map((v) => ({
        id: v.id,
        name: `${v.make} ${v.model}`.slice(0, 18),
        views: v.viewsCount,
        favorites: favMap[v.id] ?? 0,
        rangeKm: v.realWorldRangeKm,
        priceLakhs: v.priceInrLakhs,
        efficiencyWh: v.efficiencyWhPerKm,
      })),
      bodyStyleTrends,
      recentEvents,
    });
  });

  // 8. Admin Dashboard CRUD & Governance (Strictly Protected by requireAdmin)
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const customers = db
      .prepare(
        `SELECT u.id, u.email, u.name, u.role, u.created_at,
                (SELECT COUNT(*) FROM favorites f WHERE f.user_id = u.id) as favorites_count,
                (SELECT COUNT(*) FROM comparisons c WHERE c.user_id = u.id) as comparisons_count
         FROM users u
         ORDER BY u.created_at DESC
         LIMIT 50`
      )
      .all();
    res.json({
      customers,
      settings: getPlatformSettings(),
    });
  });

  app.post('/api/admin/vehicles', requireAdmin, (req: AuthedRequest, res) => {
    const checked = validateVehiclePayload(req.body ?? {});
    if (checked.error || !checked.data) {
      res.status(400).json({ error: checked.error || 'Invalid vehicle payload.' });
      return;
    }
    const d = checked.data;
    const baseSlug = slugifyId(`${d.make}-${d.model}-${d.trim}`) || `ev-${Date.now()}`;
    const existing = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(baseSlug);
    const id = existing ? `${baseSlug}-${crypto.randomBytes(2).toString('hex')}` : baseSlug;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO vehicles (
        id, make, model, trim, year, body_style, price_inr_lakhs, price_usd,
        price_status, availability_india, spec_source_name, spec_source_url, verified_date, range_test_cycle, glb_model_url,
        wltp_range_km, real_world_range_km, battery_kwh, peak_charge_kw,
        zero_to_hundred_sec, top_speed_kmh, power_hp, drivetrain, adas_level,
        autopilot_features_json, default_color_hex, efficiency_wh_per_km,
        summary, views_count, is_featured, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      d.make,
      d.model,
      d.trim,
      d.year,
      d.bodyStyle,
      d.priceInrLakhs,
      d.priceUsd,
      d.priceStatus,
      d.availabilityIndia,
      d.specSourceName,
      d.specSourceUrl,
      d.verifiedDate,
      d.rangeTestCycle,
      d.glbModelUrl,
      d.wltpRangeKm,
      d.realWorldRangeKm,
      d.batteryKwh,
      d.peakChargeKw,
      d.zeroToHundredSec,
      d.topSpeedKmh,
      d.powerHp,
      d.drivetrain,
      d.adasLevel,
      JSON.stringify(d.autopilotFeatures),
      d.defaultColorHex,
      d.efficiencyWhPerKm,
      d.summary,
      1,
      d.isFeatured ? 1 : 0,
      now,
      now
    );

    const created = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown>;
    logAnalyticsEvent('admin_vehicle_created', id, `Admin added ${d.make} ${d.model} ${d.trim}`);
    res.status(201).json({ vehicle: mapVehicleRow(created) });
  });

  app.put('/api/admin/vehicles/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    const existing = db.prepare('SELECT id FROM vehicles WHERE id = ?').get(id);
    if (!existing) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    const checked = validateVehiclePayload(req.body ?? {});
    if (checked.error || !checked.data) {
      res.status(400).json({ error: checked.error || 'Invalid vehicle payload.' });
      return;
    }
    const d = checked.data;
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE vehicles SET
        make = ?, model = ?, trim = ?, year = ?, body_style = ?,
        price_inr_lakhs = ?, price_usd = ?, price_status = ?, availability_india = ?,
        spec_source_name = ?, spec_source_url = ?, verified_date = ?, range_test_cycle = ?, glb_model_url = ?,
        wltp_range_km = ?, real_world_range_km = ?,
        battery_kwh = ?, peak_charge_kw = ?, zero_to_hundred_sec = ?, top_speed_kmh = ?,
        power_hp = ?, drivetrain = ?, adas_level = ?, autopilot_features_json = ?,
        default_color_hex = ?, efficiency_wh_per_km = ?, summary = ?, is_featured = ?,
        updated_at = ?
      WHERE id = ?
    `).run(
      d.make,
      d.model,
      d.trim,
      d.year,
      d.bodyStyle,
      d.priceInrLakhs,
      d.priceUsd,
      d.priceStatus,
      d.availabilityIndia,
      d.specSourceName,
      d.specSourceUrl,
      d.verifiedDate,
      d.rangeTestCycle,
      d.glbModelUrl,
      d.wltpRangeKm,
      d.realWorldRangeKm,
      d.batteryKwh,
      d.peakChargeKw,
      d.zeroToHundredSec,
      d.topSpeedKmh,
      d.powerHp,
      d.drivetrain,
      d.adasLevel,
      JSON.stringify(d.autopilotFeatures),
      d.defaultColorHex,
      d.efficiencyWhPerKm,
      d.summary,
      d.isFeatured ? 1 : 0,
      now,
      id
    );

    const updated = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown>;
    logAnalyticsEvent('admin_vehicle_updated', id, `Admin updated ${d.make} ${d.model}`);
    res.json({ vehicle: mapVehicleRow(updated) });
  });

  app.delete('/api/admin/vehicles/:id', requireAdmin, (req: AuthedRequest, res) => {
    const id = cleanText(req.params.id, 80);
    const existing = db.prepare('SELECT id, make, model FROM vehicles WHERE id = ?').get(id) as
      | { id: string; make: string; model: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Vehicle not found.' });
      return;
    }
    runInTransaction(() => {
      db.prepare('DELETE FROM favorites WHERE vehicle_id = ?').run(id);
      db.prepare('DELETE FROM vehicles WHERE id = ?').run(id);
      logAnalyticsEvent('admin_vehicle_deleted', id, `Admin removed ${existing.make} ${existing.model}`);
    });
    res.json({ ok: true });
  });

  app.put('/api/admin/settings', requireAdmin, (req: AuthedRequest, res) => {
    const heroHeadline = cleanText(req.body?.heroHeadline, 140);
    const announcement = cleanText(req.body?.announcement, 180);
    const featuredVehicleId = cleanText(req.body?.featuredVehicleId, 80);
    const electricityRate = Number(req.body?.electricityRateInrPerKwh);

    if (!Number.isFinite(electricityRate) || electricityRate < 2 || electricityRate > 45) {
      res.status(400).json({ error: 'Electricity rate must be between ₹2 and ₹45 per kWh.' });
      return;
    }

    const now = new Date().toISOString();
    const upsert = db.prepare(
      'INSERT OR REPLACE INTO platform_settings (key, value, updated_at) VALUES (?, ?, ?)'
    );
    if (heroHeadline) upsert.run('heroHeadline', heroHeadline, now);
    if (announcement) upsert.run('announcement', announcement, now);
    if (featuredVehicleId) upsert.run('featuredVehicleId', featuredVehicleId, now);
    upsert.run('electricityRateInrPerKwh', String(Number(electricityRate.toFixed(2))), now);

    logAnalyticsEvent('admin_settings_updated', null, 'Platform settings updated');
    res.json({ settings: getPlatformSettings() });
  });

  // Safe JSON error handler for /api/* (redacts stack traces and internal paths)
  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      const safeMessage =
        status >= 400 && status < 500 && err instanceof Error
          ? err.message
          : 'An unexpected server error occurred.';
      res.status(status).json({ error: safeMessage });
    }
  );

  // Mount Vite Dev Middleware dynamically ONLY in development mode
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Production bundle not built yet.');
      }
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tesla360 server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });

  const gracefulShutdown = () => {
    httpServer.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeDb();
      process.exit(0);
    }, 3000).unref();
  };

  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Tesla360 server:', err);
  closeDb();
  process.exit(1);
});
