import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import (
    EMAIL_REGEX,
    create_email_verify_token,
    hash_password,
    revoke_user_refresh_tokens,
    validate_password_rules,
)
from app.database import get_db
from app.emailer import (
    get_frontend_base_url,
    mask_smtp_config_summary,
    send_account_setup_email,
    send_smtp_test_email,
)
from app.models.access import UserAccess
from app.models.external_source import ExternalDriveSource
from app.models.ingestion import IngestionUpload
from app.models.user import User
from app.rbac import (
    FULL_PERMISSIONS,
    SETTING_REQUIRE_ADMIN_CONFIRMATION,
    ensure_primary_super_admin,
    get_or_create_user_access,
    get_setting_bool,
    get_workspace_owner_id,
    normalize_permissions,
    require_permission,
    serialize_user_with_access,
    set_setting_bool,
)

router = APIRouter(prefix="/api/access", tags=["Role Hierarchy & Access Control"])


class PermissionsPayload(BaseModel):
    view_logs: bool = True
    edit_logs: bool = False
    admin_control: bool = False


class CreateManagedUserRequest(BaseModel):
    full_name: str
    email: str
    password: str
    role: str = "employee"
    permissions: Optional[PermissionsPayload] = None


class UpdateManagedUserRequest(BaseModel):
    permissions: Optional[PermissionsPayload] = None
    is_active: Optional[bool] = None


class UpdateSettingsRequest(BaseModel):
    require_admin_email_confirmation: bool


class ResendConfirmationRequest(BaseModel):
    require_reconfirm: bool = False


def get_actor_user_id(request: Request) -> int:
    user = getattr(request.state, "user", None)
    if not user or "id" not in user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )
    return int(user["id"])


def format_permissions_label(perms: dict) -> str:
    labels = []
    if perms.get("view_logs"):
        labels.append("Checking Logs")
    if perms.get("edit_logs"):
        labels.append("Changing Logs")
    if perms.get("admin_control"):
        labels.append("Admin Control")
    return ", ".join(labels) if labels else "Limited Viewer"


@router.get("/users")
def list_managed_users(request: Request, db: Session = Depends(get_db)):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    workspace_owner_id = get_workspace_owner_id(actor_id, db)

    if actor_access.role == "super_admin":
        users = db.query(User).order_by(User.id.asc()).all()
    else:
        allowed_accesses = (
            db.query(UserAccess)
            .filter(
                (UserAccess.user_id == workspace_owner_id)
                | (UserAccess.created_by_user_id == workspace_owner_id)
            )
            .all()
        )
        allowed_ids = {item.user_id for item in allowed_accesses}
        allowed_ids.add(actor_id)
        users = db.query(User).filter(User.id.in_(allowed_ids)).order_by(User.id.asc()).all()

    user_name_by_id = {u.id: u.full_name for u in db.query(User).all()}
    result = []
    for u in users:
        item = serialize_user_with_access(u, db)
        creator_id = item.get("created_by_user_id")
        item["created_by_name"] = user_name_by_id.get(creator_id, "System Root")
        result.append(item)

    return {"users": result}


@router.post("/users", status_code=status.HTTP_201_CREATED)
def create_managed_user(
    payload: CreateManagedUserRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        raise HTTPException(status_code=401, detail="Authenticated account not found.")

    actor_access = require_permission(actor_id, "admin_control", db)
    ensure_primary_super_admin(db)

    full_name = payload.full_name.strip()
    email = payload.email.strip().lower()
    password = payload.password
    target_role = payload.role.strip().lower()

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")
    if not email or not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    validate_password_rules(password, password)

    if target_role not in ("admin", "employee"):
        raise HTTPException(
            status_code=400,
            detail="Role must be 'admin' or 'employee'.",
        )

    # Strictly enforce hierarchy: only Super Admin can create Admins
    if target_role == "admin" and actor_access.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin can add Admin (end-user) accounts.",
        )

    existing_user = db.query(User).filter(User.email == email).first()
    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="An account with this email already exists.",
        )

    require_admin_confirm = get_setting_bool(SETTING_REQUIRE_ADMIN_CONFIRMATION, db, default=True)
    # Employees always start Pending until they click Accept & Complete Setup; Admins follow Super Admin setting
    needs_confirmation = True if target_role == "employee" else require_admin_confirm

    if target_role == "admin":
        perms_dict = dict(FULL_PERMISSIONS)
        owner_id = actor_id
    else:
        raw_perms = payload.permissions.model_dump() if payload.permissions else {}
        perms_dict = normalize_permissions(raw_perms, "employee")
        owner_id = get_workspace_owner_id(actor_id, db)

    new_user = User(
        full_name=full_name,
        email=email,
        password_hash=hash_password(password),
    )

    try:
        db.add(new_user)
        db.flush()

        new_access = UserAccess(
            user_id=new_user.id,
            role=target_role,
            created_by_user_id=owner_id,
            permissions=json.dumps(perms_dict),
            email_confirmed=not needs_confirmation,
            is_active=True,
        )
        db.add(new_access)
        db.commit()
        db.refresh(new_user)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Could not register user account due to duplicate email or database constraint.",
        ) from exc

    verify_token = create_email_verify_token(new_user)
    setup_link = f"{get_frontend_base_url()}/verify-email?token={verify_token}"
    email_status = send_account_setup_email(
        to_email=new_user.email,
        full_name=new_user.full_name,
        role=target_role,
        created_by_name=actor.full_name,
        setup_link=setup_link,
        require_confirmation=needs_confirmation,
        permissions_summary=format_permissions_label(perms_dict),
    )

    serialized = serialize_user_with_access(new_user, db)
    serialized["created_by_name"] = actor.full_name

    msg = (
        f"Setup request sent to '{new_user.full_name}' ({new_user.email}). Account stays Pending until they click Accept."
        if needs_confirmation
        else f"{target_role.capitalize()} '{new_user.full_name}' registered and ready to log in."
    )

    return {
        "message": msg,
        "user": serialized,
        "email_status": email_status,
        "email_confirmation_required": needs_confirmation,
    }


@router.patch("/users/{target_user_id}")
def update_managed_user(
    target_user_id: int,
    payload: UpdateManagedUserRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    workspace_owner_id = get_workspace_owner_id(actor_id, db)

    target_user = db.query(User).filter(User.id == target_user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user not found.")

    target_access = get_or_create_user_access(target_user, db)

    if target_access.role == "super_admin" and target_user.id != actor_id:
        raise HTTPException(status_code=403, detail="Cannot modify a Super Admin account.")

    if actor_access.role != "super_admin":
        if target_access.role != "employee" or target_access.created_by_user_id != workspace_owner_id:
            raise HTTPException(
                status_code=403,
                detail="You can only manage employees in your own workspace.",
            )

    if payload.is_active is not None:
        if target_user.id == actor_id and not payload.is_active:
            raise HTTPException(status_code=400, detail="You cannot disable your own account.")
        target_access.is_active = bool(payload.is_active)
        if not target_access.is_active:
            revoke_user_refresh_tokens(target_user.id, db)

    if payload.permissions is not None and target_access.role == "employee":
        perms_dict = normalize_permissions(payload.permissions.model_dump(), "employee")
        target_access.permissions = json.dumps(perms_dict)

    db.commit()
    return {
        "message": "User access updated successfully.",
        "user": serialize_user_with_access(target_user, db),
    }


@router.delete("/users/{target_user_id}")
def delete_managed_user(
    target_user_id: int,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    workspace_owner_id = get_workspace_owner_id(actor_id, db)

    if target_user_id == actor_id:
        raise HTTPException(status_code=400, detail="You cannot delete your own active account.")

    target_user = db.query(User).filter(User.id == target_user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found.")

    target_access = get_or_create_user_access(target_user, db)
    if target_access.role == "super_admin":
        raise HTTPException(status_code=403, detail="Cannot delete a Super Admin account.")

    if actor_access.role != "super_admin":
        if target_access.role != "employee" or target_access.created_by_user_id != workspace_owner_id:
            raise HTTPException(
                status_code=403,
                detail="You can only remove employees in your own workspace.",
            )

    # Remove access record cleanly; keep FK-safe fallback if user has created logs
    revoke_user_refresh_tokens(target_user.id, db)
    try:
        db.delete(target_access)
        db.delete(target_user)
        db.commit()
    except IntegrityError:
        db.rollback()
        target_access.is_active = False
        db.commit()
        return {
            "message": "User has linked activity logs, so their account was disabled instead of deleted.",
            "disabled_only": True,
        }

    return {"message": "User removed successfully."}


@router.get("/settings")
def get_access_settings(request: Request, db: Session = Depends(get_db)):
    actor_id = get_actor_user_id(request)
    user = db.query(User).filter(User.id == actor_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    access = get_or_create_user_access(user, db)
    return {
        "require_admin_email_confirmation": get_setting_bool(
            SETTING_REQUIRE_ADMIN_CONFIRMATION, db, default=True
        ),
        "can_edit_settings": access.role == "super_admin",
        "role": access.role,
        "smtp": mask_smtp_config_summary(),
    }


@router.put("/settings")
def update_access_settings(
    payload: UpdateSettingsRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    user = db.query(User).filter(User.id == actor_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    access = get_or_create_user_access(user, db)
    if access.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin can modify system confirmation rules.",
        )

    updated_val = set_setting_bool(
        SETTING_REQUIRE_ADMIN_CONFIRMATION,
        payload.require_admin_email_confirmation,
        actor_id,
        db,
    )
    return {
        "message": "Settings updated successfully.",
        "require_admin_email_confirmation": updated_val,
    }


@router.post("/users/{target_user_id}/resend-confirmation")
def resend_confirmation_setup_email(
    target_user_id: int,
    request: Request,
    payload: ResendConfirmationRequest | None = None,
    db: Session = Depends(get_db),
):
    """Regenerate and send setup/confirmation email for an Admin or Employee."""
    actor_id = get_actor_user_id(request)
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        raise HTTPException(status_code=401, detail="Authenticated account not found.")

    actor_access = require_permission(actor_id, "admin_control", db)
    workspace_owner_id = get_workspace_owner_id(actor_id, db)

    target_user = db.query(User).filter(User.id == target_user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user not found.")

    target_access = get_or_create_user_access(target_user, db)
    if actor_access.role != "super_admin":
        if target_access.role != "employee" or target_access.created_by_user_id != workspace_owner_id:
            raise HTTPException(status_code=403, detail="You can only manage employees in your workspace.")

    if payload and payload.require_reconfirm and target_access.role != "super_admin":
        target_access.email_confirmed = False
        revoke_user_refresh_tokens(target_user.id, db)
        db.commit()
        db.refresh(target_access)

    verify_token = create_email_verify_token(target_user)
    setup_link = f"{get_frontend_base_url()}/verify-email?token={verify_token}"
    perms_dict = normalize_permissions(target_access.permissions, target_access.role)
    email_status = send_account_setup_email(
        to_email=target_user.email,
        full_name=target_user.full_name,
        role=target_access.role,
        created_by_name=actor.full_name,
        setup_link=setup_link,
        require_confirmation=not target_access.email_confirmed,
        permissions_summary=format_permissions_label(perms_dict),
    )

    serialized = serialize_user_with_access(target_user, db)
    return {
        "message": (
            f"Setup acceptance request sent to {target_user.email} (Pending confirmation)."
            if not target_access.email_confirmed
            else f"Confirmation setup message prepared for {target_user.email}."
        ),
        "user": serialized,
        "email_status": email_status,
    }


@router.get("/super-admin/overview")
def get_super_admin_overview(request: Request, db: Session = Depends(get_db)):
    """Return full Super Admin organization hierarchy, counts, and platform activity."""
    actor_id = get_actor_user_id(request)
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    actor_access = get_or_create_user_access(actor, db)
    if actor_access.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Super Admin role is required to view the Super Admin console.",
        )

    all_users = db.query(User).order_by(User.id.asc()).all()
    serialized = [serialize_user_with_access(u, db) for u in all_users]
    name_by_id = {u["id"]: u["full_name"] for u in serialized}

    admins = [u for u in serialized if u["role"] == "admin"]
    employees = [u for u in serialized if u["role"] == "employee"]
    super_admins = [u for u in serialized if u["role"] == "super_admin"]

    employees_by_owner = {}
    for emp in employees:
        emp_copy = dict(emp)
        emp_copy["created_by_name"] = name_by_id.get(emp.get("created_by_user_id"), "System Root")
        employees_by_owner.setdefault(emp.get("created_by_user_id"), []).append(emp_copy)

    admins_tree = []
    matched_owner_ids = set()
    for adm in admins:
        adm_copy = dict(adm)
        adm_copy["created_by_name"] = name_by_id.get(adm.get("created_by_user_id"), "System Root")
        adm_copy["employees"] = employees_by_owner.get(adm["id"], [])
        matched_owner_ids.add(adm["id"])
        admins_tree.append(adm_copy)

    direct_employees = [
        emp
        for owner_id, list_emps in employees_by_owner.items()
        if owner_id not in matched_owner_ids
        for emp in list_emps
    ]

    pending_confirmations = sum(1 for u in serialized if not u["email_confirmed"])
    total_uploads = db.query(IngestionUpload).count()
    total_external_sources = db.query(ExternalDriveSource).count()

    return {
        "stats": {
            "super_admins": len(super_admins),
            "admins": len(admins),
            "employees": len(employees),
            "pending_confirmations": pending_confirmations,
            "total_uploads": total_uploads,
            "total_external_sources": total_external_sources,
        },
        "require_admin_email_confirmation": get_setting_bool(
            SETTING_REQUIRE_ADMIN_CONFIRMATION, db, default=True
        ),
        "smtp": mask_smtp_config_summary(),
        "admins_tree": admins_tree,
        "direct_employees": direct_employees,
    }


@router.post("/test-email")
def test_smtp_email_delivery(request: Request, db: Session = Depends(get_db)):
    """Send a test email to the signed-in user to verify SMTP settings."""
    actor_id = get_actor_user_id(request)
    user = db.query(User).filter(User.id == actor_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated.")

    res = send_smtp_test_email(user.email, user.full_name)
    return {
        "sent": res["sent"],
        "message": res["detail"],
    }
