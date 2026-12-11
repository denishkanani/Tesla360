import test from 'node:test';
import assert from 'node:assert/strict';
import {
  maskIndianPlate,
  matchGlyph5x7,
  renderGlyphBitmap5x7,
  runClassicalAnprOnRgba,
  validateIndianPlateFormat,
} from './anprEngine';

test('Phase 4: validateIndianPlateFormat validates Indian RTO and BH plates accurately', () => {
  const validGj = validateIndianPlateFormat('GJ-05-AB-1234');
  assert.equal(validGj.valid, true);
  assert.equal(validGj.formatType, 'standard_rto');
  assert.equal(validGj.stateCode, 'GJ');
  assert.equal(validGj.normalized, 'GJ05AB1234');

  const validBh = validateIndianPlateFormat('22BH4321AA');
  assert.equal(validBh.valid, true);
  assert.equal(validBh.formatType, 'bh_series');

  const badState = validateIndianPlateFormat('ZZ99AB1234');
  assert.equal(badState.valid, false);
});

test('Phase 4: maskIndianPlate enforces privacy-first default masking', () => {
  assert.equal(maskIndianPlate('GJ05AB1234'), 'GJ05••••34');
});

test('Phase 4: non-neural OCR templates decode rendered plate and produce Unreadable Plate on blank frame', () => {
  // Confirm template correlation recognizes characters deterministically
  const plateChars = 'GJ05AB1234';
  for (const ch of plateChars) {
    const bm = renderGlyphBitmap5x7(ch)!;
    assert.ok(bm);
    assert.equal(matchGlyph5x7(bm).char, ch);
  }

  // Synthesize a clean high-contrast white plate with dark 5x7 glyphs inside RGBA buffer
  const width = 320;
  const height = 160;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 40;
    rgba[i * 4 + 1] = 40;
    rgba[i * 4 + 2] = 40;
    rgba[i * 4 + 3] = 255;
  }

  const plateX0 = 90;
  const plateY0 = 86;
  const plateW = 140;
  const plateH = 26;
  for (let y = plateY0; y < plateY0 + plateH; y++) {
    for (let x = plateX0; x < plateX0 + plateW; x++) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 242;
      rgba[idx + 1] = 242;
      rgba[idx + 2] = 242;
    }
  }

  // Draw each 5x7 glyph spaced cleanly inside the white plate (scale 2x3 px)
  for (let idxChar = 0; idxChar < plateChars.length; idxChar++) {
    const bm = renderGlyphBitmap5x7(plateChars[idxChar])!;
    const cx0 = plateX0 + 8 + idxChar * 12;
    const cy0 = plateY0 + 3;
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (bm[gy * 5 + gx] === 1) {
          for (let dy = 0; dy < 3; dy++) {
            for (let dx = 0; dx < 2; dx++) {
              const p = ((cy0 + gy * 3 + dy) * width + (cx0 + gx * 2 + dx)) * 4;
              rgba[p] = 15;
              rgba[p + 1] = 15;
              rgba[p + 2] = 15;
            }
          }
        }
      }
    }
  }

  const res = runClassicalAnprOnRgba({ rgba, width, height });
  assert.equal(res.readable, true);
  assert.equal(res.rawPlate, 'GJ05AB1234');
  assert.equal(res.displayText, 'GJ05••••34');
  assert.equal(res.rawCropStored, false);
  assert.ok(res.privacyToken?.startsWith('anpr-'));

  // Blank uniform frame MUST fall back honestly to Number plate not readable.
  const blank = new Uint8ClampedArray(width * height * 4).fill(120);
  const unreadable = runClassicalAnprOnRgba({ rgba: blank, width, height });
  assert.equal(unreadable.readable, false);
  assert.equal(unreadable.displayText, 'Number plate not readable.');
  assert.equal(unreadable.rawPlate, null);

  // Local browser tokens must be ephemeral (non-deterministic across runs) rather than deterministic plate hashes
  const resRepeat = runClassicalAnprOnRgba({ rgba, width, height });
  assert.equal(resRepeat.readable, true);
  assert.ok(res.privacyToken?.startsWith('anpr-'));
  assert.notEqual(res.privacyToken, resRepeat.privacyToken);

  // Steep diagonal plate skew (>0.35 slope) is rejected honestly as unreadable
  const skewedRgba = new Uint8ClampedArray(width * height * 4).fill(40);
  for (let i = 3; i < skewedRgba.length; i += 4) skewedRgba[i] = 255;
  for (let x = 80; x < 230; x++) {
    const yBase = Math.round(70 + (x - 80) * 0.45);
    for (let dy = 0; dy < 16; dy++) {
      const y = Math.min(height - 1, Math.max(0, yBase + dy));
      const idx = (y * width + x) * 4;
      skewedRgba[idx] = 240;
      skewedRgba[idx + 1] = 240;
      skewedRgba[idx + 2] = 240;
    }
  }
  const skewedRes = runClassicalAnprOnRgba({ rgba: skewedRgba, width, height });
  assert.equal(skewedRes.readable, false);
  assert.equal(skewedRes.displayText, 'Number plate not readable.');
});

test('Phase 4: MultiFrameAnprConsensus, deskewPlateRgba, and vehicle-track ANPR association work deterministically', async () => {
  const {
    MultiFrameAnprConsensus,
    associatePlateWithVehicleTrack,
    deskewPlateRgba,
  } = await import('./anprEngine');

  const deskewed = deskewPlateRgba({
    rgba: new Uint8ClampedArray(20 * 10 * 4).fill(200),
    width: 20,
    height: 10,
    skewSlope: 0.15,
  });
  assert.equal(deskewed.length, 20 * 10 * 4);

  const trackId = associatePlateWithVehicleTrack([0.44, 0.56, 0.08, 0.03], [
    { id: 'v1', trackId: 'cv-trk-9', className: 'car', bboxNorm: [0.38, 0.44, 0.2, 0.18] },
  ]);
  assert.equal(trackId, 'cv-trk-9');

  const consensus = new MultiFrameAnprConsensus();
  const v1 = consensus.recordObservation('cv-trk-9', 'MH12DE1433', 0.78, 1000);
  assert.equal(v1.consensusReached, false);
  const v2 = consensus.recordObservation('cv-trk-9', 'MH12DE1433', 0.84, 1500);
  assert.equal(v2.consensusReached, true);
  assert.equal(v2.agreedPlate, 'MH12DE1433');
  assert.equal(v2.maskedPlate, 'MH12••••33');
});
