import importlib.util
import logging
import os
from dotenv import load_dotenv
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker, declarative_base

logger = logging.getLogger(__name__)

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
        connect_args={"connect_timeout": 15},
    )

# Create database sessions
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
)

# Base class for database models
Base = declarative_base()


# Dependency for database sessions
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def ensure_schema_migrations() -> None:
    """Safely apply idempotent additive column migrations on existing databases."""
    with engine.begin() as conn:
        if engine.dialect.name == "sqlite":
            cols = {
                row[1]
                for row in conn.execute(text("PRAGMA table_info(cs_user_access)")).fetchall()
            }
            if cols and "company_name" not in cols:
                conn.execute(text("ALTER TABLE cs_user_access ADD COLUMN company_name VARCHAR(150)"))
        else:
            conn.execute(
                text(
                    "ALTER TABLE cs_user_access "
                    "ADD COLUMN IF NOT EXISTS company_name VARCHAR(150)"
                )
            )
