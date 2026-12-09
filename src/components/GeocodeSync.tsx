import React, { useEffect } from 'react';
import { LatLngLiteral, LiveRoadContext } from '../types/trip';
import { useReverseGeocode } from '../hooks/useReverseGeocode';

interface GeocodeSyncProps {
  position: LatLngLiteral | null;
  online: boolean;
  onChange: (ctx: LiveRoadContext) => void;
}

/**
 * Lightweight bridge mounted inside Google Maps APIProvider to run genuine
 * Google Maps Geocoder reverse-geocoding for the active GPS coordinates.
 */
export const GeocodeSync: React.FC<GeocodeSyncProps> = ({ position, online, onChange }) => {
  const ctx = useReverseGeocode(position, online);

  useEffect(() => {
    onChange(ctx);
  }, [ctx, onChange]);

  return null;
};
