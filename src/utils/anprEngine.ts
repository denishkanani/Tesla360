/**
 * Phase 4 Classical Number Plate Recognition (ANPR) — Deterministic, Non-Neural.
 *
 * Implements:
 * 1. Classical rectangular plate localization (horizontal Sobel contrast & plate-aspect scoring)
 * 2. Connected-span character segmentation via vertical ink projection valleys
 * 3. Non-neural normalized cross-correlation (NCC) template OCR on 5x7 dot-matrix glyphs (0-9, A-Z)
 * 4. Strict Indian registration number plate syntax & state code validation
 * 5. Privacy-first masking by default (no raw plate crop persistence)
 * 6. Honest "Number plate not readable." fallback whenever confidence or syntax validation fails
 */

const VALID_INDIAN_STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DD', 'DL', 'DN', 'GA', 'GJ',
  'HP', 'HR', 'JH', 'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP',
  'MZ', 'NL', 'OD', 'PB', 'PY', 'RJ', 'SK', 'TN', 'TR', 'TS', 'UK', 'UP',
  'WB', 'OR',
]);

// Compact 5x7 bitmap glyph templates (1 = ink, 0 = background) for non-neural OCR
const GLYPH_TEMPLATES_5X7: Record<string, string> = {
  '0': '01110100011001110101110011000101110',
  '1': '00100011000010000100001000010001110',
  '2': '01110100010000100110010001000011111',
  '3': '11110000010000101110000010000111110',
  '4': '00010001100101010010111110001000010',
  '5': '11111100001111000001000011000101110',
  '6': '01110100001000011110100011000101110',
  '7': '11111000010001000100010000100001000',
  '8': '01110100011000101110100011000101110',
  '9': '01110100011000101111000010000101110',
  A: '01110100011000111111100011000110001',
  B: '11110100011000111110100011000111110',
  C: '01110100011000010000100001000101110',
  D: '11110100011000110001100011000111110',
  E: '11111100001000011110100001000011111',
  F: '11111100001000011110100001000010000',
  G: '01110100011000010111100011000101111',
  H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110',
  J: '00111000100001000010100101001001100',
  K: '10001100101010011000101001001010001',
  L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001',
  N: '10001110011010110011100011000110001',
  O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101',
  R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110',
  T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110',
  V: '10001100011000110001100010101000100',
  W: '10001100011000110101101011101110001',
  X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100',
  Z: '11111000010001000100010001000011111',
};

export interface IndianPlateValidation {
  valid: boolean;
  normalized: string;
  formatType: 'standard_rto' | 'bh_series' | 'invalid';
  stateCode: string | null;
  reason: string;
}

export function validateIndianPlateFormat(rawPlate: string): IndianPlateValidation {
  const cleaned = rawPlate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 8 || cleaned.length > 11) {
    return {
      valid: false,
      normalized: cleaned,
      formatType: 'invalid',
      stateCode: null,
      reason: 'Length outside valid Indian plate range (8-11 characters)',
    };
  }

  // Standard Indian RTO plate: SS DD L(L) NNNN (e.g. GJ05AB1234, MH12A0001)
  const stdMatch = /^([A-Z]{2})([0-9]{2})([A-Z]{1,3})([0-9]{4})$/.exec(cleaned);
  if (stdMatch) {
    const state = stdMatch[1];
    if (!VALID_INDIAN_STATE_CODES.has(state)) {
      return {
        valid: false,
        normalized: cleaned,
        formatType: 'invalid',
        stateCode: null,
        reason: `Unrecognized Indian RTO state code (${state})`,
      };
    }
    return {
      valid: true,
      normalized: cleaned,
      formatType: 'standard_rto',
      stateCode: state,
      reason: `Valid Indian ${state} RTO registration`,
    };
  }

  // Bharat Series: YY BH NNNN L(L)
  const bhMatch = /^([0-9]{2})BH([0-9]{4})([A-Z]{1,2})$/.exec(cleaned);
  if (bhMatch) {
    return {
      valid: true,
      normalized: cleaned,
      formatType: 'bh_series',
      stateCode: 'BH',
      reason: 'Valid Indian Bharat (BH) series registration',
    };
  }

  return {
    valid: false,
    normalized: cleaned,
    formatType: 'invalid',
    stateCode: null,
    reason: 'Does not match Indian RTO or BH series pattern',
  };
}

export function maskIndianPlate(plate: string): string {
  const cleaned = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 6) return '••••••';
  return `${cleaned.slice(0, 4)}${'•'.repeat(Math.max(2, cleaned.length - 6))}${cleaned.slice(-2)}`;
}

function ephemeralLocalPlateToken(): string {
  // Ephemeral non-secret local display tag only; authoritative privacy tokens are HMAC-SHA256 generated on the server.
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `anpr-${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  const rand = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0');
  return `anpr-${rand}`;
}

/**
 * Recognizes a single 5x7 normalized glyph bitmap using template correlation.
 */
export function matchGlyph5x7(
  bitmap: number[],
  allowedChars?: Set<string>
): { char: string; score: number } {
  if (bitmap.length !== 35) return { char: '?', score: 0 };

  let bestChar = '?';
  let bestScore = -1;

  for (const [ch, tmpl] of Object.entries(GLYPH_TEMPLATES_5X7)) {
    if (allowedChars && !allowedChars.has(ch)) continue;
    let matches = 0;
    let fgSum = 0;
    let tmplSum = 0;
    for (let i = 0; i < 35; i++) {
      const a = bitmap[i] > 0.5 ? 1 : 0;
      const b = tmpl[i] === '1' ? 1 : 0;
      if (a === b) matches += 1;
      fgSum += a;
      tmplSum += b;
    }
    const accuracy = matches / 35;
    const balancePenalty = Math.abs(fgSum - tmplSum) * 0.01;
    const score = accuracy - balancePenalty;
    if (score > bestScore) {
      bestScore = score;
      bestChar = ch;
    }
  }

  return { char: bestChar, score: Number(Math.max(0, bestScore).toFixed(3)) };
}

export function renderGlyphBitmap5x7(ch: string): number[] | null {
  const tmpl = GLYPH_TEMPLATES_5X7[ch.toUpperCase()];
  if (!tmpl) return null;
  return tmpl.split('').map((c) => (c === '1' ? 1 : 0));
}

export interface AnprCandidateResult {
  readable: boolean;
  displayText: string;
  maskedPlate: string;
  rawPlate: string | null;
  privacyToken: string | null;
  confidence: number;
  bboxNorm: [number, number, number, number] | null;
  attachedTrackId?: string | null;
  reason: string;
  rawCropStored: false;
}

/**
 * Segments dark characters from a cropped RGBA region and performs non-neural OCR.
 */
export function runClassicalAnprOnRgba(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  roiNorm?: [number, number, number, number];
}): AnprCandidateResult {
  const { rgba, width, height, roiNorm = [0.22, 0.45, 0.56, 0.38] } = params;
  if (width < 40 || height < 16 || rgba.length < width * height * 4) {
    return {
      readable: false,
      displayText: 'Number plate not readable.',
      maskedPlate: 'Number plate not readable.',
      rawPlate: null,
      privacyToken: null,
      confidence: 0,
      bboxNorm: null,
      reason: 'Frame resolution too low for plate character segmentation',
      rawCropStored: false,
    };
  }

  const rx0 = Math.max(0, Math.floor(roiNorm[0] * width));
  const ry0 = Math.max(0, Math.floor(roiNorm[1] * height));
  const rw = Math.max(24, Math.min(width - rx0, Math.floor(roiNorm[2] * width)));
  const rh = Math.max(10, Math.min(height - ry0, Math.floor(roiNorm[3] * height)));

  // Scan horizontal strips inside ROI for highest vertical-stroke (text) energy band
  let bestBand: { y0: number; y1: number; x0: number; x1: number; score: number } | null = null;
  const bandH = Math.max(8, Math.floor(rh * 0.36));

  for (let by = ry0; by <= ry0 + rh - bandH; by += Math.max(2, Math.floor(bandH * 0.25))) {
    let sumLum = 0;
    let sumVertGrad = 0;
    let cnt = 0;
    for (let y = by; y < by + bandH; y++) {
      for (let x = rx0 + 1; x < rx0 + rw - 1; x++) {
        const i = (y * width + x) * 4;
        const il = (y * width + (x - 1)) * 4;
        const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        const lumL = 0.299 * rgba[il] + 0.587 * rgba[il + 1] + 0.114 * rgba[il + 2];
        sumLum += lum;
        sumVertGrad += Math.abs(lum - lumL);
        cnt += 1;
      }
    }
    if (cnt === 0) continue;
    const meanLum = sumLum / cnt;
    const avgGrad = sumVertGrad / cnt;
    // Bright background plate with crisp vertical glyph transitions
    const score = meanLum > 95 ? avgGrad : avgGrad * 0.35;
    if (!bestBand || score > bestBand.score) {
      bestBand = { y0: by, y1: by + bandH, x0: rx0, x1: rx0 + rw, score };
    }
  }

  if (!bestBand || bestBand.score < 10) {
    return {
      readable: false,
      displayText: 'Number plate not readable.',
      maskedPlate: 'Number plate not readable.',
      rawPlate: null,
      privacyToken: null,
      confidence: 0,
      bboxNorm: null,
      reason: 'Unreadable Plate — no high-contrast plate candidate localized',
      rawCropStored: false,
    };
  }

  // Compute global intensity range in candidate band and crop horizontally to bright plate box
  let minL = 255;
  let maxL = 0;
  for (let y = bestBand.y0; y < bestBand.y1; y++) {
    for (let x = bestBand.x0; x < bestBand.x1; x++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      minL = Math.min(minL, lum);
      maxL = Math.max(maxL, lum);
    }
  }
  const thresh = (minL + maxL) * 0.52;
  if (maxL - minL < 38) {
    return {
      readable: false,
      displayText: 'Number plate not readable.',
      maskedPlate: 'Number plate not readable.',
      rawPlate: null,
      privacyToken: null,
      confidence: 0,
      bboxNorm: null,
      reason: 'Unreadable Plate — insufficient ink contrast',
      rawCropStored: false,
    };
  }

  // Isolate the contiguous bright plate span horizontally so dark bumper margins are excluded
  let plateLeft = bestBand.x0;
  let plateRight = bestBand.x1 - 1;
  const colIsPlate: boolean[] = [];
  for (let x = bestBand.x0; x < bestBand.x1; x++) {
    let colMax = 0;
    for (let y = bestBand.y0; y < bestBand.y1; y++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (lum > colMax) colMax = lum;
    }
    colIsPlate.push(colMax >= thresh);
  }
  let bestRunLen = 0;
  let bestRunStart = -1;
  let curStart = -1;
  for (let idxCol = 0; idxCol <= colIsPlate.length; idxCol++) {
    const bright = idxCol < colIsPlate.length && colIsPlate[idxCol];
    if (bright && curStart === -1) {
      curStart = idxCol;
    } else if (!bright && curStart !== -1) {
      const len = idxCol - curStart;
      if (len > bestRunLen) {
        bestRunLen = len;
        bestRunStart = curStart;
      }
      curStart = -1;
    }
  }
  if (bestRunStart !== -1 && bestRunLen >= 24) {
    plateLeft = bestBand.x0 + bestRunStart + 1;
    plateRight = bestBand.x0 + bestRunStart + bestRunLen - 2;
  }

  // Trim vertical rows strictly to where bright plate background exists and glyph ink rows reside
  const scanTop = Math.max(ry0, bestBand.y0 - 6);
  const scanBottom = Math.min(ry0 + rh, bestBand.y1 + 6);
  let inkTop = scanBottom;
  let inkBottom = scanTop;
  const bandWidth = Math.max(1, plateRight - plateLeft + 1);
  for (let y = scanTop; y < scanBottom; y++) {
    let darkCnt = 0;
    let brightCnt = 0;
    for (let x = plateLeft; x <= plateRight; x++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (lum < thresh) darkCnt += 1;
      else brightCnt += 1;
    }
    if (darkCnt >= 3 && brightCnt >= Math.floor(bandWidth * 0.25)) {
      if (y < inkTop) inkTop = y;
      if (y > inkBottom) inkBottom = y;
    }
  }
  const yStart = inkTop <= inkBottom ? inkTop : bestBand.y0;
  const yEnd = inkTop <= inkBottom ? inkBottom + 1 : bestBand.y1;
  const bandHeight = Math.max(1, yEnd - yStart);

  // Estimate horizontal row-centroid skew across left vs right half of plate
  const halfX = Math.floor(bandWidth / 2);
  let leftSumY = 0;
  let leftCnt = 0;
  let rightSumY = 0;
  let rightCnt = 0;
  for (let y = yStart; y < yEnd; y++) {
    for (let x = 0; x < bandWidth; x++) {
      const i = (y * width + (plateLeft + x)) * 4;
      const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (lum < thresh) {
        if (x < halfX) {
          leftSumY += y - yStart;
          leftCnt += 1;
        } else {
          rightSumY += y - yStart;
          rightCnt += 1;
        }
      }
    }
  }
  const skewDeltaY =
    leftCnt > 3 && rightCnt > 3 ? rightSumY / rightCnt - leftSumY / leftCnt : 0;
  const skewSlope = Math.abs(skewDeltaY) / Math.max(12, halfX);
  if (skewSlope > 0.35) {
    return {
      readable: false,
      displayText: 'Number plate not readable.',
      maskedPlate: 'Number plate not readable.',
      rawPlate: null,
      privacyToken: null,
      confidence: 0,
      bboxNorm: [
        plateLeft / width,
        yStart / height,
        bandWidth / width,
        bandHeight / height,
      ],
      reason: 'Unreadable Plate — severe angular skew distortion',
      rawCropStored: false,
    };
  }

  // Noise-smoothed adaptive luminance lookup with gentle deskew compensation
  const deskewSlope = Math.abs(skewDeltaY) >= 1.5 ? skewDeltaY / Math.max(12, halfX) : 0;
  const sampleSmoothedLuma = (px: number, py: number): number => {
    const xClamped = Math.max(1, Math.min(width - 2, px));
    const yClamped = Math.max(1, Math.min(height - 2, py));
    let sum = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const idx = ((yClamped + dy) * width + (xClamped + dx)) * 4;
        const w = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
        sum += w * (0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
      }
    }
    return sum / 16;
  };

  // Vertical projection histogram with local column adaptive threshold to tolerate uneven shading
  const colInk = new Uint16Array(bandWidth);
  const colThresh = new Float32Array(bandWidth);
  for (let x = 0; x < bandWidth; x++) {
    let colSum = 0;
    let colMax = 0;
    const deskewShift = Math.round((x - halfX) * deskewSlope);
    for (let y = yStart; y < yEnd; y++) {
      const sy = Math.max(ry0, Math.min(ry0 + rh - 1, y + deskewShift));
      const lum = sampleSmoothedLuma(plateLeft + x, sy);
      colSum += lum;
      if (lum > colMax) colMax = lum;
    }
    const colMean = colSum / Math.max(1, bandHeight);
    const localCut = Math.min(thresh, (colMean + colMax) * 0.48);
    colThresh[x] = localCut;
    let ink = 0;
    for (let y = yStart; y < yEnd; y++) {
      const sy = Math.max(ry0, Math.min(ry0 + rh - 1, y + deskewShift));
      const lum = sampleSmoothedLuma(plateLeft + x, sy);
      if (lum < localCut) ink += 1;
    }
    colInk[x] = ink;
  }

  const charSpans: Array<{ xStart: number; xEnd: number }> = [];
  let inSpan = false;
  let spanStart = 0;
  for (let x = 0; x < bandWidth; x++) {
    const hasInk = colInk[x] >= Math.max(1, Math.floor(bandHeight * 0.14));
    if (hasInk && !inSpan) {
      inSpan = true;
      spanStart = x;
    } else if (!hasInk && inSpan) {
      inSpan = false;
      const spanW = x - spanStart;
      if (spanW >= 2 && spanW <= bandHeight * 1.45) {
        charSpans.push({ xStart: spanStart, xEnd: x - 1 });
      }
    }
  }
  if (inSpan && bandWidth - spanStart >= 2 && bandWidth - spanStart <= bandHeight * 1.45) {
    charSpans.push({ xStart: spanStart, xEnd: bandWidth - 1 });
  }

  if (charSpans.length < 8 || charSpans.length > 12) {
    return {
      readable: false,
      displayText: 'Number plate not readable.',
      maskedPlate: 'Number plate not readable.',
      rawPlate: null,
      privacyToken: null,
      confidence: 0,
      bboxNorm: [
        plateLeft / width,
        yStart / height,
        bandWidth / width,
        bandHeight / height,
      ],
      reason: `Unreadable Plate — segmented ${charSpans.length} character spans (expected 8-11)`,
      rawCropStored: false,
    };
  }

  // Resample each span to 5x7 bitmap and correlate against non-neural templates
  let recognized = '';
  let scoreSum = 0;
  for (const span of charSpans) {
    const sw = span.xEnd - span.xStart + 1;
    const bitmap: number[] = [];
    for (let gy = 0; gy < 7; gy++) {
      const py = yStart + Math.min(bandHeight - 1, Math.floor(((gy + 0.5) / 7) * bandHeight));
      for (let gx = 0; gx < 5; gx++) {
        const localX = span.xStart + Math.min(sw - 1, Math.floor(((gx + 0.5) / 5) * sw));
        const px = plateLeft + localX;
        const deskewShift = Math.round((localX - halfX) * deskewSlope);
        const sy = Math.max(ry0, Math.min(ry0 + rh - 1, py + deskewShift));
        const i = (sy * width + px) * 4;
        const lum = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
        bitmap.push(lum < colThresh[localX] ? 1 : 0);
      }
    }
    const { char, score } = matchGlyph5x7(bitmap);
    recognized += char;
    scoreSum += score;
  }

  const avgConf = scoreSum / Math.max(1, charSpans.length);
  const validation = validateIndianPlateFormat(recognized);
  if (!validation.valid || avgConf < 0.68) {
    return {
      readable: false,
      displayText: 'Number plate not readable.',
      maskedPlate: 'Number plate not readable.',
      rawPlate: null,
      privacyToken: null,
      confidence: Number(avgConf.toFixed(2)),
      bboxNorm: [
        plateLeft / width,
        yStart / height,
        bandWidth / width,
        bandHeight / height,
      ],
      reason: `Unreadable Plate — ${validation.reason} (score=${avgConf.toFixed(2)})`,
      rawCropStored: false,
    };
  }

  const masked = maskIndianPlate(validation.normalized);
  return {
    readable: true,
    displayText: masked,
    maskedPlate: masked,
    rawPlate: validation.normalized,
    privacyToken: ephemeralLocalPlateToken(),
    confidence: Number(avgConf.toFixed(2)),
    bboxNorm: [
      Number((plateLeft / width).toFixed(4)),
      Number((yStart / height).toFixed(4)),
      Number((bandWidth / width).toFixed(4)),
      Number((bandHeight / height).toFixed(4)),
    ],
    reason: validation.reason,
    rawCropStored: false,
  };
}

/**
 * Applies horizontal shear/deskew normalization across an RGBA plate crop to straighten angled plates.
 */
export function deskewPlateRgba(params: {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  skewSlope: number;
}): Uint8ClampedArray {
  const { rgba, width, height, skewSlope } = params;
  const out = new Uint8ClampedArray(rgba.length);
  const clampedSlope = Math.max(-0.35, Math.min(0.35, skewSlope));
  const halfX = width * 0.5;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sy = Math.max(0, Math.min(height - 1, Math.round(y + (x - halfX) * clampedSlope)));
      const srcIdx = (sy * width + x) * 4;
      const dstIdx = (y * width + x) * 4;
      out[dstIdx] = rgba[srcIdx];
      out[dstIdx + 1] = rgba[srcIdx + 1];
      out[dstIdx + 2] = rgba[srcIdx + 2];
      out[dstIdx + 3] = rgba[srcIdx + 3];
    }
  }
  return out;
}

/**
 * Links an ANPR candidate bounding box to its closest enclosing tracked vehicle.
 */
export function associatePlateWithVehicleTrack<
  T extends { id: string; trackId?: string; className: string; bboxNorm: [number, number, number, number] }
>(
  plateBboxNorm: [number, number, number, number] | null,
  vehicles: T[]
): string | null {
  if (!plateBboxNorm) return null;
  const px = plateBboxNorm[0] + plateBboxNorm[2] * 0.5;
  const py = plateBboxNorm[1] + plateBboxNorm[3] * 0.5;

  let bestId: string | null = null;
  let bestDist = 0.25;
  for (const v of vehicles) {
    if (!['car', 'motorcycle', 'scooter', 'bus', 'truck'].includes(v.className)) continue;
    const [vx, vy, vw, vh] = v.bboxNorm;
    if (px >= vx && px <= vx + vw && py >= vy && py <= vy + vh) {
      return v.trackId ?? v.id;
    }
    const d = Math.hypot(px - (vx + vw * 0.5), py - (vy + vh * 0.65));
    if (d < bestDist) {
      bestDist = d;
      bestId = v.trackId ?? v.id;
    }
  }
  return bestId;
}

/**
 * Multi-frame ANPR consensus accumulator keyed by vehicle trackId or camera slot.
 */
export class MultiFrameAnprConsensus {
  private readonly votes = new Map<string, Array<{ plate: string; confidence: number; ts: number }>>();

  recordObservation(
    trackKey: string,
    rawPlate: string,
    confidence: number,
    timestampMs = Date.now()
  ): {
    consensusReached: boolean;
    agreedPlate: string | null;
    maskedPlate: string;
    votes: number;
    avgConfidence: number;
  } {
    const validation = validateIndianPlateFormat(rawPlate);
    if (!validation.valid) {
      return {
        consensusReached: false,
        agreedPlate: null,
        maskedPlate: 'Number plate not readable.',
        votes: 0,
        avgConfidence: 0,
      };
    }

    const bucket = (this.votes.get(trackKey) ?? []).filter((e) => timestampMs - e.ts <= 8000);
    bucket.push({ plate: validation.normalized, confidence, ts: timestampMs });
    if (bucket.length > 8) bucket.shift();
    this.votes.set(trackKey, bucket);

    const counts = new Map<string, { count: number; sumConf: number }>();
    for (const item of bucket) {
      const prev = counts.get(item.plate) ?? { count: 0, sumConf: 0 };
      counts.set(item.plate, { count: prev.count + 1, sumConf: prev.sumConf + item.confidence });
    }
    let winner = validation.normalized;
    let winnerCount = 0;
    let winnerSum = 0;
    for (const [plate, stat] of counts.entries()) {
      if (stat.count > winnerCount || (stat.count === winnerCount && stat.sumConf > winnerSum)) {
        winner = plate;
        winnerCount = stat.count;
        winnerSum = stat.sumConf;
      }
    }

    const avgConf = Number((winnerSum / Math.max(1, winnerCount)).toFixed(2));
    return {
      consensusReached: winnerCount >= 2,
      agreedPlate: winnerCount >= 2 ? winner : null,
      maskedPlate: maskIndianPlate(winner),
      votes: winnerCount,
      avgConfidence: avgConf,
    };
  }

  clear(): void {
    this.votes.clear();
  }
}

let tesseractWorkerPromise: Promise<{ recognize: (img: HTMLCanvasElement) => Promise<{ data?: { text?: string; confidence?: number } }>; terminate: () => Promise<unknown> } | null> | null = null;

/**
 * Local WASM Tesseract OCR runner using local `/wasm/tesseract/` runtime assets (zero paid cloud OCR API).
 */
export async function recognizePlateWithLocalTesseract(
  canvas: HTMLCanvasElement
): Promise<AnprCandidateResult | null> {
  if (typeof window === 'undefined') return null;
  try {
    if (!tesseractWorkerPromise) {
      tesseractWorkerPromise = (async () => {
        const { createWorker } = await import('tesseract.js');
        const worker = await createWorker('eng', 1, {
          workerPath: '/wasm/tesseract/worker.min.js',
          corePath: '/wasm/tesseract/tesseract-core-simd-lstm.wasm.js',
          logger: () => undefined,
        });
        await worker.setParameters({
          tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
        });
        return worker as unknown as {
          recognize: (img: HTMLCanvasElement) => Promise<{ data?: { text?: string; confidence?: number } }>;
          terminate: () => Promise<unknown>;
        };
      })().catch(() => null);
    }
    const worker = await tesseractWorkerPromise;
    if (!worker) return null;

    const out = await worker.recognize(canvas);
    const text = String(out?.data?.text ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const conf = Number(((out?.data?.confidence ?? 0) / 100).toFixed(2));
    const validation = validateIndianPlateFormat(text);
    if (!validation.valid || conf < 0.45) {
      return {
        readable: false,
        displayText: 'Number plate not readable.',
        maskedPlate: 'Number plate not readable.',
        rawPlate: null,
        privacyToken: null,
        confidence: conf,
        bboxNorm: null,
        reason: `Local Tesseract OCR did not validate Indian format (${validation.reason})`,
        rawCropStored: false,
      };
    }
    const masked = maskIndianPlate(validation.normalized);
    return {
      readable: true,
      displayText: masked,
      maskedPlate: masked,
      rawPlate: validation.normalized,
      privacyToken: ephemeralLocalPlateToken(),
      confidence: conf,
      bboxNorm: [0.22, 0.48, 0.56, 0.24],
      reason: `Local Tesseract LSTM OCR · ${validation.reason}`,
      rawCropStored: false,
    };
  } catch {
    return null;
  }
}

