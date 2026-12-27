from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from app.database import Base


class ExternalDriveSource(Base):
    """Stores multiple external Google Drive, Google Sheets, and feed connections."""

    __tablename__ = "cs_external_sources"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=False, index=True)
    created_by_user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=True, index=True)
    name = Column(String(150), nullable=False)
    provider = Column(String(40), nullable=False, default="google_drive")
    source_target = Column(Text, nullable=False)
    file_name = Column(String(255), nullable=True)
    auto_sync_enabled = Column(Boolean, nullable=False, default=False)
    sync_interval_minutes = Column(Integer, nullable=False, default=15)
    last_sync_status = Column(String(40), nullable=False, default="Never Synced")
    last_sync_message = Column(Text, nullable=True)
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
