from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.analysis import TelemetryFinding
from app.models.ingestion import IngestionUpload
from app.models.telemetry_source import TelemetrySource
from app.models.user import User
from app.rbac import get_visible_user_ids, get_workspace_owner_id, require_permission

router = APIRouter(prefix="/api/sources", tags=["Telemetry Sources"])

ALLOWED_CATEGORIES = {"Firewall", "Server", "Endpoint", "Auth System", "Cloud", "Other"}
ALLOWED_INTERVALS = {5, 10, 15, 30, 60, 360, 1440}


class TelemetrySourceCreateRequest(BaseModel):
    name: str
    category: str = "Firewall"
    endpoint: str
    expected_interval_minutes: int = 15
    notes: Optional[str] = None


class TelemetrySourceUpdateRequest(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    endpoint: Optional[str] = None
    expected_interval_minutes: Optional[int] = None
    notes: Optional[str] = None


class LinkUploadRequest(BaseModel):
    upload_id: int


def _actor_id(request: Request) -> int:
    user = getattr(request.state, "user", None)
    if not user or "id" not in user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated.")
    return int(user["id"])


def _normalize_category(raw: str) -> str:
    val = (raw or "Firewall").strip()
    if val in ALLOWED_CATEGORIES:
        return val
    return "Other"


def _normalize_interval(minutes: int) -> int:
    val = int(minutes or 15)
    if val < 1 or val > 10080:
        raise HTTPException(status_code=400, detail="Expected interval must be between 1 and 10080 minutes.")
    if val in ALLOWED_INTERVALS:
        return val
    return val


def _format_interval_label(minutes: int) -> str:
    if minutes == 1440:
        return "Daily"
    if minutes % 60 == 0:
        hrs = minutes // 60
        return "Hourly" if hrs == 1 else f"Every {hrs} hr"
    return f"Every {minutes} min"


def _compute_source_status(
    *,
    uploads_count: int,
    last_seen_at: Optional[datetime],
    expected_interval_minutes: int,
    completeness_pct: float,
    critical_issues: int,
    now: datetime,
) -> str:
    if uploads_count == 0 or last_seen_at is None:
        return "Awaiting Logs"
    seen = last_seen_at if last_seen_at.tzinfo else last_seen_at.replace(tzinfo=timezone.utc)
    if (now - seen) > timedelta(minutes=max(1, expected_interval_minutes)):
        return "Stopped reporting"
    if critical_issues > 0 or completeness_pct < 80.0:
        return "Degraded"
    return "Active"


def _serialize_source(
    src: TelemetrySource,
    linked_uploads: list[IngestionUpload],
    open_findings: list[TelemetryFinding],
    user_map: dict[int, User],
    now: datetime,
) -> dict:
    uploads_count = len(linked_uploads)
    total_records = sum(int(u.total_records or 0) for u in linked_uploads)
    accepted_records = sum(int(u.records_accepted or 0) for u in linked_uploads)
    rejected_records = sum(int(u.records_rejected or 0) for u in linked_uploads)
    completeness_pct = round((accepted_records / total_records) * 100.0, 1) if total_records > 0 else 0.0

    last_seen_at: Optional[datetime] = None
    if linked_uploads:
        latest_upload = max(
            linked_uploads,
            key=lambda u: (u.created_at if u.created_at else datetime.min.replace(tzinfo=timezone.utc)),
        )
        last_seen_at = latest_upload.created_at

    open_issues = len(open_findings)
    critical_issues = sum(1 for f in open_findings if f.severity == "Critical")
    computed_status = _compute_source_status(
        uploads_count=uploads_count,
        last_seen_at=last_seen_at,
        expected_interval_minutes=int(src.expected_interval_minutes or 15),
        completeness_pct=completeness_pct,
        critical_issues=critical_issues,
        now=now,
    )

    creator = user_map.get(src.created_by_user_id) if src.created_by_user_id else None
    return {
        "id": src.id,
        "owner_id": src.owner_id,
        "name": src.name,
        "category": src.category,
        "endpoint": src.endpoint,
        "expected_interval_minutes": int(src.expected_interval_minutes or 15),
        "expected_interval_label": _format_interval_label(int(src.expected_interval_minutes or 15)),
        "notes": src.notes or "",
        "status": computed_status,
        "uploads_count": uploads_count,
        "total_records": total_records,
        "accepted_records": accepted_records,
        "rejected_records": rejected_records,
        "completeness_pct": completeness_pct,
        "open_issues": open_issues,
        "critical_issues": critical_issues,
        "last_seen_at": last_seen_at.isoformat() if last_seen_at else None,
        "created_by_name": creator.full_name if creator else "",
        "linked_uploads": [
            {
                "id": u.id,
                "file_name": u.file_name,
                "total_records": int(u.total_records or 0),
                "records_rejected": int(u.records_rejected or 0),
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in sorted(
                linked_uploads,
                key=lambda x: (x.created_at if x.created_at else datetime.min.replace(tzinfo=timezone.utc)),
                reverse=True,
            )[:10]
        ],
        "created_at": src.created_at.isoformat() if src.created_at else None,
        "updated_at": src.updated_at.isoformat() if src.updated_at else None,
    }


def _get_workspace_source_or_404(source_id: int, owner_id: int, db: Session) -> TelemetrySource:
    src = (
        db.query(TelemetrySource)
        .filter(TelemetrySource.id == source_id, TelemetrySource.owner_id == owner_id)
        .first()
    )
    if not src:
        raise HTTPException(status_code=404, detail="Telemetry source not found.")
    return src


@router.get("")
def list_telemetry_sources(request: Request, db: Session = Depends(get_db)):
    actor_id = _actor_id(request)
    require_permission(actor_id, "view_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)
    visible_ids = get_visible_user_ids(actor_id, db)

    sources = (
        db.query(TelemetrySource)
        .filter(TelemetrySource.owner_id == owner_id)
        .order_by(TelemetrySource.created_at.desc(), TelemetrySource.id.desc())
        .all()
    )
    all_visible_uploads = (
        db.query(IngestionUpload)
        .filter(IngestionUpload.user_id.in_(visible_ids))
        .all()
    ) if visible_ids else []

    uploads_by_source: dict[int, list[IngestionUpload]] = {}
    unlinked_uploads_count = 0
    upload_to_source: dict[int, int] = {}
    for u in all_visible_uploads:
        if u.telemetry_source_id is not None:
            uploads_by_source.setdefault(u.telemetry_source_id, []).append(u)
            upload_to_source[u.id] = u.telemetry_source_id
        else:
            unlinked_uploads_count += 1

    linked_upload_ids = list(upload_to_source.keys())
    findings_rows = (
        db.query(TelemetryFinding)
        .filter(
            TelemetryFinding.owner_id == owner_id,
            TelemetryFinding.status == "Open",
            TelemetryFinding.upload_id.in_(linked_upload_ids),
        )
        .all()
    ) if linked_upload_ids else []

    findings_by_source: dict[int, list[TelemetryFinding]] = {}
    for f in findings_rows:
        src_id = upload_to_source.get(f.upload_id)
        if src_id is not None:
            findings_by_source.setdefault(src_id, []).append(f)

    creator_ids = {s.created_by_user_id for s in sources if s.created_by_user_id}
    users = db.query(User).filter(User.id.in_(creator_ids)).all() if creator_ids else []
    user_map = {u.id: u for u in users}

    now = datetime.now(timezone.utc)
    serialized = [
        _serialize_source(
            src,
            uploads_by_source.get(src.id, []),
            findings_by_source.get(src.id, []),
            user_map,
            now,
        )
        for src in sources
    ]

    summary = {
        "total": len(serialized),
        "active": sum(1 for s in serialized if s["status"] == "Active"),
        "silent": sum(1 for s in serialized if s["status"] == "Stopped reporting"),
        "degraded": sum(1 for s in serialized if s["status"] == "Degraded"),
        "awaiting": sum(1 for s in serialized if s["status"] == "Awaiting Logs"),
        "unlinked_uploads": unlinked_uploads_count,
    }
    return {"sources": serialized, "summary": summary}


@router.get("/unlinked-uploads")
def list_unlinked_uploads(request: Request, db: Session = Depends(get_db)):
    actor_id = _actor_id(request)
    require_permission(actor_id, "view_logs", db)
    visible_ids = get_visible_user_ids(actor_id, db)

    uploads = (
        db.query(IngestionUpload)
        .filter(
            IngestionUpload.user_id.in_(visible_ids),
            IngestionUpload.telemetry_source_id.is_(None),
        )
        .order_by(IngestionUpload.created_at.desc(), IngestionUpload.id.desc())
        .all()
    ) if visible_ids else []

    return {
        "uploads": [
            {
                "id": u.id,
                "file_name": u.file_name,
                "source_type": u.source_type,
                "total_records": int(u.total_records or 0),
                "records_rejected": int(u.records_rejected or 0),
                "created_at": u.created_at.isoformat() if u.created_at else None,
            }
            for u in uploads
        ]
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_telemetry_source(
    payload: TelemetrySourceCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = _actor_id(request)
    require_permission(actor_id, "edit_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)

    name = (payload.name or "").strip()
    endpoint = (payload.endpoint or "").strip()
    if not name or not endpoint:
        raise HTTPException(status_code=400, detail="Source name and host/IP identifier are required.")

    existing = (
        db.query(TelemetrySource)
        .filter(TelemetrySource.owner_id == owner_id)
        .all()
    )
    if any(s.name.lower() == name.lower() for s in existing):
        raise HTTPException(status_code=409, detail=f"A telemetry source named '{name}' already exists.")

    src = TelemetrySource(
        owner_id=owner_id,
        created_by_user_id=actor_id,
        name=name[:150],
        category=_normalize_category(payload.category),
        endpoint=endpoint[:255],
        expected_interval_minutes=_normalize_interval(payload.expected_interval_minutes),
        notes=(payload.notes or "").strip()[:1000] or None,
    )
    db.add(src)
    db.commit()
    db.refresh(src)

    creator = db.query(User).filter(User.id == actor_id).first()
    user_map = {creator.id: creator} if creator else {}
    return {
        "message": f"Telemetry source '{src.name}' registered.",
        "source": _serialize_source(src, [], [], user_map, datetime.now(timezone.utc)),
    }


@router.patch("/{source_id}")
def update_telemetry_source(
    source_id: int,
    payload: TelemetrySourceUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = _actor_id(request)
    require_permission(actor_id, "edit_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)
    src = _get_workspace_source_or_404(source_id, owner_id, db)

    if payload.name is not None:
        new_name = payload.name.strip()
        if not new_name:
            raise HTTPException(status_code=400, detail="Source name cannot be empty.")
        conflict = (
            db.query(TelemetrySource)
            .filter(TelemetrySource.owner_id == owner_id, TelemetrySource.id != src.id)
            .all()
        )
        if any(s.name.lower() == new_name.lower() for s in conflict):
            raise HTTPException(status_code=409, detail=f"A telemetry source named '{new_name}' already exists.")
        src.name = new_name[:150]
    if payload.category is not None:
        src.category = _normalize_category(payload.category)
    if payload.endpoint is not None:
        ep = payload.endpoint.strip()
        if not ep:
            raise HTTPException(status_code=400, detail="Host/IP identifier cannot be empty.")
        src.endpoint = ep[:255]
    if payload.expected_interval_minutes is not None:
        src.expected_interval_minutes = _normalize_interval(payload.expected_interval_minutes)
    if payload.notes is not None:
        src.notes = payload.notes.strip()[:1000] or None

    src.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(src)

    visible_ids = get_visible_user_ids(actor_id, db)
    linked_uploads = (
        db.query(IngestionUpload)
        .filter(IngestionUpload.telemetry_source_id == src.id, IngestionUpload.user_id.in_(visible_ids))
        .all()
    ) if visible_ids else []
    linked_ids = [u.id for u in linked_uploads]
    open_findings = (
        db.query(TelemetryFinding)
        .filter(
            TelemetryFinding.owner_id == owner_id,
            TelemetryFinding.status == "Open",
            TelemetryFinding.upload_id.in_(linked_ids),
        )
        .all()
    ) if linked_ids else []
    creator = db.query(User).filter(User.id == src.created_by_user_id).first() if src.created_by_user_id else None
    user_map = {creator.id: creator} if creator else {}

    return {
        "message": f"Telemetry source '{src.name}' updated.",
        "source": _serialize_source(src, linked_uploads, open_findings, user_map, datetime.now(timezone.utc)),
    }


@router.post("/{source_id}/link-upload")
def link_upload_to_source(
    source_id: int,
    payload: LinkUploadRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = _actor_id(request)
    require_permission(actor_id, "edit_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)
    visible_ids = get_visible_user_ids(actor_id, db)
    src = _get_workspace_source_or_404(source_id, owner_id, db)

    upload = (
        db.query(IngestionUpload)
        .filter(
            IngestionUpload.id == payload.upload_id,
            IngestionUpload.user_id.in_(visible_ids),
        )
        .first()
    )
    if not upload:
        raise HTTPException(status_code=404, detail="Uploaded file not found in your workspace.")

    upload.telemetry_source_id = src.id
    db.commit()
    return {
        "message": f"Linked '{upload.file_name}' to '{src.name}'.",
        "upload_id": upload.id,
        "telemetry_source_id": src.id,
    }


@router.delete("/{source_id}/unlink-upload/{upload_id}")
def unlink_upload_from_source(
    source_id: int,
    upload_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = _actor_id(request)
    require_permission(actor_id, "edit_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)
    visible_ids = get_visible_user_ids(actor_id, db)
    src = _get_workspace_source_or_404(source_id, owner_id, db)

    upload = (
        db.query(IngestionUpload)
        .filter(
            IngestionUpload.id == upload_id,
            IngestionUpload.telemetry_source_id == src.id,
            IngestionUpload.user_id.in_(visible_ids),
        )
        .first()
    )
    if not upload:
        raise HTTPException(status_code=404, detail="Linked upload not found.")

    upload.telemetry_source_id = None
    db.commit()
    return {"message": f"Unlinked '{upload.file_name}' from '{src.name}'."}


@router.delete("/{source_id}")
def delete_telemetry_source(source_id: int, request: Request, db: Session = Depends(get_db)):
    actor_id = _actor_id(request)
    require_permission(actor_id, "edit_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)
    src = _get_workspace_source_or_404(source_id, owner_id, db)

    # Preserve all historical uploads — only unlink the foreign key
    (
        db.query(IngestionUpload)
        .filter(IngestionUpload.telemetry_source_id == src.id)
        .update({"telemetry_source_id": None}, synchronize_session=False)
    )
    name = src.name
    db.delete(src)
    db.commit()
    return {"message": f"Telemetry source '{name}' removed. Historical uploads were preserved."}
