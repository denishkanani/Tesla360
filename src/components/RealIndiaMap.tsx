import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import {
  AlertTriangle,
  Camera,
  Compass,
  CornerUpRight,
  Flag,
  LocateFixed,
  Maximize2,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  X,
  Zap,
} from 'lucide-react';
import type { EvChargingStation } from '../types/platform';
import type {
  DrivingState,
  GpsPermissionStatus,
  GpsReading,
  LatLngLiteral,
  LiveNavigationProgress,
  NearbyMapBuilding,
  RealPlace,
  RouteSummary,
  SmartRouteRecommendation,
  TrackedMapBuilding,
  TrafficDensityStatus,
  TripWaypoint,
} from '../types/trip';
import { formatDistanceKm, haversineMeters } from '../utils/tripEngine';
import { formatManeuverLabel } from '../utils/navigationEngine';
import {
  computeRotatedLocalPoint,
  resolveOsmTileConfig,
  selectActiveRouteCorridor,
} from '../utils/osmConfig';

const DEFAULT_OVERVIEW_CENTER: LatLngLiteral = { lat: 20.5937, lng: 78.9629 };
const OFFLINE_ROUTE_CACHE_KEY = 'tesla360_offline_routes_v1';

function loadOfflineRoute(key: string): RouteSummary | null {
  try {
    const raw = localStorage.getItem(OFFLINE_ROUTE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, { route: RouteSummary; savedAt: number }>;
    return parsed[key]?.route ?? null;
  } catch {
    return null;
  }
}

function saveOfflineRoute(key: string, route: RouteSummary): void {
  try {
    const raw = localStorage.getItem(OFFLINE_ROUTE_CACHE_KEY);
    const parsed = raw
      ? (JSON.parse(raw) as Record<string, { route: RouteSummary; savedAt: number }>)
      : {};
    parsed[key] = { route, savedAt: Date.now() };
    const entries = Object.entries(parsed)
      .sort((a, b) => b[1].savedAt - a[1].savedAt)
      .slice(0, 12);
    localStorage.setItem(OFFLINE_ROUTE_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore storage quota failure
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function serializeLatLng(pt: LatLngLiteral | null | undefined): string {
  if (!pt) return '';
  return `${pt.lat.toFixed(6)},${pt.lng.toFixed(6)}`;
}

const MapResizeObserver: React.FC<{ rotationDeg: number }> = ({ rotationDeg }) => {
  const map = useMap();
  useEffect(() => {
    const container = map.getContainer();
    const target = container.parentElement ?? container;
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
    });
    ro.observe(target);
    const t = window.setTimeout(() => map.invalidateSize({ pan: false }), 120);
    return () => {
      window.clearTimeout(t);
      ro.disconnect();
    };
  }, [map, rotationDeg]);
  return null;
};

const MapBridge: React.FC<{
  mapRef: React.MutableRefObject<L.Map | null>;
  outerRef: React.RefObject<HTMLDivElement | null>;
  rotationDeg: number;
  onMapClick: (pos: LatLngLiteral) => void;
}> = ({ mapRef, outerRef, rotationDeg, onMapClick }) => {
  const map = useMap();
  useEffect(() => {
    mapRef.current = map;
    return () => {
      if (mapRef.current === map) {
        mapRef.current = null;
      }
    };
  }, [map, mapRef]);

  useMapEvents({
    click(ev) {
      if (rotationDeg === 0 || !outerRef.current) {
        onMapClick({ lat: ev.latlng.lat, lng: ev.latlng.lng });
        return;
      }
      const outerRect = outerRef.current.getBoundingClientRect();
      const innerRect = map.getContainer();
      const localPt = computeRotatedLocalPoint({
        clientX: ev.originalEvent.clientX,
        clientY: ev.originalEvent.clientY,
        outerCenterX: outerRect.left + outerRect.width / 2,
        outerCenterY: outerRect.top + outerRect.height / 2,
        innerWidth: innerRect.clientWidth,
        innerHeight: innerRect.clientHeight,
        rotationDeg,
      });
      const projected = map.containerPointToLatLng(L.point(localPt.x, localPt.y));
      onMapClick({ lat: projected.lat, lng: projected.lng });
    },
  });
  return null;
};

interface MapCameraControllerProps {
  followPosition: LatLngLiteral | null;
  followEnabled: boolean;
  recenterNonce: number;
  fitNonce: number;
  routePath: LatLngLiteral[];
}

const MapCameraController: React.FC<MapCameraControllerProps> = ({
  followPosition,
  followEnabled,
  recenterNonce,
  fitNonce,
  routePath,
}) => {
  const map = useMap();

  useEffect(() => {
    if (!followPosition) return;
    if (followEnabled || recenterNonce > 0) {
      const currentZoom = map.getZoom();
      const targetZoom = currentZoom < 12 ? 15 : currentZoom;
      map.setView([followPosition.lat, followPosition.lng], targetZoom, { animate: true });
    }
  }, [map, followPosition?.lat, followPosition?.lng, followEnabled, recenterNonce]);

  useEffect(() => {
    if (fitNonce <= 0 || routePath.length < 2) return;
    const bounds = L.latLngBounds(routePath.map((pt) => [pt.lat, pt.lng] as [number, number]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [56, 56], maxZoom: 16 });
    }
  }, [map, fitNonce, routePath]);

  return null;
};

interface RouteBoundsFitterProps {
  routePath: LatLngLiteral[];
  routeKey: string;
}

const RouteBoundsFitter: React.FC<RouteBoundsFitterProps> = ({ routePath, routeKey }) => {
  const map = useMap();
  const fittedKeyRef = useRef<string>('');

  useEffect(() => {
    if (!routeKey || routePath.length < 2 || fittedKeyRef.current === routeKey) return;
    fittedKeyRef.current = routeKey;
    const bounds = L.latLngBounds(routePath.map((pt) => [pt.lat, pt.lng] as [number, number]));
    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [56, 56], maxZoom: 16 });
    }
  }, [map, routePath, routeKey]);

  return null;
};

function createVehicleDivIcon(
  drivingState: DrivingState,
  headingDeg: number,
  mapRotationDeg: number
): L.DivIcon {
  const bg =
    drivingState === 'driving_active'
      ? '#1A73E8'
      : drivingState === 'stop_and_wait'
      ? '#D97706'
      : '#1E293B';

  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<div style="width:34px;height:34px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:${bg};border:3px solid #ffffff;color:#ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);transform:rotate(${Math.round(
      headingDeg
    )}deg);"><svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg></div>`,
  });
}

function createWaypointDivIcon(
  isDest: boolean,
  completed: boolean,
  stopIndex: number,
  counterRotateDeg: number
): L.DivIcon {
  const bg = completed ? '#64748B' : isDest ? '#EA4335' : '#F59E0B';
  const text = isDest ? '●' : `${stopIndex}`;

  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:${bg};border:2.5px solid #ffffff;color:#ffffff;font-family:ui-sans-serif,system-ui,sans-serif;font-size:11px;font-weight:700;box-shadow:0 3px 10px rgba(0,0,0,0.35);transform:rotate(${counterRotateDeg}deg);">${escapeHtml(
      text
    )}</div>`,
  });
}

function createClickedPinDivIcon(counterRotateDeg: number): L.DivIcon {
  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:#111827;border:2.5px solid #ffffff;color:#ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.4);transform:rotate(${counterRotateDeg}deg);"><div style="width:8px;height:8px;border-radius:9999px;background:#3B82F6;"></div></div>`,
  });
}

function createChargerDivIcon(counterRotateDeg: number): L.DivIcon {
  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:#16A34A;border:2px solid #ffffff;color:#ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.35);transform:rotate(${counterRotateDeg}deg);"><svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg></div>`,
  });
}

function createBuildingDivIcon(
  label: string,
  status: TrackedMapBuilding['status'] | 'nearby',
  counterRotateDeg: number
): L.DivIcon {
  const bg =
    status === 'passing'
      ? 'rgba(20, 83, 45, 0.92)'
      : status === 'passed'
      ? 'rgba(30, 41, 59, 0.85)'
      : 'rgba(15, 23, 42, 0.88)';
  const display =
    status === 'passing' ? `Passing · ${label}` : status === 'passed' ? `✓ ${label}` : label;

  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [140, 22],
    iconAnchor: [70, 11],
    html: `<div style="display:inline-block;padding:2px 6px;border-radius:4px;background:${bg};border:1px solid rgba(255,255,255,0.22);color:#F8FAFC;font-size:10px;font-weight:500;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.28);max-width:150px;overflow:hidden;text-overflow:ellipsis;transform:rotate(${counterRotateDeg}deg);">${escapeHtml(
      display
    )}</div>`,
  });
}

interface ClickedSelectionState {
  location: LatLngLiteral;
  name: string;
  address: string;
  loadingLabel: boolean;
}

interface RealIndiaMapProps {
  vehiclePosition: LatLngLiteral | null;
  gpsReading: GpsReading | null;
  gpsStatus?: GpsPermissionStatus;
  manualOrigin: RealPlace | null;
  waypoints: TripWaypoint[];
  nearbyBuildings?: NearbyMapBuilding[];
  trackedBuildings?: TrackedMapBuilding[];
  evChargers?: EvChargingStation[];
  showEvChargers?: boolean;
  drivingState: DrivingState;
  showTrafficLayer: boolean;
  followVehicle: boolean;
  routeError?: string | null;
  onToggleTraffic: () => void;
  onToggleEvChargers?: () => void;
  onToggleFollowVehicle: () => void;
  onRequestGps?: () => void;
  onMapClickSelectLocation?: (pos: LatLngLiteral) => void;
  onMapClickSetDestination?: (place: RealPlace) => void;
  onRouteToCharger?: (charger: EvChargingStation) => void;
  approvedAlternateIndex?: number | null;
  onSelectAlternateRoute?: (altIndex: number | null) => void;
  navigationProgress?: LiveNavigationProgress;
  trafficDensity?: TrafficDensityStatus;
  smartRecommendation?: SmartRouteRecommendation;
  routeProposalDismissed?: boolean;
  onApproveAlternateRoute?: (altIndex: number) => void;
  onDismissAlternateProposal?: () => void;
  onSwitchToCamera?: () => void;
  onRouteComputed: (summary: RouteSummary | null, errorMsg: string | null) => void;
}

export const RealIndiaMap: React.FC<RealIndiaMapProps> = ({
  vehiclePosition,
  gpsReading,
  gpsStatus = 'permission_required',
  manualOrigin,
  waypoints,
  nearbyBuildings = [],
  trackedBuildings = [],
  evChargers = [],
  showEvChargers = true,
  drivingState,
  showTrafficLayer,
  followVehicle,
  routeError = null,
  onToggleEvChargers,
  onToggleFollowVehicle,
  onRequestGps,
  onMapClickSelectLocation,
  onMapClickSetDestination,
  onRouteToCharger,
  approvedAlternateIndex = null,
  onSelectAlternateRoute,
  navigationProgress,
  smartRecommendation,
  routeProposalDismissed = false,
  onApproveAlternateRoute,
  onDismissAlternateProposal,
  onSwitchToCamera,
  onRouteComputed,
}) => {
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [fitNonce, setFitNonce] = useState(0);
  const [routeRetryNonce, setRouteRetryNonce] = useState(0);
  const [activeRoute, setActiveRoute] = useState<RouteSummary | null>(null);
  const [routeTargetKey, setRouteTargetKey] = useState('');
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [mapRotationDeg, setMapRotationDeg] = useState<number>(0);
  const [headingUpEnabled, setHeadingUpEnabled] = useState<boolean>(false);
  const [clickedSelection, setClickedSelection] = useState<ClickedSelectionState | null>(null);

  const outerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileConfig = useMemo(() => resolveOsmTileConfig(), []);

  const lastFetchedKeyRef = useRef<string | null>(null);
  const lastTargetKeyRef = useRef<string | null>(null);
  const lastRouteOriginRef = useRef<LatLngLiteral | null>(null);
  const lastRoutePathRef = useRef<LatLngLiteral[]>([]);
  const onRouteComputedRef = useRef(onRouteComputed);

  useEffect(() => {
    onRouteComputedRef.current = onRouteComputed;
  });

  const activeOrigin = vehiclePosition ?? manualOrigin?.location ?? null;
  const headingDeg = gpsReading?.headingDeg ?? 0;

  useEffect(() => {
    if (headingUpEnabled && typeof gpsReading?.headingDeg === 'number' && Number.isFinite(gpsReading.headingDeg)) {
      setMapRotationDeg(Math.round(gpsReading.headingDeg));
    }
  }, [headingUpEnabled, gpsReading?.headingDeg]);

  const pendingWaypoints = useMemo(() => waypoints.filter((w) => !w.completed), [waypoints]);
  const destinationWaypoint = useMemo(
    () =>
      pendingWaypoints.find((w) => w.kind === 'destination') ??
      pendingWaypoints[pendingWaypoints.length - 1] ??
      null,
    [pendingWaypoints]
  );
  const stopWaypoints = useMemo(
    () =>
      destinationWaypoint
        ? pendingWaypoints.filter((w) => w.uid !== destinationWaypoint.uid)
        : [],
    [destinationWaypoint, pendingWaypoints]
  );

  const originKey = serializeLatLng(activeOrigin);
  const destKey = serializeLatLng(destinationWaypoint?.location);
  const stopsKey = stopWaypoints.map((s) => serializeLatLng(s.location)).join('|');
  const targetKey = `${stopsKey}->${destKey}`;

  useEffect(() => {
    if (!activeOrigin || !destinationWaypoint) {
      lastFetchedKeyRef.current = null;
      lastTargetKeyRef.current = null;
      lastRouteOriginRef.current = null;
      lastRoutePathRef.current = [];
      setActiveRoute(null);
      setRouteTargetKey('');
      onRouteComputedRef.current(null, null);
      return;
    }

    const requestKey = `${originKey}->${targetKey}#${routeRetryNonce}`;
    const cacheKey = `${originKey}->${targetKey}`;
    const isNewTarget = lastTargetKeyRef.current !== targetKey;

    if (!isNewTarget && lastRouteOriginRef.current && routeRetryNonce === 0) {
      const movedFromCompute = haversineMeters(lastRouteOriginRef.current, activeOrigin);
      let offRouteDist = 0;
      if (lastRoutePathRef.current.length > 0) {
        offRouteDist = lastRoutePathRef.current.reduce(
          (minD, pt) => Math.min(minD, haversineMeters(activeOrigin, pt)),
          Infinity
        );
      }
      if (movedFromCompute < 250 && offRouteDist < 90) {
        return;
      }
    }

    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    const ctrl = new AbortController();
    const points = [
      activeOrigin,
      ...stopWaypoints.map((wp) => wp.location),
      destinationWaypoint.location,
    ];

    fetch('/api/osm/route', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points }),
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as { route?: RouteSummary; error?: string };
        if (!res.ok || !json.route) {
          throw new Error(json.error || 'Unable to compute OpenStreetMap driving route.');
        }
        return json.route;
      })
      .then((route) => {
        if (ctrl.signal.aborted) return;
        lastFetchedKeyRef.current = requestKey;
        lastTargetKeyRef.current = targetKey;
        lastRouteOriginRef.current = activeOrigin;
        lastRoutePathRef.current = route.path;
        saveOfflineRoute(cacheKey, route);
        setUsingOfflineCache(false);
        setActiveRoute(route);
        setRouteTargetKey(targetKey);
        onRouteComputedRef.current(route, null);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        const offlineFallback = loadOfflineRoute(cacheKey);
        if (offlineFallback) {
          lastFetchedKeyRef.current = requestKey;
          lastTargetKeyRef.current = targetKey;
          lastRouteOriginRef.current = activeOrigin;
          lastRoutePathRef.current = offlineFallback.path;
          setUsingOfflineCache(true);
          setActiveRoute(offlineFallback);
          setRouteTargetKey(targetKey);
          onRouteComputedRef.current(offlineFallback, null);
          return;
        }
        lastFetchedKeyRef.current = null;
        setUsingOfflineCache(false);
        setActiveRoute(null);
        onRouteComputedRef.current(
          null,
          err instanceof Error ? err.message : 'Unable to compute driving route.'
        );
      });

    return () => {
      ctrl.abort();
    };
  }, [
    originKey,
    destKey,
    stopsKey,
    targetKey,
    routeRetryNonce,
    activeOrigin,
    destinationWaypoint,
    stopWaypoints,
  ]);

  const handleMapClick = useCallback((pos: LatLngLiteral) => {
    const fallbackLabel = `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`;
    setClickedSelection({
      location: pos,
      name: `Selected Pin (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`,
      address: fallbackLabel,
      loadingLabel: true,
    });

    fetch(`/api/osm/reverse?lat=${pos.lat.toFixed(6)}&lng=${pos.lng.toFixed(6)}`)
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          roadName?: string | null;
          neighborhood?: string | null;
          city?: string | null;
          formattedAddress?: string | null;
        };
      })
      .then((ctx) => {
        if (!ctx) {
          setClickedSelection((prev) => (prev ? { ...prev, loadingLabel: false } : null));
          return;
        }
        const resolvedName =
          ctx.roadName ||
          ctx.neighborhood ||
          ctx.city ||
          `Location (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`;
        setClickedSelection((prev) =>
          prev &&
          Math.abs(prev.location.lat - pos.lat) < 0.0001 &&
          Math.abs(prev.location.lng - pos.lng) < 0.0001
            ? {
                location: pos,
                name: resolvedName,
                address: ctx.formattedAddress || fallbackLabel,
                loadingLabel: false,
              }
            : prev
        );
      })
      .catch(() => {
        setClickedSelection((prev) => (prev ? { ...prev, loadingLabel: false } : null));
      });
  }, []);

  const displayedRoute = useMemo(
    () => selectActiveRouteCorridor(activeRoute, approvedAlternateIndex),
    [activeRoute, approvedAlternateIndex]
  );

  const counterRotateDeg = mapRotationDeg;
  const chargerIcon = useMemo(() => createChargerDivIcon(counterRotateDeg), [counterRotateDeg]);
  const clickedPinIcon = useMemo(
    () => createClickedPinDivIcon(counterRotateDeg),
    [counterRotateDeg]
  );
  const vehicleIcon = useMemo(
    () => createVehicleDivIcon(drivingState, headingDeg, mapRotationDeg),
    [drivingState, headingDeg, mapRotationDeg]
  );

  const showLiveSpeedBadge =
    gpsStatus === 'active' && gpsReading !== null && typeof gpsReading.speedKmh === 'number';

  let stopCounter = 0;

  return (
    <div
      ref={outerRef}
      className="relative w-full h-full bg-[#E5E7EB] overflow-hidden"
      data-testid="osm-map-container"
      data-map-rotation={mapRotationDeg}
    >
      {/* Rotatable Cartographic Leaflet Surface */}
      <div
        className={
          mapRotationDeg === 0
            ? 'absolute inset-0'
            : 'absolute -left-[22%] -top-[22%] w-[144%] h-[144%] transition-transform duration-200 ease-out'
        }
        style={
          mapRotationDeg !== 0
            ? { transform: `rotate(${-mapRotationDeg}deg)` }
            : undefined
        }
      >
        <MapContainer
          center={[DEFAULT_OVERVIEW_CENTER.lat, DEFAULT_OVERVIEW_CENTER.lng]}
          zoom={5}
          minZoom={3}
          maxZoom={19}
          zoomControl={false}
          className="w-full h-full z-0 bg-[#E5E7EB]"
        >
          <TileLayer
            url={tileConfig.url}
            attribution={tileConfig.attribution}
            maxZoom={tileConfig.maxZoom}
          />

          <MapResizeObserver rotationDeg={mapRotationDeg} />
          <MapBridge
            mapRef={mapRef}
            outerRef={outerRef}
            rotationDeg={mapRotationDeg}
            onMapClick={handleMapClick}
          />
          <MapCameraController
            followPosition={activeOrigin}
            followEnabled={followVehicle}
            recenterNonce={recenterNonce}
            fitNonce={fitNonce}
            routePath={displayedRoute?.path ?? []}
          />
          <RouteBoundsFitter
            routePath={displayedRoute?.path ?? []}
            routeKey={`${routeTargetKey}#${approvedAlternateIndex ?? 'primary'}`}
          />

          {/* GPS Accuracy Radius Indicator when real GPS fix is active */}
          {gpsReading &&
            typeof gpsReading.accuracyMeters === 'number' &&
            gpsReading.accuracyMeters > 0 &&
            gpsReading.accuracyMeters <= 2000 && (
              <Circle
                center={[gpsReading.lat, gpsReading.lng]}
                radius={gpsReading.accuracyMeters}
                pathOptions={{
                  color: '#1A73E8',
                  weight: 1,
                  opacity: 0.35,
                  fillColor: '#1A73E8',
                  fillOpacity: 0.1,
                }}
              />
            )}

          {/* Alternative OSRM Routes (Clickable to switch corridor) */}
          {activeRoute?.alternates?.map((alt) => {
            if (!alt.path || alt.path.length <= 1) return null;
            if (approvedAlternateIndex === alt.index) return null;
            return (
              <Polyline
                key={`alt-route-${alt.index}`}
                positions={alt.path.map((p) => [p.lat, p.lng] as [number, number])}
                pathOptions={{
                  color: '#64748B',
                  weight: 5,
                  opacity: 0.65,
                  dashArray: '6 6',
                }}
                eventHandlers={{
                  click: () => {
                    onSelectAlternateRoute?.(alt.index);
                    onApproveAlternateRoute?.(alt.index);
                  },
                }}
              />
            );
          })}

          {/* Primary / Selected Alternate Route if primary is currently alternate */}
          {approvedAlternateIndex !== null && activeRoute && activeRoute.path.length > 1 && (
            <Polyline
              key="primary-route-unselected"
              positions={activeRoute.path.map((p) => [p.lat, p.lng] as [number, number])}
              pathOptions={{
                color: '#64748B',
                weight: 5,
                opacity: 0.65,
                dashArray: '6 6',
              }}
              eventHandlers={{
                click: () => onSelectAlternateRoute?.(null),
              }}
            />
          )}

          {/* Selected Active Driving Route (Google Maps / Automotive Blue) */}
          {displayedRoute && displayedRoute.path.length > 1 && (
            <>
              <Polyline
                positions={displayedRoute.path.map((p) => [p.lat, p.lng] as [number, number])}
                pathOptions={{
                  color: '#174EA6',
                  weight: showTrafficLayer ? 9 : 8,
                  opacity: 0.55,
                }}
              />
              <Polyline
                positions={displayedRoute.path.map((p) => [p.lat, p.lng] as [number, number])}
                pathOptions={{
                  color: '#1A73E8',
                  weight: 5.5,
                  opacity: 0.96,
                }}
              />
            </>
          )}

          {/* Nearby OpenStreetMap Landmarks / Buildings */}
          {trackedBuildings.length > 0
            ? trackedBuildings.slice(0, 8).map((b) => (
                <Marker
                  key={b.placeId}
                  position={[b.location.lat, b.location.lng]}
                  icon={createBuildingDivIcon(b.name, b.status, counterRotateDeg)}
                  zIndexOffset={b.status === 'passing' ? 200 : 80}
                >
                  <Popup>
                    <div className="text-slate-900 max-w-[220px]">
                      <div className="text-xs font-semibold">{b.name}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {b.categoryLabel} · {b.side.toUpperCase()} side · {b.distanceMeters}m
                      </div>
                    </div>
                  </Popup>
                </Marker>
              ))
            : nearbyBuildings.slice(0, 6).map((b) => (
                <Marker
                  key={b.placeId}
                  position={[b.location.lat, b.location.lng]}
                  icon={createBuildingDivIcon(b.name, 'nearby', counterRotateDeg)}
                  zIndexOffset={60}
                >
                  <Popup>
                    <div className="text-slate-900 max-w-[220px]">
                      <div className="text-xs font-semibold">{b.name}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 capitalize">
                        {b.primaryType.replace(/_/g, ' ')} (OpenStreetMap)
                      </div>
                    </div>
                  </Popup>
                </Marker>
              ))}

          {/* Ego Vehicle / Manual Start Position Marker */}
          {activeOrigin && (
            <Marker
              position={[activeOrigin.lat, activeOrigin.lng]}
              icon={vehicleIcon}
              zIndexOffset={500}
            >
              <Popup>
                <div className="text-slate-900 text-xs">
                  <div className="font-semibold">
                    {gpsReading ? 'Current Device GPS' : 'Starting Location'}
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {activeOrigin.lat.toFixed(5)}, {activeOrigin.lng.toFixed(5)}
                  </div>
                  {gpsReading && (
                    <div className="text-[11px] text-slate-600">
                      {gpsReading.speedKmh} km/h · Accuracy ±{gpsReading.accuracyMeters ?? '--'}m
                    </div>
                  )}
                </div>
              </Popup>
            </Marker>
          )}

          {/* Clicked Map Selection Pin */}
          {clickedSelection && (
            <Marker
              position={[clickedSelection.location.lat, clickedSelection.location.lng]}
              icon={clickedPinIcon}
              zIndexOffset={450}
            />
          )}

          {/* Stop & Wait + Destination Pins */}
          {waypoints.map((wp) => {
            const isDest = wp.kind === 'destination';
            if (!isDest) stopCounter += 1;
            return (
              <Marker
                key={wp.uid}
                position={[wp.location.lat, wp.location.lng]}
                icon={createWaypointDivIcon(isDest, wp.completed, stopCounter, counterRotateDeg)}
                zIndexOffset={isDest ? 350 : 300}
              >
                <Popup>
                  <div className="text-slate-900 max-w-[220px]">
                    <div className="text-xs font-semibold">
                      {isDest ? 'Destination' : 'Stop'} · {wp.name}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{wp.address}</div>
                  </div>
                </Popup>
              </Marker>
            );
          })}

          {/* Nearby OpenStreetMap EV Charging Stations */}
          {showEvChargers &&
            evChargers.slice(0, 10).map((ch) => (
              <Marker
                key={ch.placeId}
                position={[ch.location.lat, ch.location.lng]}
                icon={chargerIcon}
                zIndexOffset={250}
              >
                <Popup>
                  <div className="text-slate-900 max-w-[230px]">
                    <div className="text-xs font-semibold flex items-center gap-1">
                      <Zap className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                      <span>{ch.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{ch.address}</div>
                    <div className="text-[10px] font-medium text-emerald-700 mt-1">
                      {(ch.distanceMeters / 1000).toFixed(1)} km away · {ch.connectorSummary}
                    </div>
                    {onRouteToCharger && (
                      <button
                        type="button"
                        onClick={() => onRouteToCharger(ch)}
                        className="mt-2 w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded bg-[#1A73E8] hover:bg-[#1558B0] text-white text-[11px] font-medium cursor-pointer"
                      >
                        <Navigation className="w-3 h-3" aria-hidden="true" />
                        <span>Route Here</span>
                      </button>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}
        </MapContainer>
      </div>

      {/* Top-Left Clean Turn-by-Turn Navigation Guidance Banner (Shown ONLY when a real route is active) */}
      {(navigationProgress?.nextStep || displayedRoute) && (
        <div
          className="absolute top-3 left-3 z-[400] max-w-[205px] sm:max-w-xs md:max-w-sm space-y-2 pointer-events-none"
          data-testid="turn-by-turn-hud"
        >
          <div className="pointer-events-auto bg-[#141820]/95 backdrop-blur-md border border-white/[0.12] rounded-xl px-3.5 py-2.5 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#1A73E8]/20 border border-[#1A73E8]/40 flex items-center justify-center shrink-0 mt-0.5">
                <CornerUpRight className="w-4 h-4 text-[#60A5FA]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-xs font-semibold text-white">
                    {navigationProgress?.distanceToNextTurnMeters != null
                      ? formatDistanceKm(navigationProgress.distanceToNextTurnMeters)
                      : displayedRoute
                      ? formatDistanceKm(displayedRoute.distanceMeters)
                      : '--'}
                  </span>
                  {usingOfflineCache && (
                    <span className="text-[10px] font-medium text-amber-300">
                      Cached Route
                    </span>
                  )}
                </div>
                <div className="text-xs font-semibold text-white truncate mt-0.5">
                  {navigationProgress?.nextStep?.instruction ??
                    displayedRoute?.description ??
                    'Active Driving Route'}
                </div>
                {navigationProgress?.nextStep && (
                  <div className="text-[11px] text-zinc-400 truncate">
                    {formatManeuverLabel(navigationProgress.nextStep.maneuver)}
                    {navigationProgress.nextStep.roadName
                      ? ` · ${navigationProgress.nextStep.roadName}`
                      : ''}
                  </div>
                )}
              </div>
            </div>

            {navigationProgress &&
              typeof navigationProgress.offRouteMeters === 'number' &&
              navigationProgress.offRouteMeters > 75 && (
                <div className="mt-2 pt-1.5 border-t border-white/[0.08] flex items-center gap-1.5 text-[11px] text-amber-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Off route ({Math.round(navigationProgress.offRouteMeters)}m) — Recalculating
                  </span>
                </div>
              )}
          </div>

          {smartRecommendation?.hasAlternateSavings &&
            !routeProposalDismissed &&
            approvedAlternateIndex === null &&
            activeRoute?.alternates &&
            activeRoute.alternates.length > 0 && (
              <div
                className="pointer-events-auto bg-[#141820]/95 border border-white/[0.12] rounded-xl px-3 py-2 shadow-lg flex items-center justify-between gap-2"
                data-testid="map-alternate-approval-banner"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-white">
                    Faster route available (saves ~{smartRecommendation.alternateSavingsMin} min)
                  </div>
                  <div className="text-[10px] text-zinc-400 truncate">
                    {activeRoute.alternates[0].description}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onApproveAlternateRoute && (
                    <button
                      type="button"
                      onClick={() => onApproveAlternateRoute(activeRoute.alternates![0].index)}
                      className="px-2.5 py-1 text-[11px] font-medium bg-[#1A73E8] hover:bg-[#1558B0] text-white rounded-md cursor-pointer"
                    >
                      Switch
                    </button>
                  )}
                  {onDismissAlternateProposal && (
                    <button
                      type="button"
                      onClick={onDismissAlternateProposal}
                      className="px-2 py-1 text-[11px] bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 rounded-md cursor-pointer"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Route Fetch Error Banner with Retry */}
      {routeError && (
        <div
          role="alert"
          className="absolute top-3 left-3 z-[400] max-w-sm bg-[#141820]/95 border border-rose-500/40 rounded-xl px-3.5 py-2.5 shadow-xl flex items-center justify-between gap-3"
          data-testid="map-route-error"
        >
          <span className="text-xs text-rose-200 leading-snug">{routeError}</span>
          <button
            type="button"
            onClick={() => setRouteRetryNonce((n) => n + 1)}
            data-testid="retry-route-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white/[0.08] hover:bg-white/[0.15] text-white rounded-md shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Top-Right Compact Map Toolbar (EV Chargers + Quick Camera View Switch) */}
      <div className="absolute top-3 right-3 z-[400] flex items-center gap-2 pointer-events-none">
        {onToggleEvChargers && (
          <button
            type="button"
            onClick={onToggleEvChargers}
            aria-pressed={showEvChargers}
            data-testid="toggle-ev-chargers-btn"
            title="Toggle nearby OpenStreetMap EV charging stations"
            className={`pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border shadow-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showEvChargers
                ? 'bg-[#141820]/95 border-emerald-500/50 text-emerald-300'
                : 'bg-[#141820]/90 border-white/[0.12] text-zinc-300 hover:text-white'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span className="hidden sm:inline">
              Chargers{evChargers.length > 0 ? ` (${evChargers.length})` : ''}
            </span>
          </button>
        )}

        {onSwitchToCamera && (
          <button
            type="button"
            onClick={onSwitchToCamera}
            data-testid="map-switch-camera-btn"
            title="Switch to physical camera view"
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/[0.12] text-zinc-100 shadow-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-zinc-300" aria-hidden="true" />
            <span>Camera</span>
          </button>
        )}
      </div>

      {/* Right-Edge Realistic Map Controls (Zoom +/-, Map Rotation & Compass, Current Location, Fit Route) */}
      <div
        className="absolute right-3 bottom-6 z-[400] flex flex-col items-end gap-2 pointer-events-none"
        data-testid="map-controls-stack"
      >
        {/* Rotation + Compass Control */}
        <div className="pointer-events-auto flex flex-col bg-[#141820]/95 border border-white/[0.12] rounded-lg shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={() => {
              setHeadingUpEnabled(false);
              setMapRotationDeg((d) => (d + 315) % 360);
            }}
            aria-label="Rotate map counter-clockwise"
            title="Rotate map left 45°"
            data-testid="map-rotate-left-btn"
            className="w-9 h-8 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] border-b border-white/[0.08] cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (mapRotationDeg !== 0) {
                setHeadingUpEnabled(false);
                setMapRotationDeg(0);
              } else if (gpsReading?.headingDeg != null) {
                setHeadingUpEnabled((v) => !v);
              }
            }}
            aria-label={mapRotationDeg === 0 ? 'North up (click for heading orientation)' : 'Reset map north up'}
            title={mapRotationDeg === 0 ? 'North Up' : `Reset North (${mapRotationDeg}°)`}
            data-testid="map-compass-reset-btn"
            className="w-9 h-9 flex flex-col items-center justify-center text-zinc-200 hover:text-white hover:bg-white/[0.08] border-b border-white/[0.08] cursor-pointer transition-colors"
          >
            <Compass
              className={`w-4 h-4 transition-transform ${
                mapRotationDeg !== 0 ? 'text-[#60A5FA]' : 'text-rose-400'
              }`}
              style={{ transform: `rotate(${-mapRotationDeg}deg)` }}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={() => {
              setHeadingUpEnabled(false);
              setMapRotationDeg((d) => (d + 45) % 360);
            }}
            aria-label="Rotate map clockwise"
            title="Rotate map right 45°"
            data-testid="map-rotate-right-btn"
            className="w-9 h-8 flex items-center justify-center text-zinc-300 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Zoom + / - */}
        <div className="pointer-events-auto flex flex-col bg-[#141820]/95 border border-white/[0.12] rounded-lg shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={() => mapRef.current?.zoomIn()}
            aria-label="Zoom in map"
            title="Zoom In"
            data-testid="map-zoom-in-btn"
            className="w-9 h-9 flex items-center justify-center text-zinc-200 hover:text-white hover:bg-white/[0.08] border-b border-white/[0.08] cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapRef.current?.zoomOut()}
            aria-label="Zoom out map"
            title="Zoom Out"
            data-testid="map-zoom-out-btn"
            className="w-9 h-9 flex items-center justify-center text-zinc-200 hover:text-white hover:bg-white/[0.08] cursor-pointer transition-colors"
          >
            <Minus className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Route Overview / Fit Bounds */}
        {displayedRoute && displayedRoute.path.length > 1 && (
          <button
            type="button"
            onClick={() => setFitNonce((n) => n + 1)}
            aria-label="Show full route overview"
            title="Route Overview"
            data-testid="map-route-overview-btn"
            className="pointer-events-auto w-9 h-9 flex items-center justify-center rounded-lg bg-[#141820]/95 hover:bg-[#1E2430] border border-white/[0.12] text-zinc-200 hover:text-white shadow-lg cursor-pointer transition-colors"
          >
            <Maximize2 className="w-4 h-4" aria-hidden="true" />
          </button>
        )}

        {/* Current Location / GPS Center */}
        <button
          type="button"
          onClick={() => {
            if (!gpsReading && onRequestGps) {
              onRequestGps();
            }
            if (activeOrigin) {
              if (!followVehicle) onToggleFollowVehicle();
              setRecenterNonce((n) => n + 1);
            }
          }}
          aria-label="Center on current location"
          title={activeOrigin ? 'Center on current position' : 'Request device location'}
          data-testid="map-current-location-btn"
          className={`pointer-events-auto w-9 h-9 flex items-center justify-center rounded-lg border shadow-lg cursor-pointer transition-colors ${
            followVehicle && activeOrigin
              ? 'bg-[#1A73E8] border-[#3B82F6] text-white'
              : 'bg-[#141820]/95 hover:bg-[#1E2430] border-white/[0.12] text-zinc-200 hover:text-white'
          }`}
        >
          <LocateFixed className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Map-Click Destination / Origin Action Card */}
      {clickedSelection && (
        <div
          className="pointer-events-auto absolute bottom-4 left-3 right-16 sm:right-auto sm:max-w-sm z-[400] bg-[#141820]/95 backdrop-blur-md border border-white/[0.14] rounded-xl p-3 shadow-2xl space-y-2.5"
          data-testid="map-click-action-bar"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {clickedSelection.loadingLabel ? 'Resolving address...' : clickedSelection.name}
              </div>
              <div className="text-[11px] font-mono-tabular text-zinc-400 truncate mt-0.5">
                {clickedSelection.location.lat.toFixed(5)}, {clickedSelection.location.lng.toFixed(5)}
                {clickedSelection.address && !clickedSelection.loadingLabel
                  ? ` · ${clickedSelection.address}`
                  : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setClickedSelection(null)}
              aria-label="Dismiss map pin selection"
              className="p-1 text-zinc-400 hover:text-white rounded cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onMapClickSetDestination && (
              <button
                type="button"
                onClick={() => {
                  onMapClickSetDestination({
                    placeId: `map-dest-${clickedSelection.location.lat.toFixed(5)}-${clickedSelection.location.lng.toFixed(5)}`,
                    name: clickedSelection.name,
                    address: clickedSelection.address,
                    location: clickedSelection.location,
                  });
                  setClickedSelection(null);
                }}
                data-testid="map-click-set-destination"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium bg-[#1A73E8] hover:bg-[#1558B0] text-white rounded-lg cursor-pointer transition-colors"
              >
                <Flag className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Set Destination</span>
              </button>
            )}
            {onMapClickSelectLocation && (
              <button
                type="button"
                onClick={() => {
                  onMapClickSelectLocation(clickedSelection.location);
                  setClickedSelection(null);
                }}
                data-testid="map-click-set-origin"
                className="inline-flex items-center justify-center gap-1 py-1.5 px-3 text-xs font-medium bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 rounded-lg cursor-pointer transition-colors"
              >
                <span>Set Start</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Real Speed Readout Badge (Rendered ONLY when a real GPS speed fix exists) */}
      {showLiveSpeedBadge && !clickedSelection && (
        <div
          className="pointer-events-none absolute bottom-4 left-3 z-[400] bg-[#141820]/95 border border-white/[0.12] rounded-xl px-3.5 py-2 shadow-lg flex items-baseline gap-1.5"
          data-testid="map-live-speed-badge"
        >
          <span className="font-display font-mono-tabular text-2xl font-semibold text-white leading-none">
            {gpsReading.speedKmh}
          </span>
          <span className="text-[11px] font-medium text-zinc-400">km/h</span>
        </div>
      )}
    </div>
  );
};
