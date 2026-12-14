from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, Integer, LargeBinary, String, Text
from app.database import Base


class SecurityReport(Base):
    """Stores generated and uploaded CyberScope IT security reports in cs_reports."""

    __tablename__ = "cs_reports"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer,
        ForeignKey("cs_users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    report_title = Column(String(200), nullable=False)
    scope = Column(String(140), nullable=False, default="Last 7 days - All sources")
    report_format = Column(String(16), nullable=False, default="HTML")
    time_range = Column(String(16), nullable=False, default="7d")
    target_path = Column(String(255), nullable=False)
    source_mode = Column(String(30), nullable=False, default="Generated")
    file_size_bytes = Column(Integer, nullable=False, default=0)
    metrics_snapshot = Column(Text, nullable=True)
    content_mime = Column(String(100), nullable=False, default="text/html; charset=utf-8")
    file_bytes = Column(LargeBinary, nullable=False)
    generated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
