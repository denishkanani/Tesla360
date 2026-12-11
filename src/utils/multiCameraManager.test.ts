import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoundedFrameQueue,
  MultiCameraFrameSynchronizer,
  MultiCameraManager,
  NINE_CAMERA_SPECS,
  normalizeCameraPosition,
} from './multiCameraManager';

test('Phase 2: defines all 9 canonical automotive camera positions with calibration defaults', () => {
  assert.equal(NINE_CAMERA_SPECS.length, 9);
  const positions = new Set(NINE_CAMERA_SPECS.map((s) => s.position));
  for (const expected of [
    'front_wide',
    'front_main',
    'front_tele',
    'rear_main',
    'left_pillar',
    'right_pillar',
    'left_repeater',
    'right_repeater',
    'cabin_interior',
  ]) {
    assert.equal(positions.has(expected as any), true);
  }
  assert.equal(normalizeCameraPosition('front'), 'front_main');
  assert.equal(normalizeCameraPosition('rear'), 'rear_main');
  assert.equal(normalizeCameraPosition('left'), 'left_repeater');
  assert.equal(normalizeCameraPosition('right'), 'right_repeater');
});

test('Phase 2: BoundedFrameQueue enforces drop-oldest backpressure under load', () => {
  const queue = new BoundedFrameQueue<string>(3);
  for (let i = 1; i <= 5; i++) {
    queue.enqueue({
      position: 'front_main',
      seq: i,
      timestampMs: 1000 + i * 33,
      width: 640,
      height: 360,
      payload: `frame-${i}`,
    });
  }
  const stats = queue.getStats();
  assert.equal(stats.depth, 3);
  assert.equal(stats.droppedCount, 2);
  const latest = queue.dequeueLatest();
  assert.equal(latest?.payload, 'frame-5');
  assert.equal(queue.getStats().droppedCount, 4);
});

test('Phase 2: MultiCameraFrameSynchronizer matches aligned cameras and flags skew', () => {
  const sync = new MultiCameraFrameSynchronizer<string>(100, 3);
  sync.pushFrame({
    position: 'front_main',
    seq: 1,
    timestampMs: 5000,
    width: 640,
    height: 360,
    payload: 'fm',
  });
  sync.pushFrame({
    position: 'front_wide',
    seq: 1,
    timestampMs: 5045,
    width: 640,
    height: 360,
    payload: 'fw',
  });
  sync.pushFrame({
    position: 'rear_main',
    seq: 1,
    timestampMs: 5350, // 350ms skew > 100ms threshold
    width: 640,
    height: 360,
    payload: 'rm',
  });

  const bundle = sync.collectSyncedBundle('front_main');
  assert.ok(bundle);
  assert.equal(bundle.synchronized, false);
  assert.ok(bundle.frames.front_wide);
  assert.equal(bundle.frames.rear_main, undefined);
  assert.deepEqual(bundle.outOfSyncPositions, ['rear_main']);
  assert.equal(bundle.maxSkewObservedMs, 45);
});

test('Phase 2: MultiCameraManager tracks device binding, FPS, latency, and health summary', () => {
  const manager = new MultiCameraManager(120);
  manager.bindHardwareDevice('front_main', 'usb-cam-0', 'USB 1080p Dashcam');
  manager.updateStatus('rear_main', 'unavailable', 'No rear hardware connected');

  manager.recordFrame({
    slot: 'front_main',
    seq: 1,
    timestampMs: 10_000,
    processingLatencyMs: 14.5,
    width: 1280,
    height: 720,
  });
  manager.recordFrame({
    slot: 'front_main',
    seq: 2,
    timestampMs: 10_100,
    processingLatencyMs: 15.5,
    width: 1280,
    height: 720,
  });

  const front = manager.getSlot('front_main');
  assert.equal(front.deviceLabel, 'USB 1080p Dashcam');
  assert.equal(front.connectionStatus, 'live');
  assert.equal(front.fps, 10);
  assert.equal(front.avgLatencyMs, 15);

  const health = manager.getHealthSummary();
  assert.equal(health.totalPositions, 9);
  assert.equal(health.liveCount, 1);
  assert.equal(health.unhealthyCount, 1);
});
