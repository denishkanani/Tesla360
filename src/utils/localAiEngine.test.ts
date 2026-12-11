import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_MODEL_REGISTRY,
  TemporalConfidenceSmoother,
  convertNeuralCandidatesToPerceptionObjects,
  detectHardwareAcceleratorSupport,
  nonMaxSuppression,
  normalizeLocalDetectionClass,
  preprocessRgbaToNchwFloat32,
} from './localAiEngine';

test('Local AI Engine: registry integrity, normalization, NMS, and Unknown Object fallback', () => {
  assert.ok(LOCAL_MODEL_REGISTRY.length >= 4);
  for (const m of LOCAL_MODEL_REGISTRY) {
    assert.ok(m.version.length > 0);
    assert.ok(['Apache-2.0', 'MIT'].includes(m.license));
  }

  assert.equal(normalizeLocalDetectionClass('person', 0.86).className, 'pedestrian');
  assert.equal(normalizeLocalDetectionClass('scooter', 0.75).className, 'scooter');
  assert.equal(normalizeLocalDetectionClass('stop sign', 0.80).className, 'stop_sign');
  assert.equal(normalizeLocalDetectionClass('car', 0.25).className, 'unknown_object');

  const nms = nonMaxSuppression([
    { rawClass: 'car', confidence: 0.9, bboxNorm: [0.2, 0.4, 0.2, 0.2] },
    { rawClass: 'car', confidence: 0.7, bboxNorm: [0.21, 0.41, 0.2, 0.2] },
    { rawClass: 'scooter', confidence: 0.8, bboxNorm: [0.6, 0.5, 0.08, 0.14] },
  ]);
  assert.equal(nms.length, 2);

  const smoother = new TemporalConfidenceSmoother();
  const objs1 = convertNeuralCandidatesToPerceptionObjects({
    candidates: [{ rawClass: 'scooter', confidence: 0.82, bboxNorm: [0.6, 0.5, 0.08, 0.14] }],
    cameraSlot: 'front_main',
    smoother,
    timestampMs: 1000,
  });
  assert.equal(objs1[0].className, 'scooter');
  assert.equal(objs1[0].trackedFrames, 1);

  const objs2 = convertNeuralCandidatesToPerceptionObjects({
    candidates: [{ rawClass: 'scooter', confidence: 0.90, bboxNorm: [0.6, 0.5, 0.08, 0.14] }],
    cameraSlot: 'front_main',
    smoother,
    timestampMs: 1200,
  });
  assert.equal(objs2[0].trackedFrames, 2);
  assert.ok(objs2[0].confidence > 0.82);

  const tensor = preprocessRgbaToNchwFloat32({
    rgba: new Uint8ClampedArray([255, 128, 0, 255, 255, 128, 0, 255, 255, 128, 0, 255, 255, 128, 0, 255]),
    srcWidth: 2,
    srcHeight: 2,
    targetWidth: 4,
    targetHeight: 4,
  });
  assert.equal(tensor.length, 3 * 16);
  assert.ok(Math.abs(tensor[0] - 1.0) < 0.01);

  const accel = detectHardwareAcceleratorSupport();
  assert.ok(['webgpu', 'webgl', 'wasm', 'cpu'].includes(accel.recommended));
});
