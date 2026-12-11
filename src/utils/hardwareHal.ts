/**
 * Automotive Hardware Abstraction Layer (HAL) Interfaces & Protocol Decoders.
 *
 * Provides clean read-only hardware interfaces and deterministic binary/frame decoders
 * without fabricating sensor connections:
 * - Camera Transports: GMSL2/FPD-Link serializer, V4L2/USB UVC, Browser MediaDevices
 * - GNSS Receivers: UART/TCP NMEA-0183, Browser Geolocation
 * - Wheel Speed & Chassis Speed Sensors
 * - SocketCAN / CAN-FD DBC signal decoder
 * - Automotive Ethernet SOME/IP (header) & DoIP (ISO 13400) header parsers
 * - OBD-II Mode 01 / UDS read-only PID decoders
 */

export type HardwareBusState = 'connected' | 'disconnected' | 'unsupported' | 'standby';

export interface HalChannelDescriptor {
  id: string;
  subsystem: 'camera' | 'gnss' | 'wheel_speed' | 'can_bus' | 'automotive_ethernet' | 'obd2_uds';
  transportLabel: string;
  protocol: string;
  status: HardwareBusState;
  readOnly: true;
  reason: string;
}

export interface DecodedCanSignal {
  arbitrationIdHex: string;
  signalName: string;
  value: number;
  unit: string;
  valid: boolean;
}

export interface SomeIpHeader {
  serviceId: number;
  methodId: number;
  length: number;
  clientId: number;
  sessionId: number;
  protocolVersion: number;
  messageType: number;
  returnCode: number;
}

export interface DoIpHeader {
  protocolVersion: number;
  inverseVersion: number;
  payloadType: number;
  payloadLength: number;
  valid: boolean;
}

export interface DecodedObdPid {
  pidHex: string;
  name: string;
  value: number;
  unit: string;
}

/**
 * Decodes vehicle speed from quadrature wheel-speed sensor ticks per window.
 */
export function decodeWheelSpeedPulse(params: {
  pulseCount: number;
  windowSeconds: number;
  pulsesPerRevolution?: number;
  wheelCircumferenceMeters?: number;
}): number | null {
  const {
    pulseCount,
    windowSeconds,
    pulsesPerRevolution = 48,
    wheelCircumferenceMeters = 2.08,
  } = params;
  if (
    !Number.isFinite(pulseCount) ||
    !Number.isFinite(windowSeconds) ||
    pulseCount < 0 ||
    windowSeconds <= 0 ||
    pulsesPerRevolution <= 0 ||
    wheelCircumferenceMeters <= 0
  ) {
    return null;
  }
  const revsPerSec = pulseCount / pulsesPerRevolution / windowSeconds;
  const mps = revsPerSec * wheelCircumferenceMeters;
  return Number((mps * 3.6).toFixed(1));
}

/**
 * Decodes common standard 11-bit CAN telemetry frames (read-only DBC subset):
 * - 0x0B4: Vehicle Speed (big-endian uint16[4..5] * 0.01 km/h)
 * - 0x201: Steering Wheel Angle (signed int16[0..1] * 0.1 deg)
 * - 0x3B0: HV Battery SoC % (byte[0] * 0.5 %)
 */
export function decodeSocketCanFrame(
  arbitrationId: number,
  data: Uint8Array
): DecodedCanSignal | null {
  if (!data || data.length < 2) return null;
  const arbHex = `0x${arbitrationId.toString(16).toUpperCase().padStart(3, '0')}`;

  if (arbitrationId === 0x0b4 && data.length >= 6) {
    const raw = (data[4] << 8) | data[5];
    return {
      arbitrationIdHex: arbHex,
      signalName: 'vehicle_speed_kmh',
      value: Number((raw * 0.01).toFixed(2)),
      unit: 'km/h',
      valid: raw <= 35000,
    };
  }

  if (arbitrationId === 0x201 && data.length >= 2) {
    let raw = (data[0] << 8) | data[1];
    if (raw & 0x8000) raw -= 0x10000;
    return {
      arbitrationIdHex: arbHex,
      signalName: 'steering_angle_deg',
      value: Number((raw * 0.1).toFixed(1)),
      unit: 'deg',
      valid: Math.abs(raw * 0.1) <= 720,
    };
  }

  if (arbitrationId === 0x3b0 && data.length >= 1) {
    const pct = data[0] * 0.5;
    return {
      arbitrationIdHex: arbHex,
      signalName: 'hv_battery_soc_pct',
      value: Number(pct.toFixed(1)),
      unit: '%',
      valid: pct >= 0 && pct <= 100,
    };
  }

  return null;
}

/**
 * Parses a 16-byte Automotive Ethernet SOME/IP header (AUTOSAR big-endian).
 */
export function parseSomeIpHeader(bytes: Uint8Array): SomeIpHeader | null {
  if (!bytes || bytes.length < 16) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    serviceId: view.getUint16(0, false),
    methodId: view.getUint16(2, false),
    length: view.getUint32(4, false),
    clientId: view.getUint16(8, false),
    sessionId: view.getUint16(10, false),
    protocolVersion: view.getUint8(12),
    messageType: view.getUint8(14),
    returnCode: view.getUint8(15),
  };
}

/**
 * Parses an 8-byte ISO 13400 DoIP header with inverse-version check.
 */
export function parseDoIpHeader(bytes: Uint8Array): DoIpHeader | null {
  if (!bytes || bytes.length < 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const protocolVersion = view.getUint8(0);
  const inverseVersion = view.getUint8(1);
  return {
    protocolVersion,
    inverseVersion,
    payloadType: view.getUint16(2, false),
    payloadLength: view.getUint32(4, false),
    valid: (protocolVersion ^ inverseVersion) === 0xff,
  };
}

/**
 * Decodes read-only OBD-II Mode 01 response payloads (e.g. [0x41, 0x0D, 0x3C] -> 60 km/h).
 */
export function decodeObdPidResponse(bytes: Uint8Array): DecodedObdPid | null {
  if (!bytes || bytes.length < 3 || bytes[0] !== 0x41) return null;
  const pid = bytes[1];
  if (pid === 0x0d) {
    return {
      pidHex: '0x0D',
      name: 'Vehicle Speed',
      value: bytes[2],
      unit: 'km/h',
    };
  }
  if (pid === 0x0c && bytes.length >= 4) {
    return {
      pidHex: '0x0C',
      name: 'Motor / Engine RPM',
      value: Math.round(((bytes[2] << 8) | bytes[3]) / 4),
      unit: 'rpm',
    };
  }
  if (pid === 0x5b) {
    return {
      pidHex: '0x5B',
      name: 'Hybrid / EV Pack Remaining',
      value: Number(((bytes[2] * 100) / 255).toFixed(1)),
      unit: '%',
    };
  }
  return null;
}

export function getBrowserHardwareHalDescriptors(params?: {
  hasMediaDevices?: boolean;
  hasGeolocation?: boolean;
  activeCamerasCount?: number;
  gpsActive?: boolean;
}): HalChannelDescriptor[] {
  const hasMedia =
    params?.hasMediaDevices ??
    (typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia));
  const hasGeo =
    params?.hasGeolocation ??
    (typeof navigator !== 'undefined' && 'geolocation' in navigator);
  const cams = params?.activeCamerasCount ?? 0;

  return [
    {
      id: 'hal-camera-uvc',
      subsystem: 'camera',
      transportLabel: 'Browser MediaDevices / UVC / GMSL2 Bridge',
      protocol: 'WebRTC MediaStream / V4L2-OpenCV',
      status: cams > 0 ? 'connected' : hasMedia ? 'standby' : 'unsupported',
      readOnly: true,
      reason:
        cams > 0
          ? `${cams} physical camera stream(s) active`
          : hasMedia
          ? 'MediaDevices API ready for physical cameras; no active stream'
          : 'Camera hardware API unavailable in this environment',
    },
    {
      id: 'hal-gnss-browser',
      subsystem: 'gnss',
      transportLabel: 'Browser Geolocation / UART-NMEA-0183 Bridge',
      protocol: 'W3C Geolocation / NMEA-0183',
      status: params?.gpsActive ? 'connected' : hasGeo ? 'standby' : 'disconnected',
      readOnly: true,
      reason: params?.gpsActive
        ? 'Live GNSS coordinate lock active'
        : 'Hardware UART GNSS absent; Geolocation API in standby',
    },
    {
      id: 'hal-wheel-speed',
      subsystem: 'wheel_speed',
      transportLabel: 'ABS / Wheel Pulse Interface',
      protocol: 'Quadrature Pulse / CAN 0x0B4 (Read-Only)',
      status: 'disconnected',
      readOnly: true,
      reason: 'Physical vehicle wheel-speed bus disconnected in browser sandbox',
    },
    {
      id: 'hal-can-socketcan',
      subsystem: 'can_bus',
      transportLabel: 'SocketCAN / CAN-FD Interface (can0)',
      protocol: 'ISO 11898 / DBC Telemetry (Read-Only)',
      status: 'disconnected',
      readOnly: true,
      reason: 'No physical SocketCAN transceiver attached; safety actuation locked out',
    },
    {
      id: 'hal-eth-someip',
      subsystem: 'automotive_ethernet',
      transportLabel: 'Automotive Ethernet (1000BASE-T1)',
      protocol: 'SOME/IP & ISO 13400 DoIP (Read-Only)',
      status: 'disconnected',
      readOnly: true,
      reason: 'No physical Zonal Gateway Ethernet link detected',
    },
    {
      id: 'hal-obd2-uds',
      subsystem: 'obd2_uds',
      transportLabel: 'ELM327 / J2534 / ISO 14229 UDS',
      protocol: 'OBD-II Mode 01 & Read-Only DTC Scan',
      status: 'disconnected',
      readOnly: true,
      reason: 'No physical OBD-II adapter paired; read-only DTC decoder ready',
    },
  ];
}
