import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNmeaSentence, verifyNmeaChecksum } from './nmeaParser';

function computeCheck(sentenceWithoutCheck: string): string {
  const body = sentenceWithoutCheck.replace(/^\$/, '');
  let xor = 0;
  for (let i = 0; i < body.length; i++) {
    xor ^= body.charCodeAt(i);
  }
  return `${sentenceWithoutCheck}*${xor.toString(16).toUpperCase().padStart(2, '0')}`;
}

test('Phase 5: NMEA-0183 checksum validation and $GPGGA/$GNRMC decoding for Surat coordinates', () => {
  const gga = computeCheck('$GPGGA,092725.00,2111.5440,N,07246.5300,E,1,09,0.9,14.2,M,-65.0,M,,');
  assert.equal(verifyNmeaChecksum(gga), true);
  const parsedGga = parseNmeaSentence(gga);
  assert.equal(parsedGga.valid, true);
  assert.ok(Math.abs((parsedGga.lat ?? 0) - 21.1924) < 0.001);
  assert.ok(Math.abs((parsedGga.lng ?? 0) - 72.7755) < 0.001);
  assert.equal(parsedGga.satellites, 9);
  assert.equal(parsedGga.altitudeMeters, 14.2);

  const rmc = computeCheck('$GNRMC,092725.00,A,2111.5440,N,07246.5300,E,18.0,90.5,101226,,,A');
  const parsedRmc = parseNmeaSentence(rmc);
  assert.equal(parsedRmc.valid, true);
  assert.ok(Math.abs((parsedRmc.speedKmh ?? 0) - 33.3) < 0.2);
  assert.equal(parsedRmc.headingDeg, 90.5);

  // Corrupted checksum must fail honestly
  assert.equal(verifyNmeaChecksum(gga.slice(0, -2) + '00'), false);
  assert.equal(parseNmeaSentence(gga.slice(0, -2) + '00').valid, false);
});
