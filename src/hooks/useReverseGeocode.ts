import { useEffect, useRef, useState } from 'react';
import { LatLngLiteral, LiveRoadContext } from '../types/trip';
import { haversineMeters } from '../utils/tripEngine';

const INITIAL_UNAVAILABLE: LiveRoadContext = {
  roadName: null,
  neighborhood: null,
  city: null,
  formattedAddress: null,
  nearbyLandmarks: [],
  source: 'unavailable',
  updatedAt: null,
};

/**
 * Reverse-geocodes the active GPS or manual coordinate via OpenStreetMap Nominatim,
 * respecting Nominatim rate limits (>= 1.5s interval, >= 180m movement, or >= 30s elapsed).
 */
export function useReverseGeocode(
  position: LatLngLiteral | null,
  online: boolean
): LiveRoadContext {
  const [context, setContext] = useState<LiveRoadContext>(INITIAL_UNAVAILABLE);
  const lastQueriedRef = useRef<{ pos: LatLngLiteral; at: number } | null>(null);
  const inFlightRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!position || !online) {
      if (!position) setContext(INITIAL_UNAVAILABLE);
      return;
    }

    const now = Date.now();
    const last = lastQueriedRef.current;
    if (last) {
      const movedM = haversineMeters(last.pos, position);
      const elapsedMs = now - last.at;
      if (elapsedMs < 2000 || (movedM < 180 && elapsedMs < 30_000)) {
        return;
      }
    }

    lastQueriedRef.current = { pos: position, at: now };
    inFlightRef.current?.abort();
    const ctrl = new AbortController();
    inFlightRef.current = ctrl;

    const url = `/api/osm/reverse?lat=${encodeURIComponent(
      position.lat.toFixed(6)
    )}&lng=${encodeURIComponent(position.lng.toFixed(6))}`;

    fetch(url, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Reverse geocode failed');
        return (await res.json()) as { context?: LiveRoadContext };
      })
      .then((data) => {
        if (ctrl.signal.aborted || !data.context) return;
        setContext(data.context);
      })
      .catch(() => {
        if (ctrl.signal.aborted) return;
        setContext((prev) => (prev.source === 'nominatim_osm' ? prev : INITIAL_UNAVAILABLE));
      });

    return () => {
      ctrl.abort();
    };
  }, [position?.lat, position?.lng, online]);

  return context;
}
