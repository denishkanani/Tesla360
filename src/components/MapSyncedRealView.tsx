import React, { useEffect, useRef, useState } from 'react';
import { Map as GoogleMap, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { Compass, Eye, Layers, MapPin, Navigation, Zap } from 'lucide-react';
import type { EvChargingStation } from '../types/platform';
import type { LatLngLiteral, LiveRoadContext, PassByTrackerState } from '../types/trip';

interface MapSyncedRealViewProps {
  position: LatLngLiteral | null;
  headingDeg: number;
  speedKmh: number;
  liveRoadContext?: LiveRoadContext;
  passByState?: PassByTrackerState;
  nearestCharger?: EvChargingStation | null;
  onSyncLocationFromStreetView?: (pos: LatLngLiteral, headingDeg: number) => void;
  onQuickStartDemo?: () => void;
}

const DEFAULT_SYNC_SPOT: LatLngLiteral = { lat: 12.9756, lng: 77.6066 }; // MG Road, Bengaluru

const AerialSyncCamera: React.FC<{ position: LatLngLiteral; headingDeg: number }> = ({
  position,
  headingDeg,
}) => {
  const map = useMap('main-aerial-sync');
  useEffect(() => {
    if (!map) return;
    map.panTo(position);
    map.setZoom(19);
    map.setTilt(45);
    map.setHeading(headingDeg);
  }, [map, position.lat, position.lng, headingDeg]);
  return null;
};

/**
 * 1:1 Map-to-Main-Screen Real View ("Same-to-Same" sync):
 * Displays real Google Street View imagery locked 1-to-1 to the exact road,
 * coordinates, and driving heading shown on the Google Map — with instant
 * 1:1 Tilted Satellite Aerial view toggle or fallback when Street View is unavailable.
 */
export const MapSyncedRealView: React.FC<MapSyncedRealViewProps> = ({
  position,
  headingDeg,
  speedKmh,
  liveRoadContext,
  passByState,
  nearestCharger,
  onSyncLocationFromStreetView,
  onQuickStartDemo,
}) => {
  const streetViewLib = useMapsLibrary('streetView');
  const panoContainerRef = useRef<HTMLDivElement | null>(null);
  const panoramaRef = useRef<google.maps.StreetViewPanorama | null>(null);
  const svServiceRef = useRef<google.maps.StreetViewService | null>(null);
  const syncCallbackRef = useRef(onSyncLocationFromStreetView);
  syncCallbackRef.current = onSyncLocationFromStreetView;
  const lastQueriedKeyRef = useRef<string>('');
  const suppressEmitRef = useRef(false);

  const [viewType, setViewType] = useState<'streetview' | 'aerial'>('streetview');
  const [svStatus, setSvStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [panoDesc, setPanoDesc] = useState<string | null>(null);

  const activePos = position ?? DEFAULT_SYNC_SPOT;
  const posKey = `${activePos.lat.toFixed(4)},${activePos.lng.toFixed(4)}`;

  useEffect(() => {
    if (viewType !== 'streetview') return;
    if (!streetViewLib || !panoContainerRef.current) return;

    if (!svServiceRef.current) {
      svServiceRef.current = new streetViewLib.StreetViewService();
    }

    if (!panoramaRef.current) {
      const pano = new streetViewLib.StreetViewPanorama(panoContainerRef.current, {
        position: activePos,
        pov: { heading: headingDeg, pitch: 2 },
        zoom: 1,
        addressControl: false,
        showRoadLabels: true,
        linksControl: true,
        panControl: true,
        zoomControl: false,
        fullscreenControl: false,
        motionTracking: false,
        motionTrackingControl: false,
      });

      pano.addListener('position_changed', () => {
        if (suppressEmitRef.current) return;
        const next = pano.getPosition();
        if (!next) return;
        const pov = pano.getPov();
        syncCallbackRef.current?.(
          { lat: next.lat(), lng: next.lng() },
          Math.round(((pov?.heading ?? 0) + 360) % 360)
        );
      });

      panoramaRef.current = pano;
    }

    if (lastQueriedKeyRef.current === posKey) {
      panoramaRef.current.setPov({ heading: headingDeg, pitch: 2 });
      return;
    }

    let cancelled = false;
    lastQueriedKeyRef.current = posKey;
    setSvStatus('loading');

    svServiceRef.current
      .getPanorama({
        location: activePos,
        radius: 120,
        preference: streetViewLib.StreetViewPreference.NEAREST,
      })
      .then(({ data }) => {
        if (cancelled) return;
        if (data?.location?.latLng && panoramaRef.current) {
          suppressEmitRef.current = true;
          panoramaRef.current.setPano(data.location.pano);
          panoramaRef.current.setPov({ heading: headingDeg, pitch: 2 });
          setPanoDesc(data.location.description || data.location.shortDescription || null);
          setSvStatus('ready');
          window.setTimeout(() => {
            suppressEmitRef.current = false;
          }, 250);
        } else {
          setSvStatus('unavailable');
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSvStatus('unavailable');
      });

    return () => {
      cancelled = true;
    };
  }, [streetViewLib, posKey, headingDeg, viewType]);

  // Clean up panorama if switching away from streetview
  useEffect(() => {
    return () => {
      panoramaRef.current = null;
      lastQueriedKeyRef.current = '';
    };
  }, [viewType]);

  const activeRoad =
    passByState?.currentRoadName ??
    liveRoadContext?.roadName ??
    panoDesc ??
    'Mahatma Gandhi Road, Bengaluru';

  const showAerialFallback = viewType === 'aerial' || svStatus === 'unavailable';

  return (
    <div
      className="relative w-full h-full bg-[#0B0D11] overflow-hidden"
      data-testid="map-synced-real-view"
      data-sync-mode={showAerialFallback ? 'aerial' : 'streetview'}
    >
      {/* Real Google Street View Panorama (Exact 1:1 Street Sync) */}
      <div
        ref={panoContainerRef}
        className={`w-full h-full ${showAerialFallback ? 'hidden' : 'block'}`}
        aria-label="Live Google Street View synchronized 1-to-1 with the Google Map"
      />

      {/* 1:1 Tilted Satellite Hybrid Aerial View (Explicit Toggle or Auto Fallback) */}
      {showAerialFallback && (
        <div className="w-full h-full">
          <GoogleMap
            id="main-aerial-sync"
            mapId="DEMO_MAP_ID"
            defaultCenter={activePos}
            defaultZoom={19}
            mapTypeId="hybrid"
            disableDefaultUI
            gestureHandling="greedy"
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="w-full h-full"
          >
            <AerialSyncCamera position={activePos} headingDeg={headingDeg} />
          </GoogleMap>
        </div>
      )}

      {/* Top-Left Real-Time Map Sync Telemetry HUD */}
      <div className="absolute top-3 left-3 z-20 max-w-[65%] sm:max-w-xs pointer-events-none flex flex-col gap-1.5">
        <div className="bg-[#0B0F18]/92 border border-[#253147] rounded-xl px-3.5 py-2.5 shadow-lg">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-white">
            <Eye className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span className="truncate">1:1 Map-Synced Real View</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-200 mt-1 truncate">
            <MapPin className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">{activeRoad}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-slate-400 mt-1">
            <span>{Math.round(speedKmh)} km/h</span>
            <span aria-hidden="true">·</span>
            <span>HDG {Math.round(headingDeg)}°</span>
            <span aria-hidden="true">·</span>
            <span>
              {activePos.lat.toFixed(4)}, {activePos.lng.toFixed(4)}
            </span>
          </div>
        </div>

        {passByState?.passingNowBuilding && (
          <div className="bg-emerald-950/92 border border-emerald-400/70 rounded-lg px-2.5 py-1.5 text-[11px] text-emerald-100 font-medium">
            Passing ({passByState.passingNowBuilding.side.toUpperCase()}):{' '}
            {passByState.passingNowBuilding.name}
          </div>
        )}

        {nearestCharger && (
          <div className="bg-[#0B1613]/92 border border-emerald-500/45 rounded-lg px-2.5 py-1.5 text-[10px] text-emerald-200 flex items-center gap-1.5">
            <Zap className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="truncate">
              Nearest EV Charger: {nearestCharger.name} (
              {(nearestCharger.distanceMeters / 1000).toFixed(1)} km)
            </span>
          </div>
        )}
      </div>

      {/* Top-Right Street View vs Satellite Aerial Sync Switcher */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1 bg-[#0D1119]/92 border border-[#232A38] p-1 rounded-lg">
        <button
          type="button"
          onClick={() => setViewType('streetview')}
          aria-pressed={!showAerialFallback}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            !showAerialFallback
              ? 'bg-[#2563EB] text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Compass className="w-3 h-3" aria-hidden="true" />
          <span>Street View</span>
        </button>
        <button
          type="button"
          onClick={() => setViewType('aerial')}
          aria-pressed={showAerialFallback}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            showAerialFallback
              ? 'bg-[#2563EB] text-white'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Layers className="w-3 h-3" aria-hidden="true" />
          <span>Satellite 3D</span>
        </button>
      </div>

      {/* Bottom Hint Bar (offset above Google attribution bar) */}
      <div className="absolute bottom-8 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <div className="bg-[#0B0F18]/90 border border-[#232B3B] rounded-lg px-2.5 py-1.5 text-[10px] text-slate-300">
          {svStatus === 'unavailable' && viewType === 'streetview'
            ? 'Street View unavailable at this exact pin · Showing live Satellite 3D sync'
            : 'Click any road on the Google Map to sync this real-world view 1-to-1'}
        </div>
        {!position && onQuickStartDemo && (
          <button
            type="button"
            onClick={onQuickStartDemo}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-[11px] font-medium text-white whitespace-nowrap cursor-pointer shadow"
          >
            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Drive MG Road Live</span>
          </button>
        )}
      </div>
    </div>
  );
};
