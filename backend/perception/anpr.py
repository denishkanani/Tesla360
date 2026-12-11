"""Phase 4 Classical Number Plate Recognition (ANPR) — Non-Neural & Privacy-First.

Uses pure classical image processing (blackhat morphology, Sobel-X gradient, Otsu
thresholding, connected-span segmentation, 5x7 bitmap NCC template matching) and
strict Indian RTO / Bharat (BH) series syntax validation.

Privacy-First Contract:
- Raw plate image crops are NEVER persisted to disk or logs.
- Outputs are masked by default (`GJ05••1234`) alongside a truncated SHA-256 token.
- Ambiguous or failing candidates always return `"Number plate not readable."`.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore

    CV2_AVAILABLE = True
except ImportError:  # pragma: no cover
    cv2 = None  # type: ignore
    np = None  # type: ignore
    CV2_AVAILABLE = False

VALID_INDIAN_STATE_CODES = {
    "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ",
    "HP", "HR", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP",
    "MZ", "NL", "OD", "PB", "PY", "RJ", "SK", "TN", "TR", "TS", "UK", "UP",
    "WB", "OR",
}

STANDARD_INDIAN_PLATE_RE = re.compile(r"^([A-Z]{2})([0-9]{2})([A-Z]{1,3})([0-9]{4})$")
BH_SERIES_PLATE_RE = re.compile(r"^([0-9]{2})BH([0-9]{4})([A-Z]{1,2})$")

GLYPH_TEMPLATES_5X7: Dict[str, str] = {
    "0": "01110100011001110101110011000101110",
    "1": "00100011000010000100001000010001110",
    "2": "01110100010000100110010001000011111",
    "3": "11110000010000101110000010000111110",
    "4": "00010001100101010010111110001000010",
    "5": "11111100001111000001000011000101110",
    "6": "01110100001000011110100011000101110",
    "7": "11111000010001000100010000100001000",
    "8": "01110100011000101110100011000101110",
    "9": "01110100011000101111000010000101110",
    "A": "01110100011000111111100011000110001",
    "B": "11110100011000111110100011000111110",
    "C": "01110100011000010000100001000101110",
    "D": "11110100011000110001100011000111110",
    "E": "11111100001000011110100001000011111",
    "F": "11111100001000011110100001000010000",
    "G": "01110100011000010111100011000101111",
    "H": "10001100011000111111100011000110001",
    "I": "01110001000010000100001000010001110",
    "J": "00111000100001000010100101001001100",
    "K": "10001100101010011000101001001010001",
    "L": "10000100001000010000100001000011111",
    "M": "10001110111010110101100011000110001",
    "N": "10001110011010110011100011000110001",
    "O": "01110100011000110001100011000101110",
    "P": "11110100011000111110100001000010000",
    "Q": "01110100011000110001101011001001101",
    "R": "11110100011000111110101001001010001",
    "S": "01111100001000001110000010000111110",
    "T": "11111001000010000100001000010000100",
    "U": "10001100011000110001100011000101110",
    "V": "10001100011000110001100010101000100",
    "W": "10001100011000110101101011101110001",
    "X": "10001100010101000100010101000110001",
    "Y": "10001100010101000100001000010000100",
    "Z": "11111000010001000100010001000011111",
}


@dataclass
class PlateValidationResult:
    valid: bool
    normalized: str
    format_type: str
    state_code: Optional[str]
    reason: str


@dataclass
class AnprResult:
    readable: bool
    display_text: str
    masked_plate: str
    privacy_token: Optional[str]
    confidence: float
    bbox: Optional[Tuple[float, float, float, float]]
    reason: str
    raw_crop_stored: bool = False

    def to_dict(self) -> Dict[str, object]:
        return {
            "readable": self.readable,
            "displayText": self.display_text,
            "maskedPlate": self.masked_plate,
            "privacyToken": self.privacy_token,
            "confidence": self.confidence,
            "bbox": list(self.bbox) if self.bbox else None,
            "reason": self.reason,
            "rawCropStored": False,
        }


def validate_indian_plate(raw_plate: str) -> PlateValidationResult:
    cleaned = re.sub(r"[^A-Z0-9]", "", raw_plate.upper())
    if len(cleaned) < 8 or len(cleaned) > 11:
        return PlateValidationResult(
            False, cleaned, "invalid", None, "Plate length outside 8-11 Indian standard"
        )
    m = STANDARD_INDIAN_PLATE_RE.match(cleaned)
    if m:
        state = m.group(1)
        if state not in VALID_INDIAN_STATE_CODES:
            return PlateValidationResult(
                False, cleaned, "invalid", None, f"Invalid Indian RTO state code ({state})"
            )
        return PlateValidationResult(
            True, cleaned, "standard_rto", state, f"Valid Indian {state} RTO plate"
        )
    bh = BH_SERIES_PLATE_RE.match(cleaned)
    if bh:
        return PlateValidationResult(
            True, cleaned, "bh_series", "BH", "Valid Bharat (BH) series registration"
        )
    return PlateValidationResult(
        False, cleaned, "invalid", None, "Does not match Indian RTO or BH plate pattern"
    )


def mask_plate_number(plate: str) -> str:
    cleaned = re.sub(r"[^A-Z0-9]", "", plate.upper())
    if len(cleaned) < 6:
        return "••••••"
    return f"{cleaned[:4]}{'•' * max(2, len(cleaned) - 6)}{cleaned[-2:]}"


_EPHEMERAL_HMAC_SECRET = secrets.token_bytes(32)


def _get_primary_hmac_key() -> bytes:
    configured = os.getenv("TESLA360_ANPR_HMAC_SECRET", "").strip()
    if len(configured) >= 16:
        return configured.encode("utf-8")
    return _EPHEMERAL_HMAC_SECRET


def _get_previous_hmac_key() -> Optional[bytes]:
    previous = os.getenv("TESLA360_ANPR_HMAC_SECRET_PREVIOUS", "").strip()
    if len(previous) >= 16:
        return previous.encode("utf-8")
    return None


def hash_plate_privacy_token(plate: str, key_override: Optional[bytes] = None) -> str:
    """Compute a keyed HMAC-SHA256 privacy token for a normalized Indian plate."""
    cleaned = re.sub(r"[^A-Z0-9]", "", plate.upper())
    secret = key_override if key_override is not None else _get_primary_hmac_key()
    digest = hmac.new(secret, f"tesla360-anpr-v1:{cleaned}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"hmac-{digest[:32]}"


def verify_plate_privacy_token(
    plate: str,
    token: str,
    key_override: Optional[bytes] = None,
    previous_key_override: Optional[bytes] = None,
) -> bool:
    """Constant-time verification of an ANPR HMAC-SHA256 privacy token (supports key rotation)."""
    cleaned = re.sub(r"[^A-Z0-9]", "", plate.upper())
    candidate = str(token or "").strip().lower()
    if len(cleaned) < 4 or not re.match(r"^hmac-[0-9a-f]{32}$", candidate):
        return False

    expected_primary = hash_plate_privacy_token(cleaned, key_override=key_override)
    if hmac.compare_digest(expected_primary, candidate):
        return True

    prev_key = previous_key_override if previous_key_override is not None else _get_previous_hmac_key()
    if prev_key is not None:
        expected_prev = hash_plate_privacy_token(cleaned, key_override=prev_key)
        if hmac.compare_digest(expected_prev, candidate):
            return True

    return False


def match_glyph_5x7(bitmap: List[int]) -> Tuple[str, float]:
    if len(bitmap) != 35:
        return "?", 0.0
    best_char = "?"
    best_score = -1.0
    fg_sum = sum(1 for v in bitmap if v > 0)
    for ch, tmpl in GLYPH_TEMPLATES_5X7.items():
        matches = sum(
            1 for idx, ch_bit in enumerate(tmpl) if (bitmap[idx] > 0) == (ch_bit == "1")
        )
        tmpl_sum = sum(1 for c in tmpl if c == "1")
        score = (matches / 35.0) - abs(fg_sum - tmpl_sum) * 0.01
        if score > best_score:
            best_score = score
            best_char = ch
    return best_char, round(max(0.0, best_score), 3)


def recognize_character_bitmaps(bitmaps: List[List[int]]) -> AnprResult:
    """Recognize segmented 5x7 character bitmaps with strict Indian plate validation."""
    if len(bitmaps) < 8 or len(bitmaps) > 11:
        return AnprResult(
            readable=False,
            display_text="Number plate not readable.",
            masked_plate="Number plate not readable.",
            privacy_token=None,
            confidence=0.0,
            bbox=None,
            reason=f"Unreadable Plate — expected 8-11 segmented glyphs, got {len(bitmaps)}",
        )
    chars: List[str] = []
    scores: List[float] = []
    for bm in bitmaps:
        ch, sc = match_glyph_5x7(bm)
        chars.append(ch)
        scores.append(sc)
    candidate = "".join(chars)
    avg_conf = round(sum(scores) / max(1, len(scores)), 2)
    val = validate_indian_plate(candidate)
    if not val.valid or avg_conf < 0.68:
        return AnprResult(
            readable=False,
            display_text="Number plate not readable.",
            masked_plate="Number plate not readable.",
            privacy_token=None,
            confidence=avg_conf,
            bbox=None,
            reason=f"Unreadable Plate — {val.reason} (score={avg_conf})",
        )
    masked = mask_plate_number(val.normalized)
    return AnprResult(
        readable=True,
        display_text=masked,
        masked_plate=masked,
        privacy_token=hash_plate_privacy_token(val.normalized),
        confidence=avg_conf,
        bbox=None,
        reason=val.reason,
    )


def scan_frame_for_plate(frame: Any) -> AnprResult:
    """Classical OpenCV plate localization + segmentation + non-neural OCR."""
    if not CV2_AVAILABLE or frame is None or getattr(frame, "size", 0) == 0:
        return AnprResult(
            readable=False,
            display_text="Number plate not readable.",
            masked_plate="Number plate not readable.",
            privacy_token=None,
            confidence=0.0,
            bbox=None,
            reason="Unreadable Plate — OpenCV frame unavailable",
        )

    h, w = frame.shape[:2]
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    rect_kern = cv2.getStructuringElement(cv2.MORPH_RECT, (15, 5))
    blackhat = cv2.morphologyEx(gray, cv2.MORPH_BLACKHAT, rect_kern)
    grad_x = cv2.Sobel(blackhat, cv2.CV_32F, 1, 0, ksize=-1)
    grad_x = cv2.convertScaleAbs(np.absolute(grad_x))
    grad_x = cv2.GaussianBlur(grad_x, (5, 5), 0)
    grad_x = cv2.morphologyEx(grad_x, cv2.MORPH_CLOSE, rect_kern)
    _, thresh = cv2.threshold(grad_x, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)

    contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    best_roi: Optional[Tuple[int, int, int, int]] = None
    best_score = 0.0
    for cnt in sorted(contours, key=cv2.contourArea, reverse=True)[:8]:
        x, y, bw, bh = cv2.boundingRect(cnt)
        ar = bw / max(1.0, float(bh))
        if 2.0 <= ar <= 5.8 and bw >= 60 and bh >= 14:
            score = bw * bh
            if score > best_score:
                best_score = score
                best_roi = (x, y, bw, bh)

    if best_roi is None:
        return AnprResult(
            readable=False,
            display_text="Number plate not readable.",
            masked_plate="Number plate not readable.",
            privacy_token=None,
            confidence=0.0,
            bbox=None,
            reason="Unreadable Plate — no plate aspect region localized",
        )

    x, y, bw, bh = best_roi
    crop = gray[y : y + bh, x : x + bw]
    crop = cv2.GaussianBlur(crop, (3, 3), 0)

    # Deskew mild tilt and reject severe angular distortion (>22 degrees)
    _, otsu_bin = cv2.threshold(crop, 0, 255, cv2.THRESH_BINARY_INV | cv2.THRESH_OTSU)
    adapt_bin = cv2.adaptiveThreshold(
        crop, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 15, 6
    )
    bin_crop = cv2.bitwise_and(otsu_bin, adapt_bin)
    coords = np.column_stack(np.where(bin_crop > 0))
    if len(coords) >= 16:
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = -(90 + angle)
        else:
            angle = -angle
        if abs(angle) > 22.0:
            return AnprResult(
                readable=False,
                display_text="Number plate not readable.",
                masked_plate="Number plate not readable.",
                privacy_token=None,
                confidence=0.0,
                bbox=(round(x / w, 4), round(y / h, 4), round(bw / w, 4), round(bh / h, 4)),
                reason="Unreadable Plate — severe skew distortion",
            )
        if abs(angle) > 1.5:
            center = (bw / 2.0, bh / 2.0)
            rot_m = cv2.getRotationMatrix2D(center, angle, 1.0)
            bin_crop = cv2.warpAffine(
                bin_crop, rot_m, (bw, bh), flags=cv2.INTER_NEAREST, borderMode=cv2.BORDER_CONSTANT
            )

    col_sums = np.sum(bin_crop > 0, axis=0)

    spans: List[Tuple[int, int]] = []
    in_span = False
    start = 0
    for cx in range(len(col_sums)):
        if col_sums[cx] >= max(2, int(bh * 0.16)) and not in_span:
            in_span = True
            start = cx
        elif col_sums[cx] < max(2, int(bh * 0.16)) and in_span:
            in_span = False
            span_w = cx - start
            if 2 <= span_w <= int(bh * 1.45):
                spans.append((start, cx - 1))
    if in_span and 2 <= len(col_sums) - start <= int(bh * 1.45):
        spans.append((start, len(col_sums) - 1))

    bitmaps: List[List[int]] = []
    for sx, ex in spans:
        char_patch = bin_crop[:, sx : ex + 1]
        resized = cv2.resize(char_patch, (5, 7), interpolation=cv2.INTER_NEAREST)
        bitmaps.append([1 if px > 127 else 0 for px in resized.flatten()])

    res = recognize_character_bitmaps(bitmaps)
    res.bbox = (round(x / w, 4), round(y / h, 4), round(bw / w, 4), round(bh / h, 4))
    return res
