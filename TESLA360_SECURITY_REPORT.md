# Tesla360 Security Architecture & Verification Report

## 1. Security Posture Overview
Tesla360 implements defense-in-depth across its Express API gateway, SQLite persistence layer, ANPR privacy pipeline, external traffic proxy, GPS ingestion, and optional Python FastAPI backend.

---

## 2. Implemented Security Controls

### Privacy-Preserving ANPR & Plate Tokenization
- **Server-Side Keyed HMAC-SHA256 (`server/anprSecurity.ts`, `backend/perception/anpr.py`)**: License plate tokens (`hmac-...`) are generated using keyed HMAC-SHA256 rather than unsalted hashes or predictable patterns. Verification uses constant-time comparison (`crypto.timingSafeEqual` / `hmac.compare_digest`) and supports seamless key rotation via `TESLA360_ANPR_HMAC_SECRET_PREVIOUS`. If no environment key is configured, a cryptographically random 32-byte ephemeral key is generated at startup (`crypto.randomBytes(32)` / `secrets.token_bytes(32)`).
- **Ephemeral Client Display Tags (`src/utils/anprEngine.ts`)**: Browser OCR never embeds hashing secrets or deterministic identifiers; local detections emit ephemeral non-secret `anpr-*` tags before server HMAC synchronization.
- **Zero Raw Plate Storage (`server/db.ts`, `server/phaseRoutes.ts`)**: Raw license plate strings and image crops are never written to disk or SQLite. Only `privacy_token` and masked plates (`GJ05**1234`) are logged in `anpr_audit_logs`, and `GET /api/anpr/audit-logs` requires an authenticated session (`401` when unauthenticated).

### Access Control & Record Ownership
- **Scoped Record Ownership Tokens (`server.ts`, `server/anprSecurity.ts`)**: Telemetry drive log, vehicle health report, road quality report, and synthetic CAN incident deletions require either a valid authenticated user session (`Authorization: Bearer ...`) or an HMAC-signed record ownership token (`X-Record-Token`) issued at record creation. Unauthenticated deletion requests receive HTTP `401`.
- **Baseline Seed Protection (`server.ts`)**: Seeded road-quality corridor records (`rq-seed-*`) require administrator role privileges (`role === 'admin'`), returning HTTP `403` otherwise.
- **Strict Admin Authorization (`server/auth.ts`, `server.ts`)**: Password hashing uses `scrypt` with random 16-byte salts and constant-time comparison. Sessions store SHA-256 token digests with automatic expiry pruning. First-run admin claim executes inside an atomic SQLite transaction (`BEGIN IMMEDIATE`).

### HTTP Headers, CORS & Input Validation
- **HTTP Security Headers (`server.ts`, `backend/main.py`)**: Responses enforce `Content-Security-Policy` (`object-src 'none'`, `base-uri 'self'`, strict font/map/image/connect allowlists while preserving embedded preview compatibility), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), geolocation=(self)`, `Strict-Transport-Security` (when HTTPS/production), and `Cache-Control: no-store, max-age=0` on authentication, admin, and ANPR routes.
- **Allowlisted CORS**: Express (`TESLA360_ALLOWED_ORIGINS` / `APP_URL`) and FastAPI (`TESLA360_CORS_ORIGINS`) restrict cross-origin access to explicitly allowlisted origins rather than wildcard defaults in production.
- **Redacted Error Handling & Request Caps**: Express `/api/*` (`512kb` JSON cap) and FastAPI (`/api/anpr/*` `2.5 MB` decoded frame cap) enforce strict coordinate, string, and numeric validation and return sanitized error responses with stack traces and internal paths redacted.

### External Credential Isolation & Deterministic Safety Boundaries
- **Server-Only External Keys (`server/trafficProviders.ts`)**: `HERE_API_KEY` and `TOMTOM_API_KEY` are read exclusively on the server, never serialized into responses or frontend assets.
- **Driver-Approval & Zero Actuation Contract (`server/phaseRoutes.ts`, `src/utils/routeGraphEngine.ts`)**: Route optimization APIs explicitly enforce `requiresDriverApproval: true` and `autoActuationAllowed: false`.
- **Zero AI/ML Models**: Static AST inspection verifies zero neural network or LLM dependencies across runtime modules.

---

## 3. Live Verification Results
- `GET /api/auth/me` returned full CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Cache-Control: no-store, max-age=0` headers.
- `DELETE /api/telemetry/drive-logs/fake-id` without credentials or ownership token returned `401 Unauthorized`.
- `POST /api/telemetry/drive-logs` followed by `DELETE` without `X-Record-Token` returned `401`; with the issued `X-Record-Token` returned `200 OK`.
- `DELETE /api/road-quality/reports/rq-seed-1` without admin privileges returned `403 Forbidden`.
- `GET /api/anpr/audit-logs` without a valid Bearer session returned `401 Unauthorized`.
- `bun audit` confirmed zero high, critical, or moderate vulnerabilities across project dependencies (1 low dev-server advisory scoped to Windows `esbuild`).
