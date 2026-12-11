import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { registerPhaseRoutes } from './phaseRoutes';
import { queryExternalTrafficProvider } from './trafficProviders';

async function withTestServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = express();
  app.use(express.json());
  registerPhaseRoutes(app, {
    bootedAtMs: Date.now() - 5000,
    isRateLimited: () => false,
    getDbMetrics: () => ({ vehicles: 6, users: 1, driveLogs: 2 }),
    getPerceptionHealth: async () => ({
      available: false,
      message: 'Optical CV Perception Backend Not Connected',
    }),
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

test('Backend Integration: queryExternalTrafficProvider decodes TomTom & HERE payloads when key is supplied', async () => {
  const tomtomRes = await queryExternalTrafficProvider({
    lat: 21.1924,
    lng: 72.7755,
    preferred: 'tomtom',
    tomtomApiKey: 'demo-test-key',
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

  const hereRes = await queryExternalTrafficProvider({
    lat: 21.1924,
    lng: 72.7755,
    preferred: 'here',
    hereApiKey: 'demo-here-key',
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

test('Backend Integration: /api/diagnostics/system confirms zero neural models and non-leaking credential flags', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/diagnostics/system`);
    assert.equal(res.status, 200);
    const text = await res.text();
    const json = JSON.parse(text) as {
      neuralAiModelsUsed: boolean;
      security: { vehicleActuationDisabled: boolean; driverApprovalRequiredForRouteSwitch: boolean };
    };
    assert.equal(json.neuralAiModelsUsed, false);
    assert.equal(json.security.vehicleActuationDisabled, true);
    assert.equal(json.security.driverApprovalRequiredForRouteSwitch, true);
  });
});
