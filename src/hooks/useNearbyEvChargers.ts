import { useEffect, useRef, useState } from 'react';
import type { EvChargingStation } from '../types/platform';
import type { LatLngLiteral } from '../types/trip';
import { haversineMeters } from '../utils/tripEngine';

/**
 * Queries real nearby EV Charging Stations via OpenStreetMap Overpass API
 * (`amenity=charging_station`), strictly parsing OSM tags without fabricating unavailable specs.
 */
export function useNearbyEvChargers(
  position: LatLngLiteral | null,
  online: boolean,
  enabled: boolean,
  refreshNonce: number = 0
): {
  chargers: EvChargingStation[];
  loading: boolean;
  error: string | null;
} {
  const [chargers, setChargers] = useState<EvChargingStation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lastFetchedRef = useRef<{ pos: LatLngLiteral; at: number; nonce: number } | null>(null);

  useEffect(() => {
    if (!enabled || !position || !online) return;

    const now = Date.now();
    const last = lastFetchedRef.current;
    if (
      last &&
      last.nonce === refreshNonce &&
      haversineMeters(last.pos, position) < 350 &&
      now - last.at < 90_000
    ) {
      return;
    }

    lastFetchedRef.current = { pos: position, at: now, nonce: refreshNonce };
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);

    const url = `/api/osm/chargers?lat=${encodeURIComponent(
      position.lat.toFixed(5)
    )}&lng=${encodeURIComponent(position.lng.toFixed(5))}`;

    fetch(url, { signal: ctrl.signal })
      .then(async (res) => {
        const data = (await res.json()) as { chargers?: EvChargingStation[]; error?: string };
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setError(data.error ?? 'OpenStreetMap EV charger scan temporarily unavailable.');
        } else {
          setChargers(Array.isArray(data.chargers) ? data.chargers : []);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setError('Could not scan nearby OpenStreetMap EV charging stations.');
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) {
          setLoading(false);
        }
      });

    return () => {
      ctrl.abort();
    };
  }, [position?.lat, position?.lng, online, enabled, refreshNonce]);

  return { chargers, loading, error };
}
