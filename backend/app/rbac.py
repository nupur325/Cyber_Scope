from datetime import datetime, timezone
import json
from typing import Optional
from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.models.access import SystemSetting, UserAccess
from app.models.user import User

VALID_ROLES = {"super_admin", "admin", "employee"}
PERMISSION_KEYS = ("view_logs", "edit_logs", "admin_control")
SETTING_REQUIRE_ADMIN_CONFIRMATION = "require_admin_email_confirmation"

FULL_PERMISSIONS = {
    "view_logs": True,
    "edit_logs": True,
    "admin_control": True,
}


def normalize_permissions(raw_perms: dict | str | None, role: str) -> dict:
    """Return clean boolean permission dictionary for the user's role."""
    if role in ("super_admin", "admin"):
        return dict(FULL_PERMISSIONS)

    parsed = {}
    if isinstance(raw_perms, str):
        try:
            parsed = json.loads(raw_perms)
        except json.JSONDecodeError:
            parsed = {}
    elif isinstance(raw_perms, dict):
        parsed = raw_perms

    return {
        "view_logs": bool(parsed.get("view_logs", True)),
        "edit_logs": bool(parsed.get("edit_logs", False)),
        "admin_control": bool(parsed.get("admin_control", False)),
    }


def ensure_primary_super_admin(db: Session) -> None:
    """Ensure the earliest existing user receives super_admin if none exists yet."""
    existing_super = db.query(UserAccess).filter(UserAccess.role == "super_admin").first()
    if existing_super:
        return

    earliest_user = db.query(User).order_by(User.id.asc()).first()
    if not earliest_user:
        return

    access = db.query(UserAccess).filter(UserAccess.user_id == earliest_user.id).first()
    if access:
        access.role = "super_admin"
        access.permissions = json.dumps(FULL_PERMISSIONS)
        access.email_confirmed = True
        access.is_active = True
    else:
        access = UserAccess(
            user_id=earliest_user.id,
            role="super_admin",
            created_by_user_id=None,
            permissions=json.dumps(FULL_PERMISSIONS),
            email_confirmed=True,
            is_active=True,
        )
        db.add(access)
    db.commit()


def get_or_create_user_access(user: User, db: Session) -> UserAccess:
    """Fetch UserAccess row for a user, safely defaulting legacy users."""
    access = db.query(UserAccess).filter(UserAccess.user_id == user.id).first()
    if access:
        return access

    existing_super = db.query(UserAccess).filter(UserAccess.role == "super_admin").first()
    earliest_user = db.query(User).order_by(User.id.asc()).first()
    assigned_role = (
        "super_admin"
        if (not existing_super and earliest_user and earliest_user.id == user.id)
        else "admin"
    )

    access = UserAccess(
        user_id=user.id,
        role=assigned_role,
        created_by_user_id=None,
        permissions=json.dumps(FULL_PERMISSIONS),
        email_confirmed=True,
        is_active=True,
    )
    db.add(access)
    db.commit()
    db.refresh(access)
    return access


def serialize_user_with_access(user: User, db: Session) -> dict:
    """Return safe public user fields including role, permissions, and account status."""
    access = get_or_create_user_access(user, db)
    perms = normalize_permissions(access.permissions, access.role)
    setup_status = "confirmed" if access.email_confirmed else "pending"
    if not access.is_active:
        account_status = "disabled"
    elif not access.email_confirmed:
        account_status = "pending"
    else:
        account_status = "active"

    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": access.role,
        "permissions": perms,
        "email_confirmed": bool(access.email_confirmed),
        "is_active": bool(access.is_active),
        "setup_status": setup_status,
        "account_status": account_status,
        "request_sent_at": access.created_at.isoformat() if access.created_at else None,
        "created_by_user_id": access.created_by_user_id,
    }


def require_permission(user_id: int, perm_key: str, db: Session) -> UserAccess:
    """Verify active account + required permission, raising 403 otherwise."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found.",
        )

    access = get_or_create_user_access(user, db)
    if not access.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled.",
        )
    if not access.email_confirmed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email confirmation is required before performing this action.",
        )

    perms = normalize_permissions(access.permissions, access.role)
    if not perms.get(perm_key, False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Permission denied: '{perm_key}' authorization is required.",
        )
    return access


def get_workspace_owner_id(user_id: int, db: Session) -> int:
    """Return workspace Admin ID for employees so team logs & drives stay shared."""
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        return user_id
    access = get_or_create_user_access(user, db)
    if access.role == "employee" and access.created_by_user_id:
        return int(access.created_by_user_id)
    return user_id


def get_actor_user_id(request: Request) -> int:
    user = getattr(request.state, "user", None)
    if not user or "id" not in user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )
    return int(user["id"])


def get_visible_user_ids(actor_id: int, db: Session) -> Optional[list[int]]:
    """Return workspace user IDs visible to actor (None means super_admin sees all)."""
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        return [actor_id]
    access = get_or_create_user_access(actor, db)
    if access.role == "super_admin":
        return None

    owner_id = get_workspace_owner_id(actor_id, db)
    team_rows = (
        db.query(UserAccess.user_id)
        .filter((UserAccess.user_id == owner_id) | (UserAccess.created_by_user_id == owner_id))
        .all()
    )
    ids = {row[0] for row in team_rows}
    ids.add(owner_id)
    ids.add(actor_id)
    return list(ids)


def get_setting_bool(key: str, db: Session, default: bool = True) -> bool:
    row = db.query(SystemSetting).filter(SystemSetting.setting_key == key).first()
    if not row:
        return default
    return row.setting_value.strip().lower() == "true"


def set_setting_bool(key: str, value: bool, user_id: int, db: Session) -> bool:
    row = db.query(SystemSetting).filter(SystemSetting.setting_key == key).first()
    str_val = "true" if value else "false"
    if row:
        row.setting_value = str_val
        row.updated_by_user_id = user_id
        row.updated_at = datetime.now(timezone.utc)
    else:
        row = SystemSetting(
            setting_key=key,
            setting_value=str_val,
            updated_by_user_id=user_id,
        )
        db.add(row)
    db.commit()
    return value
