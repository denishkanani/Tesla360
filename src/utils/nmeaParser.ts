/**
 * Phase 5 NMEA-0183 GNSS Hardware Parser & Readiness Helpers.
 *
 * Parses real $GPGGA/$GNGGA, $GPRMC/$GNRMC, and $GPVTG/$GNVTG sentences with strict
 * XOR checksum verification. Never fabricates coordinates.
 */

export interface NmeaFix {
  valid: boolean;
  sentenceType: string;
  lat: number | null;
  lng: number | null;
  altitudeMeters: number | null;
  speedKmh: number | null;
  headingDeg: number | null;
  satellites: number | null;
  hdop: number | null;
  fixQuality: number | null;
  utcTime: string | null;
  error?: string;
}

export function verifyNmeaChecksum(sentence: string): boolean {
  const trimmed = sentence.trim();
  if (!trimmed.startsWith('$') || !trimmed.includes('*')) return false;
  const starIdx = trimmed.indexOf('*');
  const body = trimmed.slice(1, starIdx);
  const checksumHex = trimmed.slice(starIdx + 1).trim().toUpperCase();
  if (!/^[0-9A-F]{2}$/.test(checksumHex)) return false;

  let xor = 0;
  for (let i = 0; i < body.length; i++) {
    xor ^= body.charCodeAt(i);
  }
  return xor.toString(16).toUpperCase().padStart(2, '0') === checksumHex;
}

function parseNmeaCoord(raw: string, hemisphere: string, isLat: boolean): number | null {
  if (!raw || !hemisphere) return null;
  const degDigits = isLat ? 2 : 3;
  if (raw.length < degDigits + 2) return null;
  const deg = Number(raw.slice(0, degDigits));
  const min = Number(raw.slice(degDigits));
  if (!Number.isFinite(deg) || !Number.isFinite(min)) return null;
  let decimal = deg + min / 60;
  if (hemisphere === 'S' || hemisphere === 'W') decimal = -decimal;
  if (isLat && (decimal < -90 || decimal > 90)) return null;
  if (!isLat && (decimal < -180 || decimal > 180)) return null;
  return Number(decimal.toFixed(6));
}

export function parseNmeaSentence(sentence: string): NmeaFix {
  const trimmed = sentence.trim();
  if (!verifyNmeaChecksum(trimmed)) {
    return {
      valid: false,
      sentenceType: 'UNKNOWN',
      lat: null,
      lng: null,
      altitudeMeters: null,
      speedKmh: null,
      headingDeg: null,
      satellites: null,
      hdop: null,
      fixQuality: null,
      utcTime: null,
      error: 'Invalid or missing NMEA-0183 checksum',
    };
  }

  const body = trimmed.slice(1, trimmed.indexOf('*'));
  const fields = body.split(',');
  const sentenceType = fields[0]?.toUpperCase() ?? 'UNKNOWN';

  if (sentenceType.endsWith('GGA')) {
    const fixQ = Number(fields[6] || '0');
    const sats = Number(fields[7] || '0');
    const hdop = Number(fields[8] || '0');
    const alt = fields[9] !== undefined && fields[9] !== '' ? Number(fields[9]) : NaN;
    const lat = parseNmeaCoord(fields[2] ?? '', fields[3] ?? '', true);
    const lng = parseNmeaCoord(fields[4] ?? '', fields[5] ?? '', false);
    const valid = fixQ > 0 && lat !== null && lng !== null;
    return {
      valid,
      sentenceType,
      lat: valid ? lat : null,
      lng: valid ? lng : null,
      altitudeMeters: valid && Number.isFinite(alt) ? Number(alt.toFixed(1)) : null,
      speedKmh: null,
      headingDeg: null,
      satellites: Number.isFinite(sats) ? sats : null,
      hdop: Number.isFinite(hdop) && hdop > 0 ? hdop : null,
      fixQuality: Number.isFinite(fixQ) ? fixQ : null,
      utcTime: fields[1] || null,
      error: valid ? undefined : 'GGA sentence reports void/no fix',
    };
  }

  if (sentenceType.endsWith('RMC')) {
    const status = (fields[2] ?? '').toUpperCase();
    const lat = parseNmeaCoord(fields[3] ?? '', fields[4] ?? '', true);
    const lng = parseNmeaCoord(fields[5] ?? '', fields[6] ?? '', false);
    const knots = Number(fields[7] || '0');
    const trackDeg = fields[8] ? Number(fields[8]) : null;
    const valid = status === 'A' && lat !== null && lng !== null;
    return {
      valid,
      sentenceType,
      lat: valid ? lat : null,
      lng: valid ? lng : null,
      altitudeMeters: null,
      speedKmh: valid && Number.isFinite(knots) ? Number((knots * 1.852).toFixed(1)) : null,
      headingDeg:
        valid && trackDeg !== null && Number.isFinite(trackDeg)
          ? Number(trackDeg.toFixed(1))
          : null,
      satellites: null,
      hdop: null,
      fixQuality: valid ? 1 : 0,
      utcTime: fields[1] || null,
      error: valid ? undefined : 'RMC status is V (Receiver Warning / No Fix)',
    };
  }

  if (sentenceType.endsWith('VTG')) {
    const trackDeg = fields[1] ? Number(fields[1]) : null;
    const kmh = fields[7] ? Number(fields[7]) : null;
    const valid = kmh !== null && Number.isFinite(kmh);
    return {
      valid,
      sentenceType,
      lat: null,
      lng: null,
      altitudeMeters: null,
      speedKmh: valid ? Number(kmh.toFixed(1)) : null,
      headingDeg:
        trackDeg !== null && Number.isFinite(trackDeg) ? Number(trackDeg.toFixed(1)) : null,
      satellites: null,
      hdop: null,
      fixQuality: valid ? 1 : 0,
      utcTime: null,
      error: valid ? undefined : 'VTG sentence missing ground speed',
    };
  }

  return {
    valid: false,
    sentenceType,
    lat: null,
    lng: null,
    altitudeMeters: null,
    speedKmh: null,
    headingDeg: null,
    satellites: null,
    hdop: null,
    fixQuality: null,
    utcTime: null,
    error: `Unsupported NMEA sentence ${sentenceType}`,
  };
}
