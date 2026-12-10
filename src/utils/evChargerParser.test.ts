import test from 'node:test';
import assert from 'node:assert/strict';
import { parseGooglePlacesEvChargeOptions } from './evChargerParser';

test('parseGooglePlacesEvChargeOptions returns unverified state when provider omits evChargeOptions', () => {
  const parsed = parseGooglePlacesEvChargeOptions(undefined);
  assert.equal(parsed.providerDataVerified, false);
  assert.equal(parsed.connectors.length, 0);
  assert.equal(parsed.availableConnectorCount, null);
  assert.match(parsed.connectorSummary, /unverified by provider/i);
});

test('parseGooglePlacesEvChargeOptions parses real connector types, kW power, live port availability, and timestamp', () => {
  const parsed = parseGooglePlacesEvChargeOptions({
    connectorCount: 4,
    connectorAggregations: [
      {
        type: 'EV_CONNECTOR_TYPE_CCS_COMBO_2',
        maxChargeRateKw: 60,
        count: 2,
        availableCount: 1,
        outOfServiceCount: 0,
        availabilityLastUpdateTime: '2025-05-01T12:15:00Z',
      },
      {
        type: 'EV_CONNECTOR_TYPE_TYPE_2',
        maxChargeRateKw: 22,
        count: 2,
        availableCount: 2,
        outOfServiceCount: 0,
        availabilityLastUpdateTime: '2025-05-01T12:20:00Z',
      },
    ],
  });

  assert.equal(parsed.providerDataVerified, true);
  assert.equal(parsed.totalConnectorCount, 4);
  assert.equal(parsed.availableConnectorCount, 3);
  assert.equal(parsed.maxPowerKw, 60);
  assert.equal(parsed.availabilityLastUpdateTime, '2025-05-01T12:20:00Z');
  assert.equal(parsed.connectors[0].type, 'CCS2');
  assert.match(parsed.connectorSummary, /CCS2 60 kW/);
});
