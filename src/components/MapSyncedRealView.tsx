import React, { useEffect, useMemo, useState } from 'react';
import {
  Circle,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import { Compass, Eye, Layers, MapPin, Zap } from 'lucide-react';
import type { EvChargingStation } from '../types/platform';
import type { LatLngLiteral, LiveRoadContext, PassByTrackerState } from '../types/trip';
import { resolveOsmTileConfig } from '../utils/osmConfig';

interface MapSyncedRealViewProps {
  position: LatLngLiteral | null;
  headingDeg: number;
  speedKmh: number;
  liveRoadContext?: LiveRoadContext;
  passByState?: PassByTrackerState;
  nearestCharger?: EvChargingStation | null;
  onSyncLocationFromStreetView?: (pos: LatLngLiteral, headingDeg: number) => void;
}

const INDIA_OVERVIEW_CENTER: LatLngLiteral = { lat: 20.5937, lng: 78.9629 };

const SyncResizeObserver: React.FC = () => {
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

const SyncMapFollower: React.FC<{
  center: LatLngLiteral;
  zoom: number;
}> = ({ center, zoom }) => {
  const map = useMap();
  useEffect(() => {
    map.setView([center.lat, center.lng], zoom, { animate: true });
  }, [map, center.lat, center.lng, zoom]);
  return null;
};

const SyncMapClickHandler: React.FC<{
  headingDeg: number;
  onSync?: (pos: LatLngLiteral, headingDeg: number) => void;
}> = ({ headingDeg, onSync }) => {
  useMapEvents({
    click(ev) {
      if (onSync) {
        onSync({ lat: ev.latlng.lat, lng: ev.latlng.lng }, headingDeg);
      }
    },
  });
  return null;
};

function createSyncHeadingIcon(headingDeg: number): L.DivIcon {
  return L.divIcon({
    className: 'tesla360-leaflet-marker',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    html: `<div style="width:38px;height:38px;border-radius:9999px;display:flex;align-items:center;justify-content:center;background:#2563EB;border:2px solid #FFFFFF;color:#FFFFFF;box-shadow:0 6px 20px rgba(37,99,235,0.45);transform:rotate(${Math.round(
      headingDeg
    )}deg);"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/></svg></div>`,
  });
}

/**
 * 1:1 Map-Synced Tactical OpenStreetMap View:
 * Locks Leaflet street-corridor framing directly to the active browser GPS fix or manual fallback pin,
 * rendering Nominatim road context, nearby OSM EV chargers, and click-to-sync coordinates.
 */
export const MapSyncedRealView: React.FC<MapSyncedRealViewProps> = ({
  position,
  headingDeg,
  speedKmh,
  liveRoadContext,
  passByState,
  nearestCharger,
  onSyncLocationFromStreetView,
}) => {
  const [zoomMode, setZoomMode] = useState<'street' | 'corridor'>('street');
  const activeCenter = position ?? INDIA_OVERVIEW_CENTER;
  const targetZoom = position ? (zoomMode === 'street' ? 18 : 16) : 5;

  const headingIcon = useMemo(() => createSyncHeadingIcon(headingDeg), [headingDeg]);
  const tileConfig = useMemo(
    () =>
      resolveOsmTileConfig({
        VITE_OSM_TILE_URL: import.meta.env.VITE_OSM_TILE_URL as string | undefined,
        VITE_OSM_TILE_ATTRIBUTION: import.meta.env.VITE_OSM_TILE_ATTRIBUTION as string | undefined,
      }),
    []
  );

  const activeRoad =
    passByState?.currentRoadName ??
    liveRoadContext?.roadName ??
    (position ? 'OpenStreetMap Street Corridor' : 'Awaiting Live GPS or Manual Pin');

  return (
    <div
      className="relative w-full h-full bg-[#0B0D11] overflow-hidden"
      data-testid="map-synced-real-view"
      data-sync-mode={zoomMode}
    >
      <MapContainer
        center={[activeCenter.lat, activeCenter.lng]}
        zoom={targetZoom}
        minZoom={3}
        maxZoom={19}
        zoomControl={false}
        className="w-full h-full z-0 bg-[#0B0D11]"
      >
        <TileLayer
          url={tileConfig.url}
          attribution={tileConfig.attribution}
          maxZoom={tileConfig.maxZoom}
        />
        <SyncResizeObserver />
        <SyncMapFollower center={activeCenter} zoom={targetZoom} />
        <SyncMapClickHandler headingDeg={headingDeg} onSync={onSyncLocationFromStreetView} />

        {position && (
          <>
            <Circle
              center={[position.lat, position.lng]}
              radius={35}
              pathOptions={{
                color: '#38BDF8',
                fillColor: '#38BDF8',
                fillOpacity: 0.14,
                weight: 1.5,
              }}
            />
            <Marker position={[position.lat, position.lng]} icon={headingIcon} zIndexOffset={400} />
          </>
        )}
      </MapContainer>

      {/* Top-Left Real-Time Map Sync Telemetry HUD */}
      <div className="absolute top-3 left-3 z-[400] max-w-[65%] sm:max-w-xs pointer-events-none flex flex-col gap-1.5">
        <div className="bg-[#0B0F18]/92 border border-[#253147] rounded-xl px-3.5 py-2.5 shadow-lg">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-white">
            <Eye className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span className="truncate">1:1 OSM Street Sync</span>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-slate-200 mt-1 truncate">
            <MapPin className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="truncate font-medium">{activeRoad}</span>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-slate-400 mt-1">
            <span>{position ? `${Math.round(speedKmh)} km/h` : '-- km/h'}</span>
            <span aria-hidden="true">·</span>
            <span>{position ? `HDG ${Math.round(headingDeg)}°` : 'No fix'}</span>
            {position && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {position.lat.toFixed(4)}, {position.lng.toFixed(4)}
                </span>
              </>
            )}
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

      {/* Top-Right Street Detail vs Corridor Zoom Switcher */}
      <div className="absolute top-3 right-3 z-[400] flex items-center gap-1 bg-[#0D1119]/92 border border-[#232A38] p-1 rounded-lg">
        <button
          type="button"
          onClick={() => setZoomMode('street')}
          aria-pressed={zoomMode === 'street'}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            zoomMode === 'street' ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Compass className="w-3 h-3" aria-hidden="true" />
          <span>Street 18x</span>
        </button>
        <button
          type="button"
          onClick={() => setZoomMode('corridor')}
          aria-pressed={zoomMode === 'corridor'}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
            zoomMode === 'corridor' ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
          }`}
        >
          <Layers className="w-3 h-3" aria-hidden="true" />
          <span>Corridor 16x</span>
        </button>
      </div>

      {/* Bottom Hint Bar */}
      <div className="absolute bottom-8 left-3 right-3 z-[400] flex items-center justify-between gap-2 pointer-events-none">
        <div className="bg-[#0B0F18]/90 border border-[#232B3B] rounded-lg px-2.5 py-1.5 text-[10px] text-slate-300">
          Click anywhere on the OpenStreetMap view to set a manual pin without simulating fake GPS
        </div>
      </div>
    </div>
  );
};
