from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from app.database import Base


class GoogleOAuthToken(Base):
    """Stores workspace-level Google OAuth 2.0 refresh/access tokens for Drive sync."""

    __tablename__ = "cs_google_oauth_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=False, unique=True, index=True)
    connected_by_user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=True, index=True)
    google_email = Column(String(255), nullable=False)
    access_token = Column(Text, nullable=False)
    refresh_token = Column(Text, nullable=True)
    token_expires_at = Column(DateTime(timezone=True), nullable=True)
    scope = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class ExternalDriveSource(Base):
    """Stores multiple external Google Drive, Google Sheets, and feed connections."""

    __tablename__ = "cs_external_sources"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=False, index=True)
    created_by_user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=True, index=True)
    oauth_token_id = Column(Integer, ForeignKey("cs_google_oauth_tokens.id"), nullable=True, index=True)
    drive_item_id = Column(String(255), nullable=True, index=True)
    drive_item_kind = Column(String(30), nullable=True)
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


class DriveSyncedFile(Base):
    """Tracks synced Google Drive file revisions to avoid duplicate ingestion per folder poll."""

    __tablename__ = "cs_drive_synced_files"

    id = Column(Integer, primary_key=True, index=True)
    external_source_id = Column(Integer, ForeignKey("cs_external_sources.id"), nullable=False, index=True)
    drive_file_id = Column(String(255), nullable=False, index=True)
    drive_file_name = Column(String(255), nullable=False)
    drive_modified_time = Column(String(100), nullable=True)
    upload_id = Column(Integer, ForeignKey("cs_ingestion_uploads.id"), nullable=True, index=True)
    synced_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
