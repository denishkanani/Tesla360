import { useEffect, useRef, useState } from 'react';
import { LatLngLiteral, NearbyMapBuilding } from '../types/trip';
import { haversineMeters } from '../utils/tripEngine';

/**
 * Fetches genuine nearby real-world buildings and landmarks around the vehicle
 * using OpenStreetMap Overpass API, throttled cleanly (>= 280m move or >= 60s).
 */
export function useNearbyMapBuildings(
  position: LatLngLiteral | null,
  online: boolean
): NearbyMapBuilding[] {
  const [buildings, setBuildings] = useState<NearbyMapBuilding[]>([]);
  const lastFetchedRef = useRef<{ pos: LatLngLiteral; at: number } | null>(null);

  useEffect(() => {
    if (!position || !online) {
      if (!position) setBuildings([]);
      return;
    }

    const now = Date.now();
    const last = lastFetchedRef.current;
    if (last && haversineMeters(last.pos, position) < 280 && now - last.at < 60_000) {
      return;
    }

    lastFetchedRef.current = { pos: position, at: now };
    const ctrl = new AbortController();

    const url = `/api/osm/buildings?lat=${encodeURIComponent(
      position.lat.toFixed(5)
    )}&lng=${encodeURIComponent(position.lng.toFixed(5))}`;

    fetch(url, { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { buildings?: NearbyMapBuilding[] };
        if (!ctrl.signal.aborted && Array.isArray(data.buildings)) {
          setBuildings(data.buildings);
        }
      })
      .catch(() => {
        // Keep existing buildings on transient network error
      });

    return () => {
      ctrl.abort();
    };
  }, [position?.lat, position?.lng, online]);

  return buildings;
}
