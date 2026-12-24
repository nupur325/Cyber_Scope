"""Live, plain-English telemetry health, quality, and anomaly APIs scoped per company workspace."""

from datetime import datetime, timedelta, timezone
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.analyzer import _health_label
from app.database import get_db
from app.models.analysis import TelemetryBucket, TelemetryFinding
from app.models.external_source import ExternalDriveSource
from app.models.ingestion import IngestionUpload
from app.rbac import get_actor_user_id, get_visible_user_ids, get_workspace_owner_id, require_permission

router = APIRouter(prefix="/api/analysis", tags=["Telemetry Analysis"])

RANGE_DAYS = {"24h": 1, "7d": 7, "30d": 30}
SEVERITY_ORDER = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}


class UpdateFindingStatusRequest(BaseModel):
    status: str


def _serialize_finding(item: TelemetryFinding) -> dict:
    return {
        "id": item.id,
        "upload_id": item.upload_id,
        "source_name": item.source_name,
        "category": item.category,
        "severity": item.severity,
        "title": item.title,
        "reason": item.reason,
        "recommendation": item.recommendation,
        "status": item.status,
        "detected_at": item.detected_at.isoformat() if item.detected_at else None,
    }


def _build_takeaway(
    *,
    has_data: bool,
    health_score: float,
    open_issues: int,
    critical_issues: int,
    silent_sources: int,
    drop_count: int,
) -> str:
    if not has_data:
        return "Upload a CSV or JSON log file to check the health of your security logs."
    if open_issues == 0:
        return f"Everything looks healthy ({health_score}/100). No open problems found in your uploaded logs."

    parts = []
    if critical_issues > 0:
        parts.append(f"{critical_issues} urgent")
    if silent_sources > 0:
        parts.append(f"{silent_sources} source{'s' if silent_sources != 1 else ''} went quiet")
    elif drop_count > 0:
        parts.append(f"{drop_count} sudden log drop{'s' if drop_count != 1 else ''}")

    detail = f" ({', '.join(parts)})" if parts else ""
    return f"{open_issues} open issue{'s' if open_issues != 1 else ''} need attention{detail}. Check the list below for plain-English steps."


@router.get("/overview")
def get_analysis_overview(
    request: Request,
    range_key: str = Query(default="7d", alias="range"),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)

    clean_range = range_key if range_key in RANGE_DAYS else "7d"
    owner_id = get_workspace_owner_id(actor_id, db)
    visible_ids = get_visible_user_ids(actor_id, db)
    cutoff = datetime.now(timezone.utc) - timedelta(days=RANGE_DAYS[clean_range])

    # Pull company uploads within range (or fall back to all company uploads so historical log files still show clearly)
    all_uploads = (
        db.query(IngestionUpload)
        .filter(IngestionUpload.user_id.in_(visible_ids))
        .order_by(IngestionUpload.created_at.desc(), IngestionUpload.id.desc())
        .all()
    ) if visible_ids else []

    if not all_uploads:
        return {
            "has_data": False,
            "range": clean_range,
            "health_score": None,
            "health_label": "No Data Yet",
            "takeaway": _build_takeaway(
                has_data=False,
                health_score=0,
                open_issues=0,
                critical_issues=0,
                silent_sources=0,
                drop_count=0,
            ),
            "stats": {
                "total_uploads": 0,
                "total_records": 0,
                "accepted_records": 0,
                "rejected_records": 0,
                "rejected_pct": 0.0,
                "completeness_pct": 0.0,
                "open_issues": 0,
                "critical_issues": 0,
                "drop_count": 0,
                "spike_count": 0,
                "silent_sources": 0,
                "connected_sources": 0,
                "last_analyzed_at": None,
            },
            "quality_breakdown": {"complete_pct": 0, "missing_pct": 0, "invalid_pct": 0},
            "issues_by_type": [],
            "volume_series": [],
            "findings": [],
            "recent_uploads": [],
        }

    range_uploads = [
        u
        for u in all_uploads
        if u.created_at
        and (
            u.created_at.replace(tzinfo=timezone.utc)
            if u.created_at.tzinfo is None
            else u.created_at.astimezone(timezone.utc)
        )
        >= cutoff
    ]
    uploads = range_uploads if range_uploads else all_uploads
    upload_ids = [u.id for u in uploads]

    total_records = sum(int(u.total_records or 0) for u in uploads)
    accepted_records = sum(int(u.records_accepted or 0) for u in uploads)
    rejected_records = sum(int(u.records_rejected or 0) for u in uploads)
    rejected_pct = round((rejected_records / max(1, total_records)) * 100, 1)

    completeness_vals: list[float] = []
    invalid_ts_total = 0
    health_scores: list[float] = []

    for u in uploads:
        if not u.validation_summary:
            continue
        try:
            summary = json.loads(u.validation_summary)
        except json.JSONDecodeError:
            continue
        if summary.get("completeness_pct") is not None:
            completeness_vals.append(float(summary["completeness_pct"]))
        if summary.get("invalid_timestamps") is not None:
            invalid_ts_total += int(summary["invalid_timestamps"])
        if summary.get("health_score") is not None:
            health_scores.append(float(summary["health_score"]))

    avg_completeness = (
        round(sum(completeness_vals) / len(completeness_vals), 1)
        if completeness_vals
        else round((accepted_records / max(1, total_records)) * 100, 1)
    )
    invalid_pct = round(min(100.0, (invalid_ts_total / max(1, total_records)) * 100), 1)
    missing_pct = round(max(0.0, 100.0 - avg_completeness), 1)
    complete_pct = round(max(0.0, 100.0 - missing_pct - invalid_pct), 1)

    # Pull persisted findings for selected uploads
    findings_rows = (
        db.query(TelemetryFinding)
        .filter(
            TelemetryFinding.owner_id == owner_id,
            TelemetryFinding.upload_id.in_(upload_ids),
        )
        .all()
    )
    findings_rows.sort(
        key=lambda f: (
            0 if f.status == "Open" else 1,
            SEVERITY_ORDER.get(f.severity, 9),
            -(f.id or 0),
        )
    )

    open_findings = [f for f in findings_rows if f.status == "Open"]
    open_issues = len(open_findings)
    critical_issues = sum(1 for f in open_findings if f.severity == "Critical")
    drop_count = sum(1 for f in open_findings if f.category == "Unusual drop")
    spike_count = sum(1 for f in open_findings if f.category == "Unusual spike")
    silent_sources = sum(1 for f in open_findings if f.category == "Stopped reporting")

    if health_scores:
        base_score = sum(health_scores) / len(health_scores)
        resolved_bonus = max(0, (len(findings_rows) - open_issues)) * 1.5
        health_score = round(max(0.0, min(100.0, base_score + resolved_bonus)), 1)
    else:
        penalty = min(25, critical_issues * 6 + open_issues * 2)
        health_score = round(max(0.0, min(100.0, avg_completeness - penalty)), 1)

    # Issues breakdown by plain-English category
    category_counts: dict[str, int] = {}
    for f in open_findings:
        category_counts[f.category] = category_counts.get(f.category, 0) + 1

    bar_colors = {
        "Missing info": "#0863e4",
        "Bad date/time": "#579dfa",
        "Duplicate logs": "#9679f4",
        "Unusual drop": "#c93a3a",
        "Unusual spike": "#e0702a",
        "Stopped reporting": "#b91c1c",
        "Unusual pattern": "#6366f1",
    }
    issues_by_type = [
        {"name": cat, "count": cnt, "color": bar_colors.get(cat, "#3b82f6")}
        for cat, cnt in sorted(category_counts.items(), key=lambda kv: kv[1], reverse=True)
    ]

    # Pull time-window buckets from the most recent upload with bucketed timestamps
    bucket_rows = (
        db.query(TelemetryBucket)
        .filter(
            TelemetryBucket.owner_id == owner_id,
            TelemetryBucket.upload_id.in_(upload_ids),
        )
        .order_by(TelemetryBucket.bucket_time.asc(), TelemetryBucket.id.asc())
        .all()
    )
    # Group buckets across uploads by bucket_label/time cleanly so lines never zig-zag across duplicate windows
    merged_buckets: dict[datetime, dict] = {}
    for b in bucket_rows:
        bt = b.bucket_time
        if bt.tzinfo is None:
            bt = bt.replace(tzinfo=timezone.utc)
        entry = merged_buckets.get(bt)
        if not entry:
            entry = {
                "label": b.bucket_label,
                "actual": int(b.event_count),
                "expectedMin": float(b.expected_min),
                "expectedMax": float(b.expected_max),
                "anomaly": bool(b.is_anomaly),
                "anomalyType": b.anomaly_type,
            }
            merged_buckets[bt] = entry
        else:
            entry["actual"] += int(b.event_count)
            entry["expectedMin"] = round(entry["expectedMin"] + float(b.expected_min), 1)
            entry["expectedMax"] = round(entry["expectedMax"] + float(b.expected_max), 1)
            if b.is_anomaly:
                entry["anomaly"] = True
                entry["anomalyType"] = entry["anomalyType"] or b.anomaly_type

    volume_series = [merged_buckets[k] for k in sorted(merged_buckets.keys())][-48:]

    connected_sources = (
        db.query(ExternalDriveSource)
        .filter(ExternalDriveSource.user_id.in_(visible_ids))
        .count()
    ) if visible_ids else 0

    recent_uploads = [
        {
            "id": u.id,
            "file_name": u.file_name,
            "source_type": u.source_type,
            "total_records": int(u.total_records or 0),
            "records_accepted": int(u.records_accepted or 0),
            "records_rejected": int(u.records_rejected or 0),
            "status": u.status,
            "created_at": u.created_at.isoformat() if u.created_at else None,
        }
        for u in uploads[:6]
    ]

    last_analyzed_at = uploads[0].created_at.isoformat() if uploads[0].created_at else None

    return {
        "has_data": True,
        "range": clean_range,
        "health_score": health_score,
        "health_label": _health_label(health_score),
        "takeaway": _build_takeaway(
            has_data=True,
            health_score=health_score,
            open_issues=open_issues,
            critical_issues=critical_issues,
            silent_sources=silent_sources,
            drop_count=drop_count,
        ),
        "stats": {
            "total_uploads": len(uploads),
            "total_records": total_records,
            "accepted_records": accepted_records,
            "rejected_records": rejected_records,
            "rejected_pct": rejected_pct,
            "completeness_pct": avg_completeness,
            "open_issues": open_issues,
            "critical_issues": critical_issues,
            "drop_count": drop_count,
            "spike_count": spike_count,
            "silent_sources": silent_sources,
            "connected_sources": connected_sources,
            "last_analyzed_at": last_analyzed_at,
        },
        "quality_breakdown": {
            "complete_pct": complete_pct,
            "missing_pct": missing_pct,
            "invalid_pct": invalid_pct,
        },
        "issues_by_type": issues_by_type,
        "volume_series": volume_series,
        "findings": [_serialize_finding(f) for f in findings_rows[:100]],
        "recent_uploads": recent_uploads,
    }


@router.get("/findings")
def list_findings(
    request: Request,
    severity: Optional[str] = Query(default=None),
    finding_status: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)

    query = db.query(TelemetryFinding).filter(TelemetryFinding.owner_id == owner_id)
    if severity and severity.lower() != "all":
        query = query.filter(TelemetryFinding.severity == severity)
    if finding_status and finding_status.lower() != "all":
        query = query.filter(TelemetryFinding.status == finding_status)
    if search and search.strip():
        pat = f"%{search.strip()}%"
        query = query.filter(
            (TelemetryFinding.source_name.ilike(pat))
            | (TelemetryFinding.title.ilike(pat))
            | (TelemetryFinding.reason.ilike(pat))
            | (TelemetryFinding.category.ilike(pat))
        )

    rows = query.order_by(TelemetryFinding.detected_at.desc(), TelemetryFinding.id.desc()).limit(200).all()
    return {"findings": [_serialize_finding(r) for r in rows]}


@router.patch("/findings/{finding_id}")
def update_finding_status(
    finding_id: int,
    payload: UpdateFindingStatusRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    require_permission(actor_id, "view_logs", db)
    owner_id = get_workspace_owner_id(actor_id, db)

    next_status = payload.status.strip().capitalize()
    if next_status not in ("Open", "Resolved"):
        raise HTTPException(status_code=400, detail="Status must be 'Open' or 'Resolved'.")

    finding = (
        db.query(TelemetryFinding)
        .filter(
            TelemetryFinding.id == finding_id,
            TelemetryFinding.owner_id == owner_id,
        )
        .first()
    )
    if not finding:
        raise HTTPException(status_code=404, detail="Finding not found.")

    finding.status = next_status
    db.commit()
    db.refresh(finding)
    return {"message": f"Marked as {next_status}.", "finding": _serialize_finding(finding)}
