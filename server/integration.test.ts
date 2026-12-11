import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  createPlateHmacToken,
  createRecordOwnershipToken,
  verifyPlateHmacToken,
  verifyRecordOwnershipToken,
} from './anprSecurity';
import { registerPhaseRoutes } from './phaseRoutes';
import { clearTrafficProviderCache, queryExternalTrafficProvider } from './trafficProviders';

interface TestServerOptions {
  withAuthenticatedUser?: { id: string; email: string; name: string; role: 'customer' | 'admin' };
}

async function withTestServer(
  run: (baseUrl: string) => Promise<void>,
  options: TestServerOptions = {}
): Promise<void> {
  const app = express();
  app.use(express.json());
  if (options.withAuthenticatedUser) {
    const authUser = options.withAuthenticatedUser;
    app.use('/api', (req, _res, next) => {
      if (req.headers.authorization === 'Bearer test-valid-session-token-1234567890') {
        (req as express.Request & { user?: typeof authUser }).user = authUser;
      }
      next();
    });
  }
  const inMemoryAudits: Array<{
    id: string;
    privacyToken: string;
    maskedPlate: string;
    stateCode: string | null;
    formatType: string;
    confidence: number;
    cameraSlot: string;
    createdAt: string;
  }> = [];

  registerPhaseRoutes(app, {
    bootedAtMs: Date.now() - 5000,
    isRateLimited: () => false,
    getDbMetrics: () => ({ vehicles: 6, users: 1, driveLogs: 2 }),
    getPerceptionHealth: async () => ({
      available: false,
      message: 'Optical CV Perception Backend Not Connected',
    }),
    recordAnprAudit: (entry) => {
      const rec = {
        id: entry.id,
        privacyToken: entry.privacyToken,
        maskedPlate: entry.maskedPlate,
        stateCode: entry.stateCode ?? null,
        formatType: entry.formatType ?? 'unknown',
        confidence: entry.confidence ?? 0,
        cameraSlot: entry.cameraSlot ?? 'front_center',
        createdAt: new Date().toISOString(),
      };
      inMemoryAudits.unshift(rec);
      return rec;
    },
    listAnprAudits: (limit = 30) => inMemoryAudits.slice(0, limit),
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('Backend Integration: /api/gnss/status reports honest disconnected hardware when no GNSS device present', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/gnss/status`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { connected: boolean; status: string };
    assert.equal(body.connected, false);
    assert.ok(['disconnected', 'device_node_present_unpolled', 'configured_tcp_standby'].includes(body.status));
  });
});

test('Backend Integration: /api/traffic/live honestly reports unavailable without HERE/TomTom credentials', async () => {
  clearTrafficProviderCache();
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/traffic/live?lat=21.1924&lng=72.7755`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      status: string;
      currentSpeedKmh: null | number;
      fetchedAt: string;
    };
    assert.equal(body.status, 'unavailable');
    assert.equal(body.currentSpeedKmh, null);
    assert.ok(body.fetchedAt);

    // Rejects invalid coordinates
    const badRes = await fetch(`${baseUrl}/api/traffic/live?lat=999&lng=72.77`);
    assert.equal(badRes.status, 400);
  });
});

test('Backend Integration: queryExternalTrafficProvider decodes TomTom & HERE, handles 429 retry, stale cache, and HERE->TomTom fallback', async () => {
  clearTrafficProviderCache();
  const tomtomRes = await queryExternalTrafficProvider({
    lat: 21.1924,
    lng: 72.7755,
    preferred: 'tomtom',
    tomtomApiKey: 'demo-test-key',
    useCache: false,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          flowSegmentData: {
            currentSpeed: 31,
            freeFlowSpeed: 46,
            confidence: 0.94,
            roadClosure: false,
          },
        }),
        { status: 200 }
      ),
  });
  assert.equal(tomtomRes.status, 'ok');
  assert.equal(tomtomRes.provider, 'tomtom');
  assert.equal(tomtomRes.currentSpeedKmh, 31);
  assert.equal(tomtomRes.freeFlowSpeedKmh, 46);

  clearTrafficProviderCache();
  const hereRes = await queryExternalTrafficProvider({
    lat: 21.1924,
    lng: 72.7755,
    preferred: 'here',
    hereApiKey: 'demo-here-key',
    useCache: false,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          results: [
            {
              currentFlow: {
                speed: 10.0, // 36 km/h
                freeFlow: 13.89, // 50 km/h
                jamFactor: 3.1,
                confidence: 0.9,
                traversability: 'open',
              },
            },
          ],
        }),
        { status: 200 }
      ),
  });
  assert.equal(hereRes.status, 'ok');
  assert.equal(hereRes.provider, 'here');
  assert.equal(hereRes.currentSpeedKmh, 36);
  assert.equal(hereRes.freeFlowSpeedKmh, 50);

  // Retry on 429 Retry-After + HERE -> TomTom automatic fallback in 'auto' mode + TTL stale fallback
  clearTrafficProviderCache();
  let hereAttempts = 0;
  let tomtomAttempts = 0;
  const fallbackRes = await queryExternalTrafficProvider({
    lat: 21.1966,
    lng: 72.7963,
    preferred: 'auto',
    hereApiKey: 'demo-here-key',
    tomtomApiKey: 'demo-tomtom-key',
    nowMs: 1_000_000,
    retryDelayMs: 5,
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('hereapi.com')) {
        hereAttempts += 1;
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } });
      }
      tomtomAttempts += 1;
      if (tomtomAttempts === 1) {
        return new Response('upstream busy', { status: 503 });
      }
      return new Response(
        JSON.stringify({
          flowSegmentData: {
            currentSpeed: 29,
            freeFlowSpeed: 42,
            confidence: 0.88,
            roadClosure: false,
          },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(hereAttempts, 3); // initial + 2 retries
  assert.equal(tomtomAttempts, 2); // retry recovered on 2nd attempt
  assert.equal(fallbackRes.status, 'ok');
  assert.equal(fallbackRes.provider, 'tomtom');
  assert.equal(fallbackRes.freshnessStatus, 'live');

  // Fresh cache hit within 45s
  const freshCached = await queryExternalTrafficProvider({
    lat: 21.1966,
    lng: 72.7963,
    preferred: 'auto',
    hereApiKey: 'demo-here-key',
    tomtomApiKey: 'demo-tomtom-key',
    nowMs: 1_020_000,
    fetchImpl: async () => {
      throw new Error('Should not call fetch on fresh cache');
    },
  });
  assert.equal(freshCached.freshnessStatus, 'cached_fresh');
  assert.equal(freshCached.ageSeconds, 20);

  // Stale fallback at 90s when upstream fails
  const staleFallback = await queryExternalTrafficProvider({
    lat: 21.1966,
    lng: 72.7963,
    preferred: 'auto',
    hereApiKey: 'demo-here-key',
    tomtomApiKey: 'demo-tomtom-key',
    nowMs: 1_090_000,
    retryDelayMs: 5,
    fetchImpl: async () => new Response('down', { status: 503 }),
  });
  assert.equal(staleFallback.status, 'ok');
  assert.equal(staleFallback.freshnessStatus, 'stale');
  assert.equal(staleFallback.ageSeconds, 90);
});

test('Backend Integration: /api/navigation/optimize-route computes Adajan -> Pal RTO with driver-approval contract', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/navigation/optimize-route`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        corridorPreset: 'adajan_pal_rto',
        algorithm: 'astar',
        gauravPathCongestionMultiplier: 2.5,
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      corridor: string;
      requiresDriverApproval: boolean;
      autoActuationAllowed: boolean;
      primary: { found: boolean; totalDistanceMeters: number };
      proposal: { delaySavingsMin: number; requiresDriverApproval: boolean } | null;
    };
    assert.equal(data.corridor, 'adajan_pal_rto');
    assert.equal(data.requiresDriverApproval, true);
    assert.equal(data.autoActuationAllowed, false);
    assert.equal(data.primary.found, true);
    assert.ok(data.proposal && data.proposal.delaySavingsMin > 0);
  });
});

test('Backend Integration: HMAC ANPR tokenization, key rotation, and auth-gated masked audit logs', async () => {
  const prevSecret = process.env.TESLA360_ANPR_HMAC_SECRET;
  const prevRotSecret = process.env.TESLA360_ANPR_HMAC_SECRET_PREVIOUS;
  try {
    process.env.TESLA360_ANPR_HMAC_SECRET = 'tesla360-old-anpr-signing-secret-v1';
    delete process.env.TESLA360_ANPR_HMAC_SECRET_PREVIOUS;
    const oldToken = createPlateHmacToken('GJ05AB1234');
    assert.ok(oldToken.privacyToken.startsWith('hmac-'));
    assert.equal(oldToken.maskedPlate, 'GJ05**1234');

    // Rotate key: new primary secret + old secret in PREVIOUS slot
    process.env.TESLA360_ANPR_HMAC_SECRET = 'tesla360-new-anpr-signing-secret-v2';
    process.env.TESLA360_ANPR_HMAC_SECRET_PREVIOUS = 'tesla360-old-anpr-signing-secret-v1';
    const rotatedCheck = verifyPlateHmacToken('GJ-05-AB-1234', oldToken.privacyToken);
    assert.equal(rotatedCheck.valid, true);
    assert.equal(rotatedCheck.rotatedMatch, true);

    await withTestServer(
      async (baseUrl) => {
        const tokRes = await fetch(`${baseUrl}/api/anpr/tokenize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            plate: 'GJ05AB1234',
            cameraSlot: 'front_main',
            confidence: 0.91,
          }),
        });
        assert.equal(tokRes.status, 201);
        const tokJson = (await tokRes.json()) as {
          privacyToken: string;
          maskedPlate: string;
          algorithm: string;
          validFormat: boolean;
        };
        assert.equal(tokJson.algorithm, 'hmac-sha256');
        assert.equal(tokJson.validFormat, true);
        assert.ok(tokJson.privacyToken.startsWith('hmac-'));
        assert.ok(!JSON.stringify(tokJson).includes('GJ05AB1234'));

        const verRes = await fetch(`${baseUrl}/api/anpr/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plate: 'GJ05AB1234', privacyToken: tokJson.privacyToken }),
        });
        assert.equal(verRes.status, 200);
        const verJson = (await verRes.json()) as { valid: boolean; rotatedMatch: boolean };
        assert.equal(verJson.valid, true);
        assert.equal(verJson.rotatedMatch, false);

        // Unauthenticated request to /api/anpr/audit-logs must be rejected
        const unauthLogs = await fetch(`${baseUrl}/api/anpr/audit-logs`);
        assert.equal(unauthLogs.status, 401);

        // Authenticated request returns masked audit logs with zero raw plate text
        const authLogs = await fetch(`${baseUrl}/api/anpr/audit-logs`, {
          headers: { Authorization: 'Bearer test-valid-session-token-1234567890' },
        });
        assert.equal(authLogs.status, 200);
        const logsBody = await authLogs.text();
        assert.ok(!logsBody.includes('GJ05AB1234'));
        const logsJson = JSON.parse(logsBody) as {
          logs: Array<{ privacyToken: string; maskedPlate: string }>;
          rawPlatePersisted: boolean;
        };
        assert.equal(logsJson.rawPlatePersisted, false);
        assert.equal(logsJson.logs.length, 1);
        assert.equal(logsJson.logs[0].privacyToken, tokJson.privacyToken);
      },
      {
        withAuthenticatedUser: {
          id: 'usr-test-1',
          email: 'driver@tesla360.test',
          name: 'Test Driver',
          role: 'customer',
        },
      }
    );
  } finally {
    if (prevSecret === undefined) delete process.env.TESLA360_ANPR_HMAC_SECRET;
    else process.env.TESLA360_ANPR_HMAC_SECRET = prevSecret;
    if (prevRotSecret === undefined) delete process.env.TESLA360_ANPR_HMAC_SECRET_PREVIOUS;
    else process.env.TESLA360_ANPR_HMAC_SECRET_PREVIOUS = prevRotSecret;
  }
});

test('Backend Integration: scoped record ownership tokens & SQLite transaction rollback behave deterministically', async () => {
  const token = createRecordOwnershipToken('drive_log', 'drv-test-42');
  assert.ok(token.startsWith('rec-'));
  assert.equal(verifyRecordOwnershipToken('drive_log', 'drv-test-42', token), true);
  assert.equal(verifyRecordOwnershipToken('drive_log', 'drv-other-99', token), false);
  assert.equal(verifyRecordOwnershipToken('road_quality', 'drv-test-42', token), false);

  const tempDbPath = path.join(os.tmpdir(), `tesla360-tx-test-${Date.now()}.db`);
  const prevDbPath = process.env.TESLA360_DB_PATH;
  process.env.TESLA360_DB_PATH = tempDbPath;
  try {
    const { closeDb, getDb, runInTransaction } = await import(`./db?txtest=${Date.now()}`);
    const db = getDb();
    db.exec('CREATE TABLE IF NOT EXISTS tx_probe (id TEXT PRIMARY KEY);');
    assert.throws(() => {
      runInTransaction(() => {
        db.prepare('INSERT INTO tx_probe (id) VALUES (?)').run('row-should-rollback');
        throw new Error('simulated failure');
      });
    }, /simulated failure/);
    const found = db.prepare('SELECT id FROM tx_probe WHERE id = ?').get('row-should-rollback');
    assert.equal(found, undefined);
    closeDb();
  } finally {
    if (prevDbPath === undefined) delete process.env.TESLA360_DB_PATH;
    else process.env.TESLA360_DB_PATH = prevDbPath;
    const fs = await import('node:fs');
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.unlinkSync(`${tempDbPath}${suffix}`);
      } catch {
        // ignore missing WAL sidecars
      }
    }
  }
});

test('Backend Integration: /api/diagnostics/system confirms zero external API keys, classical CV runtime, anprSecurity retention, and HAL', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/diagnostics/system`);
    assert.equal(res.status, 200);
    const text = await res.text();
    const json = JSON.parse(text) as {
      externalApiKeysRequired: boolean;
      neuralAiModelsUsed: boolean;
      classicalCvRuntime: {
        mode: string;
        neuralModelsUsed: boolean;
        externalApiKeysRequired: boolean;
        modules: Array<{ id: string }>;
      };
      hardwareHal: { readOnlyEnforcement: boolean };
      anprSecurity: { algorithm: string; rawPlatePersistenceAllowed: boolean; retentionHours: number };
      trafficProviders: { health: { hereRequests: number; tomtomRequests: number; cacheHits: number } };
      security: {
        zeroExternalApiKeys: boolean;
        vehicleActuationDisabled: boolean;
        driverApprovalRequiredForRouteSwitch: boolean;
        hmacPlateTokenization: boolean;
      };
    };
    assert.equal(json.externalApiKeysRequired, false);
    assert.equal(json.neuralAiModelsUsed, false);
    assert.equal(json.classicalCvRuntime.neuralModelsUsed, false);
    assert.equal(json.classicalCvRuntime.externalApiKeysRequired, false);
    assert.ok(json.classicalCvRuntime.modules.length >= 4);
    assert.equal(json.hardwareHal.readOnlyEnforcement, true);
    assert.equal(json.security.zeroExternalApiKeys, true);
    assert.equal(json.security.vehicleActuationDisabled, true);
    assert.equal(json.security.driverApprovalRequiredForRouteSwitch, true);
    assert.equal(json.security.hmacPlateTokenization, true);
    assert.equal(json.anprSecurity.algorithm, 'hmac-sha256');
    assert.equal(json.anprSecurity.rawPlatePersistenceAllowed, false);
    assert.ok(json.anprSecurity.retentionHours >= 1);
    assert.equal(typeof json.trafficProviders.health.hereRequests, 'number');
  });
});

test('Backend Integration: /api/hardware/hal, /api/ml/predict-range, and admin-only DELETE /api/anpr/purge', async () => {
  await withTestServer(async (baseUrl) => {
    const halRes = await fetch(`${baseUrl}/api/hardware/hal`);
    assert.equal(halRes.status, 200);
    const halJson = (await halRes.json()) as {
      zeroExternalApiKeys: boolean;
      autoActuationAllowed: boolean;
      subsystems: Array<{ id: string; status: string }>;
    };
    assert.equal(halJson.zeroExternalApiKeys, true);
    assert.equal(halJson.autoActuationAllowed, false);
    assert.ok(halJson.subsystems.length >= 4);

    const mlRes = await fetch(`${baseUrl}/api/ml/predict-range`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        avgSpeedKmh: 72,
        ambientTempC: 34,
        hvacOn: true,
        terrain: 'highway',
        weather: 'clear',
        batteryKwh: 78,
        batteryPct: 80,
        logs: [
          {
            id: '1', vehicleId: 'v1', distanceKm: 80, energyConsumedKwh: 12,
            actualWhPerKm: 150, predictedWhPerKm: 148, avgSpeedKmh: 60, ambientTempC: 26,
            terrain: 'flat', weather: 'clear', hvacOn: false, notes: '', recordedAt: '2026-01-01',
          },
          {
            id: '2', vehicleId: 'v1', distanceKm: 110, energyConsumedKwh: 19.8,
            actualWhPerKm: 180, predictedWhPerKm: 165, avgSpeedKmh: 95, ambientTempC: 36,
            terrain: 'highway', weather: 'clear', hvacOn: true, notes: '', recordedAt: '2026-01-02',
          },
          {
            id: '3', vehicleId: 'v1', distanceKm: 65, energyConsumedKwh: 11.7,
            actualWhPerKm: 180, predictedWhPerKm: 162, avgSpeedKmh: 55, ambientTempC: 31,
            terrain: 'hilly', weather: 'monsoon', hvacOn: true, notes: '', recordedAt: '2026-01-03',
          },
          {
            id: '4', vehicleId: 'v1', distanceKm: 90, energyConsumedKwh: 14.4,
            actualWhPerKm: 160, predictedWhPerKm: 155, avgSpeedKmh: 75, ambientTempC: 28,
            terrain: 'highway', weather: 'clear', hvacOn: true, notes: '', recordedAt: '2026-01-04',
          },
        ],
      }),
    });
    assert.equal(mlRes.status, 200);
    const mlJson = (await mlRes.json()) as {
      zeroExternalApiKeys: boolean;
      modelMode: string;
      predictedWhPerKm: number;
      predictedRangeKm: number;
      anomalies: Array<{ metric: string }>;
    };
    assert.equal(mlJson.zeroExternalApiKeys, true);
    assert.equal(mlJson.modelMode, 'online_ridge_regression');
    assert.ok(mlJson.predictedWhPerKm > 100 && mlJson.predictedRangeKm > 50);
    assert.equal(mlJson.anomalies.length, 4);

    // Customer role cannot purge ANPR logs (403)
    const custPurge = await fetch(`${baseUrl}/api/anpr/purge`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-valid-session-token-1234567890' },
    });
    assert.equal(custPurge.status, 403);
  }, {
    withAuthenticatedUser: {
      id: 'usr-cust-1',
      email: 'cust@tesla360.test',
      name: 'Customer',
      role: 'customer',
    },
  });

  await withTestServer(async (baseUrl) => {
    const adminPurge = await fetch(`${baseUrl}/api/anpr/purge?all=true`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-valid-session-token-1234567890' },
    });
    assert.equal(adminPurge.status, 200);
    const purgeJson = (await adminPurge.json()) as { ok: boolean; mode: string };
    assert.equal(purgeJson.ok, true);
    assert.equal(purgeJson.mode, 'all');
  }, {
    withAuthenticatedUser: {
      id: 'usr-admin-1',
      email: 'admin@tesla360.test',
      name: 'Admin',
      role: 'admin',
    },
  });
});
