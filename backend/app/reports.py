"""Report generation (Visual PDF & styled Excel), archiving, upload, and download APIs backed by cs_reports."""

from datetime import datetime, timezone
import json
import os
import re
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.analysis import get_analysis_overview
from app.database import get_db
from app.models.ingestion import IngestionUpload
from app.models.report import SecurityReport
from app.models.user import User
from app.rbac import (
    can_modify_user_record,
    get_actor_user_id,
    get_or_create_user_access,
    get_visible_user_ids,
    require_permission,
    resolve_company_name,
)
from app.report_builders import build_excel_report, build_html_report, build_pdf_report

MAX_REPORT_BYTES = 10 * 1024 * 1024  # 10 MB safety limit
ALLOWED_FORMATS = {
    "PDF": "application/pdf",
    "XLSX": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "HTML": "text/html; charset=utf-8",
    "CSV": "text/csv; charset=utf-8",
    "JSON": "application/json; charset=utf-8",
}

router = APIRouter(prefix="/api/reports", tags=["Reports"])


class GenerateReportRequest(BaseModel):
    report_format: str = "PDF"  # "PDF" or "XLSX"
    report_title: Optional[str] = None
    time_range: str = "7d"
    target_user_id: Optional[int] = None
    upload_id: Optional[int] = None
    save_to_db: bool = True


def _safe_filename(name: str, fallback_ext: str = "pdf") -> str:
    base = os.path.basename((name or "").strip()) or f"cyberscope-report.{fallback_ext}"
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    if not cleaned:
        cleaned = f"cyberscope-report.{fallback_ext}"
    if "." not in cleaned:
        cleaned = f"{cleaned}.{fallback_ext}"
    return cleaned[:160]


def _fmt_dt(iso_or_dt) -> str:
    if not iso_or_dt:
        return "—"
    try:
        dt = (
            datetime.fromisoformat(iso_or_dt.replace("Z", "+00:00"))
            if isinstance(iso_or_dt, str)
            else iso_or_dt
        )
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.strftime("%d %b %Y, %I:%M %p UTC")
    except Exception:
        return str(iso_or_dt)


def _serialize_report(
    item: SecurityReport,
    owner_map: dict[int, User],
    actor_id: Optional[int] = None,
    actor_is_admin: bool = False,
) -> dict:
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
        "can_delete": bool(actor_is_admin or (actor_id is not None and int(item.user_id) == int(actor_id))),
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
            detail="Unsupported report format. Use PDF or Excel (.xlsx).",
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
def list_reports(
    request: Request,
    target_user_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "view_logs", db)
    visible_ids = get_visible_user_ids(actor_id, db, target_user_id=target_user_id)
    if not visible_ids:
        return {"reports": []}

    rows = (
        db.query(SecurityReport)
        .filter(SecurityReport.user_id.in_(visible_ids))
        .order_by(SecurityReport.generated_at.desc(), SecurityReport.id.desc())
        .limit(100)
        .all()
    )
    user_ids = {r.user_id for r in rows}
    users = db.query(User).filter(User.id.in_(user_ids)).all() if user_ids else []
    owner_map = {u.id: u for u in users}
    is_admin = actor_access.role == "admin"

    return {
        "reports": [_serialize_report(r, owner_map, actor_id=actor_id, actor_is_admin=is_admin) for r in rows],
    }


@router.post("/generate")
def generate_report_file(
    payload: GenerateReportRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Generate a real Excel (.xlsx) or visual PDF (.pdf) report with full uploader/analyst attribution."""
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "view_logs", db)
    actor_user = db.query(User).filter(User.id == actor_id).first()

    fmt = (payload.report_format or "PDF").strip().upper()
    if fmt == "EXCEL":
        fmt = "XLSX"
    if fmt not in ("PDF", "XLSX", "HTML"):
        raise HTTPException(status_code=400, detail="Choose 'PDF', 'XLSX' (Excel), or 'HTML' format.")

    overview = get_analysis_overview(
        request=request,
        range_key=payload.time_range,
        target_user_id=payload.target_user_id,
        upload_id=payload.upload_id,
        db=db,
    )
    if not overview.get("has_data"):
        raise HTTPException(
            status_code=400,
            detail="No uploaded telemetry files found for the selected scope. Upload a CSV/JSON file first.",
        )

    uploads = []
    for u in overview.get("recent_uploads") or []:
        copy_u = dict(u)
        copy_u["uploaded_at_label"] = _fmt_dt(u.get("created_at"))
        uploads.append(copy_u)

    # Accurate metadata header for single-file vs multi-file report
    if payload.upload_id is not None and uploads:
        u0 = uploads[0]
        files_label = u0["file_name"]
        uploaded_at_label = u0["uploaded_at_label"]
        analyzed_by_label = (
            f"{u0['uploaded_by_name']} ({u0['uploaded_by_email']})"
            if u0.get("uploaded_by_email")
            else u0["uploaded_by_name"]
        )
        scope_label = f"Single file ({u0['file_name']})"
        default_title = f"{u0['file_name']} — Telemetry Analysis"
        owner_user_id = int(u0["user_id"])
    else:
        names = [u["file_name"] for u in uploads[:3]]
        extra = f" (+{len(uploads) - 3} more)" if len(uploads) > 3 else ""
        files_label = ", ".join(names) + extra if names else "Uploaded Telemetry Files"
        uploaded_at_label = uploads[0]["uploaded_at_label"] if uploads else "—"
        unique_analysts = []
        seen_analysts = set()
        for u in uploads:
            label = (
                f"{u['uploaded_by_name']} ({u['uploaded_by_email']})"
                if u.get("uploaded_by_email")
                else u["uploaded_by_name"]
            )
            if label not in seen_analysts:
                seen_analysts.add(label)
                unique_analysts.append(label)
        analyzed_by_label = ", ".join(unique_analysts) if unique_analysts else (actor_user.full_name if actor_user else "Analyst")
        range_label = {"24h": "Last 24 Hours", "7d": "Last 7 Days", "30d": "Last 30 Days"}.get(payload.time_range, payload.time_range)
        scope_label = f"{range_label} — {len(uploads)} file(s)"
        default_title = f"CyberScope Telemetry Analysis ({range_label})"
        owner_user_id = int(payload.target_user_id) if payload.target_user_id else actor_id

    clean_title = (payload.report_title or default_title).strip()[:180]
    company_name = resolve_company_name(actor_access, db) or "CyberScope Workspace"
    generated_at_label = _fmt_dt(datetime.now(timezone.utc))

    report_data = {
        "report_title": clean_title,
        "company_name": company_name,
        "files_label": files_label,
        "uploaded_at_label": uploaded_at_label,
        "analyzed_by_label": analyzed_by_label,
        "generated_at_label": generated_at_label,
        "scope_label": scope_label,
        "health_score": overview.get("health_score"),
        "health_label": overview.get("health_label"),
        "takeaway": overview.get("takeaway"),
        "stats": overview.get("stats"),
        "quality_breakdown": overview.get("quality_breakdown"),
        "issues_by_type": overview.get("issues_by_type") or [],
        "volume_series": overview.get("volume_series") or [],
        "findings": overview.get("findings") or [],
        "uploads": uploads,
    }

    if fmt == "XLSX":
        file_bytes = build_excel_report(report_data)
        ext = "xlsx"
    elif fmt == "HTML":
        file_bytes = build_html_report(report_data)
        ext = "html"
    else:
        file_bytes = build_pdf_report(report_data)
        ext = "pdf"

    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    slug = re.sub(r"[^A-Za-z0-9_-]+", "_", clean_title).strip("_").lower()[:48] or "cyberscope_report"
    filename = _safe_filename(f"{slug}_{stamp}.{ext}", fallback_ext=ext)

    report_id_header = ""
    if payload.save_to_db:
        # Store under the report owner (so Employee's report appears under Employee's workspace)
        archive_owner = owner_user_id if (actor_access.role == "admin" or owner_user_id == actor_id) else actor_id
        rec = _save_report_record(
            db=db,
            user_id=archive_owner,
            report_title=clean_title,
            scope=scope_label,
            report_format=fmt,
            time_range=payload.time_range,
            target_path=filename,
            source_mode="Generated",
            file_bytes=file_bytes,
            metrics_snapshot=json.dumps({
                "file": files_label,
                "uploaded_at": uploaded_at_label,
                "analyzed_by": analyzed_by_label,
                "health_score": overview.get("health_score"),
            }),
        )
        report_id_header = str(rec.id)

    headers = {"Content-Disposition": f'attachment; filename="{filename}"'}
    if report_id_header:
        headers["X-Report-Id"] = report_id_header
    return Response(content=file_bytes, media_type=ALLOWED_FORMATS[fmt], headers=headers)


@router.post("", status_code=status.HTTP_201_CREATED)
async def archive_generated_report(
    request: Request,
    file: UploadFile = File(...),
    report_title: str = Form(...),
    scope: str = Form("Last 7 days - All sources"),
    report_format: str = Form("PDF"),
    time_range: str = Form("7d"),
    target_path: str = Form(""),
    metrics_snapshot: str = Form(""),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)

    raw_bytes = await file.read()
    chosen_path = (target_path or file.filename or "cyberscope-report.pdf").strip()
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
        "report": _serialize_report(rec, {actor_id: actor} if actor else {}, actor_id=actor_id),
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
    orig_name = (file.filename or target_path or "uploaded-report.pdf").strip()
    ext = os.path.splitext(orig_name)[1].lstrip(".").upper()
    if ext == "HTM":
        ext = "HTML"
    if ext not in ("PDF", "XLSX", "CSV", "JSON", "HTML"):
        raise HTTPException(
            status_code=400,
            detail="Only PDF (.pdf) or Excel (.xlsx) report files are supported.",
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
        "report": _serialize_report(rec, {actor_id: actor} if actor else {}, actor_id=actor_id),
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
    visible_ids = set(get_visible_user_ids(actor_id, db))

    rec = db.query(SecurityReport).filter(SecurityReport.id == report_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Report not found.")
    if rec.user_id not in visible_ids:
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
    require_permission(actor_id, "view_logs", db)

    rec = db.query(SecurityReport).filter(SecurityReport.id == report_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Report not found.")

    if not can_modify_user_record(actor_id, rec.user_id, db):
        raise HTTPException(
            status_code=403,
            detail="Read-only access: only the creator or company Admin can delete this report.",
        )

    db.delete(rec)
    db.commit()
    return {"message": "Report deleted."}
    
