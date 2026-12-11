/**
 * Phase 7 Intelligent Directed-Graph Route Optimization Engine.
 *
 * Implements:
 * - Directed road graph data structure (`DirectedRoadGraph`)
 * - Classical shortest-path algorithms: Dijkstra & A* (admissible Haversine heuristic)
 * - Traffic-weighted & hazard-penalized edge travel time
 * - Alternative route discovery with explicit delay comparison
 * - Driver-approved route switch proposal builder (NEVER auto-switches or controls vehicle)
 * - Real-coordinate Adajan -> Pal RTO (Surat, Gujarat) corridor graph builder for
 *   deterministic routing verification with real geographic coordinates.
 */

import type { LatLngLiteral } from '../types/trip';

export interface RoadGraphNode {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface RoadGraphEdge {
  id: string;
  from: string;
  to: string;
  roadName: string;
  distanceMeters: number;
  baseSpeedKmh: number;
  trafficMultiplier: number; // 1.0 = free flow, >1.0 = congestion delay factor
  hazardPenaltySeconds: number; // waterlogging/pothole/closure delay penalty
  closed?: boolean;
}

export interface GraphRouteResult {
  found: boolean;
  algorithm: 'dijkstra' | 'astar';
  weightingMode: 'distance' | 'traffic_time';
  nodeIds: string[];
  edgeIds: string[];
  roadNames: string[];
  path: LatLngLiteral[];
  totalDistanceMeters: number;
  staticTimeSeconds: number;
  trafficTimeSeconds: number;
  delaySeconds: number;
  visitedNodesCount: number;
  failureReason?: string;
  timedOut?: boolean;
}

export interface RouteSwitchProposal {
  id: string;
  recommendedEdgeIds: string[];
  recommendedCorridorLabel: string;
  primaryTimeMin: number;
  alternateTimeMin: number;
  delaySavingsMin: number;
  distanceDeltaKm: number;
  reason: string;
  path: LatLngLiteral[];
  trafficFreshnessStatus?: 'live' | 'cached_fresh' | 'stale' | 'unavailable';
  trafficDataAgeSeconds?: number;
  requiresDriverApproval: true;
  approved: boolean;
}

const EARTH_RADIUS_M = 6371000;

export function haversineDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const c =
    s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(c), Math.sqrt(1 - c));
}

export function edgeStaticSeconds(edge: RoadGraphEdge): number {
  const mps = Math.max(1.5, edge.baseSpeedKmh / 3.6);
  return edge.distanceMeters / mps;
}

export function edgeTrafficSeconds(edge: RoadGraphEdge): number {
  if (edge.closed) return Number.POSITIVE_INFINITY;
  const mult = Math.max(0.85, edge.trafficMultiplier);
  return edgeStaticSeconds(edge) * mult + Math.max(0, edge.hazardPenaltySeconds);
}

export class DirectedRoadGraph {
  private readonly nodes = new Map<string, RoadGraphNode>();
  private readonly edges = new Map<string, RoadGraphEdge>();
  private readonly adj = new Map<string, string[]>();
  private readonly routeCache = new Map<string, GraphRouteResult>();
  private static readonly MAX_CACHE_ENTRIES = 64;

  private invalidateCache(): void {
    this.routeCache.clear();
  }

  addNode(node: RoadGraphNode): void {
    if (
      !node.id ||
      !Number.isFinite(node.lat) ||
      !Number.isFinite(node.lng) ||
      node.lat < -90 ||
      node.lat > 90 ||
      node.lng < -180 ||
      node.lng > 180
    ) {
      throw new Error(`Invalid node coordinates or ID for node ${String(node?.id ?? '')}`);
    }
    this.nodes.set(node.id, { ...node });
    if (!this.adj.has(node.id)) {
      this.adj.set(node.id, []);
    }
    this.invalidateCache();
  }

  addEdge(edge: RoadGraphEdge, options?: { allowOverwrite?: boolean }): void {
    if (!edge.id || edge.from === edge.to) {
      throw new Error(`Invalid edge or self-loop detected for edge ${String(edge?.id ?? '')}`);
    }
    if (!Number.isFinite(edge.distanceMeters) || edge.distanceMeters <= 0) {
      throw new Error(`Edge ${edge.id} distanceMeters must be finite and > 0`);
    }
    if (!Number.isFinite(edge.baseSpeedKmh) || edge.baseSpeedKmh <= 0) {
      throw new Error(`Edge ${edge.id} baseSpeedKmh must be finite and > 0`);
    }
    if (!this.nodes.has(edge.from) || !this.nodes.has(edge.to)) {
      throw new Error(`Missing endpoint node(s) for edge ${edge.id}`);
    }
    if (this.edges.has(edge.id) && !options?.allowOverwrite) {
      throw new Error(`Duplicate edge ID ${edge.id} already registered`);
    }
    if (this.edges.has(edge.id) && options?.allowOverwrite) {
      const prev = this.edges.get(edge.id)!;
      const prevList = this.adj.get(prev.from) ?? [];
      this.adj.set(
        prev.from,
        prevList.filter((id) => id !== edge.id)
      );
    }
    this.edges.set(edge.id, { ...edge });
    const list = this.adj.get(edge.from) ?? [];
    list.push(edge.id);
    this.adj.set(edge.from, list);
    this.invalidateCache();
  }

  addBidirectionalRoad(base: Omit<RoadGraphEdge, 'id'> & { idPrefix: string }): void {
    this.addEdge({
      id: `${base.idPrefix}-fwd`,
      from: base.from,
      to: base.to,
      roadName: base.roadName,
      distanceMeters: base.distanceMeters,
      baseSpeedKmh: base.baseSpeedKmh,
      trafficMultiplier: base.trafficMultiplier,
      hazardPenaltySeconds: base.hazardPenaltySeconds,
      closed: base.closed,
    });
    this.addEdge({
      id: `${base.idPrefix}-rev`,
      from: base.to,
      to: base.from,
      roadName: base.roadName,
      distanceMeters: base.distanceMeters,
      baseSpeedKmh: base.baseSpeedKmh,
      trafficMultiplier: base.trafficMultiplier,
      hazardPenaltySeconds: base.hazardPenaltySeconds,
      closed: base.closed,
    });
  }

  updateEdgeTraffic(
    edgeId: string,
    patch: Partial<Pick<RoadGraphEdge, 'trafficMultiplier' | 'hazardPenaltySeconds' | 'closed'>>
  ): void {
    const existing = this.edges.get(edgeId);
    if (!existing) return;
    this.edges.set(edgeId, { ...existing, ...patch });
    this.invalidateCache();
  }

  getNode(id: string): RoadGraphNode | undefined {
    return this.nodes.get(id);
  }

  getEdge(id: string): RoadGraphEdge | undefined {
    return this.edges.get(id);
  }

  getNodes(): RoadGraphNode[] {
    return Array.from(this.nodes.values());
  }

  getEdges(): RoadGraphEdge[] {
    return Array.from(this.edges.values());
  }

  private setCachedRoute(cacheKey: string, result: GraphRouteResult): void {
    if (this.routeCache.has(cacheKey)) {
      this.routeCache.delete(cacheKey);
    }
    while (this.routeCache.size >= DirectedRoadGraph.MAX_CACHE_ENTRIES) {
      const oldest = this.routeCache.keys().next().value;
      if (!oldest) break;
      this.routeCache.delete(oldest);
    }
    this.routeCache.set(cacheKey, result);
  }

  computeShortestPath(params: {
    startNodeId: string;
    goalNodeId: string;
    algorithm?: 'dijkstra' | 'astar';
    weightingMode?: 'distance' | 'traffic_time';
    edgeCostOverrides?: Record<string, number>;
    timeoutMs?: number;
  }): GraphRouteResult {
    const {
      startNodeId,
      goalNodeId,
      algorithm = 'astar',
      weightingMode = 'traffic_time',
      edgeCostOverrides = {},
      timeoutMs = 250,
    } = params;

    const goalNode = this.nodes.get(goalNodeId);
    if (!this.nodes.has(startNodeId) || !goalNode) {
      return {
        found: false,
        algorithm,
        weightingMode,
        nodeIds: [],
        edgeIds: [],
        roadNames: [],
        path: [],
        totalDistanceMeters: 0,
        staticTimeSeconds: 0,
        trafficTimeSeconds: 0,
        delaySeconds: 0,
        visitedNodesCount: 0,
        failureReason: !this.nodes.has(startNodeId)
          ? `Start node "${startNodeId}" not found in road graph.`
          : `Destination node "${goalNodeId}" not found in road graph.`,
      };
    }

    const overridesKey = Object.entries(edgeCostOverrides)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join(',');
    const cacheKey = `${algorithm}|${weightingMode}|${startNodeId}|${goalNodeId}|${overridesKey}`;
    const cached = this.routeCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        nodeIds: [...cached.nodeIds],
        edgeIds: [...cached.edgeIds],
        roadNames: [...cached.roadNames],
        path: cached.path.map((p) => ({ ...p })),
      };
    }

    const gScore = new Map<string, number>();
    const fScore = new Map<string, number>();
    const prevNode = new Map<string, string>();
    const prevEdge = new Map<string, string>();
    const closed = new Set<string>();

    const heuristic = (nodeId: string): number => {
      if (algorithm === 'dijkstra') return 0;
      const node = this.nodes.get(nodeId);
      if (!node) return 0;
      const directMeters = haversineDistanceMeters(node, goalNode);
      if (weightingMode === 'distance') return directMeters;
      // Admissible lower-bound travel time at optimistic max urban arterial speed (75 km/h)
      return directMeters / (75 / 3.6);
    };

    for (const id of this.nodes.keys()) {
      gScore.set(id, Number.POSITIVE_INFINITY);
      fScore.set(id, Number.POSITIVE_INFINITY);
    }
    gScore.set(startNodeId, 0);
    fScore.set(startNodeId, heuristic(startNodeId));

    const open = new Set<string>([startNodeId]);
    let visitedNodesCount = 0;
    const deadlineMs = Date.now() + Math.max(5, timeoutMs);

    while (open.size > 0) {
      if (visitedNodesCount > 0 && visitedNodesCount % 64 === 0 && Date.now() > deadlineMs) {
        return {
          found: false,
          algorithm,
          weightingMode,
          nodeIds: [],
          edgeIds: [],
          roadNames: [],
          path: [],
          totalDistanceMeters: 0,
          staticTimeSeconds: 0,
          trafficTimeSeconds: 0,
          delaySeconds: 0,
          visitedNodesCount,
          timedOut: true,
          failureReason: `Route computation exceeded ${timeoutMs}ms budget.`,
        };
      }

      let current: string | null = null;
      let bestF = Number.POSITIVE_INFINITY;
      for (const candidate of open) {
        const f = fScore.get(candidate) ?? Number.POSITIVE_INFINITY;
        if (f < bestF) {
          bestF = f;
          current = candidate;
        }
      }
      if (!current) break;
      open.delete(current);
      closed.add(current);
      visitedNodesCount += 1;

      if (current === goalNodeId) {
        const nodeIds: string[] = [];
        const edgeIds: string[] = [];
        let cursor: string | undefined = goalNodeId;
        while (cursor) {
          nodeIds.unshift(cursor);
          const eId = prevEdge.get(cursor);
          if (eId) edgeIds.unshift(eId);
          cursor = prevNode.get(cursor);
        }

        let totalDistanceMeters = 0;
        let staticTimeSeconds = 0;
        let trafficTimeSeconds = 0;
        const roadNames: string[] = [];
        for (const eid of edgeIds) {
          const edge = this.edges.get(eid)!;
          totalDistanceMeters += edge.distanceMeters;
          staticTimeSeconds += edgeStaticSeconds(edge);
          trafficTimeSeconds += edgeTrafficSeconds(edge);
          if (roadNames[roadNames.length - 1] !== edge.roadName) {
            roadNames.push(edge.roadName);
          }
        }

        const resolvedResult: GraphRouteResult = {
          found: true,
          algorithm,
          weightingMode,
          nodeIds,
          edgeIds,
          roadNames,
          path: nodeIds.map((nid) => {
            const n = this.nodes.get(nid)!;
            return { lat: n.lat, lng: n.lng };
          }),
          totalDistanceMeters: Math.round(totalDistanceMeters),
          staticTimeSeconds: Number(staticTimeSeconds.toFixed(1)),
          trafficTimeSeconds: Number(trafficTimeSeconds.toFixed(1)),
          delaySeconds: Number(Math.max(0, trafficTimeSeconds - staticTimeSeconds).toFixed(1)),
          visitedNodesCount,
        };
        this.setCachedRoute(cacheKey, resolvedResult);
        return resolvedResult;
      }

      const outgoing = this.adj.get(current) ?? [];
      for (const eid of outgoing) {
        const edge = this.edges.get(eid)!;
        if (closed.has(edge.to) || edge.closed) continue;

        const baseWeight =
          weightingMode === 'distance' ? edge.distanceMeters : edgeTrafficSeconds(edge);
        const penalty = edgeCostOverrides[eid] ?? 1.0;
        const cost = baseWeight * penalty;
        if (!Number.isFinite(cost)) continue;

        const tentativeG = (gScore.get(current) ?? Number.POSITIVE_INFINITY) + cost;
        if (tentativeG < (gScore.get(edge.to) ?? Number.POSITIVE_INFINITY)) {
          prevNode.set(edge.to, current);
          prevEdge.set(edge.to, eid);
          gScore.set(edge.to, tentativeG);
          fScore.set(edge.to, tentativeG + heuristic(edge.to));
          open.add(edge.to);
        }
      }
    }

    const unreachableResult: GraphRouteResult = {
      found: false,
      algorithm,
      weightingMode,
      nodeIds: [],
      edgeIds: [],
      roadNames: [],
      path: [],
      totalDistanceMeters: 0,
      staticTimeSeconds: 0,
      trafficTimeSeconds: 0,
      delaySeconds: 0,
      visitedNodesCount,
      failureReason: `No traversable directed corridor connects "${startNodeId}" to "${goalNodeId}".`,
    };
    this.setCachedRoute(cacheKey, unreachableResult);
    return unreachableResult;
  }

  /**
   * Computes primary optimal route + distinct alternative route by applying a corridor-overlap
   * penalty factor on primary edges (deterministic K-diverse shortest paths).
   */
  computeRouteWithAlternative(params: {
    startNodeId: string;
    goalNodeId: string;
    algorithm?: 'dijkstra' | 'astar';
    trafficFreshnessStatus?: 'live' | 'cached_fresh' | 'stale' | 'unavailable';
    trafficDataAgeSeconds?: number;
  }): {
    primary: GraphRouteResult;
    alternative: GraphRouteResult | null;
    proposal: RouteSwitchProposal | null;
  } {
    const {
      startNodeId,
      goalNodeId,
      algorithm = 'astar',
      trafficFreshnessStatus,
      trafficDataAgeSeconds,
    } = params;
    const primary = this.computeShortestPath({
      startNodeId,
      goalNodeId,
      algorithm,
      weightingMode: 'traffic_time',
    });

    if (!primary.found) {
      return { primary, alternative: null, proposal: null };
    }

    // Also compute pure distance-shortest corridor to compare if primary is congested vs distance route
    const distanceOptimal = this.computeShortestPath({
      startNodeId,
      goalNodeId,
      algorithm,
      weightingMode: 'distance',
    });

    // Build edge overlap penalty to discover a distinct alternate corridor
    const overrides: Record<string, number> = {};
    for (const eid of primary.edgeIds) {
      overrides[eid] = 2.4;
    }

    const secondPath = this.computeShortestPath({
      startNodeId,
      goalNodeId,
      algorithm,
      weightingMode: 'traffic_time',
      edgeCostOverrides: overrides,
    });

    const isSameEdges = (a: GraphRouteResult, b: GraphRouteResult) =>
      a.edgeIds.join('|') === b.edgeIds.join('|');

    const edgeOverlapJaccard = (a: GraphRouteResult, b: GraphRouteResult): number => {
      const setA = new Set(a.edgeIds);
      const setB = new Set(b.edgeIds);
      if (setA.size === 0 || setB.size === 0) return 0;
      let intersection = 0;
      for (const id of setA) {
        if (setB.has(id)) intersection += 1;
      }
      const union = new Set([...setA, ...setB]).size;
      return union > 0 ? intersection / union : 0;
    };

    const isDistinctAlternate = (candidate: GraphRouteResult): boolean =>
      candidate.found &&
      !isSameEdges(primary, candidate) &&
      edgeOverlapJaccard(primary, candidate) <= 0.85;

    const alternative = isDistinctAlternate(secondPath)
      ? secondPath
      : isDistinctAlternate(distanceOptimal)
      ? distanceOptimal
      : secondPath.found && !isSameEdges(primary, secondPath)
      ? secondPath
      : distanceOptimal.found && !isSameEdges(primary, distanceOptimal)
      ? distanceOptimal
      : null;

    let proposal: RouteSwitchProposal | null = null;
    if (
      alternative &&
      distanceOptimal.found &&
      !isSameEdges(primary, distanceOptimal) &&
      distanceOptimal.trafficTimeSeconds - primary.trafficTimeSeconds >= 90
    ) {
      const savingsMin = Number(
        ((distanceOptimal.trafficTimeSeconds - primary.trafficTimeSeconds) / 60).toFixed(1)
      );
      proposal = {
        id: `proposal-${primary.edgeIds.join('-')}`,
        recommendedEdgeIds: primary.edgeIds,
        recommendedCorridorLabel: primary.roadNames.join(' → '),
        primaryTimeMin: Number((distanceOptimal.trafficTimeSeconds / 60).toFixed(1)),
        alternateTimeMin: Number((primary.trafficTimeSeconds / 60).toFixed(1)),
        delaySavingsMin: savingsMin,
        distanceDeltaKm: Number(
          ((primary.totalDistanceMeters - distanceOptimal.totalDistanceMeters) / 1000).toFixed(2)
        ),
        reason: `Congestion detected along ${distanceOptimal.roadNames.join(
          ' → '
        )}; driver approval needed to switch to faster corridor.`,
        path: primary.path,
        ...(trafficFreshnessStatus ? { trafficFreshnessStatus } : {}),
        ...(typeof trafficDataAgeSeconds === 'number' ? { trafficDataAgeSeconds } : {}),
        requiresDriverApproval: true,
        approved: false,
      };
    }

    return { primary, alternative, proposal };
  }
}

/**
 * Builds a verified real-coordinate directed road graph covering the Adajan -> Pal RTO
 * corridor in Surat, Gujarat (L.P. Savani Rd, Canal Rd, Gaurav Path, Hazira-Pal Rd, VIP Rd).
 */
export function buildAdajanToPalRtoGraph(options?: {
  gauravPathCongestionMultiplier?: number;
  lpSavaniCongestionMultiplier?: number;
}): DirectedRoadGraph {
  const gauravMult = options?.gauravPathCongestionMultiplier ?? 1.0;
  const lpSavaniMult =
    options?.lpSavaniCongestionMultiplier ??
    (gauravMult > 1 ? Math.max(1.0, Number((1 + (gauravMult - 1) * 0.85).toFixed(2))) : 1.0);
  const graph = new DirectedRoadGraph();

  // Verified real Surat coordinates (Adajan Patiya -> Gujarat Gas Circle -> LP Savani -> Pal Lake -> Pal RTO)
  const nodes: RoadGraphNode[] = [
    { id: 'adajan_patiya', name: 'Adajan Patiya Junction', lat: 21.1966, lng: 72.7963 },
    { id: 'gujarat_gas_circle', name: 'Gujarat Gas Circle (Adajan)', lat: 21.1932, lng: 72.7896 },
    { id: 'honey_park_jct', name: 'Honey Park Road Crossing', lat: 21.1969, lng: 72.7812 },
    { id: 'lp_savani_circle', name: 'L.P. Savani Road Circle', lat: 21.1924, lng: 72.7755 },
    { id: 'sanjeev_kumar_aud', name: 'Sanjeev Kumar Auditorium (Pal)', lat: 21.1862, lng: 72.7798 },
    { id: 'galaxy_enclave_pal', name: 'Galaxy Circle (Green City Rd)', lat: 21.1867, lng: 72.7689 },
    { id: 'aquarium_pal', name: 'Jagdishchandra Bose Aquarium Rd', lat: 21.1802, lng: 72.7745 },
    { id: 'pal_rto', name: 'Pal RTO Office (Surat West)', lat: 21.1808, lng: 72.7621 },
  ];
  nodes.forEach((n) => graph.addNode(n));

  const addSeg = (
    idPrefix: string,
    from: string,
    to: string,
    roadName: string,
    baseSpeedKmh: number,
    trafficMultiplier = 1.0,
    hazardPenaltySeconds = 0
  ) => {
    const n1 = graph.getNode(from)!;
    const n2 = graph.getNode(to)!;
    const distanceMeters = Math.round(haversineDistanceMeters(n1, n2));
    graph.addBidirectionalRoad({
      idPrefix,
      from,
      to,
      roadName,
      distanceMeters,
      baseSpeedKmh,
      trafficMultiplier,
      hazardPenaltySeconds,
    });
  };

  // Corridor A (Direct Urban Spine: Adajan Patiya -> Gujarat Gas Circle -> L.P. Savani -> Sanjeev Kumar -> Aquarium -> Pal RTO)
  addSeg('e1', 'adajan_patiya', 'gujarat_gas_circle', 'Rander-Adajan Rd', 36, lpSavaniMult);
  addSeg('e2', 'gujarat_gas_circle', 'lp_savani_circle', 'L.P. Savani Rd', 38, lpSavaniMult);
  addSeg('e3', 'lp_savani_circle', 'sanjeev_kumar_aud', 'Gaurav Path (Pal)', 40, gauravMult);
  addSeg('e4', 'sanjeev_kumar_aud', 'aquarium_pal', 'Pal Lake Canal Rd', 34, gauravMult);
  addSeg('e5', 'aquarium_pal', 'pal_rto', 'Hazira-Pal RTO Approach Rd', 42, gauravMult);

  // Corridor B (Northern Honey Park -> Galaxy Circle Bypass -> Pal RTO)
  addSeg('b1', 'adajan_patiya', 'honey_park_jct', 'Honey Park Rd', 42, 1.0);
  addSeg('b2', 'honey_park_jct', 'lp_savani_circle', 'Sardar Patel Br-Honey Park Link', 40, 1.0);
  addSeg('b3', 'honey_park_jct', 'galaxy_enclave_pal', 'Green City / Canal Bypass Rd', 46, 1.0);
  addSeg(
    'b4',
    'lp_savani_circle',
    'galaxy_enclave_pal',
    'Pal-Umra Bridge Approach',
    44,
    Math.max(1.0, Number(((gauravMult + lpSavaniMult) * 0.5).toFixed(2)))
  );
  addSeg('b5', 'galaxy_enclave_pal', 'pal_rto', 'Bhatha-Pal RTO Ring Rd', 48, 1.0);

  return graph;
}

export interface OsrmGraphBuildOptions {
  route: {
    path: LatLngLiteral[];
    steps?: Array<{
      id: string;
      roadName: string | null;
      distanceMeters: number;
      staticDurationMillis: number;
      startLocation: LatLngLiteral;
      endLocation: LatLngLiteral;
      maneuver?: string;
    }>;
    alternates?: Array<{
      index: number;
      description: string;
      distanceMeters: number;
      durationMillis: number;
      path: LatLngLiteral[];
    }>;
  };
  trafficMultiplierByRoad?: Record<string, number>;
  closedRoadNames?: string[];
  turnPenaltySeconds?: number;
  bidirectional?: boolean;
}

/**
 * Dynamically converts any live or cached OSRM route + alternates into a directed road graph
 * supporting one-way constraints, road closures, turn penalties, and traffic multipliers.
 */
export function buildDirectedGraphFromOsrm(opts: OsrmGraphBuildOptions): {
  graph: DirectedRoadGraph;
  startNodeId: string;
  goalNodeId: string;
} {
  const graph = new DirectedRoadGraph();
  const closedSet = new Set((opts.closedRoadNames ?? []).map((s) => s.trim().toLowerCase()));
  const turnPenaltySec = Math.max(0, opts.turnPenaltySeconds ?? 6);
  const steps = opts.route.steps ?? [];

  if (steps.length === 0) {
    const pts = opts.route.path;
    const startPt = pts[0] ?? { lat: 0, lng: 0 };
    const endPt = pts[pts.length - 1] ?? startPt;
    graph.addNode({ id: 'osrm-start', name: 'Route Start', ...startPt });
    graph.addNode({ id: 'osrm-goal', name: 'Route Destination', ...endPt });
    const dist = Math.max(10, Math.round(haversineDistanceMeters(startPt, endPt)));
    graph.addEdge({
      id: 'osrm-direct',
      from: 'osrm-start',
      to: 'osrm-goal',
      roadName: 'Direct Corridor',
      distanceMeters: dist,
      baseSpeedKmh: 40,
      trafficMultiplier: 1.0,
      hazardPenaltySeconds: 0,
    });
    return { graph, startNodeId: 'osrm-start', goalNodeId: 'osrm-goal' };
  }

  let prevNodeId = 'osrm-n0';
  graph.addNode({
    id: prevNodeId,
    name: steps[0].roadName ?? 'Origin',
    lat: steps[0].startLocation.lat,
    lng: steps[0].startLocation.lng,
  });

  steps.forEach((step, idx) => {
    const nextNodeId = `osrm-n${idx + 1}`;
    graph.addNode({
      id: nextNodeId,
      name: step.roadName ?? `Segment ${idx + 1}`,
      lat: step.endLocation.lat,
      lng: step.endLocation.lng,
    });
    const dist = Math.max(5, Math.round(step.distanceMeters || haversineDistanceMeters(step.startLocation, step.endLocation)));
    const sec = Math.max(1, step.staticDurationMillis / 1000);
    const baseSpeedKmh = Math.min(120, Math.max(8, (dist / sec) * 3.6));
    const roadKey = (step.roadName ?? '').trim().toLowerCase();
    const mult = roadKey && opts.trafficMultiplierByRoad?.[roadKey] ? opts.trafficMultiplierByRoad[roadKey] : 1.0;
    const isClosed = Boolean(roadKey && closedSet.has(roadKey));
    const hasTurnPenalty = step.maneuver && !['STRAIGHT', 'DEPART', 'ARRIVE'].includes(step.maneuver);

    const edge: RoadGraphEdge = {
      id: `osrm-e${idx}`,
      from: prevNodeId,
      to: nextNodeId,
      roadName: step.roadName ?? `Corridor Step ${idx + 1}`,
      distanceMeters: dist,
      baseSpeedKmh: Number(baseSpeedKmh.toFixed(1)),
      trafficMultiplier: mult,
      hazardPenaltySeconds: hasTurnPenalty ? turnPenaltySec : 0,
      closed: isClosed,
    };

    if (opts.bidirectional) {
      graph.addBidirectionalRoad({ ...edge, idPrefix: edge.id });
    } else {
      graph.addEdge(edge);
    }
    prevNodeId = nextNodeId;
  });

  const goalNodeId = prevNodeId;

  // Wire alternate OSRM corridors as bypass edges between origin and destination
  (opts.route.alternates ?? []).forEach((alt) => {
    if (!alt.path || alt.path.length < 2) return;
    const midIdx = Math.floor(alt.path.length / 2);
    const midPt = alt.path[midIdx];
    const midId = `osrm-alt-${alt.index}-mid`;
    graph.addNode({
      id: midId,
      name: alt.description || `Alternate ${alt.index}`,
      lat: midPt.lat,
      lng: midPt.lng,
    });
    const halfDist = Math.max(10, Math.round(alt.distanceMeters / 2));
    const avgSpeed = Math.min(110, Math.max(10, (alt.distanceMeters / Math.max(1, alt.durationMillis / 1000)) * 3.6));
    graph.addEdge({
      id: `osrm-alt-${alt.index}-a`,
      from: 'osrm-n0',
      to: midId,
      roadName: alt.description || `Alternate ${alt.index}`,
      distanceMeters: halfDist,
      baseSpeedKmh: Number(avgSpeed.toFixed(1)),
      trafficMultiplier: 1.0,
      hazardPenaltySeconds: 0,
    });
    graph.addEdge({
      id: `osrm-alt-${alt.index}-b`,
      from: midId,
      to: goalNodeId,
      roadName: alt.description || `Alternate ${alt.index}`,
      distanceMeters: halfDist,
      baseSpeedKmh: Number(avgSpeed.toFixed(1)),
      trafficMultiplier: 1.0,
      hazardPenaltySeconds: 0,
    });
  });

  return { graph, startNodeId: 'osrm-n0', goalNodeId };
}

