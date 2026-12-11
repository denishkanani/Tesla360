import { useCallback, useEffect, useRef, useState } from 'react';
import type { GpsPermissionStatus, GpsReading } from '../types/trip';
import {
  evaluateGpsAccuracy,
  GPS_STALE_THRESHOLD_MS,
  isSecureOriginForDeviceSensors,
  mapGeolocationErrorToState,
  validateGpsCoordinates,
  type GpsAccuracyEvaluation,
} from '../utils/gpsPrecision';
import { computeBearingDegrees, deriveGpsSpeedKmh } from '../utils/tripEngine';

export interface UseLiveGpsResult {
  gpsStatus: GpsPermissionStatus;
  gpsReading: GpsReading | null;
  gpsError: string | null;
  lastUpdatedAt: number | null;
  accuracyEval: GpsAccuracyEvaluation;
  isWatching: boolean;
  isSecureContext: boolean;
  requestGps: () => void;
  stopGps: () => void;
}

const HIGH_ACCURACY_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 15000,
};

export function useLiveGps(): UseLiveGpsResult {
  const [gpsStatus, setGpsStatus] = useState<GpsPermissionStatus>('initializing');
  const [gpsReading, setGpsReading] = useState<GpsReading | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [isWatching, setIsWatching] = useState(false);

  const prevReadingRef = useRef<GpsReading | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const inFlightRequestRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const secureOrigin = isSecureOriginForDeviceSensors();

  const clearExistingWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    inFlightRequestRef.current = false;
    setIsWatching(false);
  }, []);

  const stopGps = useCallback(() => {
    clearExistingWatch();
    prevReadingRef.current = null;
    setGpsReading(null);
    setLastUpdatedAt(null);
    setGpsStatus('permission_required');
    setGpsError(null);
  }, [clearExistingWatch]);

  const startWatch = useCallback(
    (forceRestart = false) => {
      if (!mountedRef.current) return;

      if (!secureOrigin) {
        clearExistingWatch();
        setGpsStatus('unavailable');
        setGpsError(
          'Precise GPS requires a secure HTTPS connection (or localhost). Open Tesla360 over HTTPS to enable live location.'
        );
        return;
      }

      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        clearExistingWatch();
        setGpsStatus('unavailable');
        setGpsError('Browser Geolocation API is unavailable on this device.');
        return;
      }

      // Prevent duplicate watchers or redundant overlapping requests
      if (!forceRestart && (watchIdRef.current !== null || inFlightRequestRef.current)) {
        return;
      }

      clearExistingWatch();
      inFlightRequestRef.current = true;
      setGpsStatus('initializing');
      setGpsError(null);

      const handlePosition = (pos: GeolocationPosition) => {
        if (!mountedRef.current) return;
        inFlightRequestRef.current = false;

        const { latitude, longitude, altitude, altitudeAccuracy, speed, heading, accuracy } = pos.coords;
        const ts = pos.timestamp || Date.now();
        const prev = prevReadingRef.current;

        const coordCheck = validateGpsCoordinates({
          lat: latitude,
          lng: longitude,
          prevReading: prev,
          timestampMs: ts,
        });
        if (!coordCheck.valid) {
          setGpsStatus('invalid_data');
          setGpsError(coordCheck.reason ?? 'Invalid GPS coordinates received.');
          return;
        }

        const speedKmh = deriveGpsSpeedKmh({
          prevReading: prev,
          lat: latitude,
          lng: longitude,
          timestamp: ts,
          reportedSpeedMps: speed,
        });

        let computedHeading: number | null =
          typeof heading === 'number' && Number.isFinite(heading) ? heading : null;
        if (computedHeading === null && prev) {
          const movedEnough =
            Math.abs(latitude - prev.lat) > 0.00004 || Math.abs(longitude - prev.lng) > 0.00004;
          if (movedEnough) {
            computedHeading = computeBearingDegrees(
              { lat: prev.lat, lng: prev.lng },
              { lat: latitude, lng: longitude }
            );
          } else {
            computedHeading = prev.headingDeg;
          }
        }

        const accuracyMeters =
          typeof accuracy === 'number' && Number.isFinite(accuracy) ? Math.round(accuracy) : null;
        const altitudeMeters =
          typeof altitude === 'number' && Number.isFinite(altitude) ? Number(altitude.toFixed(1)) : null;
        const altitudeAccuracyMeters =
          typeof altitudeAccuracy === 'number' && Number.isFinite(altitudeAccuracy)
            ? Number(altitudeAccuracy.toFixed(1))
            : null;
        const evalAcc = evaluateGpsAccuracy(accuracyMeters);

        const nextReading: GpsReading = {
          lat: latitude,
          lng: longitude,
          altitudeMeters,
          altitudeAccuracyMeters,
          speedKmh,
          headingDeg: computedHeading,
          accuracyMeters,
          timestamp: ts,
          source: 'gps',
        };

        prevReadingRef.current = nextReading;
        setGpsReading(nextReading);
        setLastUpdatedAt(ts);
        setGpsStatus(evalAcc.status);
        setGpsError(
          evalAcc.status === 'poor_accuracy' && accuracyMeters !== null
            ? `Low GPS precision (±${accuracyMeters} m). Move outdoors for stronger satellite lock or press Retry GPS.`
            : null
        );
      };

      const handleError = (err: GeolocationPositionError) => {
        if (!mountedRef.current) return;
        inFlightRequestRef.current = false;
        const mapped = mapGeolocationErrorToState(err.code);
        setGpsStatus(mapped.status);
        setGpsError(mapped.message);
        if (mapped.status === 'denied') {
          prevReadingRef.current = null;
          setGpsReading(null);
          setLastUpdatedAt(null);
          clearExistingWatch();
        }
      };

      const id = navigator.geolocation.watchPosition(
        handlePosition,
        handleError,
        HIGH_ACCURACY_OPTIONS
      );
      watchIdRef.current = id;
      setIsWatching(true);
    },
    [clearExistingWatch, secureOrigin]
  );

  const requestGps = useCallback(() => {
    startWatch(true);
  }, [startWatch]);

  // Inspect Geolocation permission state on mount without triggering unwanted repeated prompts
  useEffect(() => {
    mountedRef.current = true;
    let permStatus: PermissionStatus | null = null;
    let cancelled = false;

    const initPermissionCheck = async () => {
      if (!secureOrigin) {
        setGpsStatus('unavailable');
        setGpsError(
          'Precise GPS requires a secure HTTPS connection (or localhost). Open Tesla360 over HTTPS to enable live location.'
        );
        return;
      }

      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setGpsStatus('unavailable');
        setGpsError('Browser Geolocation API is unavailable on this device.');
        return;
      }

      if (navigator.permissions?.query) {
        try {
          permStatus = await navigator.permissions.query({
            name: 'geolocation' as PermissionName,
          });
          if (cancelled) return;

          const syncPermission = () => {
            if (!mountedRef.current || !permStatus) return;
            if (permStatus.state === 'granted') {
              startWatch(false);
            } else if (permStatus.state === 'denied') {
              clearExistingWatch();
              const denied = mapGeolocationErrorToState(1);
              setGpsStatus(denied.status);
              setGpsError(denied.message);
            } else {
              clearExistingWatch();
              setGpsStatus('permission_required');
              setGpsError(null);
            }
          };

          syncPermission();
          permStatus.onchange = syncPermission;
          return;
        } catch {
          // Permissions API query unsupported for geolocation in this browser
        }
      }

      // Fallback when Permissions API is unavailable: wait for explicit user click on Enable Precise Location
      if (!cancelled) {
        setGpsStatus('permission_required');
      }
    };

    void initPermissionCheck();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (permStatus) {
        permStatus.onchange = null;
      }
      clearExistingWatch();
    };
  }, [clearExistingWatch, secureOrigin, startWatch]);

  // Monitor active watch signal freshness and flag stale signals >15s without wiping last valid coords
  useEffect(() => {
    if (!isWatching || lastUpdatedAt === null) return;
    const timer = window.setInterval(() => {
      if (!mountedRef.current) return;
      if (Date.now() - lastUpdatedAt > GPS_STALE_THRESHOLD_MS) {
        setGpsStatus((prev) => (prev === 'active' || prev === 'poor_accuracy' ? 'stale' : prev));
        setGpsError('No fresh GPS fix in over 15s. Last known coordinates retained.');
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [isWatching, lastUpdatedAt]);

  const accuracyEval = evaluateGpsAccuracy(gpsReading?.accuracyMeters ?? null);

  return {
    gpsStatus,
    gpsReading,
    gpsError,
    lastUpdatedAt,
    accuracyEval,
    isWatching,
    isSecureContext: secureOrigin,
    requestGps,
    stopGps,
  };
}
