"""Google OAuth 2.0 & Google Drive v3 API client helpers for private Drive sync."""

from datetime import datetime, timedelta, timezone
import json
import os
from typing import Optional
import urllib.error
from urllib.parse import quote, urlencode
import urllib.request

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.external_source import GoogleOAuthToken

GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
GOOGLE_DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files"

GOOGLE_FOLDER_MIME = "application/vnd.google-apps.folder"
GOOGLE_SHEET_MIME = "application/vnd.google-apps.spreadsheet"
SUPPORTED_TELEMETRY_EXTENSIONS = (".csv", ".json")
MAX_DRIVE_DOWNLOAD_BYTES = 20 * 1024 * 1024


def get_google_oauth_config() -> dict:
    """Return Google OAuth configuration presence without exposing secrets."""
    client_id = (os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    client_secret = (os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    return {
        "client_id": client_id,
        "client_secret": client_secret,
        "client_id_configured": bool(client_id),
        "client_secret_configured": bool(client_secret),
        "ready": bool(client_id and client_secret),
    }


def _extract_google_error(raw_body: bytes, fallback: str) -> str:
    try:
        parsed = json.loads(raw_body.decode("utf-8", errors="ignore"))
        if isinstance(parsed, dict):
            if parsed.get("error_description"):
                return str(parsed["error_description"])
            err = parsed.get("error")
            if isinstance(err, dict) and err.get("message"):
                return str(err["message"])
            if isinstance(err, str):
                return err
    except Exception:
        pass
    return fallback


def _http_json(
    url: str,
    *,
    method: str = "GET",
    form_data: Optional[dict] = None,
    access_token: str = "",
) -> dict:
    headers = {"User-Agent": "CyberScope-Drive-Sync/1.0"}
    body_bytes = None

    if form_data is not None:
        body_bytes = urlencode(form_data).encode("utf-8")
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    if access_token:
        headers["Authorization"] = f"Bearer {access_token}"

    req = urllib.request.Request(url, data=body_bytes, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read()
            return json.loads(raw.decode("utf-8")) if raw else {}
    except urllib.error.HTTPError as exc:
        err_body = exc.read()
        msg = _extract_google_error(err_body, f"Google API returned HTTP {exc.code}.")
        status_code = 401 if exc.code == 401 else 400
        raise HTTPException(status_code=status_code, detail=msg) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Unable to communicate with Google API: {exc}",
        ) from exc


def _http_bytes(url: str, access_token: str) -> bytes:
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {access_token}",
            "User-Agent": "CyberScope-Drive-Sync/1.0",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read(MAX_DRIVE_DOWNLOAD_BYTES + 1)
            if len(raw) > MAX_DRIVE_DOWNLOAD_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail="Google Drive file exceeds the 20 MB sync size limit.",
                )
            return raw
    except urllib.error.HTTPError as exc:
        err_body = exc.read()
        msg = _extract_google_error(err_body, f"Google Drive download failed (HTTP {exc.code}).")
        status_code = 401 if exc.code == 401 else 400
        raise HTTPException(status_code=status_code, detail=msg) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Failed downloading file from Google Drive: {exc}",
        ) from exc


def exchange_auth_code_for_tokens(code: str, redirect_uri: str = "postmessage") -> dict:
    """Exchange a Google OAuth authorization code for access and refresh tokens."""
    cfg = get_google_oauth_config()
    if not cfg["client_id_configured"] or not cfg["client_secret_configured"]:
        raise HTTPException(
            status_code=400,
            detail=(
                "Google OAuth backend setup is incomplete. Add GOOGLE_CLIENT_ID and "
                "GOOGLE_CLIENT_SECRET to backend/.env first."
            ),
        )

    cleaned_code = (code or "").strip()
    if not cleaned_code:
        raise HTTPException(status_code=400, detail="Google authorization code is required.")

    return _http_json(
        GOOGLE_OAUTH_TOKEN_URL,
        method="POST",
        form_data={
            "code": cleaned_code,
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "redirect_uri": (redirect_uri or "postmessage").strip(),
            "grant_type": "authorization_code",
        },
    )


def fetch_google_user_email(access_token: str) -> str:
    """Fetch the connected Google account email address."""
    try:
        profile = _http_json(GOOGLE_USERINFO_URL, access_token=access_token)
        email = (profile.get("email") or "").strip()
        return email or "Google Drive Account"
    except HTTPException:
        return "Google Drive Account"


def refresh_google_access_token(oauth_row: GoogleOAuthToken, db: Session) -> str:
    """Return a valid Google access token, refreshing it via refresh_token when near expiry."""
    now = datetime.now(timezone.utc)
    expires_at = oauth_row.token_expires_at
    if expires_at is not None and expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if oauth_row.access_token and expires_at and expires_at > (now + timedelta(seconds=90)):
        return oauth_row.access_token

    if not oauth_row.refresh_token:
        raise HTTPException(
            status_code=401,
            detail="Google Drive access token expired and no refresh token was saved. Reconnect Google Drive.",
        )

    cfg = get_google_oauth_config()
    if not cfg["client_id_configured"] or not cfg["client_secret_configured"]:
        raise HTTPException(
            status_code=400,
            detail="GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required in backend/.env to refresh Drive tokens.",
        )

    refreshed = _http_json(
        GOOGLE_OAUTH_TOKEN_URL,
        method="POST",
        form_data={
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "refresh_token": oauth_row.refresh_token,
            "grant_type": "refresh_token",
        },
    )
    new_access = (refreshed.get("access_token") or "").strip()
    if not new_access:
        raise HTTPException(
            status_code=401,
            detail="Google did not return a refreshed access token. Reconnect Google Drive.",
        )

    expires_in = int(refreshed.get("expires_in") or 3600)
    oauth_row.access_token = new_access
    if refreshed.get("refresh_token"):
        oauth_row.refresh_token = refreshed["refresh_token"]
    oauth_row.token_expires_at = now + timedelta(seconds=max(60, expires_in))
    oauth_row.updated_at = now
    db.commit()
    return new_access


def classify_drive_item_kind(mime_type: str) -> str:
    if mime_type == GOOGLE_FOLDER_MIME:
        return "folder"
    if mime_type == GOOGLE_SHEET_MIME:
        return "spreadsheet"
    return "file"


def is_supported_telemetry_file(mime_type: str, file_name: str) -> bool:
    if mime_type == GOOGLE_SHEET_MIME:
        return True
    lower = (file_name or "").strip().lower()
    if any(lower.endswith(ext) for ext in SUPPORTED_TELEMETRY_EXTENSIONS):
        return True
    return mime_type in {"text/csv", "application/csv", "application/json", "text/json"}


def _sanitize_drive_query_literal(value: str) -> str:
    return (value or "").replace("\\", "\\\\").replace("'", "\\'").strip()


def _serialize_drive_file(item: dict) -> dict:
    mime = (item.get("mimeType") or "").strip()
    kind = classify_drive_item_kind(mime)
    raw_size = item.get("size")
    return {
        "id": item.get("id", ""),
        "name": item.get("name", "Untitled"),
        "mime_type": mime,
        "kind": kind,
        "is_folder": kind == "folder",
        "size_bytes": int(raw_size) if raw_size is not None else 0,
        "modified_time": item.get("modifiedTime") or "",
    }


def list_drive_items(
    access_token: str,
    *,
    parent_id: str = "root",
    search: str = "",
    kind: str = "all",
) -> list[dict]:
    """List non-trashed folders, CSV/JSON files, and Google Sheets in the user's Drive."""
    clauses = ["trashed = false"]
    clean_search = _sanitize_drive_query_literal(search)
    clean_parent = _sanitize_drive_query_literal(parent_id or "root")

    if clean_search:
        clauses.append(f"name contains '{clean_search}'")
    elif clean_parent:
        clauses.append(f"'{clean_parent}' in parents")

    if kind == "folders":
        clauses.append(f"mimeType = '{GOOGLE_FOLDER_MIME}'")
    elif kind == "files":
        clauses.append(
            f"(mimeType = '{GOOGLE_SHEET_MIME}' or mimeType = 'text/csv' "
            "or mimeType = 'application/json' or name contains '.csv' or name contains '.json')"
        )
    else:
        clauses.append(
            f"(mimeType = '{GOOGLE_FOLDER_MIME}' or mimeType = '{GOOGLE_SHEET_MIME}' "
            "or mimeType = 'text/csv' or mimeType = 'application/json' "
            "or name contains '.csv' or name contains '.json')"
        )

    params = urlencode(
        {
            "q": " and ".join(clauses),
            "pageSize": 100,
            "orderBy": "folder,modifiedTime desc,name",
            "fields": "files(id,name,mimeType,size,modifiedTime,parents)",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
        }
    )
    payload = _http_json(f"{GOOGLE_DRIVE_FILES_URL}?{params}", access_token=access_token)
    raw_files = payload.get("files") or []
    result = []
    for item in raw_files:
        mime = item.get("mimeType") or ""
        name = item.get("name") or ""
        if mime != GOOGLE_FOLDER_MIME and not is_supported_telemetry_file(mime, name):
            continue
        result.append(_serialize_drive_file(item))
    return result


def list_drive_folder_telemetry_files(access_token: str, folder_id: str) -> list[dict]:
    """List supported CSV, JSON, and Google Sheet files inside a specific Drive folder."""
    clean_folder = _sanitize_drive_query_literal(folder_id)
    if not clean_folder:
        raise HTTPException(status_code=400, detail="Google Drive folder ID is missing.")

    query = (
        f"trashed = false and '{clean_folder}' in parents and mimeType != '{GOOGLE_FOLDER_MIME}'"
    )
    params = urlencode(
        {
            "q": query,
            "pageSize": 50,
            "orderBy": "modifiedTime asc",
            "fields": "files(id,name,mimeType,size,modifiedTime)",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
        }
    )
    payload = _http_json(f"{GOOGLE_DRIVE_FILES_URL}?{params}", access_token=access_token)
    files = []
    for item in payload.get("files") or []:
        mime = item.get("mimeType") or ""
        name = item.get("name") or ""
        if is_supported_telemetry_file(mime, name):
            files.append(_serialize_drive_file(item))
    return files


def get_drive_item_metadata(access_token: str, item_id: str) -> dict:
    """Fetch metadata for a specific Google Drive file, folder, or spreadsheet."""
    clean_id = (item_id or "").strip()
    if not clean_id:
        raise HTTPException(status_code=400, detail="Google Drive item ID is missing.")

    params = urlencode(
        {
            "fields": "id,name,mimeType,size,modifiedTime,trashed",
            "supportsAllDrives": "true",
        }
    )
    url = f"{GOOGLE_DRIVE_FILES_URL}/{quote(clean_id, safe='')}?{params}"
    item = _http_json(url, access_token=access_token)
    if item.get("trashed"):
        raise HTTPException(
            status_code=400,
            detail="Selected Google Drive item is in Trash.",
        )
    return _serialize_drive_file(item)


def download_drive_file_bytes(
    access_token: str,
    *,
    file_id: str,
    mime_type: str,
    file_name: str,
) -> tuple[str, bytes, str]:
    """Download CSV/JSON or export a Google Sheet as CSV bytes."""
    safe_id = quote((file_id or "").strip(), safe="")
    if not safe_id:
        raise HTTPException(status_code=400, detail="Google Drive file ID is missing.")

    clean_name = (file_name or "drive_telemetry").strip()
    if mime_type == GOOGLE_SHEET_MIME:
        url = f"{GOOGLE_DRIVE_FILES_URL}/{safe_id}/export?mimeType=text/csv"
        raw_bytes = _http_bytes(url, access_token)
        target_name = clean_name if clean_name.lower().endswith(".csv") else f"{clean_name}.csv"
        return target_name, raw_bytes, "Google Sheets"

    url = f"{GOOGLE_DRIVE_FILES_URL}/{safe_id}?alt=media&supportsAllDrives=true"
    raw_bytes = _http_bytes(url, access_token)
    lower = clean_name.lower()
    if not any(lower.endswith(ext) for ext in SUPPORTED_TELEMETRY_EXTENSIONS):
        snippet = raw_bytes[:200].decode("utf-8", errors="ignore").lstrip()
        ext = ".json" if snippet.startswith("[") or snippet.startswith("{") else ".csv"
        clean_name = f"{clean_name}{ext}"
    return clean_name, raw_bytes, "Google Drive"
