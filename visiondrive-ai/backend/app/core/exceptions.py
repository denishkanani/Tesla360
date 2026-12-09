"""Domain exception hierarchy and FastAPI JSON error handlers."""

import logging
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger("visiondrive.exceptions")


class VisionDriveError(Exception):
    """Base application exception with deterministic HTTP status and error code."""

    def __init__(
        self,
        message: str,
        *,
        error_code: str = "VISIONDRIVE_ERROR",
        status_code: int = status.HTTP_500_INTERNAL_SERVER_ERROR,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.error_code = error_code
        self.status_code = status_code
        self.details = details or {}


class ModuleNotImplementedStageError(VisionDriveError):
    """Raised when a future-stage module endpoint is called before its stage is built."""

    def __init__(self, module_name: str, planned_stage: int) -> None:
        super().__init__(
            message=(
                f"Module '{module_name}' is not implemented yet. "
                f"Scheduled for Stage {planned_stage}."
            ),
            error_code="STAGE_NOT_IMPLEMENTED",
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            details={"module": module_name, "planned_stage": planned_stage},
        )


def register_exception_handlers(app: FastAPI) -> None:
    """Attach consistent JSON exception handlers to the FastAPI instance."""

    @app.exception_handler(VisionDriveError)
    async def handle_visiondrive_error(
        request: Request, exc: VisionDriveError
    ) -> JSONResponse:
        logger.warning(
            "VisionDriveError [%s] on %s %s: %s",
            exc.error_code,
            request.method,
            request.url.path,
            exc.message,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.error_code,
                    "message": exc.message,
                    "details": exc.details,
                    "path": request.url.path,
                }
            },
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={
                "error": {
                    "code": "REQUEST_VALIDATION_ERROR",
                    "message": "Request payload or query parameters failed validation.",
                    "details": {"issues": exc.errors()},
                    "path": request.url.path,
                }
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "An unexpected internal error occurred.",
                    "details": {},
                    "path": request.url.path,
                }
            },
        )
