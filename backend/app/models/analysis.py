from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text

from app.database import Base


class TelemetryBucket(Base):
    """Stores aggregated time-window telemetry metrics for fast, cheap trend & anomaly charts."""

    __tablename__ = "cs_telemetry_buckets"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    upload_id = Column(
        Integer,
        ForeignKey("cs_ingestion_uploads.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    bucket_time = Column(DateTime(timezone=True), nullable=False, index=True)
    bucket_label = Column(String(40), nullable=False)
    event_count = Column(Integer, nullable=False, default=0)
    missing_cells = Column(Integer, nullable=False, default=0)
    invalid_ts_count = Column(Integer, nullable=False, default=0)
    expected_min = Column(Float, nullable=False, default=0.0)
    expected_max = Column(Float, nullable=False, default=0.0)
    is_anomaly = Column(Boolean, nullable=False, default=False)
    anomaly_type = Column(String(30), nullable=True)  # "drop", "spike", "outlier", or None
    anomaly_score = Column(Float, nullable=False, default=0.0)


class TelemetryFinding(Base):
    """Stores plain-English quality issues, silent sources, and anomalies per company workspace."""

    __tablename__ = "cs_findings"

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    upload_id = Column(
        Integer,
        ForeignKey("cs_ingestion_uploads.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    source_name = Column(String(150), nullable=False, default="Uploaded file")
    category = Column(String(60), nullable=False)
    severity = Column(String(20), nullable=False, default="Medium")
    title = Column(String(200), nullable=False)
    reason = Column(Text, nullable=False)
    recommendation = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="Open")
    resolved_by_user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    detected_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
