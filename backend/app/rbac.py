from datetime import datetime, timezone
import json
from typing import Optional
from fastapi import HTTPException, Request, status
from sqlalchemy.orm import Session

from app.models.access import SystemSetting, UserAccess, WorkspaceShare
from app.models.user import User

VALID_ROLES = {"super_admin", "admin", "employee"}
PERMISSION_KEYS = ("view_logs", "edit_logs", "admin_control")
SETTING_REQUIRE_ADMIN_CONFIRMATION = "require_admin_email_confirmation"

FULL_PERMISSIONS = {
    "view_logs": True,
    "edit_logs": True,
    "admin_control": True,
}

# Product-owner (super_admin) has platform control only — never client company private telemetry/reports.
SUPER_ADMIN_PERMISSIONS = {
    "view_logs": False,
    "edit_logs": False,
    "admin_control": True,
}


def normalize_permissions(raw_perms: dict | str | None, role: str) -> dict:
    """Return clean boolean permission dictionary for the user's role."""
    if role == "super_admin":
        return dict(SUPER_ADMIN_PERMISSIONS)
    if role == "admin":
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
        # Ensure existing super_admin record never holds tenant data permissions
        current_perms = normalize_permissions(existing_super.permissions, "super_admin")
        expected_json = json.dumps(current_perms)
        if existing_super.permissions != expected_json:
            existing_super.permissions = expected_json
            db.commit()
        return

    earliest_user = db.query(User).order_by(User.id.asc()).first()
    if not earliest_user:
        return

    access = db.query(UserAccess).filter(UserAccess.user_id == earliest_user.id).first()
    if access:
        access.role = "super_admin"
        access.permissions = json.dumps(SUPER_ADMIN_PERMISSIONS)
        access.email_confirmed = True
        access.is_active = True
    else:
        access = UserAccess(
            user_id=earliest_user.id,
            role="super_admin",
            created_by_user_id=None,
            permissions=json.dumps(SUPER_ADMIN_PERMISSIONS),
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
    default_perms = (
        SUPER_ADMIN_PERMISSIONS if assigned_role == "super_admin" else FULL_PERMISSIONS
    )

    access = UserAccess(
        user_id=user.id,
        role=assigned_role,
        created_by_user_id=None,
        permissions=json.dumps(default_perms),
        email_confirmed=True,
        is_active=True,
    )
    db.add(access)
    db.commit()
    db.refresh(access)
    return access


def is_parent_company_disabled(access: UserAccess, db: Session) -> bool:
    """Return True if an employee's parent company Admin account is disabled."""
    if access.role != "employee" or not access.created_by_user_id:
        return False
    owner_access = (
        db.query(UserAccess)
        .filter(UserAccess.user_id == access.created_by_user_id)
        .first()
    )
    if not owner_access:
        return False
    return not bool(owner_access.is_active)


def resolve_company_name(access: UserAccess, db: Session) -> Optional[str]:
    """Return company_name for an Admin or their employee's parent Admin workspace."""
    if access.company_name and access.company_name.strip():
        return access.company_name.strip()
    if access.role == "employee" and access.created_by_user_id:
        owner_access = (
            db.query(UserAccess)
            .filter(UserAccess.user_id == access.created_by_user_id)
            .first()
        )
        if owner_access and owner_access.company_name and owner_access.company_name.strip():
            return owner_access.company_name.strip()
    return None


def serialize_user_with_access(user: User, db: Session) -> dict:
    """Return safe public user fields including role, company, permissions, and account status."""
    access = get_or_create_user_access(user, db)
    perms = normalize_permissions(access.permissions, access.role)
    company_name = resolve_company_name(access, db)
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
        "company_name": company_name,
        "permissions": perms,
        "email_confirmed": bool(access.email_confirmed),
        "is_active": bool(access.is_active),
        "setup_status": setup_status,
        "account_status": account_status,
        "request_sent_at": access.created_at.isoformat() if access.created_at else None,
        "created_by_user_id": access.created_by_user_id,
    }


def require_permission(user_id: int, perm_key: str, db: Session) -> UserAccess:
    """Verify active account, active parent company, and required permission (403 otherwise)."""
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
    if is_parent_company_disabled(access, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your company account has been disabled by the platform administrator.",
        )
    if not access.email_confirmed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Email confirmation is required before performing this action.",
        )

    perms = normalize_permissions(access.permissions, access.role)
    if not perms.get(perm_key, False):
        if access.role == "super_admin" and perm_key in ("view_logs", "edit_logs"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Privacy restriction: Super Admin cannot access client company telemetry data or reports.",
            )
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


def get_company_member_ids(owner_id: int, db: Session) -> list[int]:
    """Return the Admin ID plus all employee user IDs belonging to their company."""
    team_rows = (
        db.query(UserAccess.user_id)
        .filter((UserAccess.user_id == owner_id) | (UserAccess.created_by_user_id == owner_id))
        .all()
    )
    ids = {int(row[0]) for row in team_rows}
    ids.add(int(owner_id))
    return sorted(ids)


def get_shared_source_ids(viewer_user_id: int, owner_id: int, db: Session) -> list[int]:
    """Return employee IDs whose work the Admin has shared with viewer_user_id."""
    rows = (
        db.query(WorkspaceShare.source_user_id)
        .filter(
            WorkspaceShare.owner_id == owner_id,
            WorkspaceShare.viewer_user_id == viewer_user_id,
        )
        .all()
    )
    return sorted({int(r[0]) for r in rows})


def get_visible_user_ids(
    actor_id: int,
    db: Session,
    target_user_id: Optional[int] = None,
) -> list[int]:
    """Return user IDs whose work actor may view (Option 2: employee isolation + peer shares).

    - super_admin: strictly [] (cannot view any client company data).
    - admin: all company member IDs (or [target_user_id] when drilling into one employee).
    - employee: own ID + any peers explicitly shared via cs_workspace_shares.
    """
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        return [actor_id]
    access = get_or_create_user_access(actor, db)
    if access.role == "super_admin":
        if target_user_id is not None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Privacy restriction: Super Admin cannot access client company data.",
            )
        return []

    owner_id = get_workspace_owner_id(actor_id, db)

    if access.role == "admin":
        allowed_ids = set(get_company_member_ids(owner_id, db))
    else:
        shared_ids = get_shared_source_ids(actor_id, owner_id, db)
        allowed_ids = {int(actor_id), *shared_ids}

    if target_user_id is not None:
        if int(target_user_id) not in allowed_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to view this user's workspace.",
            )
        return [int(target_user_id)]

    return sorted(allowed_ids)


def can_modify_user_record(actor_id: int, record_user_id: int, db: Session) -> bool:
    """Only the owning user or their company Admin can edit/delete a record (peer shares are read-only)."""
    if int(actor_id) == int(record_user_id):
        return True
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        return False
    access = get_or_create_user_access(actor, db)
    if access.role != "admin":
        return False
    return int(record_user_id) in set(get_company_member_ids(actor_id, db))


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
