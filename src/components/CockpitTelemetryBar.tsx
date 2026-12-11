import React from 'react';
import { Locate, RefreshCw } from 'lucide-react';
import type {
  CameraConnectionStatus,
  DetectedPerceptionObject,
  GpsPermissionStatus,
  GpsReading,
  VisionEngineSource,
} from '../types/trip';
import {
  formatHeadingWithCardinal,
  formatSensorClock,
  GPS_STATUS_LABELS,
  type GpsAccuracyEvaluation,
} from '../utils/gpsPrecision';

interface CockpitTelemetryBarProps {
  gpsStatus: GpsPermissionStatus;
  gpsReading: GpsReading | null;
  accuracyEval: GpsAccuracyEvaluation;
  lastGpsUpdatedAt: number | null;
  onRequestGps: () => void;
  cameraStatus: CameraConnectionStatus;
  visionSource: VisionEngineSource;
  detectedObjects: DetectedPerceptionObject[];
  laneDetected: boolean;
  lastDetectionAt: number | null;
}

export const CockpitTelemetryBar: React.FC<CockpitTelemetryBarProps> = ({
  gpsStatus,
  gpsReading,
  accuracyEval,
  lastGpsUpdatedAt,
  onRequestGps,
  cameraStatus,
  detectedObjects,
  laneDetected,
  lastDetectionAt,
}) => {
  const vehicleCount = detectedObjects.filter((o) =>
    [
      'car',
      'truck',
      'bus',
      'motorcycle',
      'scooter',
      'auto_rickshaw',
      'bicycle',
      'emergency_vehicle',
    ].includes(o.className)
  ).length;
  const pedestrianCount = detectedObjects.filter(
    (o) => o.className === 'pedestrian' || o.className === 'animal'
  ).length;
  const trafficCount = detectedObjects.filter(
    (o) =>
      o.className === 'traffic_light' ||
      o.className === 'stop_sign' ||
      o.className === 'speed_limit_sign'
  ).length;

  const accuracyColor =
    gpsStatus === 'active'
      ? 'text-emerald-400'
      : gpsStatus === 'poor_accuracy' || gpsStatus === 'stale' || gpsStatus === 'initializing'
      ? 'text-amber-300'
      : gpsStatus === 'denied' ||
        gpsStatus === 'unavailable' ||
        gpsStatus === 'disconnected' ||
        gpsStatus === 'invalid_data'
      ? 'text-rose-400'
      : 'text-zinc-400';

  const accuracyBarColor =
    gpsStatus === 'active'
      ? 'bg-emerald-400'
      : gpsStatus === 'poor_accuracy' || gpsStatus === 'stale' || gpsStatus === 'initializing'
      ? 'bg-amber-400'
      : gpsStatus === 'denied' ||
        gpsStatus === 'unavailable' ||
        gpsStatus === 'disconnected' ||
        gpsStatus === 'invalid_data'
      ? 'bg-rose-500'
      : 'bg-zinc-600';

  const showRetryGps =
    gpsStatus === 'denied' ||
    gpsStatus === 'unavailable' ||
    gpsStatus === 'poor_accuracy' ||
    gpsStatus === 'stale' ||
    gpsStatus === 'disconnected' ||
    gpsStatus === 'invalid_data';
  const showEnableGps = gpsStatus === 'permission_required';

  return (
    <section
      aria-label="Live Driving Telemetry Bar"
      data-testid="cockpit-telemetry-bar"
      className="shrink-0 bg-[#080B10] border-t border-white/[0.08] px-4 md:px-6 py-3"
    >
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-x-5 gap-y-3 items-center">
        {/* 1. Primary Digital Speedometer (GPS) */}
        <div className="min-w-0">
          <div className="text-[11px] font-medium text-zinc-500">Speed</div>
          <div
            className="mt-0.5 flex items-baseline gap-1.5"
            data-testid="telemetry-speed"
          >
            <span className="font-display font-mono-tabular text-2xl md:text-3xl font-semibold tracking-tight text-white leading-none">
              {gpsReading ? gpsReading.speedKmh : '--'}
            </span>
            <span className="text-xs font-medium text-zinc-500">km/h</span>
          </div>
        </div>

        {/* 2. Heading & Direction */}
        <div className="min-w-0 sm:border-l sm:border-white/[0.08] sm:pl-5">
          <div className="text-[11px] font-medium text-zinc-500">Heading</div>
          <div
            className="mt-1 font-mono-tabular text-sm font-medium text-white truncate"
            data-testid="telemetry-heading"
          >
            {formatHeadingWithCardinal(gpsReading?.headingDeg ?? null)}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono-tabular mt-0.5">
            {lastGpsUpdatedAt ? `Updated ${formatSensorClock(lastGpsUpdatedAt)}` : 'Awaiting GPS'}
          </div>
        </div>

        {/* 3. GPS Accuracy & Signal Strength */}
        <div className="min-w-0 lg:border-l lg:border-white/[0.08] lg:pl-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-500 truncate">GPS Accuracy</span>
            {showEnableGps && (
              <button
                type="button"
                onClick={onRequestGps}
                data-testid="telemetry-enable-gps-btn"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-white hover:text-zinc-200 cursor-pointer shrink-0 transition-colors"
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
                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300 hover:text-amber-200 cursor-pointer shrink-0 transition-colors"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
          </div>

          <div className="mt-1 flex items-baseline gap-2">
            <span
              className={`font-mono-tabular text-sm font-medium truncate ${accuracyColor}`}
              data-testid="telemetry-gps-accuracy"
            >
              {gpsReading?.accuracyMeters != null
                ? `±${gpsReading.accuracyMeters} m`
                : GPS_STATUS_LABELS[gpsStatus]}
            </span>
            {gpsReading?.accuracyMeters != null && (
              <span className="text-[11px] text-zinc-500 truncate hidden xl:inline">
                {accuracyEval.label}
              </span>
            )}
          </div>

          <div
            className="mt-1.5 h-[3px] w-full bg-white/[0.08] rounded-full overflow-hidden"
            role="progressbar"
            aria-label="GPS signal accuracy strength"
            aria-valuenow={accuracyEval.signalStrengthPct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`h-full transition-all duration-300 rounded-full ${accuracyBarColor}`}
              style={{ width: `${accuracyEval.signalStrengthPct}%` }}
            />
          </div>
        </div>

        {/* 4. Actual Device Coordinates + Altitude (never simulated) */}
        <div className="min-w-0 sm:border-l sm:border-white/[0.08] sm:pl-5">
          <div className="text-[11px] font-medium text-zinc-500">Coordinates &amp; Alt</div>
          <div
            className="mt-1 font-mono-tabular text-sm font-medium text-zinc-100 truncate"
            data-testid="telemetry-gps-coords"
          >
            {gpsReading
              ? `${gpsReading.lat.toFixed(5)}, ${gpsReading.lng.toFixed(5)}`
              : 'No live fix'}
          </div>
          <div className="text-[11px] text-zinc-500 truncate mt-0.5" data-testid="telemetry-gps-altitude">
            {gpsReading
              ? `Alt ${
                  typeof gpsReading.altitudeMeters === 'number'
                    ? `${Math.round(gpsReading.altitudeMeters)}m`
                    : '--'
                }`
              : gpsStatus === 'denied'
              ? 'Permission denied'
              : 'Enable location'}
          </div>
        </div>

        {/* 5. Camera CV Detection Count & Lane Status */}
        <div className="col-span-2 sm:col-span-1 min-w-0 lg:border-l lg:border-white/[0.08] lg:pl-5">
          <div className="text-[11px] font-medium text-zinc-500">Perception</div>
          <div
            className="mt-1 font-mono-tabular text-sm font-medium text-white truncate"
            data-testid="telemetry-object-count"
          >
            {detectedObjects.length} obj{' '}
            <span className="text-xs font-normal text-zinc-500">
              · {vehicleCount}V {pedestrianCount}P {trafficCount}T
            </span>
          </div>
          <div className="text-[11px] text-zinc-500 font-mono-tabular truncate mt-0.5">
            {cameraStatus === 'live'
              ? `${laneDetected ? 'Lane locked' : 'Scanning lanes'} · ${formatSensorClock(lastDetectionAt)}`
              : 'Camera standby'}
          </div>
        </div>
      </div>
    </section>
  );
};
