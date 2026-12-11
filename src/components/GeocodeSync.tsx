import React, { useEffect } from 'react';
import { useReverseGeocode } from '../hooks/useReverseGeocode';
import { useNearbyEvChargers } from '../hooks/useNearbyEvChargers';
import { useNearbyMapBuildings } from '../hooks/useNearbyMapBuildings';
import type { EvChargingStation } from '../types/platform';
import { LatLngLiteral, LiveRoadContext, NearbyMapBuilding } from '../types/trip';

interface GeocodeSyncProps {
  position: LatLngLiteral | null;
  online: boolean;
  skipGeocode?: boolean;
  evChargersEnabled?: boolean;
  chargerScanNonce?: number;
  onChange: (ctx: LiveRoadContext) => void;
  onNearbyBuildingsChange: (buildings: NearbyMapBuilding[]) => void;
  onNearbyChargersChange?: (state: {
    chargers: EvChargingStation[];
    loading: boolean;
    error: string | null;
  }) => void;
}

/**
 * Syncs OpenStreetMap Nominatim reverse-geocoding, Overpass nearby building discovery,
 * and Overpass EV charger discovery into live cockpit state.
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
  const ctx = useReverseGeocode(skipGeocode ? null : position, online);
  const buildings = useNearbyMapBuildings(position, online);
  const chargerState = useNearbyEvChargers(position, online, evChargersEnabled, chargerScanNonce);

  useEffect(() => {
    if (!skipGeocode) {
      onChange(ctx);
    }
  }, [ctx, skipGeocode, onChange]);

  useEffect(() => {
    onNearbyBuildingsChange(buildings);
  }, [buildings, onNearbyBuildingsChange]);

  useEffect(() => {
    onNearbyChargersChange?.(chargerState);
  }, [chargerState.chargers, chargerState.loading, chargerState.error, onNearbyChargersChange]);

  return null;
};
