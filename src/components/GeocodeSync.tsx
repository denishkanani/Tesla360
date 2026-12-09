import React, { useEffect } from 'react';
import { LatLngLiteral, LiveRoadContext, NearbyMapBuilding } from '../types/trip';
import { useNearbyMapBuildings } from '../hooks/useNearbyMapBuildings';
import { useReverseGeocode } from '../hooks/useReverseGeocode';

interface GeocodeSyncProps {
  position: LatLngLiteral | null;
  online: boolean;
  onChange: (ctx: LiveRoadContext) => void;
  onNearbyBuildingsChange?: (buildings: NearbyMapBuilding[]) => void;
}

/**
 * Lightweight bridge mounted inside Google Maps APIProvider to run genuine
 * Google Maps reverse-geocoding and Places API (New) nearby building discovery
 * for the active GPS or pinned India coordinates.
 */
export const GeocodeSync: React.FC<GeocodeSyncProps> = ({
  position,
  online,
  onChange,
  onNearbyBuildingsChange,
}) => {
  const ctx = useReverseGeocode(position, online);
  const nearbyBuildings = useNearbyMapBuildings(position, online);

  useEffect(() => {
    onChange(ctx);
  }, [ctx, onChange]);

  useEffect(() => {
    onNearbyBuildingsChange?.(nearbyBuildings);
  }, [nearbyBuildings, onNearbyBuildingsChange]);

  return null;
};
