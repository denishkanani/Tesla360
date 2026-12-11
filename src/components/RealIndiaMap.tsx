import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
  Compass,
  CornerUpRight,
  LocateFixed,
  Maximize2,
  Navigation,
  Route,
  Zap,
} from 'lucide-react';
import type { EvChargingStation } from '../types/platform';
import type {
  DrivingState,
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

const INDIA_DEFAULT_CENTER: LatLngLiteral = { lat: 20.5937, lng: 78.9629 };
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

const MapResizeObserver: React.FC = () => {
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
  }, [map]);
  return null;
};

const MapClickHandler: React.FC<{ onClickPos?: (pos: LatLngLiteral) => void }> = ({ onClickPos }) => {
  useMapEvents({
    click(ev) {
      if (onClickPos) {
        onClickPos({ lat: ev.latlng.lat, lng: ev.latlng.lng });
      }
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

function createVehicleDivIcon(drivingState: DrivingState, headingDeg: number): L.DivIcon {
  const bg =
    drivingState === 'driving_active'
      ? '#2563EB'
      : drivingState === 'stop_and_wait'
      ? '#D97706'
      : '#1E293B';
  const border =
    drivingState === 'driving_active'
      ? '#FFFFFF'
      : drivingState === 'stop_and_wait'
      ? '#FEF3C7'
      : '#CBD5E1';

  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<div style="width:36px;height:36px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:${bg};border:2px solid ${border};color:#ffffff;box-shadow:0 6px 18px rgba(0,0,0,0.45);transform:rotate(${Math.round(
      headingDeg
    )}deg);"><svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg></div>`,
  });
}

function createWaypointDivIcon(isDest: boolean, completed: boolean, stopIndex: number): L.DivIcon {
  const bg = completed ? '#475569' : isDest ? '#10B981' : '#F59E0B';
  const border = completed ? '#334155' : isDest ? '#047857' : '#B45309';
  const text = isDest ? 'D' : `S${stopIndex}`;

  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:${bg};border:2px solid ${border};color:#ffffff;font-family:ui-monospace,monospace;font-size:11px;font-weight:700;box-shadow:0 4px 12px rgba(0,0,0,0.45);">${escapeHtml(
      text
    )}</div>`,
  });
}

function createBuildingDivIcon(label: string, status: TrackedMapBuilding['status'] | 'nearby'): L.DivIcon {
  const bg =
    status === 'passing'
      ? 'rgba(6,78,59,0.95)'
      : status === 'passed'
      ? 'rgba(11,15,23,0.9)'
      : 'rgba(15,23,42,0.92)';
  const border =
    status === 'passing'
      ? '#34D399'
      : status === 'passed'
      ? '#475569'
      : 'rgba(56,189,248,0.65)';
  const textColor =
    status === 'passing' ? '#D1FAE5' : status === 'passed' ? '#CBD5E1' : '#E0F2FE';
  const display =
    status === 'passing' ? `PASSING · ${label}` : status === 'passed' ? `✓ ${label}` : label;

  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [140, 22],
    iconAnchor: [70, 11],
    html: `<div style="display:inline-block;padding:2px 6px;border-radius:5px;background:${bg};border:1px solid ${border};color:${textColor};font-size:10px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.4);max-width:160px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
      display
    )}</div>`,
  });
}

function createChargerDivIcon(): L.DivIcon {
  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:#059669;border:2px solid #A7F3D0;color:#ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.45);"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg></div>`,
  });
}

interface RealIndiaMapProps {
  vehiclePosition: LatLngLiteral | null;
  gpsReading: GpsReading | null;
  manualOrigin: RealPlace | null;
  waypoints: TripWaypoint[];
  nearbyBuildings?: NearbyMapBuilding[];
  trackedBuildings?: TrackedMapBuilding[];
  evChargers?: EvChargingStation[];
  showEvChargers?: boolean;
  drivingState: DrivingState;
  showTrafficLayer: boolean;
  followVehicle: boolean;
  onToggleTraffic: () => void;
  onToggleEvChargers?: () => void;
  onToggleFollowVehicle: () => void;
  onMapClickSelectLocation?: (pos: LatLngLiteral) => void;
  onRouteToCharger?: (charger: EvChargingStation) => void;
  approvedAlternateIndex?: number | null;
  navigationProgress?: LiveNavigationProgress;
  trafficDensity?: TrafficDensityStatus;
  smartRecommendation?: SmartRouteRecommendation;
  routeProposalDismissed?: boolean;
  onApproveAlternateRoute?: (altIndex: number) => void;
  onDismissAlternateProposal?: () => void;
  onRouteComputed: (summary: RouteSummary | null, errorMsg: string | null) => void;
}

export const RealIndiaMap: React.FC<RealIndiaMapProps> = ({
  vehiclePosition,
  gpsReading,
  manualOrigin,
  waypoints,
  nearbyBuildings = [],
  trackedBuildings = [],
  evChargers = [],
  showEvChargers = true,
  drivingState,
  showTrafficLayer,
  followVehicle,
  onToggleTraffic,
  onToggleEvChargers,
  onToggleFollowVehicle,
  onMapClickSelectLocation,
  onRouteToCharger,
  approvedAlternateIndex = null,
  navigationProgress,
  trafficDensity,
  smartRecommendation,
  routeProposalDismissed = false,
  onApproveAlternateRoute,
  onDismissAlternateProposal,
  onRouteComputed,
}) => {
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [fitNonce, setFitNonce] = useState(0);
  const [activeRoute, setActiveRoute] = useState<RouteSummary | null>(null);
  const [routeTargetKey, setRouteTargetKey] = useState('');
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);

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

    const requestKey = `${originKey}->${targetKey}`;
    const isNewTarget = lastTargetKeyRef.current !== targetKey;

    if (!isNewTarget && lastRouteOriginRef.current) {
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
        saveOfflineRoute(requestKey, route);
        setUsingOfflineCache(false);
        setActiveRoute(route);
        setRouteTargetKey(targetKey);
        onRouteComputedRef.current(route, null);
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        const offlineFallback = loadOfflineRoute(requestKey);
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
        lastFetchedKeyRef.current = requestKey;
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
  }, [originKey, destKey, stopsKey, targetKey, activeOrigin, destinationWaypoint, stopWaypoints]);

  const chargerIcon = useMemo(() => createChargerDivIcon(), []);
  const vehicleIcon = useMemo(
    () => createVehicleDivIcon(drivingState, headingDeg),
    [drivingState, headingDeg]
  );

  let stopCounter = 0;

  return (
    <div className="relative w-full h-full bg-[#0B0D11]" data-testid="osm-map-container">
      <MapContainer
        center={[INDIA_DEFAULT_CENTER.lat, INDIA_DEFAULT_CENTER.lng]}
        zoom={5}
        minZoom={3}
        maxZoom={19}
        zoomControl={false}
        className="w-full h-full z-0 bg-[#0B0D11]"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          maxZoom={19}
        />

        <MapResizeObserver />
        <MapClickHandler onClickPos={onMapClickSelectLocation} />
        <MapCameraController
          followPosition={activeOrigin}
          followEnabled={followVehicle}
          recenterNonce={recenterNonce}
          fitNonce={fitNonce}
          routePath={activeRoute?.path ?? []}
        />
        <RouteBoundsFitter routePath={activeRoute?.path ?? []} routeKey={routeTargetKey} />

        {/* Alternate OSRM Corridors (Driver-Approved highlighted in emerald) */}
        {activeRoute?.alternates?.map((alt) => {
          if (!alt.path || alt.path.length <= 1) return null;
          const isApproved = approvedAlternateIndex === alt.index;
          return (
            <Polyline
              key={`alt-route-${alt.index}`}
              positions={alt.path.map((p) => [p.lat, p.lng] as [number, number])}
              pathOptions={{
                color: isApproved ? '#10B981' : '#64748B',
                weight: isApproved ? 6 : 4,
                opacity: isApproved ? 0.95 : 0.55,
                dashArray: isApproved ? undefined : '6 8',
              }}
            />
          );
        })}

        {/* Primary OSRM Route Corridor */}
        {activeRoute && activeRoute.path.length > 1 && (
          <>
            {showTrafficLayer && (
              <Polyline
                positions={activeRoute.path.map((p) => [p.lat, p.lng] as [number, number])}
                pathOptions={{
                  color: '#38BDF8',
                  weight: 10,
                  opacity: 0.25,
                }}
              />
            )}
            <Polyline
              positions={activeRoute.path.map((p) => [p.lat, p.lng] as [number, number])}
              pathOptions={{
                color: '#3B82F6',
                weight: 5.5,
                opacity: 0.94,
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
                icon={createBuildingDivIcon(b.name, b.status)}
                zIndexOffset={b.status === 'passing' ? 200 : 80}
              >
                <Popup>
                  <div className="text-slate-900 max-w-[220px]">
                    <div className="text-xs font-semibold">{b.name}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      {b.categoryLabel} · {b.side.toUpperCase()} side · {b.distanceMeters}m
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide mt-1 text-emerald-700">
                      {b.status === 'passing'
                        ? 'Passing right now'
                        : b.status === 'passed'
                        ? 'Passed by vehicle'
                        : 'Approaching ahead'}
                    </div>
                  </div>
                </Popup>
              </Marker>
            ))
          : nearbyBuildings.slice(0, 6).map((b) => (
              <Marker
                key={b.placeId}
                position={[b.location.lat, b.location.lng]}
                icon={createBuildingDivIcon(b.name, 'nearby')}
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

        {/* Ego Vehicle / Manual Map Pin Marker */}
        {activeOrigin && (
          <Marker
            position={[activeOrigin.lat, activeOrigin.lng]}
            icon={vehicleIcon}
            zIndexOffset={500}
          >
            <Popup>
              <div className="text-slate-900 text-xs">
                <div className="font-semibold">
                  {gpsReading ? 'Live Device GPS' : 'Manual Map Fallback Pin'}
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

        {/* Stop & Wait + Destination Pins */}
        {waypoints.map((wp) => {
          const isDest = wp.kind === 'destination';
          if (!isDest) stopCounter += 1;
          return (
            <Marker
              key={wp.uid}
              position={[wp.location.lat, wp.location.lng]}
              icon={createWaypointDivIcon(isDest, wp.completed, stopCounter)}
              zIndexOffset={isDest ? 350 : 300}
            >
              <Popup>
                <div className="text-slate-900 max-w-[220px]">
                  <div className="text-xs font-semibold">
                    {isDest ? 'Destination' : 'Stop & Wait'} · {wp.name}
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
                      className="mt-2 w-full inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer"
                    >
                      <Navigation className="w-3 h-3" aria-hidden="true" />
                      <span>Route to Charger</span>
                    </button>
                  )}
                </div>
              </Popup>
            </Marker>
          ))}
      </MapContainer>

      {/* Top-Right Compact Map Utility Controls */}
      <div className="absolute top-3 right-3 left-3 z-[400] flex flex-wrap items-center justify-end gap-1.5 pointer-events-none">
        {onToggleEvChargers && (
          <button
            type="button"
            onClick={onToggleEvChargers}
            aria-pressed={showEvChargers}
            data-testid="toggle-ev-chargers-btn"
            title="Show nearby OpenStreetMap EV charging stations"
            className={`pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showEvChargers
                ? 'bg-emerald-950/95 border-emerald-400 text-emerald-100'
                : 'bg-[#10141C]/92 border-[#252C3B] text-slate-300 hover:text-white'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>EV Chargers{evChargers.length > 0 ? ` (${evChargers.length})` : ''}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleTraffic}
          aria-pressed={showTrafficLayer}
          title="Highlight active OSRM corridor on map"
          className={`pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            showTrafficLayer
              ? 'bg-[#101622]/95 border-[#3B82F6] text-white'
              : 'bg-[#10141C]/92 border-[#252C3B] text-slate-300 hover:text-white'
          }`}
        >
          <Route className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
          <span>Corridor Highlight</span>
        </button>

        {activeOrigin && (
          <button
            type="button"
            onClick={() => {
              onToggleFollowVehicle();
              setRecenterNonce((n) => n + 1);
            }}
            aria-pressed={followVehicle}
            title="Center map on active position"
            className={`pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              followVehicle
                ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                : 'bg-[#10141C]/92 border-[#252C3B] text-slate-200 hover:text-white'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{followVehicle ? 'Following' : 'Center GPS'}</span>
          </button>
        )}

        {activeRoute && activeRoute.path.length > 1 && activeOrigin && (
          <button
            type="button"
            onClick={() => setFitNonce((n) => n + 1)}
            title="Fit full OSRM route on map"
            className="pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded-lg bg-[#10141C]/92 border border-[#252C3B] text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Fit Route</span>
          </button>
        )}
      </div>

      {/* Top-Left Turn-by-Turn Maneuver HUD & Traffic Provenance Banner */}
      {(navigationProgress?.nextStep || activeRoute) && (
        <div
          className="absolute top-3 left-3 z-[400] max-w-sm space-y-2 pointer-events-none"
          data-testid="turn-by-turn-hud"
        >
          <div className="pointer-events-auto bg-[#0D121B]/95 backdrop-blur-md border border-white/[0.12] rounded-xl px-3.5 py-2.5 shadow-2xl">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center shrink-0 mt-0.5">
                <CornerUpRight className="w-4 h-4 text-sky-300" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-xs font-semibold text-sky-300">
                    {navigationProgress?.distanceToNextTurnMeters != null
                      ? formatDistanceKm(navigationProgress.distanceToNextTurnMeters)
                      : activeRoute
                      ? formatDistanceKm(activeRoute.distanceMeters)
                      : '--'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {usingOfflineCache && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9.5px] font-medium">
                        Offline Cache
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium ${
                        trafficDensity?.provenance === 'Provider Live'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : trafficDensity?.provenance === 'Camera-Estimated'
                          ? 'bg-sky-500/20 text-sky-300'
                          : 'bg-zinc-800 text-zinc-300'
                      }`}
                      data-testid="map-traffic-provenance"
                    >
                      {trafficDensity?.provenance ?? 'Traffic-Unverified'}
                    </span>
                  </div>
                </div>
                <div className="text-xs font-semibold text-white truncate mt-0.5">
                  {navigationProgress?.nextStep?.instruction ??
                    activeRoute?.description ??
                    'Active OpenStreetMap Route'}
                </div>
                {navigationProgress?.nextStep && (
                  <div className="text-[10.5px] text-zinc-400 truncate">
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
                <span>Off-route ({Math.round(navigationProgress.offRouteMeters)}m) — Recalculating</span>
              </div>
            )}
          </div>

          {smartRecommendation?.hasAlternateSavings &&
            !routeProposalDismissed &&
            approvedAlternateIndex === null &&
            activeRoute?.alternates &&
            activeRoute.alternates.length > 0 && (
              <div
                className="pointer-events-auto bg-amber-950/95 border border-amber-500/45 rounded-xl px-3 py-2 shadow-xl flex items-center justify-between gap-2"
                data-testid="map-alternate-approval-banner"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-amber-200">
                    Alternate saves ~{smartRecommendation.alternateSavingsMin} min
                  </div>
                  <div className="text-[10px] text-amber-100/80 truncate">
                    Requires driver approval
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onApproveAlternateRoute && (
                    <button
                      type="button"
                      onClick={() => onApproveAlternateRoute(activeRoute.alternates![0].index)}
                      className="px-2 py-1 text-[10.5px] font-semibold bg-emerald-500 hover:bg-emerald-400 text-black rounded cursor-pointer"
                    >
                      Approve
                    </button>
                  )}
                  {onDismissAlternateProposal && (
                    <button
                      type="button"
                      onClick={onDismissAlternateProposal}
                      className="px-2 py-1 text-[10.5px] bg-white/[0.08] hover:bg-white/[0.15] text-zinc-200 rounded cursor-pointer"
                    >
                      Dismiss
                    </button>
                  )}
                </div>
              </div>
            )}
        </div>
      )}

      {/* Bottom-Left Map Guidance Overlay when GPS & Manual Pin are waiting */}
      {!activeOrigin && (
        <div className="absolute bottom-8 left-3 z-[400] bg-[#10141C]/95 border border-[#252C3B] rounded-xl px-3.5 py-2.5 max-w-xs">
          <div className="flex items-center gap-2 text-xs font-medium text-white">
            <Compass className="w-4 h-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span>OpenStreetMap Navigation Ready</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Enable browser GPS, search a starting address, or click anywhere on the map to set a manual starting pin.
          </p>
        </div>
      )}
    </div>
  );
};
