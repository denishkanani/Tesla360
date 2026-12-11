import type {
  CameraConnectionStatus,
  GpsAccuracyTier,
  GpsPermissionStatus,
} from '../types/trip';

export const POOR_ACCURACY_THRESHOLD_METERS = 50;
export const HIGH_ACCURACY_THRESHOLD_METERS = 15;

export interface GpsAccuracyEvaluation {
  tier: GpsAccuracyTier;
  status: 'active' | 'poor_accuracy';
  label: string;
  signalStrengthPct: number;
}

/**
 * Classifies browser Geolocation horizontal accuracy in metres.
 * Values > 50m are explicitly flagged as `poor_accuracy` so drivers never confuse
 * coarse cell/IP geolocation with true high-accuracy GNSS lock.
 */
export function evaluateGpsAccuracy(accuracyMeters: number | null): GpsAccuracyEvaluation {
  if (accuracyMeters === null || !Number.isFinite(accuracyMeters) || accuracyMeters <= 0) {
    return {
      tier: 'none',
      status: 'poor_accuracy',
      label: 'Accuracy Unknown',
      signalStrengthPct: 15,
    };
  }
  const rounded = Math.round(accuracyMeters);
  if (rounded <= HIGH_ACCURACY_THRESHOLD_METERS) {
    return {
      tier: 'high',
      status: 'active',
      label: `High Precision (±${rounded} m)`,
      signalStrengthPct: Math.max(80, Math.min(100, Math.round(100 - rounded * 1.1))),
    };
  }
  if (rounded <= POOR_ACCURACY_THRESHOLD_METERS) {
    return {
      tier: 'moderate',
      status: 'active',
      label: `Moderate Fix (±${rounded} m)`,
      signalStrengthPct: Math.max(45, Math.min(79, Math.round(85 - (rounded - 15) * 1.1))),
    };
  }
  return {
    tier: 'poor',
    status: 'poor_accuracy',
    label: `Poor Accuracy (±${rounded} m)`,
    signalStrengthPct: Math.max(10, Math.min(35, Math.round(45 - Math.min(35, (rounded - 50) / 8)))),
  };
}

export function formatHeadingWithCardinal(headingDeg: number | null): string {
  if (headingDeg === null || !Number.isFinite(headingDeg)) {
    return '--';
  }
  const normalized = ((headingDeg % 360) + 360) % 360;
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
  const idx = Math.round(normalized / 45) % 8;
  return `${Math.round(normalized)}° ${directions[idx]}`;
}

export function formatSensorClock(timestampMs: number | null): string {
  if (!timestampMs || !Number.isFinite(timestampMs)) return '--:--:--';
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toTimeString().slice(0, 8);
}

export function mapGeolocationErrorToState(code: number): {
  status: GpsPermissionStatus;
  message: string;
} {
  if (code === 1) {
    return {
      status: 'denied',
      message:
        'Browser location permission is blocked. Open your browser site settings (lock/location icon in the address bar), allow Location access for Tesla360, and press Retry GPS.',
    };
  }
  if (code === 2) {
    return {
      status: 'unavailable',
      message:
        'GPS signal unavailable. Move near an open sky, confirm device location services are enabled, or use Manual Location Fallback.',
    };
  }
  return {
    status: 'unavailable',
    message:
      'High-accuracy GPS timed out waiting for satellite lock. Press Retry GPS or select a manual fallback location.',
  };
}

export function mapCameraErrorToState(err: unknown): {
  status: CameraConnectionStatus;
  message: string;
} {
  const name =
    typeof err === 'object' && err !== null && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return {
      status: 'denied',
      message:
        'Camera permission denied. Allow camera access in your browser site settings and click Start Camera again.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      status: 'unavailable',
      message:
        'No matching physical camera was found on this device. Connect a camera or switch lens selection.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      status: 'error',
      message:
        'Physical camera is busy or locked by another application. Close other camera apps and try again.',
    };
  }
  return {
    status: 'error',
    message: 'Unable to access physical camera stream. Confirm HTTPS and browser camera permissions.',
  };
}

export function isSecureOriginForDeviceSensors(loc?: {
  protocol?: string;
  hostname?: string;
  isSecureContext?: boolean;
}): boolean {
  if (loc && typeof loc.isSecureContext === 'boolean') {
    return loc.isSecureContext;
  }
  const protocol = loc?.protocol ?? (typeof window !== 'undefined' ? window.location.protocol : 'https:');
  const hostname = loc?.hostname ?? (typeof window !== 'undefined' ? window.location.hostname : 'localhost');
  if (protocol === 'https:') return true;
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') return true;
  if (typeof window !== 'undefined' && typeof window.isSecureContext === 'boolean') {
    return window.isSecureContext;
  }
  return false;
}

export const GPS_STALE_THRESHOLD_MS = 15_000;
export const MAX_PLAUSIBLE_SPEED_MPS = 1_000; // 1 km/s guards against corrupted telemetry jumps

export interface GpsCoordinateValidation {
  valid: boolean;
  reason: string | null;
}

function haversineMetersSimple(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function validateGpsCoordinates(params: {
  lat: number;
  lng: number;
  prevReading?: { lat: number; lng: number; timestamp: number } | null;
  timestampMs?: number;
}): GpsCoordinateValidation {
  const { lat, lng, prevReading, timestampMs = Date.now() } = params;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { valid: false, reason: 'GPS fix returned non-finite coordinates.' };
  }
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, reason: 'GPS coordinates outside Earth WGS-84 latitude/longitude bounds.' };
  }
  // Reject "Null Island" (0, 0) uninitialized receiver default
  if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) {
    return { valid: false, reason: 'Rejected null-island (0, 0) uninitialized GNSS fix.' };
  }
  if (prevReading && Number.isFinite(prevReading.timestamp) && timestampMs > prevReading.timestamp) {
    const dtSec = Math.max(0.25, (timestampMs - prevReading.timestamp) / 1000);
    const distM = haversineMetersSimple(prevReading.lat, prevReading.lng, lat, lng);
    if (distM / dtSec > MAX_PLAUSIBLE_SPEED_MPS && distM > 2500) {
      return {
        valid: false,
        reason: `Rejected implausible GPS position jump (${Math.round(distM / 1000)} km in ${dtSec.toFixed(1)}s).`,
      };
    }
  }
  return { valid: true, reason: null };
}

export const GPS_STATUS_LABELS: Record<GpsPermissionStatus, string> = {
  initializing: 'Initializing',
  permission_required: 'Permission Required',
  active: 'Active',
  stale: 'Stale Signal',
  disconnected: 'Disconnected',
  denied: 'Denied',
  unavailable: 'Unavailable',
  poor_accuracy: 'Poor Accuracy',
  invalid_data: 'Invalid GPS Data',
};

export const CAMERA_STATUS_LABELS: Record<CameraConnectionStatus, string> = {
  standby: 'Standby',
  requesting: 'Connecting',
  live: 'LIVE',
  disconnected: 'Disconnected',
  denied: 'Permission Denied',
  unavailable: 'Unavailable',
  error: 'Camera Error',
};
