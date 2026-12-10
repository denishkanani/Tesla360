import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type { EvChargingStation } from '../types/platform';
import type { LatLngLiteral } from '../types/trip';
import { haversineMeters } from '../utils/tripEngine';
import { parseGooglePlacesEvChargeOptions } from '../utils/evChargerParser';

const QUOTA_RE =
  /quota|maps-no-account|over_query_limit|request_denied|billing|apinotactivated|not authorized|resource_exhausted|429/i;

const FIELD_TIER_RE = /invalid|field|unsupported|evChargeOptions|regularOpeningHours/i;

/**
 * Queries genuine nearby EV Charging Stations via Google Maps Places API (New)
 * `Place.searchNearby` (`electric_vehicle_charging_station`), requesting verified
 * `evChargeOptions` connector power & live availability when supported by the key tier.
 * Never fabricates connector descriptions or availability counts when omitted by the provider.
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

    const buildRequest = (fields: string[]): google.maps.places.SearchNearbyRequest => ({
      fields,
      includedTypes: ['electric_vehicle_charging_station'],
      locationRestriction: {
        center: position,
        radius: 6500,
      },
      maxResultCount: 12,
      rankPreference:
        placesLib.SearchNearbyRankPreference?.DISTANCE ??
        placesLib.SearchNearbyRankPreference?.POPULARITY,
    });

    const extendedFields = [
      'id',
      'displayName',
      'formattedAddress',
      'location',
      'rating',
      'userRatingCount',
      'businessStatus',
      'evChargeOptions',
    ];
    const fallbackFields = [
      'id',
      'displayName',
      'formattedAddress',
      'location',
      'rating',
      'userRatingCount',
      'businessStatus',
    ];

    const mapPlaces = (places: google.maps.places.Place[] | undefined): EvChargingStation[] =>
      (places ?? [])
        .filter((p) => p.location && p.displayName)
        .map((p, idx) => {
          const loc = p.location!;
          const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
          const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
          const stationPos = { lat, lng };
          const rawPlace = p as unknown as {
            evChargeOptions?: unknown;
            businessStatus?: string;
          };
          const parsedEv = parseGooglePlacesEvChargeOptions(rawPlace.evChargeOptions);
          const statusStr =
            typeof rawPlace.businessStatus === 'string' ? rawPlace.businessStatus : null;

          return {
            placeId: p.id || `ev-charger-${posKey}-${idx}`,
            name: String(p.displayName).slice(0, 48),
            address: String(p.formattedAddress ?? 'Nearby EV Charging Hub').slice(0, 96),
            location: stationPos,
            distanceMeters: Math.round(haversineMeters(position, stationPos)),
            rating: typeof p.rating === 'number' ? Number(p.rating.toFixed(1)) : null,
            ratingCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
            connectorSummary: parsedEv.connectorSummary,
            connectors: parsedEv.connectors,
            totalConnectorCount: parsedEv.totalConnectorCount,
            availableConnectorCount: parsedEv.availableConnectorCount,
            maxPowerKw: parsedEv.maxPowerKw,
            availabilityLastUpdateTime: parsedEv.availabilityLastUpdateTime,
            businessStatus: statusStr,
            providerDataVerified: parsedEv.providerDataVerified,
            openNow: statusStr === 'OPERATIONAL' ? true : statusStr === 'CLOSED_TEMPORARILY' ? false : null,
          };
        })
        .sort((a, b) => a.distanceMeters - b.distanceMeters);

    const runSearch = async () => {
      try {
        const { places } = await placesLib.Place.searchNearby(buildRequest(extendedFields));
        if (cancelled) return;
        lastKeyRef.current = posKey;
        setLoading(false);
        setChargers(mapPlaces(places));
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : String(err);
        if (QUOTA_RE.test(msg)) {
          lastKeyRef.current = posKey;
          setLoading(false);
          blockedRef.current = true;
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setError('Google Places quota reached while scanning EV chargers.');
          return;
        }
        // Retry once without evChargeOptions if the key tier rejects Enterprise EV fields
        if (FIELD_TIER_RE.test(msg)) {
          try {
            const { places } = await placesLib.Place.searchNearby(buildRequest(fallbackFields));
            if (cancelled) return;
            lastKeyRef.current = posKey;
            setLoading(false);
            setChargers(mapPlaces(places));
            return;
          } catch {
            // fall through to generic error
          }
        }
        lastKeyRef.current = posKey;
        setLoading(false);
        setError('Unable to scan nearby EV charging stations right now.');
      }
    };

    void runSearch();

    return () => {
      cancelled = true;
    };
  }, [placesLib, posKey, enabled, refreshNonce]);

  return { chargers, loading, error };
}
