# VisionDrive AI

**Real-Time Camera-Based Physical World Intelligence System**

> **Safety & Research Disclaimer:** VisionDrive AI is designed for research, engineering education, and controlled experimentation only. It is **not** a certified collision-avoidance system and must never be used to directly control a real vehicle.

## Current Progress: Stage 1 — Project Setup & Modular Architecture

Stage 1 establishes the production folder layout, FastAPI application factory, typed environment configuration, structured logging, global JSON exception handling, honest `GET /api/v1/health` readiness endpoint, and automated unit + API integration tests.

### Quick Start (Windows PowerShell)

```powershell
cd visiondrive-ai\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### Verify with Pytest

```powershell
pytest
```
