"""FastAPI application entry point for VisionDrive AI."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.v1.router import api_v1_router
from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Manage startup and graceful shutdown of VisionDrive AI subsystems."""
    settings: Settings = app.state.settings
    logger = configure_logging(settings.log_level)
    logger.info(
        "Starting %s v%s (env=%s, api_prefix=%s)",
        settings.app_name,
        settings.app_version,
        settings.environment,
        settings.api_v1_prefix,
    )
    # Future stages will initialize hardware camera managers, YOLO weights,
    # and PostgreSQL connection pools cleanly inside this lifespan block.
    yield
    logger.info("Shutting down %s cleanly.", settings.app_name)


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Application factory enabling deterministic unit/integration testing."""
    settings = settings_override or get_settings()
    configure_logging(settings.log_level)

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description=(
            "Real-Time Camera-Based Physical World Intelligence System "
            "(Research & Controlled Experimentation Platform)."
        ),
        debug=settings.debug,
        lifespan=lifespan,
    )
    app.state.settings = settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.include_router(api_v1_router, prefix=settings.api_v1_prefix)

    @app.get("/", tags=["Root"])
    async def root() -> dict[str, str]:
        """Minimal service banner pointing developers to health and OpenAPI docs."""
        return {
            "service": settings.app_name,
            "version": settings.app_version,
            "health": f"{settings.api_v1_prefix}/health",
            "docs": "/docs",
        }

    return app


app = create_app()
