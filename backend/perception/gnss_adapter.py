"""Phase 5 GNSS Hardware Adapter & NMEA-0183 Parser.

Provides deterministic NMEA-0183 ($GPGGA/$GNRMC/$GPVTG) decoding with XOR
checksum validation plus Serial / TCP hardware GNSS adapters that report honest
`disconnected` status whenever physical GNSS hardware is absent.
"""

from __future__ import annotations

import os
import socket
from dataclasses import dataclass
from typing import Dict, Optional


@dataclass
class GnssFix:
    valid: bool
    sentence_type: str
    lat: Optional[float] = None
    lng: Optional[float] = None
    speed_kmh: Optional[float] = None
    heading_deg: Optional[float] = None
    satellites: Optional[int] = None
    hdop: Optional[float] = None
    fix_quality: Optional[int] = None
    utc_time: Optional[str] = None
    error: Optional[str] = None

    def to_dict(self) -> Dict[str, object]:
        return {
            "valid": self.valid,
            "sentenceType": self.sentence_type,
            "lat": self.lat,
            "lng": self.lng,
            "speedKmh": self.speed_kmh,
            "headingDeg": self.heading_deg,
            "satellites": self.satellites,
            "hdop": self.hdop,
            "fixQuality": self.fix_quality,
            "utcTime": self.utc_time,
            "error": self.error,
        }


def verify_nmea_checksum(sentence: str) -> bool:
    s = sentence.strip()
    if not s.startswith("$") or "*" not in s:
        return False
    body, checksum = s[1:].split("*", 1)
    checksum = checksum.strip().upper()
    if len(checksum) != 2:
        return False
    try:
        expected = int(checksum, 16)
    except ValueError:
        return False
    calc = 0
    for ch in body:
        calc ^= ord(ch)
    return calc == expected


def _parse_coord(raw: str, hemi: str, is_lat: bool) -> Optional[float]:
    if not raw or not hemi:
        return None
    deg_digits = 2 if is_lat else 3
    if len(raw) < deg_digits + 2:
        return None
    try:
        deg = float(raw[:deg_digits])
        minutes = float(raw[deg_digits:])
    except ValueError:
        return None
    val = deg + minutes / 60.0
    if hemi in ("S", "W"):
        val = -val
    if is_lat and not (-90.0 <= val <= 90.0):
        return None
    if not is_lat and not (-180.0 <= val <= 180.0):
        return None
    return round(val, 6)


def parse_nmea_sentence(sentence: str) -> GnssFix:
    s = sentence.strip()
    if not verify_nmea_checksum(s):
        return GnssFix(False, "UNKNOWN", error="Invalid or missing NMEA-0183 checksum")

    body = s[1 : s.index("*")]
    fields = body.split(",")
    stype = fields[0].upper()

    if stype.endswith("GGA"):
        fix_q = int(fields[6]) if len(fields) > 6 and fields[6].isdigit() else 0
        sats = int(fields[7]) if len(fields) > 7 and fields[7].isdigit() else None
        try:
            hdop = float(fields[8]) if len(fields) > 8 and fields[8] else None
        except ValueError:
            hdop = None
        lat = _parse_coord(fields[2] if len(fields) > 2 else "", fields[3] if len(fields) > 3 else "", True)
        lng = _parse_coord(fields[4] if len(fields) > 4 else "", fields[5] if len(fields) > 5 else "", False)
        valid = fix_q > 0 and lat is not None and lng is not None
        return GnssFix(
            valid=valid,
            sentence_type=stype,
            lat=lat if valid else None,
            lng=lng if valid else None,
            satellites=sats,
            hdop=hdop,
            fix_quality=fix_q,
            utc_time=fields[1] if len(fields) > 1 and fields[1] else None,
            error=None if valid else "GGA reports no valid GNSS fix",
        )

    if stype.endswith("RMC"):
        status = (fields[2] if len(fields) > 2 else "").upper()
        lat = _parse_coord(fields[3] if len(fields) > 3 else "", fields[4] if len(fields) > 4 else "", True)
        lng = _parse_coord(fields[5] if len(fields) > 5 else "", fields[6] if len(fields) > 6 else "", False)
        try:
            knots = float(fields[7]) if len(fields) > 7 and fields[7] else 0.0
        except ValueError:
            knots = 0.0
        try:
            heading = float(fields[8]) if len(fields) > 8 and fields[8] else None
        except ValueError:
            heading = None
        valid = status == "A" and lat is not None and lng is not None
        return GnssFix(
            valid=valid,
            sentence_type=stype,
            lat=lat if valid else None,
            lng=lng if valid else None,
            speed_kmh=round(knots * 1.852, 1) if valid else None,
            heading_deg=round(heading, 1) if valid and heading is not None else None,
            fix_quality=1 if valid else 0,
            utc_time=fields[1] if len(fields) > 1 and fields[1] else None,
            error=None if valid else "RMC status is V (no valid fix)",
        )

    if stype.endswith("VTG"):
        try:
            heading = float(fields[1]) if len(fields) > 1 and fields[1] else None
            kmh = float(fields[7]) if len(fields) > 7 and fields[7] else None
        except ValueError:
            heading, kmh = None, None
        valid = kmh is not None
        return GnssFix(
            valid=valid,
            sentence_type=stype,
            speed_kmh=round(kmh, 1) if kmh is not None else None,
            heading_deg=round(heading, 1) if heading is not None else None,
            fix_quality=1 if valid else 0,
            error=None if valid else "VTG missing ground speed",
        )

    return GnssFix(False, stype, error=f"Unsupported NMEA sentence {stype}")


class HardwareGnssAdapter:
    """Probes physical NMEA serial device or gpsd TCP stream without fabricating fixes."""

    def __init__(
        self,
        serial_device: Optional[str] = None,
        tcp_host: Optional[str] = None,
        tcp_port: int = 2947,
    ) -> None:
        self.serial_device = serial_device or os.getenv("TESLA360_GNSS_SERIAL_DEVICE", "/dev/ttyACM0")
        self.tcp_host = tcp_host or os.getenv("TESLA360_GNSS_TCP_HOST", "")
        self.tcp_port = int(os.getenv("TESLA360_GNSS_TCP_PORT", str(tcp_port)))

    def probe_status(self) -> Dict[str, object]:
        if os.path.exists(self.serial_device):
            return {
                "connected": False,
                "status": "device_node_present_unpolled",
                "transport": "serial_nmea",
                "device": self.serial_device,
                "reason": "Serial device path exists; configure pyserial daemon to stream live fixes.",
            }
        if self.tcp_host:
            try:
                with socket.create_connection((self.tcp_host, self.tcp_port), timeout=0.6):
                    return {
                        "connected": True,
                        "status": "connected",
                        "transport": "tcp_nmea",
                        "device": f"{self.tcp_host}:{self.tcp_port}",
                        "reason": "GNSS TCP stream reachable",
                    }
            except OSError as exc:
                return {
                    "connected": False,
                    "status": "disconnected",
                    "transport": "tcp_nmea",
                    "device": f"{self.tcp_host}:{self.tcp_port}",
                    "reason": f"GNSS TCP stream unreachable: {exc}",
                }

        return {
            "connected": False,
            "status": "disconnected",
            "transport": "none",
            "device": None,
            "reason": "No physical USB/UART GNSS receiver or NMEA TCP stream detected; use browser geolocation API or manual map pin.",
        }
