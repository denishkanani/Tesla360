import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveWebSocketUrl, resolvePerceptionEndpoints } from './perceptionConfig';

test('resolvePerceptionEndpoints refuses probing localhost when deployed on non-local HTTPS origin', () => {
  const res = resolvePerceptionEndpoints({
    envApiUrl: '',
    pageProtocol: 'https:',
    pageHostname: 'tesla360.example.com',
  });
  assert.equal(res.configured, false);
  assert.equal(res.healthUrl, null);
  assert.equal(res.wsUrl, null);
  assert.equal(res.mode, 'browser_only_unconfigured');
});

test('resolvePerceptionEndpoints rejects misconfigured localhost env var on remote origin', () => {
  const res = resolvePerceptionEndpoints({
    envApiUrl: 'http://localhost:8000',
    pageProtocol: 'https:',
    pageHostname: 'tesla360.example.com',
  });
  assert.equal(res.configured, false);
  assert.equal(res.mode, 'browser_only_unconfigured');
});

test('resolvePerceptionEndpoints upgrades remote API to https and wss automatically on HTTPS pages', () => {
  const res = resolvePerceptionEndpoints({
    envApiUrl: 'http://vision.tesla360.io/',
    pageProtocol: 'https:',
    pageHostname: 'app.tesla360.io',
  });
  assert.equal(res.configured, true);
  assert.equal(res.mode, 'configured_remote');
  assert.equal(res.healthUrl, 'https://vision.tesla360.io/api/health');
  assert.equal(res.wsUrl, 'wss://vision.tesla360.io/ws/perception');
});

test('resolvePerceptionEndpoints allows localhost:8000 default only on local developer machines', () => {
  const res = resolvePerceptionEndpoints({
    envApiUrl: '',
    pageProtocol: 'http:',
    pageHostname: 'localhost',
  });
  assert.equal(res.configured, true);
  assert.equal(res.mode, 'local_dev_default');
  assert.equal(res.healthUrl, 'http://localhost:8000/api/health');
  assert.equal(res.wsUrl, 'ws://localhost:8000/ws/perception');
});

test('deriveWebSocketUrl preserves subpaths and derives wss for https', () => {
  assert.equal(
    deriveWebSocketUrl('https://api.example.com/perception/', 'https:'),
    'wss://api.example.com/perception/ws/perception'
  );
});
