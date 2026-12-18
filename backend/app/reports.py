"""Report archiving, upload, and download APIs backed by cs_reports."""

import json
import os
import re

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.report import SecurityReport
from app.models.user import User
from app.rbac import (
    get_actor_user_id,
    get_or_create_user_access,
    get_visible_user_ids,
    normalize_permissions,
    require_permission,
)

MAX_REPORT_BYTES = 10 * 1024 * 1024  # 10 MB safety limit
ALLOWED_FORMATS = {
    "HTML": "text/html; charset=utf-8",
    "CSV": "text/csv; charset=utf-8",
    "JSON": "application/json; charset=utf-8",
}

router = APIRouter(prefix="/api/reports", tags=["Reports"])


def _safe_filename(name: str, fallback_ext: str = "html") -> str:
    base = os.path.basename((name or "").strip()) or f"cyberscope-report.{fallback_ext}"
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    if not cleaned:
        cleaned = f"cyberscope-report.{fallback_ext}"
    if "." not in cleaned:
        cleaned = f"{cleaned}.{fallback_ext}"
    return cleaned[:160]


def _serialize_report(item: SecurityReport, owner_map: dict[int, User]) -> dict:
    owner = owner_map.get(item.user_id)
    snapshot = {}
    if item.metrics_snapshot:
        try:
            snapshot = json.loads(item.metrics_snapshot)
        except json.JSONDecodeError:
            snapshot = {}

    return {
        "id": item.id,
        "user_id": item.user_id,
        "created_by_name": owner.full_name if owner else "CyberScope User",
        "created_by_email": owner.email if owner else "",
        "report_title": item.report_title,
        "scope": item.scope,
        "report_format": item.report_format,
        "time_range": item.time_range,
        "target_path": item.target_path,
        "source_mode": item.source_mode,
        "file_size_bytes": item.file_size_bytes,
        "content_mime": item.content_mime,
        "metrics_snapshot": snapshot,
        "generated_at": item.generated_at.isoformat() if item.generated_at else None,
        "download_url": f"/api/reports/{item.id}/download",
    }


def _save_report_record(
    *,
    db: Session,
    user_id: int,
    report_title: str,
    scope: str,
    report_format: str,
    time_range: str,
    target_path: str,
    source_mode: str,
    file_bytes: bytes,
    metrics_snapshot: str | None = None,
) -> SecurityReport:
    if len(file_bytes) == 0:
        raise HTTPException(status_code=400, detail="Report file cannot be empty.")
    if len(file_bytes) > MAX_REPORT_BYTES:
        raise HTTPException(status_code=400, detail="Report exceeds maximum 10 MB size limit.")

    fmt = report_format.strip().upper()
    if fmt not in ALLOWED_FORMATS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported report format. Use Interactive HTML, CSV, or JSON.",
        )

    rec = SecurityReport(
        user_id=user_id,
        report_title=(report_title or "CyberScope Security Report").strip()[:200],
        scope=(scope or "All Registered Sources").strip()[:140],
        report_format=fmt,
        time_range=(time_range or "7d").strip()[:16],
        target_path=_safe_filename(target_path, fallback_ext=fmt.lower()),
        source_mode=source_mode,
        file_size_bytes=len(file_bytes),
        metrics_snapshot=metrics_snapshot,
        content_mime=ALLOWED_FORMATS[fmt],
        file_bytes=file_bytes,
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return rec


@router.get("")
def list_reports(request: Request, db: Session = Depends(get_db)):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)
    visible_ids = get_visible_user_ids(actor_id, db)

    query = db.query(SecurityReport)
    if visible_ids is not None:
        query = query.filter(SecurityReport.user_id.in_(visible_ids))

    rows = (
        query.order_by(SecurityReport.generated_at.desc(), SecurityReport.id.desc())
        .limit(100)
        .all()
    )
    user_ids = {r.user_id for r in rows}
    users = db.query(User).filter(User.id.in_(user_ids)).all() if user_ids else []
    owner_map = {u.id: u for u in users}

    return {
        "reports": [_serialize_report(r, owner_map) for r in rows],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def archive_generated_report(
    request: Request,
    file: UploadFile = File(...),
    report_title: str = Form(...),
    scope: str = Form("Last 7 days - All sources"),
    report_format: str = Form("HTML"),
    time_range: str = Form("7d"),
    target_path: str = Form(""),
    metrics_snapshot: str = Form(""),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)

    raw_bytes = await file.read()
    chosen_path = (target_path or file.filename or "cyberscope-report.html").strip()
    rec = _save_report_record(
        db=db,
        user_id=actor_id,
        report_title=report_title,
        scope=scope,
        report_format=report_format,
        time_range=time_range,
        target_path=chosen_path,
        source_mode="Generated",
        file_bytes=raw_bytes,
        metrics_snapshot=metrics_snapshot or None,
    )
    actor = db.query(User).filter(User.id == actor_id).first()
    return {
        "message": "Report archived in CyberScope Reports History.",
        "report": _serialize_report(rec, {actor_id: actor} if actor else {}),
    }


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_external_report(
    request: Request,
    file: UploadFile = File(...),
    report_title: str = Form(""),
    scope: str = Form("Uploaded Security Report"),
    target_path: str = Form(""),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)

    raw_bytes = await file.read()
    orig_name = (file.filename or target_path or "uploaded-report.html").strip()
    ext = os.path.splitext(orig_name)[1].lstrip(".").upper()
    if ext == "HTM":
        ext = "HTML"
    if ext not in ALLOWED_FORMATS:
        raise HTTPException(
            status_code=400,
            detail="Only Interactive HTML (.html), CSV, or JSON report files are supported.",
        )

    resolved_title = (report_title or os.path.splitext(os.path.basename(orig_name))[0]).strip()
    rec = _save_report_record(
        db=db,
        user_id=actor_id,
        report_title=resolved_title or "Uploaded Security Report",
        scope=scope,
        report_format=ext,
        time_range="custom",
        target_path=target_path or orig_name,
        source_mode="Uploaded",
        file_bytes=raw_bytes,
    )
    actor = db.query(User).filter(User.id == actor_id).first()
    return {
        "message": f"Report '{rec.report_title}' uploaded successfully.",
        "report": _serialize_report(rec, {actor_id: actor} if actor else {}),
    }


@router.get("/{report_id}/download")
def download_report(
    report_id: int,
    request: Request,
    inline: int = Query(0),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)
    visible_ids = get_visible_user_ids(actor_id, db)

    rec = db.query(SecurityReport).filter(SecurityReport.id == report_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Report not found.")
    if visible_ids is not None and rec.user_id not in visible_ids:
        raise HTTPException(status_code=403, detail="Access denied for this report.")

    disposition = "inline" if inline else "attachment"
    safe_name = _safe_filename(rec.target_path, fallback_ext=rec.report_format.lower())
    return Response(
        content=rec.file_bytes,
        media_type=rec.content_mime,
        headers={"Content-Disposition": f'{disposition}; filename="{safe_name}"'},
    )


@router.delete("/{report_id}")
def delete_report(
    report_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    access = get_or_create_user_access(actor, db)
    require_permission(actor_id, "view_logs", db)

    rec = db.query(SecurityReport).filter(SecurityReport.id == report_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Report not found.")

    visible_ids = get_visible_user_ids(actor_id, db)
    if visible_ids is not None and rec.user_id not in visible_ids:
        raise HTTPException(status_code=403, detail="Access denied for this report.")

    perms = normalize_permissions(access.permissions, access.role)
    if access.role == "employee" and not perms.get("admin_control") and rec.user_id != actor_id:
        raise HTTPException(
            status_code=403,
            detail="Only the creator or workspace admin can delete this report.",
        )

    db.delete(rec)
    db.commit()
    return {"message": "Report deleted."}
    
