import asyncio
from contextlib import asynccontextmanager
import os

from dotenv import load_dotenv
import jwt
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.access import router as access_router
from app.analysis import router as analysis_router
from app.auth import decode_access_token, router as auth_router
from app.database import Base, SessionLocal, engine, ensure_schema_migrations
from app.ingestion import router as ingestion_router, run_due_automated_syncs
from app.models import (  # noqa: F401 - ensures all tables are registered
    ExternalDriveSource,
    IngestionUpload,
    RefreshToken,
    SecurityReport,
    SystemSetting,
    TelemetryBucket,
    TelemetryFinding,
    User,
    UserAccess,
)
from app.rbac import ensure_primary_super_admin
from app.reports import router as reports_router

# Load environment variables from backend/.env regardless of working directory
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BASE_DIR, ".env"))
load_dotenv()

# Non-destructive: creates missing tables only, never drops or alters existing tables
Base.metadata.create_all(bind=engine)
ensure_schema_migrations()


async def _automated_drive_sync_loop():
    """Periodically poll enabled external drives/sheets and ingest due telemetry batches."""
    while True:
        await asyncio.sleep(60)
        db = SessionLocal()
        try:
            await asyncio.to_thread(run_due_automated_syncs, db)
        except Exception:
            pass
        finally:
            db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db = SessionLocal()
    try:
        ensure_primary_super_admin(db)
    finally:
        db.close()

    sync_task = asyncio.create_task(_automated_drive_sync_loop())
    try:
        yield
    finally:
        sync_task.cancel()
        try:
            await sync_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="CyberScope API",
    description="Security Telemetry Health & Visibility Analytics",
    version="1.0.0",
    lifespan=lifespan,
)

PUBLIC_PATHS = {
    "/",
    "/test-db",
    "/test-tables",
    "/docs",
    "/redoc",
    "/openapi.json",
    "/api/auth/register",
    "/api/auth/login",
    "/api/auth/refresh",
    "/api/auth/logout",
    "/api/auth/forgot-password",
    "/api/auth/verify-reset-otp",
    "/api/auth/reset-password",
    "/api/auth/verify-email",
    "/api/auth/verify-email/preview",
}


@app.middleware("http")
async def jwt_auth_middleware(request: Request, call_next):
    """Verify JWT Bearer token for protected /api routes."""
    path = request.url.path

    # Allow preflight requests and public routes without a token
    if request.method == "OPTIONS" or path in PUBLIC_PATHS or not path.startswith("/api/"):
        return await call_next(request)

    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return JSONResponse(
            status_code=401,
            content={"detail": "Authorization token is missing."},
        )

    token = auth_header.split(" ", 1)[1].strip()
    try:
        payload = decode_access_token(token)
        if payload.get("purpose") or payload.get("token_type") == "refresh":
            raise jwt.InvalidTokenError("Invalid authentication token scope.")
        request.state.user = {
            "id": int(payload["sub"]),
            "email": payload["email"],
            "full_name": payload["full_name"],
            "remember_me": bool(payload.get("remember_me", False)),
        }
    except jwt.ExpiredSignatureError:
        return JSONResponse(
            status_code=401,
            content={"detail": "Token has expired. Please log in again."},
        )
    except (jwt.InvalidTokenError, KeyError, ValueError):
        return JSONResponse(
            status_code=401,
            content={"detail": "Invalid authentication token."},
        )

    return await call_next(request)


# Configure CORS origins from environment variables (with local dev port support)
raw_cors_origins = os.getenv("CORS_ORIGINS", "")
configured_origins = [
    origin.strip() for origin in raw_cors_origins.split(",") if origin.strip()
]
default_dev_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
]
allowed_origins = list(dict.fromkeys(configured_origins or default_dev_origins))
cors_origin_regex = os.getenv(
    "CORS_ORIGIN_REGEX",
    r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
)

# Register CORS after JWT middleware so error responses also include CORS headers
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=cors_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "X-Report-Id"],
)

app.include_router(auth_router)
app.include_router(access_router)
app.include_router(ingestion_router)
app.include_router(analysis_router)
app.include_router(reports_router)


@app.get("/")
def home():
    return {
        "message": "Welcome to CyberScope API",
        "status": "Backend is running",
    }


@app.get("/test-db")
def test_database():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "success",
            "message": "Database connected successfully!",
        }

    except Exception as e:
        return {
            "status": "error",
            "message": str(e),
        }


@app.get("/test-tables")
def test_tables():
    try:
        with engine.connect() as connection:
            if engine.dialect.name == "sqlite":
                result = connection.execute(
                    text("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
                )
            else:
                result = connection.execute(
                    text(
                        """
                        SELECT table_name
                        FROM information_schema.tables
                        WHERE table_schema = 'public'
                        ORDER BY table_name
                        """
                    )
                )

            tables = [row[0] for row in result]

        return {
            "status": "success",
            "table_count": len(tables),
            "tables": tables,
        }

    except Exception as e:
        return {
            "status": "error",
            "message": str(e),
        }
