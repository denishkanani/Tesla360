import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeObdPidResponse,
  decodeSocketCanFrame,
  decodeWheelSpeedPulse,
  getBrowserHardwareHalDescriptors,
  parseDoIpHeader,
  parseSomeIpHeader,
} from './hardwareHal';

test('Hardware HAL: wheel speed, SocketCAN DBC, SOME/IP, DoIP, and OBD-II read-only decoders', () => {
  // 48 pulses in 0.5s => 2 rev/s => 2 * 2.08 m/s => 4.16 m/s => 15.0 km/h
  assert.equal(decodeWheelSpeedPulse({ pulseCount: 48, windowSeconds: 0.5 }), 15.0);
  assert.equal(decodeWheelSpeedPulse({ pulseCount: -1, windowSeconds: 0.5 }), null);

  // CAN 0x0B4 vehicle speed: 5400 * 0.01 = 54.00 km/h
  const canSpeed = decodeSocketCanFrame(0x0b4, new Uint8Array([0, 0, 0, 0, 0x15, 0x18]));
  assert.equal(canSpeed?.signalName, 'vehicle_speed_kmh');
  assert.equal(canSpeed?.value, 54);
  assert.equal(canSpeed?.valid, true);

  // CAN 0x3B0 SoC: 160 * 0.5 = 80.0%
  const canSoc = decodeSocketCanFrame(0x3b0, new Uint8Array([160, 0]));
  assert.equal(canSoc?.value, 80);

  // SOME/IP header
  const someipBytes = new Uint8Array([
    0x12, 0x34, 0x00, 0x01,
    0x00, 0x00, 0x00, 0x10,
    0xaa, 0xbb, 0x00, 0x02,
    0x01, 0x01, 0x02, 0x00,
  ]);
  const someip = parseSomeIpHeader(someipBytes);
  assert.equal(someip?.serviceId, 0x1234);
  assert.equal(someip?.methodId, 0x0001);

  // DoIP ISO 13400 header (0x02 + 0xFD = 0xFF)
  const doip = parseDoIpHeader(new Uint8Array([0x02, 0xfd, 0x80, 0x01, 0x00, 0x00, 0x00, 0x04]));
  assert.equal(doip?.valid, true);
  assert.equal(doip?.payloadType, 0x8001);

  // OBD-II speed PID 0x0D -> 72 km/h (0x48)
  const obd = decodeObdPidResponse(new Uint8Array([0x41, 0x0d, 0x48]));
  assert.equal(obd?.value, 72);
  assert.equal(obd?.unit, 'km/h');

  const descriptors = getBrowserHardwareHalDescriptors({ activeCamerasCount: 0, gpsActive: false });
  assert.ok(descriptors.length >= 6);
  assert.ok(descriptors.every((d) => d.readOnly === true));
  assert.equal(descriptors.find((d) => d.id === 'hal-can-socketcan')?.status, 'disconnected');
});
