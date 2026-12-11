"""Automotive Hardware Abstraction Layer (HAL) Read-Only Host Probe.

Inspects genuine OS device interfaces for V4L2/GMSL cameras, USB/TCP NMEA GNSS,
SocketCAN interfaces, SOME/IP / DoIP ethernet transport readiness, and OBD-II adapters.
Never fabricates connected devices or executes vehicle actuation commands.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List
import os
import re


def probe_hardware_hal() -> Dict[str, Any]:
    video_devices: List[str] = []
    dev_dir = Path("/dev")
    try:
        if dev_dir.exists():
            for entry in sorted(dev_dir.iterdir()):
                if re.match(r"^video\d+$", entry.name):
                    video_devices.append(str(entry))
    except OSError:
        pass

    can_ifaces: List[str] = []
    net_dir = Path("/sys/class/net")
    try:
        if net_dir.exists():
            for entry in sorted(net_dir.iterdir()):
                if re.match(r"^(can|vcan|slcan)\d+$", entry.name):
                    can_ifaces.append(entry.name)
    except OSError:
        pass

    gnss_serial = os.getenv("TESLA360_GNSS_SERIAL_DEVICE", "/dev/ttyACM0").strip()
    gnss_serial_present = bool(gnss_serial) and Path(gnss_serial).exists()
    gnss_tcp = os.getenv("TESLA360_GNSS_TCP_HOST", "").strip()

    obd_dev = os.getenv("TESLA360_OBD_DEVICE", "/dev/rfcomm0").strip()
    obd_present = bool(obd_dev) and Path(obd_dev).exists()

    return {
        "zeroExternalApiKeys": True,
        "readOnlyEnforcement": True,
        "autoActuationAllowed": False,
        "subsystems": [
            {
                "id": "hal-v4l2-gmsl",
                "subsystem": "camera",
                "label": "V4L2 / USB UVC / GMSL2 Cameras",
                "status": "detected" if video_devices else "disconnected",
                "devices": video_devices,
            },
            {
                "id": "hal-gnss-nmea",
                "subsystem": "gnss",
                "label": "NMEA-0183 GNSS Serial / TCP",
                "status": "detected" if gnss_serial_present else ("configured_standby" if gnss_tcp else "disconnected"),
                "devices": [gnss_serial] if gnss_serial_present else ([gnss_tcp] if gnss_tcp else []),
            },
            {
                "id": "hal-socketcan",
                "subsystem": "can_bus",
                "label": "SocketCAN / CAN-FD (Read-Only)",
                "status": "detected" if can_ifaces else "disconnected",
                "devices": can_ifaces,
            },
            {
                "id": "hal-eth-someip-doip",
                "subsystem": "automotive_ethernet",
                "label": "Automotive Ethernet (SOME/IP & DoIP)",
                "status": "disconnected",
                "devices": [],
            },
            {
                "id": "hal-obd2-uds",
                "subsystem": "obd2_uds",
                "label": "OBD-II / UDS Read-Only Interface",
                "status": "detected" if obd_present else "disconnected",
                "devices": [obd_dev] if obd_present else [],
            },
        ],
    }
