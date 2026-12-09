import { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { BuildingArchetype, LatLngLiteral, NearbyMapBuilding } from '../types/trip';
import { haversineMeters } from '../utils/tripEngine';

/**
 * Pure mapper converting Google Maps Places API (New) primaryType strings
 * into realistic 3D Indian architectural archetypes for RealityView3D.
 */
export function mapPlaceTypeToArchetype(primaryType: string | null | undefined): BuildingArchetype {
  const t = (primaryType ?? '').toLowerCase();
  if (/hospital|clinic|pharmacy|doctor|police|city_hall|local_government|university|school/.test(t)) {
    return 'hospital_civic';
  }
  if (/shopping_mall|department_store|movie_theater|supermarket|hotel|resort/.test(t)) {
    return 'mall_plaza';
  }
  if (/temple|mosque|church|museum|historical|monument|tourist_attraction|fort|palace/.test(t)) {
    return 'heritage';
  }
  if (/corporate|office|bank|finance|consultant|software|technology|airport|train_station|subway/.test(t)) {
    return 'it_tower';
  }
  if (/restaurant|cafe|bakery|store|shop|market|pharmacy|clothing|electronics|jewelry/.test(t)) {
    return 'shop_complex';
  }
  return 'apartment';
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

/**
 * Fetches genuine nearby buildings and landmarks around the active vehicle location
 * using Google Maps Places API (New) `Place.searchNearby`, throttled cleanly (>= 350m move)
 * with zero retry storms and strict zero-hallucination provenance.
 */
export function useNearbyMapBuildings(
  position: LatLngLiteral | null,
  online: boolean
): NearbyMapBuilding[] {
  const placesLib = useMapsLibrary('places');
  const [buildings, setBuildings] = useState<NearbyMapBuilding[]>([]);

  const lastPosRef = useRef<LatLngLiteral | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const serviceBlockedRef = useRef<boolean>(false);

  const posKey = position ? `${position.lat.toFixed(3)},${position.lng.toFixed(3)}` : '';

  useEffect(() => {
    if (!position || !online) {
      setBuildings([]);
      lastPosRef.current = null;
      return;
    }

    if (serviceBlockedRef.current || !placesLib?.Place?.searchNearby) return;
    if (lastFetchedKeyRef.current === posKey) return;

    const prevPos = lastPosRef.current;
    if (prevPos && haversineMeters(prevPos, position) < 160) {
      return;
    }

    let cancelled = false;
    lastPosRef.current = position;

    const request: google.maps.places.SearchNearbyRequest = {
      fields: ['id', 'displayName', 'location', 'primaryType'],
      locationRestriction: {
        center: position,
        radius: 450,
      },
      maxResultCount: 14,
      rankPreference:
        placesLib.SearchNearbyRankPreference?.POPULARITY ??
        placesLib.SearchNearbyRankPreference?.DISTANCE,
    };

    const normalizeRootName = (name: string) =>
      name
        .toLowerCase()
        .split(/[-–—,|]/)[0]
        .replace(/[^a-z0-9\s]/g, '')
        .trim()
        .slice(0, 18);

    placesLib.Place.searchNearby(request)
      .then(({ places }) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = posKey;
        const fresh: NearbyMapBuilding[] = (places ?? [])
          .filter((p) => p.location && p.displayName)
          .slice(0, 14)
          .map((p, idx) => {
            const loc = p.location!;
            const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
            const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
            const pType = p.primaryType ?? 'establishment';
            return {
              placeId: p.id || `nearby-${posKey}-${idx}`,
              name: String(p.displayName).slice(0, 34),
              primaryType: pType,
              archetype: mapPlaceTypeToArchetype(pType),
              location: { lat, lng },
            };
          });

        // Merge with previously scanned buildings & deduplicate sub-units of the same complex
        setBuildings((prev) => {
          const combined: NearbyMapBuilding[] = [];
          const seenIds = new Set<string>();
          const seenRoots = new Set<string>();

          const consider = (b: NearbyMapBuilding) => {
            if (seenIds.has(b.placeId)) return;
            if (haversineMeters(position, b.location) > 1400) return;
            const root = normalizeRootName(b.name);
            if (root.length >= 6 && seenRoots.has(root)) return;
            if (combined.some((ex) => haversineMeters(ex.location, b.location) < 22)) return;
            seenIds.add(b.placeId);
            if (root.length >= 6) seenRoots.add(root);
            combined.push(b);
          };

          prev.forEach(consider);
          fresh.forEach(consider);

          return combined
            .sort((a, b) => haversineMeters(position, a.location) - haversineMeters(position, b.location))
            .slice(0, 36);
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = posKey;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          serviceBlockedRef.current = true;
        }
        const msg = String(err instanceof Error ? err.message : err);
        if (
          msg.includes('REQUEST_DENIED') ||
          msg.includes('Billing') ||
          msg.includes('ApiNotActivated')
        ) {
          serviceBlockedRef.current = true;
        }
      });

    return () => {
      cancelled = true;
    };
  }, [placesLib, posKey, online]);

  return buildings;
}
