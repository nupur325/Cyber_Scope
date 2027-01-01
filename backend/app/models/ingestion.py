from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from app.database import Base


class IngestionUpload(Base):
    __tablename__ = "cs_ingestion_uploads"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=False, index=True)
    file_name = Column(String(255), nullable=False)
    file_format = Column(String(10), nullable=False)
    file_size_bytes = Column(Integer, nullable=False, default=0)
    source_type = Column(String(50), nullable=False, default="Manual Upload")
    folder_name = Column(String(255), nullable=True)
    total_records = Column(Integer, nullable=False, default=0)
    records_accepted = Column(Integer, nullable=False, default=0)
    records_rejected = Column(Integer, nullable=False, default=0)
    status = Column(String(30), nullable=False, default="Processed")
    validation_summary = Column(Text, nullable=True)
    telemetry_source_id = Column(
        Integer,
        ForeignKey("cs_telemetry_sources.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
