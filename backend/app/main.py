
from fastapi import FastAPI
from sqlalchemy import text
from app.database import engine

app = FastAPI(
    title="CyberScope API",
    description="Security Telemetry Health & Visibility Analytics",
    version="1.0.0"
)


@app.get("/")
def home():
    return {
        "message": "Welcome to CyberScope API",
        "status": "Backend is running"
    }


@app.get("/test-db")
def test_database():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "success",
            "message": "PostgreSQL connected successfully!"
        }

    except Exception as e:
        return {
            "status": "error",
            "message": str(e)
        }

@app.get("/test-tables")
def test_tables():
    try:
        with engine.connect() as connection:
            result = connection.execute(
                text("""
                    SELECT table_name
                    FROM information_schema.tables
                    WHERE table_schema = 'public'
                    ORDER BY table_name
                """)
            )

            tables = [row[0] for row in result]

        return {
            "status": "success",
            "table_count": len(tables),
            "tables": tables
        }

    except Exception as e:
        return {
            "status": "error",
            "message": str(e)
        }
