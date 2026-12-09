import React, { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Compass, LocateFixed, Maximize2, Radio } from 'lucide-react';
import {
  DrivingState,
  GpsReading,
  LatLngLiteral,
  RealPlace,
  RouteStepItem,
  RouteSummary,
  TrafficDensityLevel,
  TripWaypoint,
} from '../types/trip';
import {
  extractRoadNameFromInstruction,
  mapGoogleSpeedToTrafficLevel,
} from '../utils/navigationEngine';
import { haversineMeters } from '../utils/tripEngine';

const INDIA_DEFAULT_CENTER: LatLngLiteral = { lat: 20.5937, lng: 78.9629 };

function toLatLng(rawPt: unknown): LatLngLiteral {
  const pt = rawPt as { lat: number | (() => number); lng: number | (() => number) };
  return {
    lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
    lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
  };
}

function serializeLatLng(pt: LatLngLiteral | null | undefined): string {
  if (!pt) return '';
  return `${pt.lat.toFixed(6)},${pt.lng.toFixed(6)}`;
}

function isQuotaError(err: unknown): boolean {
  const msg = String(err instanceof Error ? err.message : err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429') ||
    msg.includes('Quota')
  );
}

interface RouteOverlayProps {
  origin: LatLngLiteral | null;
  waypoints: TripWaypoint[];
  onRouteComputed: (summary: RouteSummary | null, errorMsg: string | null) => void;
  fitNonce: number;
}

const RouteOverlay: React.FC<RouteOverlayProps> = ({
  origin,
  waypoints,
  onRouteComputed,
  fitNonce,
}) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const lastTargetKeyRef = useRef<string | null>(null);
  const lastRouteOriginRef = useRef<LatLngLiteral | null>(null);
  const lastRoutePathRef = useRef<LatLngLiteral[]>([]);
  const lastViewportRef = useRef<google.maps.LatLngBounds | null>(null);
  const onRouteComputedRef = useRef(onRouteComputed);

  useEffect(() => {
    onRouteComputedRef.current = onRouteComputed;
  });

  const pendingWaypoints = waypoints.filter((w) => !w.completed);
  const destinationWaypoint =
    pendingWaypoints.find((w) => w.kind === 'destination') ??
    pendingWaypoints[pendingWaypoints.length - 1] ??
    null;

  const stopWaypoints = destinationWaypoint
    ? pendingWaypoints.filter((w) => w.uid !== destinationWaypoint.uid)
    : [];

  const originKey = serializeLatLng(origin);
  const destKey = serializeLatLng(destinationWaypoint?.location);
  const stopsKey = stopWaypoints.map((s) => serializeLatLng(s.location)).join('|');
  const targetKey = `${stopsKey}->${destKey}`;

  useEffect(() => {
    if (!origin || !destinationWaypoint) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      lastTargetKeyRef.current = null;
      lastRouteOriginRef.current = null;
      lastRoutePathRef.current = [];
      lastViewportRef.current = null;
      onRouteComputedRef.current(null, null);
      return;
    }

    if (!routesLib || !map) return;

    const requestKey = `${originKey}->${targetKey}`;
    const isNewTarget = lastTargetKeyRef.current !== targetKey;

    if (!isNewTarget && lastRouteOriginRef.current) {
      const movedFromCompute = haversineMeters(lastRouteOriginRef.current, origin);
      let offRouteDist = 0;
      if (lastRoutePathRef.current.length > 0) {
        offRouteDist = lastRoutePathRef.current.reduce(
          (minD, pt) => Math.min(minD, haversineMeters(origin, pt)),
          Infinity
        );
      }
      if (movedFromCompute < 250 && offRouteDist < 90) {
        polylinesRef.current.forEach((p) => {
          if (p.getMap() !== map) p.setMap(map);
        });
        return;
      }
    }

    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const prevTargetKey = lastTargetKeyRef.current;

    const allowAlternates = stopWaypoints.length === 0;
    const request: google.maps.routes.ComputeRoutesRequest = {
      origin,
      destination: destinationWaypoint.location,
      ...(stopWaypoints.length > 0
        ? {
            intermediates: stopWaypoints.map((wp) => ({
              location: wp.location,
            })),
          }
        : {}),
      travelMode: 'DRIVING',
      routingPreference: 'TRAFFIC_AWARE',
      extraComputations: ['TRAFFIC_ON_POLYLINE'],
      computeAlternativeRoutes: allowAlternates,
      fields: [
        'path',
        'distanceMeters',
        'durationMillis',
        'staticDurationMillis',
        'description',
        'speedPaths',
        'viewport',
        'legs',
      ],
    };

    routesLib.Route.computeRoutes(request)
      .then(({ routes }) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        lastTargetKeyRef.current = targetKey;
        lastRouteOriginRef.current = origin;

        polylinesRef.current.forEach((p) => p.setMap(null));
        polylinesRef.current = [];

        if (!routes || routes.length === 0) {
          lastRoutePathRef.current = [];
          onRouteComputedRef.current(null, 'No driving route found between these locations.');
          return;
        }

        const primaryRoute = routes[0];
        const createdPolylines: google.maps.Polyline[] = [];

        // Render alternate routes subtly underneath primary corridor
        routes.slice(1).forEach((altRoute) => {
          const altLines = altRoute.createPolylines();
          altLines.forEach((polyline: google.maps.Polyline) => {
            polyline.setOptions({
              strokeColor: '#64748B',
              strokeOpacity: 0.45,
              strokeWeight: 4,
              zIndex: 2,
            });
            polyline.setMap(map);
            createdPolylines.push(polyline);
          });
        });

        const primaryLines = primaryRoute.createPolylines();
        primaryLines.forEach((polyline: google.maps.Polyline) => {
          const currentStroke = polyline.get('strokeColor') as string | undefined;
          polyline.setOptions({
            strokeColor: currentStroke || '#3B82F6',
            strokeOpacity: 0.94,
            strokeWeight: 6,
            zIndex: 5,
          });
          polyline.setMap(map);
          createdPolylines.push(polyline);
        });
        polylinesRef.current = createdPolylines;

        if (primaryRoute.viewport) {
          lastViewportRef.current = primaryRoute.viewport;
          if (prevTargetKey !== targetKey) {
            map.fitBounds(primaryRoute.viewport, 64);
          }
        }

        const extractedPath: LatLngLiteral[] = (primaryRoute.path ?? []).map(toLatLng);
        lastRoutePathRef.current = extractedPath;
        const speedSegments: Array<{ anchor: LatLngLiteral; level: TrafficDensityLevel }> = (
          primaryRoute.speedPaths ?? []
        )
          .filter((sp) => sp.path && sp.path.length > 0)
          .map((sp) => ({
            anchor: toLatLng(sp.path[Math.floor(sp.path.length / 2)]),
            level: mapGoogleSpeedToTrafficLevel(sp.speed),
          }));

        const routeOverallRatio =
          primaryRoute.durationMillis &&
          primaryRoute.staticDurationMillis &&
          primaryRoute.staticDurationMillis > 0
            ? primaryRoute.durationMillis / primaryRoute.staticDurationMillis
            : 1.0;

        const extractedLegs = (primaryRoute.legs ?? []).map((leg) => ({
          distanceMeters: leg.distanceMeters ?? 0,
          durationMillis: leg.durationMillis ?? 0,
        }));

        const extractedSteps: RouteStepItem[] = [];
        (primaryRoute.legs ?? []).forEach((leg, legIdx) => {
          (leg.steps ?? []).forEach((step, stepIdx) => {
            const rawInstr = step.instructions ?? '';
            const cleanInstr = rawInstr.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            const startLoc = step.startLocation ? toLatLng(step.startLocation) : null;
            const endLoc = step.endLocation ? toLatLng(step.endLocation) : null;

            let trafficLevel: TrafficDensityLevel =
              routeOverallRatio >= 1.42 ? 'heavy' : routeOverallRatio >= 1.16 ? 'medium' : 'low';
            if (startLoc && speedSegments.length > 0) {
              let bestDist = Infinity;
              for (const seg of speedSegments) {
                const d = haversineMeters(startLoc, seg.anchor);
                if (d < bestDist) {
                  bestDist = d;
                  trafficLevel = seg.level;
                }
              }
            }

            extractedSteps.push({
              id: `leg-${legIdx}-step-${stepIdx}`,
              instruction: cleanInstr || 'Continue along route',
              roadName: extractRoadNameFromInstruction(cleanInstr),
              maneuver: step.maneuver ?? null,
              distanceMeters: step.distanceMeters ?? 0,
              staticDurationMillis: step.staticDurationMillis ?? null,
              startLocation: startLoc,
              endLocation: endLoc,
              trafficLevel,
            });
          });
        });

        const alternates = routes.slice(1).map((alt, idx) => ({
          index: idx + 1,
          description: alt.description ?? `Alternate Route ${idx + 1}`,
          distanceMeters: alt.distanceMeters ?? 0,
          durationMillis: alt.durationMillis ?? 0,
          staticDurationMillis: alt.staticDurationMillis ?? null,
        }));

        onRouteComputedRef.current(
          {
            distanceMeters: primaryRoute.distanceMeters ?? 0,
            durationMillis: primaryRoute.durationMillis ?? 0,
            staticDurationMillis: primaryRoute.staticDurationMillis ?? null,
            description: primaryRoute.description ?? null,
            alternates,
            steps: extractedSteps,
            path: extractedPath,
            legs: extractedLegs,
          },
          null
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onRouteComputedRef.current(
          null,
          err instanceof Error ? err.message : 'Unable to compute driving route.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originKey, destKey, stopsKey, targetKey]);

  useEffect(() => {
    if (fitNonce > 0 && map && lastViewportRef.current) {
      map.fitBounds(lastViewportRef.current, 64);
    }
  }, [fitNonce, map]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

interface TrafficLayerManagerProps {
  enabled: boolean;
}

const TrafficLayerManager: React.FC<TrafficLayerManagerProps> = ({ enabled }) => {
  const map = useMap();
  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);

  useEffect(() => {
    if (!map || typeof google === 'undefined' || !google.maps?.TrafficLayer) return;

    if (!trafficLayerRef.current) {
      trafficLayerRef.current = new google.maps.TrafficLayer();
    }

    trafficLayerRef.current.setMap(enabled ? map : null);

    return () => {
      trafficLayerRef.current?.setMap(null);
    };
  }, [map, enabled]);

  return null;
};

interface CameraFollowerProps {
  followPosition: LatLngLiteral | null;
  followEnabled: boolean;
  recenterNonce: number;
}

const CameraFollower: React.FC<CameraFollowerProps> = ({
  followPosition,
  followEnabled,
  recenterNonce,
}) => {
  const map = useMap();

  useEffect(() => {
    if (!map || !followPosition) return;
    if (followEnabled || recenterNonce > 0) {
      map.panTo(followPosition);
      if ((map.getZoom() ?? 5) < 12) {
        map.setZoom(15);
      }
    }
  }, [map, followPosition?.lat, followPosition?.lng, followEnabled, recenterNonce]);

  return null;
};

interface WaypointMarkerProps {
  waypoint: TripWaypoint;
  stopIndex: number;
  onSelect: (wp: TripWaypoint, anchor: google.maps.marker.AdvancedMarkerElement) => void;
}

const WaypointMarker: React.FC<WaypointMarkerProps> = ({ waypoint, stopIndex, onSelect }) => {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const isDest = waypoint.kind === 'destination';

  return (
    <AdvancedMarker
      ref={markerRef}
      position={waypoint.location}
      title={waypoint.name}
      zIndex={isDest ? 90 : 80}
      onClick={() => {
        if (marker) onSelect(waypoint, marker);
      }}
    >
      <Pin
        background={waypoint.completed ? '#475569' : isDest ? '#10B981' : '#F59E0B'}
        borderColor={waypoint.completed ? '#334155' : isDest ? '#047857' : '#B45309'}
        glyphColor="#FFFFFF"
        glyphText={isDest ? 'D' : `S${stopIndex}`}
      />
    </AdvancedMarker>
  );
};

interface RealIndiaMapProps {
  vehiclePosition: LatLngLiteral | null;
  gpsReading: GpsReading | null;
  manualOrigin: RealPlace | null;
  waypoints: TripWaypoint[];
  drivingState: DrivingState;
  showTrafficLayer: boolean;
  followVehicle: boolean;
  onToggleTraffic: () => void;
  onToggleFollowVehicle: () => void;
  onRouteComputed: (summary: RouteSummary | null, errorMsg: string | null) => void;
}

export const RealIndiaMap: React.FC<RealIndiaMapProps> = ({
  vehiclePosition,
  gpsReading,
  manualOrigin,
  waypoints,
  drivingState,
  showTrafficLayer,
  followVehicle,
  onToggleTraffic,
  onToggleFollowVehicle,
  onRouteComputed,
}) => {
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [fitNonce, setFitNonce] = useState(0);
  const [selectedWp, setSelectedWp] = useState<TripWaypoint | null>(null);
  const [selectedAnchor, setSelectedAnchor] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);

  const activeOrigin = vehiclePosition ?? manualOrigin?.location ?? null;
  const headingDeg = gpsReading?.headingDeg ?? 0;

  let stopCounter = 0;

  return (
    <div className="relative w-full h-full bg-[#0B0D11]" data-testid="google-map-container">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        colorScheme="DARK"
        defaultCenter={INDIA_DEFAULT_CENTER}
        defaultZoom={5}
        gestureHandling="greedy"
        disableDefaultUI
        clickableIcons
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="w-full h-full"
      >
        <TrafficLayerManager enabled={showTrafficLayer} />

        <RouteOverlay
          origin={activeOrigin}
          waypoints={waypoints}
          onRouteComputed={onRouteComputed}
          fitNonce={fitNonce}
        />

        <CameraFollower
          followPosition={activeOrigin}
          followEnabled={followVehicle}
          recenterNonce={recenterNonce}
        />

        {/* Vehicle / Live GPS Marker */}
        {activeOrigin && (
          <AdvancedMarker
            position={activeOrigin}
            title={
              drivingState === 'driving_active'
                ? 'Live Vehicle · Driving Activated'
                : drivingState === 'stop_and_wait'
                ? 'Vehicle · Stop & Wait'
                : 'Vehicle Location'
            }
            zIndex={100}
          >
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center border-2 shadow-lg transition-colors ${
                drivingState === 'driving_active'
                  ? 'bg-[#2563EB] border-white text-white'
                  : drivingState === 'stop_and_wait'
                  ? 'bg-[#D97706] border-amber-100 text-white'
                  : 'bg-[#1E293B] border-slate-300 text-slate-100'
              }`}
              style={{ transform: `rotate(${headingDeg}deg)` }}
            >
              <svg
                viewBox="0 0 24 24"
                className="w-4 h-4 fill-current"
                aria-hidden="true"
              >
                <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
              </svg>
            </div>
          </AdvancedMarker>
        )}

        {/* Stop & Wait + Destination Pins */}
        {waypoints.map((wp) => {
          if (wp.kind === 'stop_and_wait') stopCounter += 1;
          return (
            <WaypointMarker
              key={wp.uid}
              waypoint={wp}
              stopIndex={stopCounter}
              onSelect={(chosen, anchor) => {
                setSelectedWp(chosen);
                setSelectedAnchor(anchor);
              }}
            />
          );
        })}

        {selectedWp && selectedAnchor && (
          <InfoWindow
            anchor={selectedAnchor}
            pixelOffset={[0, -4]}
            onCloseClick={() => {
              setSelectedWp(null);
              setSelectedAnchor(null);
            }}
          >
            <div className="text-slate-900 max-w-[220px] p-0.5">
              <div className="text-xs font-semibold">
                {selectedWp.kind === 'destination' ? 'Destination' : 'Stop & Wait'} ·{' '}
                {selectedWp.name}
              </div>
              <div className="text-[11px] text-slate-600 mt-0.5">{selectedWp.address}</div>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Top-Right Compact Map Utility Controls */}
      <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleTraffic}
          aria-pressed={showTrafficLayer}
          className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            showTrafficLayer
              ? 'bg-[#101622]/95 border-[#3B82F6] text-white'
              : 'bg-[#10141C]/90 border-[#252C3B] text-slate-300 hover:text-white'
          }`}
        >
          <Radio className="w-3.5 h-3.5 text-[#38BDF8]" aria-hidden="true" />
          <span>Live Traffic</span>
        </button>

        {activeOrigin && (
          <button
            type="button"
            onClick={() => {
              onToggleFollowVehicle();
              setRecenterNonce((n) => n + 1);
            }}
            aria-pressed={followVehicle}
            title="Center map on vehicle position"
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              followVehicle
                ? 'bg-[#1D4ED8] border-[#3B82F6] text-white'
                : 'bg-[#10141C]/90 border-[#252C3B] text-slate-200 hover:text-white'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{followVehicle ? 'Following' : 'Center GPS'}</span>
          </button>
        )}

        {waypoints.length > 0 && activeOrigin && (
          <button
            type="button"
            onClick={() => setFitNonce((n) => n + 1)}
            title="Fit full route on map"
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#10141C]/90 border border-[#252C3B] text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Fit Route</span>
          </button>
        )}
      </div>

      {/* Bottom-Left Subtle Map Compass / Context Readout when GPS is waiting */}
      {!activeOrigin && (
        <div className="absolute bottom-8 left-3 z-10 bg-[#10141C]/95 border border-[#252C3B] rounded-xl px-3.5 py-2.5 max-w-xs">
          <div className="flex items-center gap-2 text-xs font-medium text-white">
            <Compass className="w-4 h-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span>India Real-Time Map Ready</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-1">
            Enable GPS or enter a starting location and destination to begin live route tracking.
          </p>
        </div>
      )}
    </div>
  );
};
