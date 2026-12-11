import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAdajanToPalRtoGraph, haversineDistanceMeters } from './routeGraphEngine';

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
  });

  assert.equal(opt.primary.found, true);
  assert.ok(opt.alternative);
  assert.ok(opt.primary.roadNames.some((r) => r.includes('Honey Park') || r.includes('Green City')));
  assert.ok(opt.proposal);
  assert.equal(opt.proposal.requiresDriverApproval, true);
  assert.equal(opt.proposal.approved, false);
  assert.ok(opt.proposal.delaySavingsMin > 1.0);
});
