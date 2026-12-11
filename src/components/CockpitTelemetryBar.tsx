import React from 'react';
import { Camera, Locate, RefreshCw } from 'lucide-react';
import type {
  CameraConnectionStatus,
  GpsPermissionStatus,
  GpsReading,
} from '../types/trip';
import { GPS_STATUS_LABELS } from '../utils/gpsPrecision';
import { formatDistanceKm } from '../utils/tripEngine';

interface CockpitTelemetryBarProps {
  currentLocationLabel: string;
  destinationLabel: string | null;
  remainingDistanceMeters: number | null;
  etaClockText: string | null;
  routeDurationMinutes: number | null;
  hasActiveRoute: boolean;
  gpsStatus: GpsPermissionStatus;
  gpsReading: GpsReading | null;
  onRequestGps: () => void;
  cameraStatus: CameraConnectionStatus;
  onSwitchToCamera?: () => void;
}

function formatDurationReadable(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) return '--';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} hr`;
}

export const CockpitTelemetryBar: React.FC<CockpitTelemetryBarProps> = ({
  currentLocationLabel,
  destinationLabel,
  remainingDistanceMeters,
  etaClockText,
  routeDurationMinutes,
  hasActiveRoute,
  gpsStatus,
  gpsReading,
  onRequestGps,
  cameraStatus,
  onSwitchToCamera,
}) => {
  const gpsColor =
    gpsStatus === 'active'
      ? 'text-emerald-400'
      : gpsStatus === 'poor_accuracy' || gpsStatus === 'stale' || gpsStatus === 'initializing'
      ? 'text-amber-300'
      : gpsStatus === 'denied' ||
        gpsStatus === 'unavailable' ||
        gpsStatus === 'disconnected' ||
        gpsStatus === 'invalid_data'
      ? 'text-rose-400'
      : 'text-zinc-300';

  const showRetryGps =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'poor_accuracy' ||
    gpsStatus === 'stale' ||
    gpsStatus === 'disconnected' ||
    gpsStatus === 'invalid_data';
  const showEnableGps = gpsStatus === 'permission_required';

  const liveSpeedKmh =
    gpsStatus === 'active' && gpsReading && typeof gpsReading.speedKmh === 'number'
      ? gpsReading.speedKmh
      : null;

  return (
    <footer
      aria-label="Navigation Summary Bar"
      data-testid="cockpit-telemetry-bar"
      className="shrink-0 bg-[#0B0E14] border-t border-white/[0.08] px-3 sm:px-5 py-2.5"
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-2 items-center">
        {/* 1. Current Location */}
        <div className="min-w-0">
          <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
            Current Location
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
            <span
              className="text-xs sm:text-[13px] font-medium text-white truncate"
              data-testid="bottom-current-location"
              title={currentLocationLabel}
            >
              {currentLocationLabel}
            </span>
            {liveSpeedKmh !== null && (
              <span
                className="font-mono-tabular text-[11px] font-semibold text-sky-400 shrink-0"
                data-testid="telemetry-speed"
              >
                {liveSpeedKmh} km/h
              </span>
            )}
          </div>
        </div>

        {/* 2. Destination */}
        <div className="min-w-0 sm:border-l sm:border-white/[0.08] sm:pl-4">
          <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
            Destination
          </div>
          <div
            className={`mt-0.5 text-xs sm:text-[13px] font-medium truncate ${
              destinationLabel ? 'text-white' : 'text-zinc-500'
            }`}
            data-testid="bottom-destination"
            title={destinationLabel ?? 'Not set'}
          >
            {destinationLabel ?? 'Not set'}
          </div>
        </div>

        {/* 3. Remaining Distance */}
        <div className="min-w-0 lg:border-l lg:border-white/[0.08] lg:pl-4">
          <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
            Remaining Distance
          </div>
          <div
            className="mt-0.5 font-mono-tabular text-xs sm:text-[13px] font-semibold text-white truncate"
            data-testid="bottom-remaining-distance"
          >
            {hasActiveRoute && remainingDistanceMeters !== null
              ? formatDistanceKm(remainingDistanceMeters)
              : '--'}
          </div>
        </div>

        {/* 4. Estimated Arrival Time */}
        <div className="min-w-0 sm:border-l sm:border-white/[0.08] sm:pl-4">
          <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
            Estimated Arrival
          </div>
          <div
            className="mt-0.5 font-mono-tabular text-xs sm:text-[13px] font-semibold text-white truncate"
            data-testid="bottom-eta"
          >
            {hasActiveRoute && etaClockText ? etaClockText : '--'}
          </div>
        </div>

        {/* 5. Route Duration */}
        <div className="min-w-0 lg:border-l lg:border-white/[0.08] lg:pl-4">
          <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
            Route Duration
          </div>
          <div
            className="mt-0.5 font-mono-tabular text-xs sm:text-[13px] font-semibold text-white truncate"
            data-testid="bottom-duration"
          >
            {hasActiveRoute ? formatDurationReadable(routeDurationMinutes) : '--'}
          </div>
        </div>

        {/* 6. GPS Connection Status + Quick Camera */}
        <div className="min-w-0 sm:border-l sm:border-white/[0.08] sm:pl-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10.5px] font-medium text-zinc-500 uppercase tracking-wider">
              GPS Status
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 min-w-0">
              <span
                className={`text-xs font-medium truncate ${gpsColor}`}
                data-testid="bottom-gps-status"
                title={GPS_STATUS_LABELS[gpsStatus]}
              >
                {gpsStatus === 'active' && gpsReading?.accuracyMeters != null
                  ? `Connected (±${gpsReading.accuracyMeters}m)`
                  : gpsStatus === 'permission_required'
                  ? 'Off'
                  : GPS_STATUS_LABELS[gpsStatus]}
              </span>
              {showEnableGps && (
                <button
                  type="button"
                  onClick={onRequestGps}
                  data-testid="telemetry-enable-gps-btn"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-400 hover:text-sky-300 cursor-pointer shrink-0"
                >
                  <Locate className="w-3 h-3" aria-hidden="true" />
                  <span>Enable</span>
                </button>
              )}
              {showRetryGps && (
                <button
                  type="button"
                  onClick={onRequestGps}
                  data-testid="telemetry-retry-gps-btn"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200 cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          </div>

          {onSwitchToCamera && (
            <button
              type="button"
              onClick={onSwitchToCamera}
              title={`Switch to camera (${cameraStatus === 'live' ? 'Live' : 'Standby'})`}
              aria-label="Open camera view"
              data-testid="bottom-camera-btn"
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                cameraStatus === 'live'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </footer>
  );
};
