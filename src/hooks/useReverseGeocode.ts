import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { LatLngLiteral, LiveRoadContext } from '../types/trip';
import { extractGeocoderRoadContext } from '../utils/navigationEngine';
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

const QUOTA_OR_BILLING_RE =
  /quota|maps-no-account|over_query_limit|request_denied|billing|apinotactivated|not authorized|resource_exhausted|429/i;

/**
 * Reverse-geocodes the active GPS or manual coordinate via genuine Google Maps Geocoding API.
 * Skips redundant calls when route steps already provide genuine road names, throttles live GPS
 * calls (>= 180m move and >= 30s elapsed), and latches cleanly on quota/billing errors.
 */
export function useReverseGeocode(
  position: LatLngLiteral | null,
  online: boolean,
  skipGeocode = false
): LiveRoadContext {
  const geocodingLib = useMapsLibrary('geocoding');
  const [context, setContext] = useState<LiveRoadContext>(INITIAL_UNAVAILABLE);

  const geocoderRef = useRef<google.maps.Geocoder | null>(null);
  const lastQueryPosRef = useRef<LatLngLiteral | null>(null);
  const lastQueryTsRef = useRef<number>(0);
  const serviceBlockedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!position || !online) {
      setContext(INITIAL_UNAVAILABLE);
      lastQueryPosRef.current = null;
      return;
    }

    if (skipGeocode || serviceBlockedRef.current || !geocodingLib) return;
    if (!geocoderRef.current) {
      geocoderRef.current = new geocodingLib.Geocoder();
    }

    const now = Date.now();
    const prevPos = lastQueryPosRef.current;
    const distMoved = prevPos ? haversineMeters(prevPos, position) : Infinity;
    const elapsedMs = now - lastQueryTsRef.current;

    if (prevPos && (distMoved < 180 || elapsedMs < 30000)) {
      return;
    }

    let cancelled = false;
    lastQueryPosRef.current = position;
    lastQueryTsRef.current = now;

    geocoderRef.current
      .geocode({ location: position })
      .then(({ results }) => {
        if (cancelled) return;
        setContext(extractGeocoderRoadContext(results, Date.now()));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const msg = String(err instanceof Error ? err.message : err);
        if (QUOTA_OR_BILLING_RE.test(msg)) {
          serviceBlockedRef.current = true;
        }
        setContext((prev) =>
          prev.source === 'google_geocoder' ? prev : INITIAL_UNAVAILABLE
        );
      });

    return () => {
      cancelled = true;
    };
  }, [position?.lat, position?.lng, online, skipGeocode, geocodingLib]);

  return context;
}
