import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type { EvChargingStation } from '../types/platform';
import type { LatLngLiteral } from '../types/trip';
import { haversineMeters } from '../utils/tripEngine';

const QUOTA_RE =
  /quota|maps-no-account|over_query_limit|request_denied|billing|apinotactivated|not authorized|resource_exhausted|429/i;

/**
 * Queries genuine nearby EV Charging Stations via Google Maps Places API (New)
 * `Place.searchNearby` (`electric_vehicle_charging_station`).
 * Uses primitive dependencies, distance throttling (>= 1200m), and error latching
 * to avoid retry storms and quota exhaustion.
 */
export function useNearbyEvChargers(
  position: LatLngLiteral | null,
  enabled: boolean,
  refreshNonce = 0
): { chargers: EvChargingStation[]; loading: boolean; error: string | null } {
  const placesLib = useMapsLibrary('places');
  const [chargers, setChargers] = useState<EvChargingStation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastPosRef = useRef<LatLngLiteral | null>(null);
  const lastKeyRef = useRef<string | null>(null);
  const blockedRef = useRef(false);

  const posKey = position ? `${position.lat.toFixed(3)},${position.lng.toFixed(3)}#${refreshNonce}` : '';

  useEffect(() => {
    if (!enabled || !position) return;
    if (blockedRef.current || !placesLib?.Place?.searchNearby) return;
    if (lastKeyRef.current === posKey) return;

    const prev = lastPosRef.current;
    if (prev && refreshNonce === 0 && haversineMeters(prev, position) < 1200) {
      return;
    }

    let cancelled = false;
    lastPosRef.current = position;
    setLoading(true);
    setError(null);

    const request: google.maps.places.SearchNearbyRequest = {
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount'],
      includedTypes: ['electric_vehicle_charging_station'],
      locationRestriction: {
        center: position,
        radius: 6500,
      },
      maxResultCount: 12,
      rankPreference:
        placesLib.SearchNearbyRankPreference?.DISTANCE ??
        placesLib.SearchNearbyRankPreference?.POPULARITY,
    };

    placesLib.Place.searchNearby(request)
      .then(({ places }) => {
        if (cancelled) return;
        lastKeyRef.current = posKey;
        setLoading(false);

        const list: EvChargingStation[] = (places ?? [])
          .filter((p) => p.location && p.displayName)
          .map((p, idx) => {
            const loc = p.location!;
            const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
            const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
            const stationPos = { lat, lng };
            return {
              placeId: p.id || `ev-charger-${posKey}-${idx}`,
              name: String(p.displayName).slice(0, 48),
              address: String(p.formattedAddress ?? 'Nearby EV Charging Hub').slice(0, 96),
              location: stationPos,
              distanceMeters: Math.round(haversineMeters(position, stationPos)),
              rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
              ratingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
              connectorSummary: 'CCS2 / Type 2 EV Charging',
              openNow: null,
            };
          })
          .sort((a, b) => a.distanceMeters - b.distanceMeters);

        setChargers(list);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastKeyRef.current = posKey;
        setLoading(false);
        const msg = err instanceof Error ? err.message : String(err);
        if (QUOTA_RE.test(msg)) {
          blockedRef.current = true;
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setError('Google Places quota reached while scanning EV chargers.');
        } else {
          setError('Unable to scan nearby EV charging stations right now.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, posKey, enabled, refreshNonce]);

  return { chargers, loading, error };
}
