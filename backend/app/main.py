
from fastapi import FastAPI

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
