"""Structured logging setup for VisionDrive AI."""

import logging
import sys


def configure_logging(level: str = "INFO") -> logging.Logger:
    """Configure root and application loggers with consistent timestamps and severity."""
    numeric_level = getattr(logging, level.upper(), logging.INFO)
    log_format = "%(asctime)s | %(levelname)-8s | %(name)s | %(message)s"

    root_logger = logging.getLogger()
    root_logger.setLevel(numeric_level)

    # Avoid duplicating handlers if uvicorn reloads the application module
    if not root_logger.handlers:
        console_handler = logging.StreamHandler(sys.stdout)
        console_handler.setLevel(numeric_level)
        console_handler.setFormatter(logging.Formatter(log_format, datefmt="%Y-%m-%d %H:%M:%S"))
        root_logger.addHandler(console_handler)
    else:
        for handler in root_logger.handlers:
            handler.setLevel(numeric_level)

    return logging.getLogger("visiondrive")
