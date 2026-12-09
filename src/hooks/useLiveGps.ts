import { useCallback, useEffect, useRef, useState } from 'react';
import { GpsPermissionStatus, GpsReading } from '../types/trip';
import { computeBearingDegrees, deriveGpsSpeedKmh } from '../utils/tripEngine';

interface UseLiveGpsResult {
  gpsStatus: GpsPermissionStatus;
  gpsReading: GpsReading | null;
  gpsError: string | null;
  requestGps: () => void;
}

export function useLiveGps(): UseLiveGpsResult {
  const [gpsStatus, setGpsStatus] = useState<GpsPermissionStatus>('initializing');
  const [gpsReading, setGpsReading] = useState<GpsReading | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [watchNonce, setWatchNonce] = useState(0);

  const prevReadingRef = useRef<GpsReading | null>(null);

  const requestGps = useCallback(() => {
    setGpsStatus('initializing');
    setGpsError(null);
    setWatchNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatus('unavailable');
      setGpsError('Browser geolocation is unavailable in this environment.');
      return;
    }

    const handlePosition = (pos: GeolocationPosition) => {
      const { latitude, longitude, speed, heading, accuracy } = pos.coords;
      const ts = pos.timestamp || Date.now();
      const prev = prevReadingRef.current;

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

      const nextReading: GpsReading = {
        lat: latitude,
        lng: longitude,
        speedKmh,
        headingDeg: computedHeading,
        accuracyMeters: typeof accuracy === 'number' ? Math.round(accuracy) : null,
        timestamp: ts,
        source: 'gps',
      };

      prevReadingRef.current = nextReading;
      setGpsReading(nextReading);
      setGpsStatus('active');
      setGpsError(null);
    };

    const handleError = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        setGpsStatus('denied');
        setGpsError('Location permission denied. Enable GPS or search a starting place.');
      } else {
        setGpsStatus('unavailable');
        setGpsError('Waiting for GPS signal. You can search any India origin or destination.');
      }
    };

    navigator.geolocation.getCurrentPosition(handlePosition, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 2000,
      timeout: 8000,
    });

    const watchId = navigator.geolocation.watchPosition(handlePosition, handleError, {
      enableHighAccuracy: true,
      maximumAge: 1500,
      timeout: 12000,
    });

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [watchNonce]);

  return {
    gpsStatus,
    gpsReading,
    gpsError,
    requestGps,
  };
}
