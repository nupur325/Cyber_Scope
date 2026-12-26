from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from app.database import Base


class UserAccess(Base):
    """Stores 3-tier role hierarchy (super_admin -> admin -> employee) and permissions."""

    __tablename__ = "cs_user_access"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("cs_users.id"), unique=True, nullable=False, index=True)
    role = Column(String(30), nullable=False, default="admin")
    company_name = Column(String(150), nullable=True)
    created_by_user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=True, index=True)
    permissions = Column(
        Text,
        nullable=False,
        default='{"view_logs": true, "edit_logs": false, "admin_control": false}',
    )
    email_confirmed = Column(Boolean, nullable=False, default=True)
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class SystemSetting(Base):
    """Stores global CyberScope configuration flags controlled by Super Admin."""

    __tablename__ = "cs_system_settings"

    id = Column(Integer, primary_key=True, index=True)
    setting_key = Column(String(100), unique=True, nullable=False, index=True)
    setting_value = Column(String(255), nullable=False)
    updated_by_user_id = Column(Integer, ForeignKey("cs_users.id"), nullable=True)
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class RefreshToken(Base):
    """Stores hashed refresh tokens for rotation, logout, and revocation."""

    __tablename__ = "cs_refresh_tokens"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    token_jti = Column(String(64), unique=True, nullable=False, index=True)
    token_hash = Column(String(64), unique=True, nullable=False, index=True)
    remember_me = Column(Boolean, nullable=False, default=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class WorkspaceShare(Base):
    """Grants one employee read-only visibility into another employee's work inside the same company."""

    __tablename__ = "cs_workspace_shares"
    __table_args__ = (
        UniqueConstraint("source_user_id", "viewer_user_id", name="uq_cs_workspace_share_pair"),
    )

    id = Column(Integer, primary_key=True, index=True)
    owner_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_user_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    viewer_user_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    granted_by_user_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
