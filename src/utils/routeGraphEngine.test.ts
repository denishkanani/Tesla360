import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DirectedRoadGraph,
  buildAdajanToPalRtoGraph,
  haversineDistanceMeters,
} from './routeGraphEngine';

test('Phase 7: Adajan to Pal RTO corridor verifies Dijkstra vs A* parity and traffic-weighted rerouting with driver approval', () => {
  // 1. Free-flow scenario
  const freeGraph = buildAdajanToPalRtoGraph({
    gauravPathCongestionMultiplier: 1.0,
    lpSavaniCongestionMultiplier: 1.0,
  });

  const dijkstraFree = freeGraph.computeShortestPath({
    startNodeId: 'adajan_patiya',
    goalNodeId: 'pal_rto',
    algorithm: 'dijkstra',
    weightingMode: 'traffic_time',
  });
  const astarFree = freeGraph.computeShortestPath({
    startNodeId: 'adajan_patiya',
    goalNodeId: 'pal_rto',
    algorithm: 'astar',
    weightingMode: 'traffic_time',
  });

  assert.equal(dijkstraFree.found, true);
  assert.equal(astarFree.found, true);
  assert.equal(dijkstraFree.trafficTimeSeconds, astarFree.trafficTimeSeconds);
  assert.ok(astarFree.totalDistanceMeters > 3000 && astarFree.totalDistanceMeters < 7000);
  assert.ok(astarFree.visitedNodesCount <= dijkstraFree.visitedNodesCount);

  // Verify real Surat coordinates start in Adajan (~21.1966, 72.7963) and end at Pal RTO (~21.1808, 72.7621)
  const startCoord = astarFree.path[0];
  const endCoord = astarFree.path[astarFree.path.length - 1];
  assert.ok(haversineDistanceMeters(startCoord, { lat: 21.1966, lng: 72.7963 }) < 50);
  assert.ok(haversineDistanceMeters(endCoord, { lat: 21.1808, lng: 72.7621 }) < 50);

  // 2. Heavy congestion on Gaurav Path triggers alternative faster bypass proposal requiring driver approval
  const congestedGraph = buildAdajanToPalRtoGraph({
    gauravPathCongestionMultiplier: 2.8,
    lpSavaniCongestionMultiplier: 2.2,
  });
  const opt = congestedGraph.computeRouteWithAlternative({
    startNodeId: 'adajan_patiya',
    goalNodeId: 'pal_rto',
    algorithm: 'astar',
    trafficFreshnessStatus: 'live',
    trafficDataAgeSeconds: 0,
  });

  assert.equal(opt.primary.found, true);
  assert.ok(opt.alternative);
  assert.ok(opt.primary.roadNames.some((r) => r.includes('Honey Park') || r.includes('Green City')));
  assert.ok(opt.proposal);
  assert.equal(opt.proposal.requiresDriverApproval, true);
  assert.equal(opt.proposal.approved, false);
  assert.equal(opt.proposal.trafficFreshnessStatus, 'live');
  assert.ok(opt.proposal.delaySavingsMin > 1.0);
});

test('Phase 7: DirectedRoadGraph validates geometry/edges, invalidates cache on traffic updates, and returns failureReason when disconnected', () => {
  const g = new DirectedRoadGraph();
  assert.throws(() => g.addNode({ id: 'bad', name: 'Bad', lat: 120, lng: 72 }), /Invalid node coordinates/);
  g.addNode({ id: 'n1', name: 'A', lat: 21.19, lng: 72.78 });
  g.addNode({ id: 'n2', name: 'B', lat: 21.18, lng: 72.76 });
  g.addNode({ id: 'isolated', name: 'Iso', lat: 21.17, lng: 72.75 });

  assert.throws(
    () =>
      g.addEdge({
        id: 'self',
        from: 'n1',
        to: 'n1',
        roadName: 'Loop',
        distanceMeters: 100,
        baseSpeedKmh: 30,
        trafficMultiplier: 1.0,
        hazardPenaltySeconds: 0,
      }),
    /self-loop/
  );

  g.addEdge({
    id: 'e12',
    from: 'n1',
    to: 'n2',
    roadName: 'Link Rd',
    distanceMeters: 1000,
    baseSpeedKmh: 36,
    trafficMultiplier: 1.0,
    hazardPenaltySeconds: 0,
  });

  assert.throws(
    () =>
      g.addEdge({
        id: 'e12',
        from: 'n1',
        to: 'n2',
        roadName: 'Dup',
        distanceMeters: 1000,
        baseSpeedKmh: 36,
        trafficMultiplier: 1.0,
        hazardPenaltySeconds: 0,
      }),
    /Duplicate edge ID/
  );

  const before = g.computeShortestPath({ startNodeId: 'n1', goalNodeId: 'n2', algorithm: 'astar' });
  assert.equal(before.found, true);
  assert.equal(before.trafficTimeSeconds, 100);

  // Update traffic should invalidate cache cleanly
  g.updateEdgeTraffic('e12', { trafficMultiplier: 2.0 });
  const after = g.computeShortestPath({ startNodeId: 'n1', goalNodeId: 'n2', algorithm: 'astar' });
  assert.equal(after.trafficTimeSeconds, 200);

  const disconnected = g.computeShortestPath({ startNodeId: 'n1', goalNodeId: 'isolated' });
  assert.equal(disconnected.found, false);
  assert.match(disconnected.failureReason ?? '', /No traversable directed corridor/);
});

test('Phase 7: buildDirectedGraphFromOsrm supports dynamic OSRM routes, closures, and alternate edges', async () => {
  const { buildDirectedGraphFromOsrm } = await import('./routeGraphEngine');
  const { graph, startNodeId, goalNodeId } = buildDirectedGraphFromOsrm({
    route: {
      path: [
        { lat: 37.7749, lng: -122.4194 },
        { lat: 37.7849, lng: -122.4094 },
      ],
      steps: [
        {
          id: 's1',
          roadName: 'Market St',
          distanceMeters: 900,
          staticDurationMillis: 90_000,
          startLocation: { lat: 37.7749, lng: -122.4194 },
          endLocation: { lat: 37.78, lng: -122.414 },
          maneuver: 'STRAIGHT',
        },
        {
          id: 's2',
          roadName: 'Van Ness Ave',
          distanceMeters: 800,
          staticDurationMillis: 80_000,
          startLocation: { lat: 37.78, lng: -122.414 },
          endLocation: { lat: 37.7849, lng: -122.4094 },
          maneuver: 'TURN_LEFT',
        },
      ],
      alternates: [
        {
          index: 1,
          description: 'Mission St Bypass',
          distanceMeters: 1850,
          durationMillis: 150_000,
          path: [
            { lat: 37.7749, lng: -122.4194 },
            { lat: 37.778, lng: -122.411 },
            { lat: 37.7849, lng: -122.4094 },
          ],
        },
      ],
    },
    closedRoadNames: ['Market St'],
  });

  const best = graph.computeShortestPath({ startNodeId, goalNodeId, algorithm: 'astar' });
  assert.equal(best.found, true);
  assert.equal(best.roadNames[0], 'Mission St Bypass');
});
