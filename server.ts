import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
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
} from './server/auth';
import {
  getDb,
  getPlatformSettings,
  logAnalyticsEvent,
  mapVehicleRow,
  type VehicleRecord,
} from './server/db';
import { generateCarAssistantReply, type AssistantChatTurn } from './server/ai';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Sliding-window in-memory rate limiter for auth & AI endpoints
const rateBuckets = new Map<string, number[]>();
function isRateLimited(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (rateBuckets.get(bucketKey) ?? []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    rateBuckets.set(bucketKey, list);
    return true;
  }
  list.push(now);
  rateBuckets.set(bucketKey, list);
  return false;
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

  // Baseline security headers (avoid X-Frame-Options so AI Studio preview iframe works cleanly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Explicit allowlisted CORS only (never wildcard on authenticated routes)
  const allowedOrigins = new Set(
    (process.env.TESLA360_ALLOWED_ORIGINS || 'http://localhost:3000,http://127.0.0.1:3000')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', attachUser);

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
      aiAssistantReady: Boolean((process.env.GEMINI_API_KEY ?? '').trim()),
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Structured REST API Documentation
  app.get('/api/docs', (_req, res) => {
    res.json({
      openapi: '3.1.0',
      info: {
        title: 'Tesla360 Automotive Experience Platform API',
        version: '2.0.0',
        description:
          'Full-stack EV discovery, Gemini AI Car Assistant, customer favorites & comparison history, analytics, and RBAC admin management.',
      },
      endpoints: [
        { method: 'GET', path: '/api/health', auth: 'Public', summary: 'Server, SQLite, and Gemini health metrics' },
        { method: 'GET', path: '/api/vehicles', auth: 'Public', summary: 'List all EVs with optional search & bodyStyle filter' },
        { method: 'POST', path: '/api/vehicles/:id/view', auth: 'Public', summary: 'Record vehicle discovery view for analytics' },
        { method: 'POST', path: '/api/ai/assistant', auth: 'Public (Rate-limited)', summary: 'Ask Gemini AI Car Assistant about EVs, range, charging, and maintenance' },
        { method: 'POST', path: '/api/auth/register', auth: 'Public', summary: 'Register customer account (scrypt hashed password)' },
        { method: 'POST', path: '/api/auth/login', auth: 'Public', summary: 'Sign in and receive Bearer session token' },
        { method: 'GET', path: '/api/auth/me', auth: 'Bearer', summary: 'Fetch active authenticated profile & role' },
        { method: 'POST', path: '/api/auth/admin-claim', auth: 'First-run only', summary: 'Atomically claim admin access when env passcode is unset' },
        { method: 'POST', path: '/api/auth/admin-login', auth: 'Public', summary: 'Authenticate as platform administrator' },
        { method: 'GET/POST/DELETE', path: '/api/customer/favorites', auth: 'Bearer', summary: 'Manage customer favorite vehicles' },
        { method: 'GET/POST/DELETE', path: '/api/customer/comparisons', auth: 'Bearer', summary: 'Manage saved vehicle comparison history' },
        { method: 'GET', path: '/api/analytics', auth: 'Public', summary: 'Vehicle interest trends, top favorites, and activity feed' },
        { method: 'POST/PUT/DELETE', path: '/api/admin/vehicles', auth: 'Admin Bearer', summary: 'Create, update, or remove EV catalog entries' },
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
    try {
      db.prepare(
        'INSERT INTO admin_claim (id, password_hash, claimed_by_email, claimed_at) VALUES (1, ?, ?, ?)'
      ).run(hashed, email, now);
    } catch {
      res.status(409).json({ error: 'Admin access was already claimed.' });
      return;
    }

    let adminUser = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(email) as
      | { id: string; email: string; name: string }
      | undefined;

    if (!adminUser) {
      const id = `adm-${crypto.randomUUID()}`;
      db.prepare(
        'INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, email, name, 'admin', hashed, now);
      adminUser = { id, email, name };
    } else {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run('admin', adminUser.id);
    }

    const token = createSession(adminUser.id, 'admin');
    logAnalyticsEvent('admin_claimed', null, `Platform admin claimed by ${email}`);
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

  // 5. Server-Side Gemini AI Car Assistant
  app.post('/api/ai/assistant', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (isRateLimited(`ai:${ip}`, 20, 60_000)) {
      res.status(429).json({ error: 'AI assistant rate limit reached. Please wait a moment.' });
      return;
    }
    const question = cleanText(req.body?.question, 800);
    if (question.length < 2) {
      res.status(400).json({ error: 'Please ask a question about any EV, range, or maintenance.' });
      return;
    }

    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const history: AssistantChatTurn[] = rawHistory
      .slice(-6)
      .map((item: unknown) => {
        const obj = item as { role?: unknown; content?: unknown };
        return {
          role: obj?.role === 'assistant' ? 'assistant' : 'user',
          content: cleanText(obj?.content, 600),
        };
      })
      .filter((h: AssistantChatTurn) => h.content.length > 0);

    const rows = db
      .prepare('SELECT * FROM vehicles ORDER BY is_featured DESC, views_count DESC')
      .all() as Array<Record<string, unknown>>;
    const vehicles = rows.map(mapVehicleRow);

    try {
      const result = await generateCarAssistantReply({
        question,
        history,
        vehicles,
        context: req.body?.context,
      });
      logAnalyticsEvent(
        'ai_question',
        req.body?.context?.selectedVehicleId ? cleanText(req.body.context.selectedVehicleId, 80) : null,
        question.slice(0, 120)
      );
      res.json(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach Gemini AI service right now.';
      const statusCode = message.includes('GEMINI_API_KEY') ? 503 : 502;
      res.status(statusCode).json({ error: message });
    }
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
    const totalAiQuestions = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM analytics_events WHERE event_type = 'ai_question'")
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
        totalAiQuestions,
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
        wltp_range_km, real_world_range_km, battery_kwh, peak_charge_kw,
        zero_to_hundred_sec, top_speed_kmh, power_hp, drivetrain, adas_level,
        autopilot_features_json, default_color_hex, efficiency_wh_per_km,
        summary, views_count, is_featured, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      d.make,
      d.model,
      d.trim,
      d.year,
      d.bodyStyle,
      d.priceInrLakhs,
      d.priceUsd,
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
        price_inr_lakhs = ?, price_usd = ?, wltp_range_km = ?, real_world_range_km = ?,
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
    db.prepare('DELETE FROM favorites WHERE vehicle_id = ?').run(id);
    db.prepare('DELETE FROM vehicles WHERE id = ?').run(id);
    logAnalyticsEvent('admin_vehicle_deleted', id, `Admin removed ${existing.make} ${existing.model}`);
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

  // Mount Vite Dev Middleware or Production Static Files
  if (!IS_PROD) {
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tesla360 server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Tesla360 server:', err);
  process.exit(1);
});
