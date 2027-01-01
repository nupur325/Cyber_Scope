from datetime import datetime, timedelta, timezone
import io
import ipaddress
import json
import logging
import os
import re
import socket
from typing import Optional
import urllib.error
from urllib.parse import parse_qs, urlparse
import urllib.request

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile, status
import pandas as pd
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.analyzer import analyze_dataframe, persist_analysis_for_upload
from app.database import get_db
from app.google_drive import (
    download_drive_file_bytes,
    exchange_auth_code_for_tokens,
    fetch_google_user_email,
    get_drive_item_metadata,
    get_google_oauth_config,
    list_drive_folder_telemetry_files,
    list_drive_items,
    refresh_google_access_token,
)
from app.models.analysis import TelemetryBucket, TelemetryFinding
from app.models.external_source import DriveSyncedFile, ExternalDriveSource, GoogleOAuthToken
from app.models.ingestion import IngestionUpload
from app.models.telemetry_source import TelemetrySource
from app.models.user import User
from app.rbac import (
    can_modify_user_record,
    get_visible_user_ids,
    get_workspace_owner_id,
    require_permission,
)

logger = logging.getLogger(__name__)

MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024  # 100 MB
MAX_EXTERNAL_FETCH_BYTES = 20 * 1024 * 1024  # 20 MB for remote fetch
ALLOWED_EXTENSIONS = {".csv", ".json"}
TIMESTAMP_HINTS = ("timestamp", "time", "date", "created_at", "ts")
VALID_PROVIDERS = {"google_drive", "google_sheets", "external_url"}

DRIVE_FOLDER_PRESETS = {
    "Security Logs / Firewalls": {
        "file_name": "firewall_logs_sync.json",
        "content": json.dumps(
            [
                {"timestamp": "2026-12-10T08:00:00Z", "source": "fw-dc1-edge01", "action": "allow", "user": "svc-net"},
                {"timestamp": "2026-12-10T08:05:00Z", "source": "fw-dc1-edge01", "action": "deny", "user": "guest-01"},
                {"timestamp": "2026-12-10T08:10:00Z", "source": "fw-dc1-edge02", "action": "allow", "user": ""},
                {"timestamp": "invalid-date", "source": "fw-dc1-edge02", "action": "deny", "user": "admin"},
                {"timestamp": "2026-12-10T08:20:00Z", "source": "fw-dc2-edge01", "action": "allow", "user": "analyst01"},
            ]
        ).encode("utf-8"),
    },
    "Auth & SSO Exports": {
        "file_name": "auth_sso_daily.csv",
        "content": (
            "timestamp,source,user,event_type,status\n"
            "2026-12-10T09:00:00Z,auth-sso01,alice,login,success\n"
            "2026-12-10T09:04:00Z,auth-sso01,,login,failed\n"
            "2026-12-10T09:09:00Z,vpn-gw01,bob,mfa_check,success\n"
            "2026-12-10T09:14:00Z,auth-sso01,charlie,token_refresh,success\n"
        ).encode("utf-8"),
    },
    "Endpoint Telemetry": {
        "file_name": "endpoint_events.csv",
        "content": (
            "timestamp,source,host,event_type,severity\n"
            "2026-12-10T10:00:00Z,epp-br07,ws-01,process_start,low\n"
            "2026-12-10T10:05:00Z,epp-br11,ws-02,file_write,medium\n"
            "2026-12-10T10:12:00Z,epp-br03,ws-03,usb_mount,high\n"
            "not-a-timestamp,epp-br07,ws-04,alert,critical\n"
        ).encode("utf-8"),
    },
}

router = APIRouter(prefix="/api/ingestion", tags=["Data Ingestion"])


class DriveSyncRequest(BaseModel):
    folder_name: str
    file_name: Optional[str] = None


class ExternalSourceCreateRequest(BaseModel):
    name: str
    provider: str = "google_drive"
    source_target: str = ""
    file_name: Optional[str] = None
    auto_sync_enabled: bool = False
    sync_interval_minutes: int = 15
    drive_item_id: Optional[str] = None
    drive_item_kind: Optional[str] = None
    use_oauth: bool = False


class GoogleOAuthExchangeRequest(BaseModel):
    code: str
    redirect_uri: str = "postmessage"


class ExternalSourceUpdateRequest(BaseModel):
    auto_sync_enabled: Optional[bool] = None
    sync_interval_minutes: Optional[int] = None


def get_authenticated_user_id(request: Request) -> int:
    user = getattr(request.state, "user", None)
    if not user or "id" not in user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )
    return int(user["id"])


def _load_user_map(db: Session, user_ids: set[int]) -> dict[int, User]:
    clean_ids = {int(uid) for uid in user_ids if uid is not None}
    if not clean_ids:
        return {}
    return {u.id: u for u in db.query(User).filter(User.id.in_(clean_ids)).all()}


def serialize_upload(item: IngestionUpload, user_map: Optional[dict[int, User]] = None) -> dict:
    summary = {}
    if item.validation_summary:
        try:
            summary = json.loads(item.validation_summary)
        except json.JSONDecodeError:
            summary = {}

    owner = (user_map or {}).get(item.user_id)
    return {
        "id": item.id,
        "user_id": item.user_id,
        "uploaded_by_user_id": item.user_id,
        "uploaded_by_name": owner.full_name if owner else "Team Member",
        "uploaded_by_email": owner.email if owner else "",
        "file_name": item.file_name,
        "file_format": item.file_format,
        "file_size_bytes": item.file_size_bytes,
        "source_type": item.source_type,
        "folder_name": item.folder_name,
        "total_records": item.total_records,
        "records_accepted": item.records_accepted,
        "records_rejected": item.records_rejected,
        "status": item.status,
        "telemetry_source_id": item.telemetry_source_id,
        "validation_summary": summary,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }


def serialize_external_source(
    src: ExternalDriveSource,
    user_map: Optional[dict[int, User]] = None,
) -> dict:
    creator_id = src.created_by_user_id or src.user_id
    creator = (user_map or {}).get(creator_id)
    return {
        "id": src.id,
        "name": src.name,
        "provider": src.provider,
        "source_target": src.source_target,
        "file_name": src.file_name,
        "added_by_user_id": creator_id,
        "added_by_name": creator.full_name if creator else "Team Member",
        "added_by_email": creator.email if creator else "",
        "oauth_connected": bool(src.oauth_token_id),
        "drive_item_id": src.drive_item_id,
        "drive_item_kind": src.drive_item_kind,
        "auto_sync_enabled": bool(src.auto_sync_enabled),
        "sync_interval_minutes": int(src.sync_interval_minutes),
        "last_sync_status": src.last_sync_status,
        "last_sync_message": src.last_sync_message,
        "last_synced_at": src.last_synced_at.isoformat() if src.last_synced_at else None,
        "created_at": src.created_at.isoformat() if src.created_at else None,
    }


def _load_dataframe(ext: str, raw_bytes: bytes) -> pd.DataFrame:
    if ext == ".csv":
        for encoding in ("utf-8-sig", "latin-1"):
            try:
                return pd.read_csv(io.BytesIO(raw_bytes), encoding=encoding, keep_default_na=True)
            except UnicodeDecodeError:
                continue
            except pd.errors.EmptyDataError as exc:
                raise HTTPException(status_code=400, detail="CSV file is empty.") from exc
            except Exception as exc:
                raise HTTPException(
                    status_code=400,
                    detail=f"Invalid CSV format: {exc}",
                ) from exc
        raise HTTPException(status_code=400, detail="Could not decode CSV file encoding.")

    try:
        text_content = raw_bytes.decode("utf-8-sig").strip()
    except UnicodeDecodeError as exc:
        raise HTTPException(status_code=400, detail="JSON file must be UTF-8 encoded.") from exc

    if not text_content:
        raise HTTPException(status_code=400, detail="JSON file is empty.")

    records = None
    try:
        parsed = json.loads(text_content)
        if isinstance(parsed, list):
            records = parsed
        elif isinstance(parsed, dict):
            for key in ("records", "logs", "events", "data", "items"):
                if isinstance(parsed.get(key), list):
                    records = parsed[key]
                    break
            if records is None:
                records = [parsed]
        else:
            raise HTTPException(
                status_code=400,
                detail="JSON must contain an array of log objects or a log object.",
            )
    except json.JSONDecodeError:
        ndjson_rows = []
        for line in text_content.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            try:
                obj = json.loads(stripped)
                if not isinstance(obj, dict):
                    raise ValueError("Each NDJSON line must be a JSON object.")
                ndjson_rows.append(obj)
            except Exception as exc:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid JSON syntax. Upload a valid JSON array or NDJSON log file.",
                ) from exc
        records = ndjson_rows

    if not records or not all(isinstance(row, dict) for row in records):
        raise HTTPException(
            status_code=400,
            detail="JSON file must contain at least one log object.",
        )

    return pd.DataFrame(records)


def _detect_timestamp_column(df: pd.DataFrame) -> Optional[str]:
    for col in df.columns:
        col_lower = str(col).strip().lower()
        if any(hint in col_lower for hint in TIMESTAMP_HINTS):
            return str(col)
    return None


def parse_and_validate_telemetry(file_name: str, raw_bytes: bytes) -> dict:
    ext = os.path.splitext(file_name or "")[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported file format. Only CSV and JSON files are allowed.",
        )

    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    if len(raw_bytes) > MAX_FILE_SIZE_BYTES:
        raise HTTPException(status_code=400, detail="File exceeds the 100 MB limit.")

    df = _load_dataframe(ext, raw_bytes)
    if df.empty or len(df.columns) == 0:
        raise HTTPException(status_code=400, detail="File contains no telemetry rows.")

    df = df.replace(r"^\s*$", pd.NA, regex=True)

    total_records = int(len(df))
    columns = [str(col) for col in df.columns]

    missing_fields = {}
    for col in columns:
        missing_count = int(df[col].isna().sum())
        if missing_count > 0:
            missing_fields[col] = missing_count

    timestamp_col = _detect_timestamp_column(df)
    invalid_timestamp_mask = pd.Series(False, index=df.index)
    invalid_timestamps = 0

    if timestamp_col is not None:
        parsed_ts = pd.to_datetime(df[timestamp_col], errors="coerce", utc=True)
        invalid_timestamp_mask = parsed_ts.isna()
        invalid_timestamps = int(invalid_timestamp_mask.sum())

    sparse_row_mask = df.isna().sum(axis=1) > (len(columns) / 2.0)
    rejected_mask = invalid_timestamp_mask | sparse_row_mask

    records_rejected = int(rejected_mask.sum())
    records_accepted = max(0, total_records - records_rejected)
    ingestion_status = "Processed" if records_accepted > 0 else "Failed"

    total_cells = total_records * len(columns)
    total_missing_cells = sum(missing_fields.values())
    completeness_pct = round(((total_cells - total_missing_cells) / total_cells) * 100, 1)

    notes = []
    analysis_result = analyze_dataframe(df, timestamp_col, file_name=file_name)

    if timestamp_col:
        if invalid_timestamps > 0:
            notes.append(f"{invalid_timestamps} row(s) have invalid or missing '{timestamp_col}' timestamps.")
    else:
        notes.append("No timestamp column auto-detected; checked row completeness only.")

    for col, count in missing_fields.items():
        if col != timestamp_col:
            notes.append(f"Column '{col}' has {count} missing value(s).")

    if not notes:
        notes.append("All records passed schema and timestamp validation.")

    return {
        "file_format": ext.lstrip(".").upper(),
        "file_size_bytes": len(raw_bytes),
        "total_records": total_records,
        "records_accepted": records_accepted,
        "records_rejected": records_rejected,
        "status": ingestion_status,
        "analysis": analysis_result,
        "validation_summary": {
            "columns": columns,
            "timestamp_column": timestamp_col,
            "invalid_timestamps": invalid_timestamps,
            "missing_fields": missing_fields,
            "completeness_pct": completeness_pct,
            "duplicate_count": analysis_result["duplicate_count"],
            "health_score": analysis_result["health_score"],
            "health_label": analysis_result["health_label"],
            "findings_count": len(analysis_result["findings"]),
            "used_ml": analysis_result["used_ml"],
            "notes": notes,
        },
    }


def _validate_safe_public_https_url(raw_url: str) -> None:
    parsed = urlparse(raw_url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(
            status_code=400,
            detail="External links must use https:// with a valid public hostname.",
        )

    hostname = parsed.hostname.lower()
    if hostname in {"localhost", "127.0.0.1", "0.0.0.0"}:
        raise HTTPException(status_code=400, detail="Localhost URLs are not allowed.")

    try:
        resolved_ips = {info[4][0] for info in socket.getaddrinfo(hostname, None)}
        for ip_str in resolved_ips:
            ip_obj = ipaddress.ip_address(ip_str)
            if (
                ip_obj.is_private
                or ip_obj.is_loopback
                or ip_obj.is_link_local
                or ip_obj.is_reserved
                or ip_obj.is_multicast
            ):
                raise HTTPException(
                    status_code=400,
                    detail="Private or internal network URLs are not allowed.",
                )
    except socket.gaierror as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Could not resolve hostname '{hostname}'. Check internet or URL.",
        ) from exc


def _resolve_external_download_url(provider: str, target: str) -> tuple[str, str]:
    """Normalize Google Sheets / Google Drive share links into direct download URLs."""
    cleaned = target.strip()
    if provider == "google_sheets" or "docs.google.com/spreadsheets" in cleaned:
        sheet_match = re.search(r"/spreadsheets/d/([a-zA-Z0-9_-]+)", cleaned)
        if not sheet_match:
            raise HTTPException(
                status_code=400,
                detail="Invalid Google Sheets URL. Copy the full link containing /spreadsheets/d/<ID>.",
            )
        sheet_id = sheet_match.group(1)
        gid_match = re.search(r"gid=(\d+)", cleaned)
        gid_part = f"&gid={gid_match.group(1)}" if gid_match else ""
        return f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv{gid_part}", ".csv"

    if provider == "google_drive" and ("drive.google.com" in cleaned or "docs.google.com" in cleaned):
        file_match = re.search(r"/file/d/([a-zA-Z0-9_-]+)", cleaned)
        if not file_match:
            parsed = urlparse(cleaned)
            qs = parse_qs(parsed.query)
            file_id = (qs.get("id") or [None])[0]
        else:
            file_id = file_match.group(1)

        if not file_id:
            raise HTTPException(
                status_code=400,
                detail="Please share a specific Google Drive file link (drive.google.com/file/d/<ID>/view) or select a preset folder.",
            )
        return f"https://drive.google.com/uc?export=download&id={file_id}", ""

    return cleaned, ""


def _fetch_external_source_bytes(src: ExternalDriveSource) -> tuple[str, bytes, str]:
    """Fetch telemetry bytes from a connected preset folder, Google Drive/Sheet URL, or feed URL."""
    target = src.source_target.strip()
    if target in DRIVE_FOLDER_PRESETS:
        preset = DRIVE_FOLDER_PRESETS[target]
        chosen_name = (src.file_name or preset["file_name"]).strip()
        return chosen_name, preset["content"], "Google Drive"

    download_url, forced_ext = _resolve_external_download_url(src.provider, target)
    _validate_safe_public_https_url(download_url)

    req = urllib.request.Request(
        download_url,
        headers={"User-Agent": "CyberScope-Telemetry-Ingestor/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            content_type = (resp.headers.get("Content-Type") or "").lower()
            raw_bytes = resp.read(MAX_EXTERNAL_FETCH_BYTES + 1)
            if len(raw_bytes) > MAX_EXTERNAL_FETCH_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail="Remote telemetry file exceeds 20 MB sync limit.",
                )
    except urllib.error.HTTPError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Remote source returned HTTP {exc.code}. Ensure the Drive/Sheet is shared publicly ('Anyone with the link -> Viewer').",
        ) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Could not fetch external source: {exc}",
        ) from exc

    snippet = raw_bytes[:300].decode("utf-8", errors="ignore").lstrip().lower()
    if "text/html" in content_type or snippet.startswith("<!doctype html") or snippet.startswith("<html"):
        raise HTTPException(
            status_code=400,
            detail="Link returned a web login/HTML page instead of raw CSV/JSON. Share the Google Drive file or Sheet as 'Anyone with the link -> Viewer'.",
        )

    safe_slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", src.name.strip()).strip("_").lower() or "external_telemetry"
    inferred_ext = forced_ext
    if not inferred_ext:
        url_ext = os.path.splitext(urlparse(download_url).path)[1].lower()
        if url_ext in ALLOWED_EXTENSIONS:
            inferred_ext = url_ext
        elif "json" in content_type or snippet.startswith("[") or snippet.startswith("{"):
            inferred_ext = ".json"
        else:
            inferred_ext = ".csv"

    target_file_name = (src.file_name or f"{safe_slug}{inferred_ext}").strip()
    if not any(target_file_name.lower().endswith(ext) for ext in ALLOWED_EXTENSIONS):
        target_file_name = f"{target_file_name}{inferred_ext}"

    source_type_label = {
        "google_drive": "Google Drive",
        "google_sheets": "Google Sheets",
        "external_url": "External Feed",
    }.get(src.provider, "External Feed")

    return target_file_name, raw_bytes, source_type_label


def _ingest_validated_bytes(
    db: Session,
    *,
    owner_id: int,
    actor_user_id: Optional[int],
    file_name: str,
    raw_bytes: bytes,
    source_type_label: str,
    folder_name: str,
) -> IngestionUpload:
    """Validate CSV/JSON bytes, save IngestionUpload row, and persist telemetry analysis."""
    result = parse_and_validate_telemetry(file_name, raw_bytes)
    record = IngestionUpload(
        user_id=actor_user_id or owner_id,
        file_name=file_name[:255],
        file_format=result["file_format"],
        file_size_bytes=result["file_size_bytes"],
        source_type=source_type_label,
        folder_name=folder_name[:255],
        total_records=result["total_records"],
        records_accepted=result["records_accepted"],
        records_rejected=result["records_rejected"],
        status=result["status"],
        validation_summary=json.dumps(result["validation_summary"]),
    )
    db.add(record)
    db.flush()
    persist_analysis_for_upload(
        db,
        owner_id=owner_id,
        upload_id=record.id,
        analysis=result.get("analysis") or {},
    )
    return record


def _upsert_drive_synced_file(
    db: Session,
    *,
    source_id: int,
    drive_file_id: str,
    drive_file_name: str,
    drive_modified_time: str,
    upload_id: int,
) -> None:
    existing = (
        db.query(DriveSyncedFile)
        .filter(
            DriveSyncedFile.external_source_id == source_id,
            DriveSyncedFile.drive_file_id == drive_file_id,
        )
        .first()
    )
    now = datetime.now(timezone.utc)
    if existing:
        existing.drive_file_name = drive_file_name[:255]
        existing.drive_modified_time = drive_modified_time
        existing.upload_id = upload_id
        existing.synced_at = now
    else:
        db.add(
            DriveSyncedFile(
                external_source_id=source_id,
                drive_file_id=drive_file_id,
                drive_file_name=drive_file_name[:255],
                drive_modified_time=drive_modified_time,
                upload_id=upload_id,
                synced_at=now,
            )
        )


def _sync_oauth_drive_source(
    src: ExternalDriveSource,
    db: Session,
    actor_user_id: Optional[int] = None,
) -> Optional[IngestionUpload]:
    """Sync a private Google Drive file, Google Sheet, or Folder using saved OAuth refresh token."""
    oauth_row = (
        db.query(GoogleOAuthToken)
        .filter(GoogleOAuthToken.id == src.oauth_token_id)
        .first()
    )
    if not oauth_row:
        raise HTTPException(
            status_code=400,
            detail="Connected Google Drive account is missing or disconnected. Reconnect Google Drive.",
        )

    access_token = refresh_google_access_token(oauth_row, db)
    meta = get_drive_item_metadata(access_token, src.drive_item_id or "")
    kind = meta["kind"]
    src.drive_item_kind = kind
    owner_id = get_workspace_owner_id(actor_user_id or src.user_id, db)
    now = datetime.now(timezone.utc)

    if kind == "folder":
        files = list_drive_folder_telemetry_files(access_token, src.drive_item_id or "")
        existing_rows = (
            db.query(DriveSyncedFile)
            .filter(DriveSyncedFile.external_source_id == src.id)
            .all()
        )
        existing_by_id = {row.drive_file_id: row for row in existing_rows}

        latest_record: Optional[IngestionUpload] = None
        synced_count = 0
        skipped_count = 0

        for item in files:
            prev = existing_by_id.get(item["id"])
            if prev and (prev.drive_modified_time or "") == (item.get("modified_time") or ""):
                skipped_count += 1
                continue

            file_name, raw_bytes, source_type_label = download_drive_file_bytes(
                access_token,
                file_id=item["id"],
                mime_type=item["mime_type"],
                file_name=item["name"],
            )
            record = _ingest_validated_bytes(
                db,
                owner_id=owner_id,
                actor_user_id=actor_user_id or src.user_id,
                file_name=file_name,
                raw_bytes=raw_bytes,
                source_type_label=source_type_label,
                folder_name=src.name,
            )
            _upsert_drive_synced_file(
                db,
                source_id=src.id,
                drive_file_id=item["id"],
                drive_file_name=file_name,
                drive_modified_time=item.get("modified_time") or "",
                upload_id=record.id,
            )
            latest_record = record
            synced_count += 1

        src.last_sync_status = "Synced"
        src.last_synced_at = now
        if synced_count > 0:
            src.last_sync_message = (
                f"Folder synced: {synced_count} new/updated file(s) ingested ({skipped_count} unchanged)."
            )
        elif not files:
            src.last_sync_message = "Folder checked: no CSV, JSON, or Google Sheet files found yet."
        else:
            src.last_sync_message = f"Folder checked ({len(files)} file(s)): already up to date."
        db.commit()
        if latest_record is not None:
            db.refresh(latest_record)
        return latest_record

    existing_file = (
        db.query(DriveSyncedFile)
        .filter(
            DriveSyncedFile.external_source_id == src.id,
            DriveSyncedFile.drive_file_id == (src.drive_item_id or ""),
        )
        .first()
    )
    if (
        actor_user_id is None
        and existing_file
        and (existing_file.drive_modified_time or "") == (meta.get("modified_time") or "")
    ):
        src.last_sync_status = "Synced"
        src.last_sync_message = f"Up to date: '{meta['name']}' unchanged since last sync."
        src.last_synced_at = now
        db.commit()
        return None

    file_name, raw_bytes, source_type_label = download_drive_file_bytes(
        access_token,
        file_id=meta["id"],
        mime_type=meta["mime_type"],
        file_name=src.file_name or meta["name"],
    )
    record = _ingest_validated_bytes(
        db,
        owner_id=owner_id,
        actor_user_id=actor_user_id or src.user_id,
        file_name=file_name,
        raw_bytes=raw_bytes,
        source_type_label=source_type_label,
        folder_name=src.name,
    )
    _upsert_drive_synced_file(
        db,
        source_id=src.id,
        drive_file_id=meta["id"],
        drive_file_name=file_name,
        drive_modified_time=meta.get("modified_time") or "",
        upload_id=record.id,
    )
    src.last_sync_status = "Synced"
    src.last_sync_message = (
        f"Fetched {record.records_accepted}/{record.total_records} valid rows from '{file_name}'."
    )
    src.last_synced_at = now
    db.commit()
    db.refresh(record)
    return record


def sync_single_external_source(
    src: ExternalDriveSource,
    db: Session,
    actor_user_id: Optional[int] = None,
) -> Optional[IngestionUpload]:
    """Pull remote/OAuth/preset data, run Pandas validator, store upload batch, and update source status."""
    try:
        if src.oauth_token_id and src.drive_item_id:
            return _sync_oauth_drive_source(src, db, actor_user_id=actor_user_id)

        file_name, raw_bytes, source_type_label = _fetch_external_source_bytes(src)
        owner_id = get_workspace_owner_id(actor_user_id or src.user_id, db)
        record = _ingest_validated_bytes(
            db,
            owner_id=owner_id,
            actor_user_id=actor_user_id or src.user_id,
            file_name=file_name,
            raw_bytes=raw_bytes,
            source_type_label=source_type_label,
            folder_name=src.name,
        )
        src.last_sync_status = "Synced"
        src.last_sync_message = (
            f"Fetched {record.records_accepted}/{record.total_records} valid rows into '{file_name}'."
        )
        src.last_synced_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(record)
        return record
    except HTTPException as exc:
        src.last_sync_status = "Error"
        src.last_sync_message = str(exc.detail)
        src.last_synced_at = datetime.now(timezone.utc)
        db.commit()
        raise
    except Exception as exc:
        src.last_sync_status = "Error"
        src.last_sync_message = str(exc)
        src.last_synced_at = datetime.now(timezone.utc)
        db.commit()
        raise HTTPException(status_code=500, detail=f"Sync failed: {exc}") from exc


def run_due_automated_syncs(db: Session) -> int:
    """Execute automated sync for any external drive/sheet whose interval has elapsed."""
    now = datetime.now(timezone.utc)
    enabled_sources = (
        db.query(ExternalDriveSource)
        .filter(ExternalDriveSource.auto_sync_enabled.is_(True))
        .all()
    )
    synced_count = 0
    for src in enabled_sources:
        last_at = src.last_synced_at
        if last_at is not None and last_at.tzinfo is None:
            last_at = last_at.replace(tzinfo=timezone.utc)
        due = last_at is None or (now - last_at) >= timedelta(minutes=max(1, int(src.sync_interval_minutes)))
        if not due:
            continue
        try:
            rec = sync_single_external_source(src, db)
            if rec is not None:
                synced_count += 1
        except Exception as exc:
            logger.warning("Automated sync failed for source %s (%s): %s", src.id, src.name, exc)
    return synced_count


@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_telemetry_file(
    request: Request,
    file: UploadFile = File(...),
    telemetry_source_id: Optional[int] = Form(default=None),
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)
    owner_id = get_workspace_owner_id(user_id, db)

    linked_source_id: Optional[int] = None
    if telemetry_source_id is not None:
        src = (
            db.query(TelemetrySource)
            .filter(
                TelemetrySource.id == telemetry_source_id,
                TelemetrySource.owner_id == owner_id,
            )
            .first()
        )
        if not src:
            raise HTTPException(status_code=404, detail="Selected telemetry source not found.")
        linked_source_id = src.id

    safe_name = os.path.basename(file.filename or "").strip()
    if not safe_name:
        raise HTTPException(status_code=400, detail="File name is missing.")

    raw_bytes = await file.read()
    result = parse_and_validate_telemetry(safe_name, raw_bytes)

    record = IngestionUpload(
        user_id=user_id,
        file_name=safe_name[:255],
        file_format=result["file_format"],
        file_size_bytes=result["file_size_bytes"],
        source_type="Manual Upload",
        telemetry_source_id=linked_source_id,
        total_records=result["total_records"],
        records_accepted=result["records_accepted"],
        records_rejected=result["records_rejected"],
        status=result["status"],
        validation_summary=json.dumps(result["validation_summary"]),
    )
    db.add(record)
    db.flush()
    persist_analysis_for_upload(
        db,
        owner_id=owner_id,
        upload_id=record.id,
        analysis=result.get("analysis") or {},
    )
    db.commit()
    db.refresh(record)

    return {
        "message": f"File '{safe_name}' validated and saved.",
        "upload": serialize_upload(record),
    }


@router.post("/drive-sync", status_code=status.HTTP_201_CREATED)
def sync_from_google_drive(
    payload: DriveSyncRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Quick-sync preset Google Drive folders (validated via Pandas and stored in Neon DB)."""
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    folder_name = payload.folder_name.strip()
    preset = DRIVE_FOLDER_PRESETS.get(folder_name)
    if not preset:
        raise HTTPException(
            status_code=400,
            detail="Please choose a valid Google Drive folder.",
        )

    target_file_name = (payload.file_name or preset["file_name"]).strip()
    result = parse_and_validate_telemetry(target_file_name, preset["content"])

    record = IngestionUpload(
        user_id=user_id,
        file_name=target_file_name[:255],
        file_format=result["file_format"],
        file_size_bytes=result["file_size_bytes"],
        source_type="Google Drive",
        folder_name=folder_name[:255],
        total_records=result["total_records"],
        records_accepted=result["records_accepted"],
        records_rejected=result["records_rejected"],
        status=result["status"],
        validation_summary=json.dumps(result["validation_summary"]),
    )
    db.add(record)
    db.flush()
    persist_analysis_for_upload(
        db,
        owner_id=get_workspace_owner_id(user_id, db),
        upload_id=record.id,
        analysis=result.get("analysis") or {},
    )
    db.commit()
    db.refresh(record)

    return {
        "message": f"Synced '{target_file_name}' from Google Drive ({folder_name}).",
        "upload": serialize_upload(record),
    }


@router.get("/google/status")
def get_google_drive_connection_status(request: Request, db: Session = Depends(get_db)):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "view_logs", db)

    cfg = get_google_oauth_config()
    owner_id = get_workspace_owner_id(user_id, db)
    oauth_row = (
        db.query(GoogleOAuthToken)
        .filter(GoogleOAuthToken.user_id == owner_id)
        .first()
    )
    return {
        "configured": cfg["ready"],
        "client_id_configured": cfg["client_id_configured"],
        "client_secret_configured": cfg["client_secret_configured"],
        "connected": oauth_row is not None,
        "connection": (
            {
                "id": oauth_row.id,
                "google_email": oauth_row.google_email,
                "has_refresh_token": bool(oauth_row.refresh_token),
                "connected_at": oauth_row.created_at.isoformat() if oauth_row.created_at else None,
                "expires_at": oauth_row.token_expires_at.isoformat() if oauth_row.token_expires_at else None,
            }
            if oauth_row
            else None
        ),
    }


@router.post("/google/exchange")
def exchange_google_drive_oauth_code(
    payload: GoogleOAuthExchangeRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    token_data = exchange_auth_code_for_tokens(payload.code, redirect_uri=payload.redirect_uri)
    access_token = (token_data.get("access_token") or "").strip()
    if not access_token:
        raise HTTPException(
            status_code=400,
            detail="Google did not return an access token. Please try connecting again.",
        )

    refresh_token = (token_data.get("refresh_token") or "").strip()
    expires_in = int(token_data.get("expires_in") or 3600)
    scope = (token_data.get("scope") or "").strip()
    google_email = fetch_google_user_email(access_token)

    owner_id = get_workspace_owner_id(user_id, db)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(seconds=max(60, expires_in))

    existing = (
        db.query(GoogleOAuthToken)
        .filter(GoogleOAuthToken.user_id == owner_id)
        .first()
    )
    if existing:
        existing.connected_by_user_id = user_id
        existing.google_email = google_email[:255]
        existing.access_token = access_token
        if refresh_token:
            existing.refresh_token = refresh_token
        existing.token_expires_at = expires_at
        existing.scope = scope
        existing.updated_at = now
        oauth_row = existing
    else:
        oauth_row = GoogleOAuthToken(
            user_id=owner_id,
            connected_by_user_id=user_id,
            google_email=google_email[:255],
            access_token=access_token,
            refresh_token=refresh_token or None,
            token_expires_at=expires_at,
            scope=scope,
        )
        db.add(oauth_row)

    db.commit()
    db.refresh(oauth_row)
    return {
        "message": f"Connected Google Drive account ({oauth_row.google_email}).",
        "connection": {
            "id": oauth_row.id,
            "google_email": oauth_row.google_email,
            "has_refresh_token": bool(oauth_row.refresh_token),
            "connected_at": oauth_row.created_at.isoformat() if oauth_row.created_at else None,
            "expires_at": oauth_row.token_expires_at.isoformat() if oauth_row.token_expires_at else None,
        },
    }


@router.delete("/google/disconnect")
def disconnect_google_drive_account(request: Request, db: Session = Depends(get_db)):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    owner_id = get_workspace_owner_id(user_id, db)
    oauth_row = (
        db.query(GoogleOAuthToken)
        .filter(GoogleOAuthToken.user_id == owner_id)
        .first()
    )
    if not oauth_row:
        return {"message": "No Google Drive account is currently connected."}

    if not can_modify_user_record(user_id, oauth_row.connected_by_user_id or oauth_row.user_id, db):
        raise HTTPException(
            status_code=403,
            detail="Read-only access: only the connector or company Admin can disconnect Google Drive.",
        )

    db.query(ExternalDriveSource).filter(
        ExternalDriveSource.oauth_token_id == oauth_row.id
    ).update(
        {
            "oauth_token_id": None,
            "auto_sync_enabled": False,
            "last_sync_status": "Disconnected",
            "last_sync_message": "Google Drive account disconnected.",
        },
        synchronize_session=False,
    )
    db.delete(oauth_row)
    db.commit()
    return {"message": "Google Drive account disconnected."}


@router.get("/google/files")
def browse_google_drive_files(
    request: Request,
    parent_id: str = Query(default="root"),
    search: str = Query(default=""),
    kind: str = Query(default="all"),
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "view_logs", db)

    owner_id = get_workspace_owner_id(user_id, db)
    oauth_row = (
        db.query(GoogleOAuthToken)
        .filter(GoogleOAuthToken.user_id == owner_id)
        .first()
    )
    if not oauth_row:
        raise HTTPException(
            status_code=400,
            detail="Connect your Google Drive account first to browse private files and folders.",
        )

    access_token = refresh_google_access_token(oauth_row, db)
    items = list_drive_items(access_token, parent_id=parent_id, search=search, kind=kind)
    return {"items": items, "parent_id": parent_id}


@router.get("/external-sources")
def list_external_sources(
    request: Request,
    target_user_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "view_logs", db)

    visible_ids = get_visible_user_ids(user_id, db, target_user_id=target_user_id)
    if not visible_ids:
        return {"sources": []}

    items = (
        db.query(ExternalDriveSource)
        .filter(
            (ExternalDriveSource.created_by_user_id.in_(visible_ids))
            | (
                ExternalDriveSource.created_by_user_id.is_(None)
                & ExternalDriveSource.user_id.in_(visible_ids)
            )
        )
        .order_by(ExternalDriveSource.created_at.desc(), ExternalDriveSource.id.desc())
        .all()
    )
    user_map = _load_user_map(db, {(s.created_by_user_id or s.user_id) for s in items})
    return {"sources": [serialize_external_source(item, user_map) for item in items]}


@router.post("/external-sources", status_code=status.HTTP_201_CREATED)
def create_external_source(
    payload: ExternalSourceCreateRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    name = payload.name.strip()
    provider = payload.provider.strip().lower()
    source_target = payload.source_target.strip()
    interval = max(1, min(1440, int(payload.sync_interval_minutes)))
    drive_item_id = (payload.drive_item_id or "").strip() or None
    drive_item_kind = (payload.drive_item_kind or "").strip() or None
    use_oauth = bool(payload.use_oauth or drive_item_id)

    if not name:
        raise HTTPException(status_code=400, detail="Connection name is required.")
    if provider not in VALID_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail="Provider must be 'google_drive', 'google_sheets', or 'external_url'.",
        )

    owner_id = get_workspace_owner_id(user_id, db)
    oauth_token_id = None

    if use_oauth:
        if not drive_item_id:
            raise HTTPException(
                status_code=400,
                detail="Select a Google Drive file, Google Sheet, or folder from your connected Drive.",
            )
        oauth_row = (
            db.query(GoogleOAuthToken)
            .filter(GoogleOAuthToken.user_id == owner_id)
            .first()
        )
        if not oauth_row:
            raise HTTPException(
                status_code=400,
                detail="Connect your Google Drive account first before linking a private Drive item.",
            )
        oauth_token_id = oauth_row.id
        if not source_target:
            source_target = f"drive://{drive_item_id}"
        if not drive_item_kind:
            drive_item_kind = "spreadsheet" if provider == "google_sheets" else "file"
    else:
        if not source_target:
            raise HTTPException(status_code=400, detail="Drive folder or link URL is required.")
        if source_target not in DRIVE_FOLDER_PRESETS:
            download_url, _ = _resolve_external_download_url(provider, source_target)
            _validate_safe_public_https_url(download_url)

    src = ExternalDriveSource(
        user_id=owner_id,
        created_by_user_id=user_id,
        oauth_token_id=oauth_token_id,
        drive_item_id=drive_item_id,
        drive_item_kind=drive_item_kind,
        name=name[:150],
        provider=provider,
        source_target=source_target,
        file_name=payload.file_name.strip()[:255] if payload.file_name else None,
        auto_sync_enabled=bool(payload.auto_sync_enabled),
        sync_interval_minutes=interval,
        last_sync_status="Connected",
        last_sync_message=(
            "Private Google Drive OAuth connection ready."
            if oauth_token_id
            else "Ready to fetch telemetry."
        ),
    )
    db.add(src)
    db.commit()
    db.refresh(src)

    user_map = _load_user_map(db, {user_id})
    return {
        "message": f"Connected '{src.name}' successfully.",
        "source": serialize_external_source(src, user_map),
    }


@router.patch("/external-sources/{source_id}")
def update_external_source(
    source_id: int,
    payload: ExternalSourceUpdateRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    src = (
        db.query(ExternalDriveSource)
        .filter(ExternalDriveSource.id == source_id)
        .first()
    )
    if not src:
        raise HTTPException(status_code=404, detail="Connected drive/source not found.")
    if not can_modify_user_record(user_id, src.created_by_user_id or src.user_id, db):
        raise HTTPException(
            status_code=403,
            detail="Read-only access: only the creator or company Admin can update this source.",
        )

    if payload.auto_sync_enabled is not None:
        src.auto_sync_enabled = bool(payload.auto_sync_enabled)
    if payload.sync_interval_minutes is not None:
        src.sync_interval_minutes = max(1, min(1440, int(payload.sync_interval_minutes)))

    db.commit()
    db.refresh(src)
    return {
        "message": "Automation schedule updated.",
        "source": serialize_external_source(src),
    }


@router.post("/external-sources/sync-due")
def trigger_all_automated_syncs(request: Request, db: Session = Depends(get_db)):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    visible_ids = get_visible_user_ids(user_id, db)
    query = db.query(ExternalDriveSource).filter(ExternalDriveSource.auto_sync_enabled.is_(True))
    if visible_ids is not None:
        query = query.filter(ExternalDriveSource.user_id.in_(visible_ids))

    sources = query.all()
    if not sources:
        raise HTTPException(
            status_code=400,
            detail="No external drives have Auto-Fetch enabled yet.",
        )

    uploads = []
    skipped_count = 0
    errors = []
    for src in sources:
        try:
            rec = sync_single_external_source(src, db, actor_user_id=user_id)
            if rec is not None:
                uploads.append(serialize_upload(rec))
            else:
                skipped_count += 1
        except HTTPException as exc:
            errors.append(f"{src.name}: {exc.detail}")

    return {
        "message": (
            f"Automated sync completed: {len(uploads)} source(s) ingested"
            + (f", {skipped_count} already up to date." if skipped_count else ".")
        ),
        "uploads": uploads,
        "skipped_count": skipped_count,
        "errors": errors,
    }


@router.post("/external-sources/{source_id}/sync", status_code=status.HTTP_201_CREATED)
def sync_external_source_now(
    source_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    src = (
        db.query(ExternalDriveSource)
        .filter(ExternalDriveSource.id == source_id)
        .first()
    )
    if not src:
        raise HTTPException(status_code=404, detail="Connected drive/source not found.")
    if not can_modify_user_record(user_id, src.created_by_user_id or src.user_id, db):
        raise HTTPException(
            status_code=403,
            detail="Read-only access: only the creator or company Admin can update this source.",
        )

    record = sync_single_external_source(src, db, actor_user_id=user_id)
    db.refresh(src)

    return {
        "message": (
            f"Fetched and validated '{record.file_name}' from '{src.name}'."
            if record is not None
            else (src.last_sync_message or f"'{src.name}' checked: already up to date.")
        ),
        "upload": serialize_upload(record) if record is not None else None,
        "skipped": record is None,
        "source": serialize_external_source(src),
    }


@router.delete("/external-sources/{source_id}")
def delete_external_source(
    source_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    src = (
        db.query(ExternalDriveSource)
        .filter(ExternalDriveSource.id == source_id)
        .first()
    )
    if not src:
        raise HTTPException(status_code=404, detail="Connected drive/source not found.")
    if not can_modify_user_record(user_id, src.created_by_user_id or src.user_id, db):
        raise HTTPException(
            status_code=403,
            detail="Read-only access: only the creator or company Admin can update this source.",
        )

    db.query(DriveSyncedFile).filter(
        DriveSyncedFile.external_source_id == src.id
    ).delete(synchronize_session=False)
    db.delete(src)
    db.commit()
    return {"message": "External drive connection removed."}


@router.get("/history")
def get_ingestion_history(
    request: Request,
    source: Optional[str] = Query(default=None),
    upload_status: Optional[str] = Query(default=None, alias="status"),
    search: Optional[str] = Query(default=None),
    target_user_id: Optional[int] = Query(default=None),
    limit: Optional[int] = Query(default=None, ge=1, le=200),
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "view_logs", db)

    visible_ids = get_visible_user_ids(user_id, db, target_user_id=target_user_id)
    if not visible_ids:
        return {"uploads": [], "folders": list(DRIVE_FOLDER_PRESETS.keys())}

    query = db.query(IngestionUpload).filter(IngestionUpload.user_id.in_(visible_ids))

    if source and source.lower() != "all":
        query = query.filter(IngestionUpload.source_type == source)

    if upload_status and upload_status.lower() != "all":
        query = query.filter(IngestionUpload.status == upload_status)

    if search and search.strip():
        pattern = f"%{search.strip()}%"
        query = query.filter(IngestionUpload.file_name.ilike(pattern))

    query = query.order_by(IngestionUpload.created_at.desc(), IngestionUpload.id.desc())

    if limit:
        query = query.limit(limit)

    items = query.all()
    user_map = _load_user_map(db, {u.user_id for u in items})
    return {
        "uploads": [serialize_upload(item, user_map) for item in items],
        "folders": list(DRIVE_FOLDER_PRESETS.keys()),
    }


@router.delete("/{upload_id}")
def delete_ingestion_upload(
    upload_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    user_id = get_authenticated_user_id(request)
    require_permission(user_id, "edit_logs", db)

    record = db.query(IngestionUpload).filter(IngestionUpload.id == upload_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Upload record not found.")

    if not can_modify_user_record(user_id, record.user_id, db):
        raise HTTPException(
            status_code=403,
            detail="Read-only access: only the uploader or company Admin can delete this file.",
        )

    db.query(DriveSyncedFile).filter(
        DriveSyncedFile.upload_id == record.id
    ).delete(synchronize_session=False)
    db.query(TelemetryBucket).filter(TelemetryBucket.upload_id == record.id).delete(
        synchronize_session=False
    )
    db.query(TelemetryFinding).filter(TelemetryFinding.upload_id == record.id).delete(
        synchronize_session=False
    )
    db.delete(record)
    db.commit()
    return {"message": "Upload record deleted."}
