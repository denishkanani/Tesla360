import React, { useEffect } from 'react';
import type { EvChargingStation } from '../types/platform';
import { LatLngLiteral, LiveRoadContext, NearbyMapBuilding } from '../types/trip';
import { useNearbyEvChargers } from '../hooks/useNearbyEvChargers';
import { useNearbyMapBuildings } from '../hooks/useNearbyMapBuildings';
import { useReverseGeocode } from '../hooks/useReverseGeocode';

interface GeocodeSyncProps {
  position: LatLngLiteral | null;
  online: boolean;
  skipGeocode?: boolean;
  evChargersEnabled?: boolean;
  chargerScanNonce?: number;
  onChange: (ctx: LiveRoadContext) => void;
  onNearbyBuildingsChange?: (buildings: NearbyMapBuilding[]) => void;
  onNearbyChargersChange?: (state: {
    chargers: EvChargingStation[];
    loading: boolean;
    error: string | null;
  }) => void;
}

/**
 * Lightweight bridge mounted inside Google Maps APIProvider to run genuine
 * Google Maps reverse-geocoding, Places API (New) nearby building discovery,
 * and nearby EV charging station lookups for the active coordinates.
 */
export const GeocodeSync: React.FC<GeocodeSyncProps> = ({
  position,
  online,
  skipGeocode = false,
  evChargersEnabled = true,
  chargerScanNonce = 0,
  onChange,
  onNearbyBuildingsChange,
  onNearbyChargersChange,
}) => {
  const ctx = useReverseGeocode(position, online, skipGeocode);
  const nearbyBuildings = useNearbyMapBuildings(position, online);
  const chargerState = useNearbyEvChargers(
    position,
    online && evChargersEnabled,
    chargerScanNonce
  );

  useEffect(() => {
    onChange(ctx);
  }, [ctx, onChange]);

  useEffect(() => {
    onNearbyBuildingsChange?.(nearbyBuildings);
  }, [nearbyBuildings, onNearbyBuildingsChange]);

  useEffect(() => {
    onNearbyChargersChange?.(chargerState);
  }, [chargerState.chargers, chargerState.loading, chargerState.error, onNearbyChargersChange]);

  return null;
};
