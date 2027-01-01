import importlib.util
import logging
import os
import time
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker, declarative_base

logger = logging.getLogger(__name__)


def _parse_positive_int(env_name: str, default: int) -> int:
    raw = (os.getenv(env_name) or "").strip()
    if not raw:
        return default
    try:
        parsed = int(raw)
        return parsed if parsed > 0 else default
    except ValueError:
        return default

# Load environment variables from backend/.env regardless of working directory
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BASE_DIR, ".env"))
load_dotenv()

DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip()

if not DATABASE_URL:
    DATABASE_URL = f"sqlite:///{os.path.join(BASE_DIR, 'cyberscope.db')}"
    logger.warning(
        "DATABASE_URL is not set in backend/.env; falling back to local SQLite at %s",
        DATABASE_URL,
    )

# SQLAlchemy 2.1 defaults postgresql:// to psycopg3; switch to psycopg2 if only psycopg2-binary is installed
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = "postgresql://" + DATABASE_URL[len("postgres://") :]

if DATABASE_URL.startswith("postgresql://") and importlib.util.find_spec("psycopg") is None:
    if importlib.util.find_spec("psycopg2") is not None:
        DATABASE_URL = "postgresql+psycopg2://" + DATABASE_URL[len("postgresql://") :]

DB_CONNECT_TIMEOUT = _parse_positive_int("DB_CONNECT_TIMEOUT", 30)
DB_STARTUP_RETRIES = _parse_positive_int("DB_STARTUP_RETRIES", 3)

# Configure engine options (SQLite needs check_same_thread=False for FastAPI)
if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False},
    )
else:
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=300,
        connect_args={"connect_timeout": DB_CONNECT_TIMEOUT},
    )

# Create database sessions
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

# Base class for database models
Base = declarative_base()


def init_db_with_retry(
    metadata,
    bind_engine=engine,
    max_attempts: int = DB_STARTUP_RETRIES,
    retry_delay_seconds: float = 2.0,
) -> None:
    """Create missing tables with retries for transient database wake-up or network delays."""
    attempts = max(1, max_attempts)
    for attempt in range(1, attempts + 1):
        try:
            metadata.create_all(bind=bind_engine)
            return
        except OperationalError as exc:
            if attempt >= attempts:
                logger.error(
                    "Database initialization failed after %d attempt(s). "
                    "Verify DATABASE_URL, network connectivity, and outbound port 5432 access: %s",
                    attempts,
                    exc,
                )
                raise
            wait_seconds = retry_delay_seconds * attempt
            logger.warning(
                "Database connection attempt %d/%d failed (%s). Retrying in %.1fs...",
                attempt,
                attempts,
                exc,
                wait_seconds,
            )
            time.sleep(wait_seconds)


# Dependency for database sessions
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_schema_migrations() -> None:
    """Safely apply idempotent additive column migrations on existing databases."""
    additive_columns = [
        ("cs_user_access", "company_name", "VARCHAR(150)"),
        ("cs_external_sources", "created_by_user_id", "INTEGER"),
        ("cs_external_sources", "oauth_token_id", "INTEGER"),
        ("cs_external_sources", "drive_item_id", "VARCHAR(255)"),
        ("cs_external_sources", "drive_item_kind", "VARCHAR(30)"),
        ("cs_findings", "resolved_by_user_id", "INTEGER"),
        ("cs_findings", "resolved_at", "TIMESTAMP WITH TIME ZONE"),
        ("cs_ingestion_uploads", "telemetry_source_id", "INTEGER"),
    ]
    with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            for table, col, sql_type in additive_columns:
                cols = {
                    row[1]
                    for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()
                }
                if cols and col not in cols:
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {sql_type}"))
        else:
            for table, col, sql_type in additive_columns:
                conn.execute(
                    text(
                        f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {col} {sql_type}"
                    )
                )
