/**
 * Modular Express routes for Phases 5, 6, 7, and 8:
 * - Phase 5: GET /api/gnss/status
 * - Phase 6: GET /api/traffic/live (HERE v7 / TomTom v4 via server env keys only)
 * - Phase 7: POST /api/navigation/optimize-route (Dijkstra & A* on DirectedRoadGraph, Adajan -> Pal RTO)
 * - Phase 8: GET /api/diagnostics/system (security-safe health & hardware readiness diagnostics)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Express } from 'express';
import type { AuthedRequest } from './auth.ts';
import {
  createPlateHmacToken,
  getAnprSecurityStatus,
  verifyPlateHmacToken,
} from './anprSecurity.ts';
import type { AnprAuditLogRecord } from './db.ts';
import {
  getTrafficProviderHealth,
  queryExternalTrafficProvider,
} from './trafficProviders.ts';
import { validateIndianPlateFormat } from '../src/utils/anprEngine.ts';
import {
  buildAdajanToPalRtoGraph,
  DirectedRoadGraph,
  type RoadGraphEdge,
  type RoadGraphNode,
} from '../src/utils/routeGraphEngine.ts';

export interface PhaseRoutesDeps {
  bootedAtMs: number;
  isRateLimited: (bucketKey: string, maxRequests: number, windowMs: number) => boolean;
  getDbMetrics: () => { vehicles: number; users: number; driveLogs: number };
  getPerceptionHealth: () => Promise<{ available: boolean; message: string }>;
  recordAnprAudit?: (entry: {
    id: string;
    privacyToken: string;
    maskedPlate: string;
    stateCode?: string | null;
    formatType?: string;
    confidence?: number;
    cameraSlot?: string;
  }) => AnprAuditLogRecord;
  listAnprAudits?: (limit?: number) => AnprAuditLogRecord[];
}

export function registerPhaseRoutes(app: Express, deps: PhaseRoutesDeps): void {
  // Phase 5: Physical GNSS receiver adapter readiness (Serial / TCP NMEA)
  app.get('/api/gnss/status', (_req, res) => {
    const serialPath = (process.env.TESLA360_GNSS_SERIAL_DEVICE ?? '/dev/ttyACM0').trim();
    const tcpHost = (process.env.TESLA360_GNSS_TCP_HOST ?? '').trim();
    const tcpPort = Number(process.env.TESLA360_GNSS_TCP_PORT ?? '2947');

    let serialExists = false;
    try {
      serialExists = Boolean(serialPath) && fs.existsSync(serialPath);
    } catch {
      serialExists = false;
    }

    if (serialExists) {
      res.json({
        connected: false,
        status: 'device_node_present_unpolled',
        transport: 'serial_nmea',
        device: serialPath,
        fallbackMode: 'browser_geolocation_or_manual_pin',
        reason: 'Serial GNSS node detected on host; attach Python GNSS daemon for live NMEA-0183 feed.',
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    if (tcpHost) {
      res.json({
        connected: false,
        status: 'configured_tcp_standby',
        transport: 'tcp_nmea',
        device: `${tcpHost}:${Number.isFinite(tcpPort) ? tcpPort : 2947}`,
        fallbackMode: 'browser_geolocation_or_manual_pin',
        reason: 'NMEA TCP endpoint configured; connect Python perception daemon for live polling.',
        checkedAt: new Date().toISOString(),
      });
      return;
    }

    res.json({
      connected: false,
      status: 'disconnected',
      transport: 'none',
      device: null,
      fallbackMode: 'browser_geolocation_or_manual_pin',
      reason:
        'No physical USB/UART GNSS receiver detected; using browser Geolocation API or manual OpenStreetMap pin.',
      checkedAt: new Date().toISOString(),
    });
  });

  // Phase 6: External Real-Time Traffic Provider Query (HERE / TomTom, server keys only)
  app.get('/api/traffic/live', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (deps.isRateLimited(`traffic-live:${ip}`, 30, 60_000)) {
      res.status(429).json({
        status: 'unavailable',
        provider: 'none',
        fetchedAt: new Date().toISOString(),
        currentSpeedKmh: null,
        freeFlowSpeedKmh: null,
        jamFactor: null,
        confidence: null,
        roadClosed: null,
        message: 'Traffic query rate limit exceeded. Please pause briefly.',
        sourceDetail: 'Rate Limited',
        configuredProviders: {
          here: Boolean(process.env.HERE_API_KEY),
          tomtom: Boolean(process.env.TOMTOM_API_KEY),
        },
      });
      return;
    }

    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const providerRaw = String(req.query.provider ?? 'auto').toLowerCase();
    const preferred: 'auto' | 'here' | 'tomtom' =
      providerRaw === 'here' || providerRaw === 'tomtom' ? providerRaw : 'auto';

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

    const result = await queryExternalTrafficProvider({ lat, lng, preferred });
    res.json(result);
  });

  // Phase 7: Deterministic Directed-Graph Route Optimization (Dijkstra & A* + Delay Comparison)
  app.post('/api/navigation/optimize-route', (req, res) => {
    const ip = req.ip || 'unknown';
    if (deps.isRateLimited(`nav-opt:${ip}`, 40, 60_000)) {
      res.status(429).json({ error: 'Route optimization rate limit exceeded.' });
      return;
    }

    const body = (req.body ?? {}) as {
      corridorPreset?: string;
      algorithm?: string;
      startNodeId?: string;
      goalNodeId?: string;
      gauravPathCongestionMultiplier?: number;
      lpSavaniCongestionMultiplier?: number;
      nodes?: RoadGraphNode[];
      edges?: RoadGraphEdge[];
    };

    const algorithm: 'astar' | 'dijkstra' =
      body.algorithm === 'dijkstra' ? 'dijkstra' : 'astar';

    if (body.corridorPreset === 'adajan_pal_rto' || (!body.nodes && !body.edges)) {
      const gauravMult = Number(body.gauravPathCongestionMultiplier ?? 1.0);
      const hasLpOverride = body.lpSavaniCongestionMultiplier !== undefined;
      const lpMult = hasLpOverride ? Number(body.lpSavaniCongestionMultiplier) : undefined;
      if (
        !Number.isFinite(gauravMult) ||
        gauravMult < 0.8 ||
        gauravMult > 6.0 ||
        (lpMult !== undefined && (!Number.isFinite(lpMult) || lpMult < 0.8 || lpMult > 6.0))
      ) {
        res.status(400).json({ error: 'Congestion multipliers must be between 0.8 and 6.0.' });
        return;
      }

      const graph = buildAdajanToPalRtoGraph({
        gauravPathCongestionMultiplier: gauravMult,
        ...(lpMult !== undefined ? { lpSavaniCongestionMultiplier: lpMult } : {}),
      });

      const startId = typeof body.startNodeId === 'string' && body.startNodeId ? body.startNodeId : 'adajan_patiya';
      const goalId = typeof body.goalNodeId === 'string' && body.goalNodeId ? body.goalNodeId : 'pal_rto';

      const result = graph.computeRouteWithAlternative({
        startNodeId: startId,
        goalNodeId: goalId,
        algorithm,
      });

      if (!result.primary.found) {
        res.status(404).json({ error: 'No directed path found between requested corridor nodes.' });
        return;
      }

      res.json({
        corridor: 'adajan_pal_rto',
        requiresDriverApproval: true,
        autoActuationAllowed: false,
        ...result,
      });
      return;
    }

    // Custom directed graph validation
    const nodes = Array.isArray(body.nodes) ? body.nodes : [];
    const edges = Array.isArray(body.edges) ? body.edges : [];
    if (nodes.length < 2 || nodes.length > 250 || edges.length < 1 || edges.length > 1000) {
      res.status(400).json({ error: 'Custom graph requires 2..250 nodes and 1..1000 directed edges.' });
      return;
    }

    const startId = String(body.startNodeId ?? '');
    const goalId = String(body.goalNodeId ?? '');
    if (!startId || !goalId) {
      res.status(400).json({ error: 'startNodeId and goalNodeId are required for custom graph routing.' });
      return;
    }

    try {
      const graph = new DirectedRoadGraph();
      for (const n of nodes) {
        if (
          !n ||
          typeof n.id !== 'string' ||
          !Number.isFinite(n.lat) ||
          !Number.isFinite(n.lng)
        ) {
          res.status(400).json({ error: 'Invalid graph node entry.' });
          return;
        }
        graph.addNode({
          id: n.id.slice(0, 64),
          name: String(n.name ?? n.id).slice(0, 100),
          lat: n.lat,
          lng: n.lng,
        });
      }
      for (const e of edges) {
        if (
          !e ||
          typeof e.id !== 'string' ||
          typeof e.from !== 'string' ||
          typeof e.to !== 'string' ||
          !Number.isFinite(e.distanceMeters) ||
          e.distanceMeters <= 0 ||
          !Number.isFinite(e.baseSpeedKmh) ||
          e.baseSpeedKmh <= 0
        ) {
          res.status(400).json({ error: 'Invalid directed graph edge entry.' });
          return;
        }
        graph.addEdge({
          id: e.id.slice(0, 64),
          from: e.from,
          to: e.to,
          roadName: String(e.roadName ?? e.id).slice(0, 100),
          distanceMeters: e.distanceMeters,
          baseSpeedKmh: e.baseSpeedKmh,
          trafficMultiplier: Number.isFinite(e.trafficMultiplier) ? e.trafficMultiplier : 1.0,
          hazardPenaltySeconds: Number.isFinite(e.hazardPenaltySeconds)
            ? e.hazardPenaltySeconds
            : 0,
          closed: Boolean(e.closed),
        });
      }

      const result = graph.computeRouteWithAlternative({
        startNodeId: startId,
        goalNodeId: goalId,
        algorithm,
      });
      res.json({
        corridor: 'custom_directed_graph',
        requiresDriverApproval: true,
        autoActuationAllowed: false,
        ...result,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unable to evaluate custom road graph.',
      });
    }
  });

  // Phase 4: Privacy-First HMAC ANPR Tokenization, Verification & Masked Audit Trail
  app.post('/api/anpr/tokenize', (req, res) => {
    const ip = req.ip || 'unknown';
    if (deps.isRateLimited(`anpr-tokenize:${ip}`, 60, 60_000)) {
      res.status(429).json({ error: 'ANPR tokenization rate limit reached. Please pause briefly.' });
      return;
    }

    const rawPlate = typeof req.body?.plate === 'string' ? req.body.plate.trim() : '';
    const cameraSlot =
      typeof req.body?.cameraSlot === 'string' && req.body.cameraSlot.trim()
        ? req.body.cameraSlot.trim().slice(0, 40)
        : 'front_center';
    const confidence = Number(req.body?.confidence ?? 0);

    const syntax = validateIndianPlateFormat(rawPlate);
    if (syntax.normalized.length < 4) {
      res.status(400).json({
        error: 'Number plate not readable.',
        readable: false,
      });
      return;
    }

    const tokenized = createPlateHmacToken(syntax.normalized);
    const auditRecord = deps.recordAnprAudit?.({
      id: `anpr-${crypto.randomUUID()}`,
      privacyToken: tokenized.privacyToken,
      maskedPlate: tokenized.maskedPlate,
      stateCode: syntax.stateCode,
      formatType: syntax.formatType,
      confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
      cameraSlot,
    });

    res.status(201).json({
      privacyToken: tokenized.privacyToken,
      maskedPlate: tokenized.maskedPlate,
      algorithm: tokenized.algorithm,
      keyMode: tokenized.keyMode,
      validFormat: syntax.valid,
      formatType: syntax.formatType,
      stateCode: syntax.stateCode,
      reason: syntax.reason,
      auditId: auditRecord?.id ?? null,
    });
  });

  app.post('/api/anpr/verify', (req, res) => {
    const ip = req.ip || 'unknown';
    if (deps.isRateLimited(`anpr-verify:${ip}`, 60, 60_000)) {
      res.status(429).json({ error: 'ANPR verification rate limit reached. Please pause briefly.' });
      return;
    }

    const rawPlate = typeof req.body?.plate === 'string' ? req.body.plate.trim() : '';
    const privacyToken =
      typeof req.body?.privacyToken === 'string' ? req.body.privacyToken.trim() : '';
    if (!rawPlate || !privacyToken) {
      res.status(400).json({ error: 'Both plate and privacyToken are required.' });
      return;
    }

    const verification = verifyPlateHmacToken(rawPlate, privacyToken);
    res.json({
      valid: verification.valid,
      rotatedMatch: verification.rotatedMatch,
      algorithm: 'hmac-sha256',
    });
  });

  app.get('/api/anpr/audit-logs', (req: AuthedRequest, res) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required to view ANPR audit logs.' });
      return;
    }
    const rawLimit = Number(req.query.limit ?? 30);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.round(rawLimit))) : 30;
    const logs = deps.listAnprAudits ? deps.listAnprAudits(limit) : [];
    res.json({
      logs,
      rawPlatePersisted: false,
    });
  });

  // Phase 8: Security-Safe System & Hardware Diagnostics
  app.get('/api/diagnostics/system', async (_req, res) => {
    const dbMetrics = deps.getDbMetrics();
    const perception = await deps.getPerceptionHealth();
    const hereConfigured = Boolean((process.env.HERE_API_KEY ?? '').trim());
    const tomtomConfigured = Boolean((process.env.TOMTOM_API_KEY ?? '').trim());
    const anprSecurity = getAnprSecurityStatus();

    res.json({
      service: 'Tesla360 Platform & Perception Gateway',
      status: 'operational',
      uptimeSeconds: Math.round((Date.now() - deps.bootedAtMs) / 1000),
      nodeVersion: process.version,
      neuralAiModelsUsed: false,
      database: dbMetrics,
      perceptionBackend: perception,
      trafficProviders: {
        hereConfigured,
        tomtomConfigured,
        mode: hereConfigured ? 'here_v7' : tomtomConfigured ? 'tomtom_v4' : 'unconfigured_honest_unavailable',
        health: getTrafficProviderHealth(),
      },
      gnssHardware: {
        serialConfigured: Boolean((process.env.TESLA360_GNSS_SERIAL_DEVICE ?? '').trim()),
        tcpConfigured: Boolean((process.env.TESLA360_GNSS_TCP_HOST ?? '').trim()),
        browserGeolocationSupported: true,
      },
      anprSecurity,
      security: {
        serverSideKeysOnly: true,
        privacyPlateMaskingDefault: true,
        noRawPlateStorage: true,
        hmacPlateTokenization: true,
        driverApprovalRequiredForRouteSwitch: true,
        vehicleActuationDisabled: true,
      },
      timestamp: new Date().toISOString(),
    });
  });
}
