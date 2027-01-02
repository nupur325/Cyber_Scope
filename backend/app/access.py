import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import (
    create_email_verify_token,
    hash_password,
    is_valid_email,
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
from app.models.access import RefreshToken, SystemSetting, UserAccess, WorkspaceShare
from app.models.analysis import TelemetryBucket, TelemetryFinding
from app.models.external_source import DriveSyncedFile, ExternalDriveSource, GoogleOAuthToken
from app.models.ingestion import IngestionUpload
from app.models.report import SecurityReport
from app.models.user import User
from app.rbac import (
    FULL_PERMISSIONS,
    SETTING_REQUIRE_ADMIN_CONFIRMATION,
    ensure_primary_super_admin,
    get_company_member_ids,
    get_or_create_user_access,
    get_setting_bool,
    get_shared_source_ids,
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
    company_name: Optional[str] = None
    permissions: Optional[PermissionsPayload] = None


class UpdateManagedUserRequest(BaseModel):
    company_name: Optional[str] = None
    permissions: Optional[PermissionsPayload] = None
    is_active: Optional[bool] = None


class UpdateSettingsRequest(BaseModel):
    require_admin_email_confirmation: bool


class ResendConfirmationRequest(BaseModel):
    require_reconfirm: bool = False


class UpdateUserSharesRequest(BaseModel):
    viewer_user_ids: list[int] = []


class CreateShareRequest(BaseModel):
    source_user_id: int
    viewer_user_id: int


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


def _build_company_summary(admin_user: User, admin_access: UserAccess, emp_access_rows: list[UserAccess]) -> dict:
    """Build privacy-safe company overview entry (no employee names, emails, or telemetry data)."""
    total_employees = len(emp_access_rows)
    active_employees = sum(1 for row in emp_access_rows if row.is_active and row.email_confirmed)
    pending_employees = sum(1 for row in emp_access_rows if row.is_active and not row.email_confirmed)
    disabled_employees = sum(1 for row in emp_access_rows if not row.is_active)

    admin_is_active = bool(admin_access.is_active)
    admin_confirmed = bool(admin_access.email_confirmed)
    setup_status = "confirmed" if admin_confirmed else "pending"
    if not admin_is_active:
        account_status = "disabled"
    elif not admin_confirmed:
        account_status = "pending"
    else:
        account_status = "active"

    company_label = (admin_access.company_name or "").strip() or f"{admin_user.full_name}'s Organization"
    return {
        "id": admin_user.id,
        "company_name": company_label,
        "full_name": admin_user.full_name,
        "email": admin_user.email,
        "role": admin_access.role,
        "email_confirmed": admin_confirmed,
        "is_active": admin_is_active,
        "setup_status": setup_status,
        "account_status": account_status,
        "request_sent_at": admin_access.created_at.isoformat() if admin_access.created_at else None,
        "created_at": admin_user.created_at.isoformat() if admin_user.created_at else None,
        "total_employees": total_employees,
        "total_users": 1 + total_employees,
        "active_users": (1 if (admin_is_active and admin_confirmed) else 0) + active_employees,
        "pending_users": (1 if (admin_is_active and not admin_confirmed) else 0) + pending_employees,
        "disabled_users": (0 if admin_is_active else 1) + disabled_employees,
    }


@router.get("/users")
def list_managed_users(request: Request, db: Session = Depends(get_db)):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    workspace_owner_id = get_workspace_owner_id(actor_id, db)

    if actor_access.role == "super_admin":
        # Privacy isolation: Super Admin lists registered companies (Admins) with user counts only.
        admin_access_rows = (
            db.query(UserAccess)
            .filter(UserAccess.role == "admin")
            .order_by(UserAccess.user_id.asc())
            .all()
        )
        admin_ids = [row.user_id for row in admin_access_rows]
        admin_users = (
            {u.id: u for u in db.query(User).filter(User.id.in_(admin_ids)).all()}
            if admin_ids
            else {}
        )
        emp_rows = (
            db.query(UserAccess)
            .filter(
                UserAccess.role == "employee",
                UserAccess.created_by_user_id.in_(admin_ids),
            )
            .all()
            if admin_ids
            else []
        )
        emps_by_owner: dict[int, list[UserAccess]] = {}
        for er in emp_rows:
            emps_by_owner.setdefault(int(er.created_by_user_id), []).append(er)

        result = [
            _build_company_summary(admin_users[row.user_id], row, emps_by_owner.get(row.user_id, []))
            for row in admin_access_rows
            if row.user_id in admin_users
        ]
        return {"users": result}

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

    user_name_by_id = {u.id: u.full_name for u in users}
    result = []
    for u in users:
        item = serialize_user_with_access(u, db)
        creator_id = item.get("created_by_user_id")
        item["created_by_name"] = user_name_by_id.get(creator_id, "Platform Owner")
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
    company_name = (payload.company_name or "").strip()

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")
    if not email or not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    validate_password_rules(password, password)

    if target_role not in ("admin", "employee"):
        raise HTTPException(
            status_code=400,
            detail="Role must be 'admin' or 'employee'.",
        )

    # Strictly enforce hierarchy: only Super Admin can register company Admins;
    # Super Admin does not manage individual client employees.
    if target_role == "admin" and actor_access.role != "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Super Admin can add Admin (company owner) accounts.",
        )
    if target_role == "employee" and actor_access.role == "super_admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Employees must be registered by their company Admin inside their workspace.",
        )
    if target_role == "admin":
        if not company_name:
            raise HTTPException(status_code=400, detail="Company name is required for Admin registration.")
        if len(company_name) > 150:
            raise HTTPException(status_code=400, detail="Company name cannot exceed 150 characters.")
        duplicate_company = (
            db.query(UserAccess)
            .filter(
                UserAccess.role == "admin",
                func.lower(func.trim(UserAccess.company_name)) == company_name.lower(),
            )
            .first()
        )
        if duplicate_company:
            raise HTTPException(
                status_code=400,
                detail="A company with this name is already registered.",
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
            company_name=company_name[:150] if target_role == "admin" else None,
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

    label_prefix = f"{company_name} ({new_user.full_name})" if target_role == "admin" else f"'{new_user.full_name}'"
    msg = (
        f"Setup request sent to {label_prefix} ({new_user.email}). Account stays Pending until they click Accept."
        if needs_confirmation
        else f"{target_role.capitalize()} {label_prefix} registered and ready to log in."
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

    if actor_access.role == "super_admin":
        if target_access.role != "admin":
            raise HTTPException(
                status_code=403,
                detail="Privacy restriction: Super Admin can only manage client company Admin accounts.",
            )
    elif target_access.role != "employee" or target_access.created_by_user_id != workspace_owner_id:
        raise HTTPException(
            status_code=403,
            detail="You can only manage employees in your own workspace.",
        )

    if payload.company_name is not None and target_access.role == "admin":
        clean_company = payload.company_name.strip()
        if not clean_company:
            raise HTTPException(status_code=400, detail="Company name cannot be empty.")
        if len(clean_company) > 150:
            raise HTTPException(status_code=400, detail="Company name cannot exceed 150 characters.")
        duplicate_company = (
            db.query(UserAccess)
            .filter(
                UserAccess.role == "admin",
                UserAccess.user_id != target_user.id,
                func.lower(func.trim(UserAccess.company_name)) == clean_company.lower(),
            )
            .first()
        )
        if duplicate_company:
            raise HTTPException(
                status_code=400,
                detail="A company with this name is already registered.",
            )
        target_access.company_name = clean_company

    cascaded_employees_count = 0
    message = "User access updated successfully."

    if payload.is_active is not None:
        if target_user.id == actor_id and not payload.is_active:
            raise HTTPException(status_code=400, detail="You cannot disable your own account.")
        target_access.is_active = bool(payload.is_active)
        if not target_access.is_active:
            revoke_user_refresh_tokens(target_user.id, db)
            # Cascade disable to all employees under a disabled company Admin
            if target_access.role == "admin":
                emp_rows = (
                    db.query(UserAccess)
                    .filter(
                        UserAccess.role == "employee",
                        UserAccess.created_by_user_id == target_user.id,
                    )
                    .all()
                )
                for emp_row in emp_rows:
                    emp_row.is_active = False
                    revoke_user_refresh_tokens(emp_row.user_id, db)
                cascaded_employees_count = len(emp_rows)
                company_label = (target_access.company_name or target_user.full_name).strip()
                message = (
                    f"{company_label} disabled along with {cascaded_employees_count} employee account(s). "
                    "All active sessions were revoked."
                )
        elif target_access.role == "admin":
            company_label = (target_access.company_name or target_user.full_name).strip()
            message = (
                f"{company_label} Admin account re-enabled. "
                "Individual employee accounts remain disabled until re-enabled by their Admin."
            )

    if payload.permissions is not None and target_access.role == "employee":
        perms_dict = normalize_permissions(payload.permissions.model_dump(), "employee")
        target_access.permissions = json.dumps(perms_dict)

    db.commit()
    return {
        "message": message,
        "cascaded_employees_count": cascaded_employees_count,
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

    if actor_access.role == "super_admin":
        if target_access.role != "admin":
            raise HTTPException(
                status_code=403,
                detail="Privacy restriction: Super Admin can only delete client company Admin accounts.",
            )
        # Permanent company deletion: remove admin, all employees under them, and all company data atomically.
        company_label = (target_access.company_name or target_user.full_name).strip()
        emp_access_rows = (
            db.query(UserAccess)
            .filter(
                UserAccess.role == "employee",
                UserAccess.created_by_user_id == target_user.id,
            )
            .all()
        )
        emp_ids = [row.user_id for row in emp_access_rows]
        company_user_ids = [target_user.id, *emp_ids]

        try:
            db.query(WorkspaceShare).filter(
                WorkspaceShare.owner_id.in_(company_user_ids)
                | WorkspaceShare.source_user_id.in_(company_user_ids)
                | WorkspaceShare.viewer_user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(TelemetryBucket).filter(
                TelemetryBucket.owner_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(TelemetryFinding).filter(
                TelemetryFinding.owner_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(SecurityReport).filter(
                SecurityReport.user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            company_source_ids = [
                row.id
                for row in db.query(ExternalDriveSource.id)
                .filter(ExternalDriveSource.user_id.in_(company_user_ids))
                .all()
            ]
            if company_source_ids:
                db.query(DriveSyncedFile).filter(
                    DriveSyncedFile.external_source_id.in_(company_source_ids)
                ).delete(synchronize_session=False)
            db.query(ExternalDriveSource).filter(
                ExternalDriveSource.user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(GoogleOAuthToken).filter(
                GoogleOAuthToken.user_id.in_(company_user_ids)
                | GoogleOAuthToken.connected_by_user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(IngestionUpload).filter(
                IngestionUpload.user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(RefreshToken).filter(
                RefreshToken.user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(SystemSetting).filter(
                SystemSetting.updated_by_user_id.in_(company_user_ids)
            ).update({"updated_by_user_id": None}, synchronize_session=False)
            # Delete employee access rows before admin access row to satisfy self-referencing FK
            if emp_ids:
                db.query(UserAccess).filter(
                    UserAccess.user_id.in_(emp_ids)
                ).delete(synchronize_session=False)
            db.query(UserAccess).filter(
                UserAccess.user_id == target_user.id
            ).delete(synchronize_session=False)
            db.query(User).filter(
                User.id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=500,
                detail="Could not permanently delete company due to remaining linked database records.",
            ) from exc

        return {
            "message": (
                f"Permanently deleted '{company_label}' ({len(emp_ids)} employee account(s) "
                "and all associated company records removed)."
            ),
            "deleted_employees_count": len(emp_ids),
        }

    if target_access.role != "employee" or target_access.created_by_user_id != workspace_owner_id:
        raise HTTPException(
            status_code=403,
            detail="You can only remove employees in your own workspace.",
        )

    # Remove access record cleanly; keep FK-safe fallback if user has created logs
    revoke_user_refresh_tokens(target_user.id, db)
    db.query(WorkspaceShare).filter(
        (WorkspaceShare.source_user_id == target_user.id)
        | (WorkspaceShare.viewer_user_id == target_user.id)
    ).delete(synchronize_session=False)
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
    if actor_access.role == "super_admin":
        if target_access.role != "admin":
            raise HTTPException(
                status_code=403,
                detail="Privacy restriction: Super Admin can only resend setup links for client company Admins.",
            )
    elif target_access.role != "employee" or target_access.created_by_user_id != workspace_owner_id:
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
    """Return privacy-safe Super Admin overview: registered companies & user counts only.

    Never exposes individual client employee records, telemetry uploads, Drive links, or reports.
    """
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

    all_access = db.query(UserAccess).all()
    super_admin_count = sum(1 for row in all_access if row.role == "super_admin")
    admin_rows = sorted(
        (row for row in all_access if row.role == "admin"),
        key=lambda row: row.user_id,
    )
    admin_ids = [row.user_id for row in admin_rows]
    admin_users = (
        {u.id: u for u in db.query(User).filter(User.id.in_(admin_ids)).all()}
        if admin_ids
        else {}
    )

    emps_by_owner: dict[int, list[UserAccess]] = {}
    for row in all_access:
        if row.role == "employee" and row.created_by_user_id in admin_users:
            emps_by_owner.setdefault(int(row.created_by_user_id), []).append(row)

    companies = [
        _build_company_summary(admin_users[row.user_id], row, emps_by_owner.get(row.user_id, []))
        for row in admin_rows
        if row.user_id in admin_users
    ]

    total_employees = sum(c["total_employees"] for c in companies)
    total_users = sum(c["total_users"] for c in companies)
    active_companies = sum(1 for c in companies if c["is_active"])
    disabled_companies = sum(1 for c in companies if not c["is_active"])
    pending_confirmations = sum(1 for c in companies if not c["email_confirmed"])

    return {
        "stats": {
            "super_admins": super_admin_count,
            "companies": len(companies),
            "admins": len(companies),
            "employees": total_employees,
            "total_employees": total_employees,
            "total_users": total_users,
            "active_companies": active_companies,
            "disabled_companies": disabled_companies,
            "pending_confirmations": pending_confirmations,
        },
        "require_admin_email_confirmation": get_setting_bool(
            SETTING_REQUIRE_ADMIN_CONFIRMATION, db, default=True
        ),
        "smtp": mask_smtp_config_summary(),
        "companies": companies,
    }


@router.get("/viewable-scopes")
def get_viewable_scopes(request: Request, db: Session = Depends(get_db)):
    """Return workspace scopes the signed-in user is allowed to filter by."""
    actor_id = get_actor_user_id(request)
    actor = db.query(User).filter(User.id == actor_id).first()
    if not actor:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    access = get_or_create_user_access(actor, db)
    if access.role == "super_admin":
        return {"role": "super_admin", "scopes": []}

    owner_id = get_workspace_owner_id(actor_id, db)
    if access.role == "admin":
        member_ids = get_company_member_ids(owner_id, db)
        members = db.query(User).filter(User.id.in_(member_ids)).order_by(User.full_name.asc()).all()
        scopes = [{"key": "all", "label": "Whole Company", "user_id": None, "kind": "company"}]
        scopes.append({"key": str(actor_id), "label": f"My Work ({actor.full_name})", "user_id": actor_id, "kind": "self"})
        for m in members:
            if m.id == actor_id:
                continue
            scopes.append({"key": str(m.id), "label": m.full_name, "email": m.email, "user_id": m.id, "kind": "employee"})
        return {"role": "admin", "scopes": scopes}

    shared_ids = get_shared_source_ids(actor_id, owner_id, db)
    scopes = [{"key": str(actor_id), "label": "My Work", "user_id": actor_id, "kind": "self"}]
    if shared_ids:
        peers = db.query(User).filter(User.id.in_(shared_ids)).order_by(User.full_name.asc()).all()
        scopes.insert(0, {"key": "all", "label": "My Work + Shared With Me", "user_id": None, "kind": "combined"})
        for p in peers:
            scopes.append({
                "key": str(p.id),
                "label": f"{p.full_name} (Shared)",
                "email": p.email,
                "user_id": p.id,
                "kind": "shared",
            })
    return {"role": "employee", "scopes": scopes}


@router.get("/team-summary")
def get_company_team_summary(request: Request, db: Session = Depends(get_db)):
    """Return per-employee activity cards & share mappings for the company Admin."""
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    if actor_access.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only a company Admin can inspect all employee workspaces.",
        )

    owner_id = actor_id
    emp_access_rows = (
        db.query(UserAccess)
        .filter(UserAccess.role == "employee", UserAccess.created_by_user_id == owner_id)
        .order_by(UserAccess.user_id.asc())
        .all()
    )
    emp_ids = [int(r.user_id) for r in emp_access_rows]
    all_company_ids = [owner_id, *emp_ids]

    users_by_id = {
        u.id: u for u in db.query(User).filter(User.id.in_(all_company_ids)).all()
    }
    uploads = db.query(IngestionUpload).filter(IngestionUpload.user_id.in_(all_company_ids)).all()
    upload_owner_by_id = {int(u.id): int(u.user_id) for u in uploads}
    reports = db.query(SecurityReport).filter(SecurityReport.user_id.in_(all_company_ids)).all()
    findings = db.query(TelemetryFinding).filter(TelemetryFinding.owner_id == owner_id).all()
    shares = db.query(WorkspaceShare).filter(WorkspaceShare.owner_id == owner_id).all()

    shares_by_source: dict[int, list[dict]] = {}
    for sh in shares:
        viewer = users_by_id.get(sh.viewer_user_id)
        if viewer:
            shares_by_source.setdefault(int(sh.source_user_id), []).append({
                "share_id": sh.id,
                "user_id": viewer.id,
                "full_name": viewer.full_name,
                "email": viewer.email,
            })

    def _stats_for(uid: int) -> dict:
        u_uploads = [u for u in uploads if int(u.user_id) == uid]
        u_reports = [r for r in reports if int(r.user_id) == uid]
        u_open = sum(
            1
            for f in findings
            if f.status == "Open" and f.upload_id is not None and upload_owner_by_id.get(int(f.upload_id)) == uid
        )
        u_resolved = sum(
            1
            for f in findings
            if f.status == "Resolved" and f.resolved_by_user_id == uid
        )
        timestamps = [u.created_at for u in u_uploads if u.created_at] + [r.generated_at for r in u_reports if r.generated_at]
        last_at = max(timestamps).isoformat() if timestamps else None
        return {
            "uploads_count": len(u_uploads),
            "records_count": sum(int(u.total_records or 0) for u in u_uploads),
            "reports_count": len(u_reports),
            "open_issues": u_open,
            "resolved_issues": u_resolved,
            "last_activity_at": last_at,
        }

    employees_summary = []
    for row in emp_access_rows:
        user_obj = users_by_id.get(row.user_id)
        if not user_obj:
            continue
        item = serialize_user_with_access(user_obj, db)
        item.update(_stats_for(int(row.user_id)))
        item["shared_with"] = shares_by_source.get(int(row.user_id), [])
        employees_summary.append(item)

    admin_user = users_by_id.get(owner_id)
    admin_card = serialize_user_with_access(admin_user, db) if admin_user else None
    if admin_card:
        admin_card.update(_stats_for(owner_id))

    return {
        "admin": admin_card,
        "employees": employees_summary,
    }


@router.get("/shares")
def list_workspace_shares(request: Request, db: Session = Depends(get_db)):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    if actor_access.role != "admin":
        raise HTTPException(status_code=403, detail="Only a company Admin can manage work sharing.")

    emp_ids = [
        int(r.user_id)
        for r in db.query(UserAccess)
        .filter(UserAccess.role == "employee", UserAccess.created_by_user_id == actor_id)
        .all()
    ]
    users_by_id = {u.id: u for u in db.query(User).filter(User.id.in_(emp_ids)).all()} if emp_ids else {}
    rows = db.query(WorkspaceShare).filter(WorkspaceShare.owner_id == actor_id).all()

    return {
        "shares": [
            {
                "id": sh.id,
                "source_user_id": sh.source_user_id,
                "source_name": users_by_id[sh.source_user_id].full_name if sh.source_user_id in users_by_id else "Unknown",
                "viewer_user_id": sh.viewer_user_id,
                "viewer_name": users_by_id[sh.viewer_user_id].full_name if sh.viewer_user_id in users_by_id else "Unknown",
                "created_at": sh.created_at.isoformat() if sh.created_at else None,
            }
            for sh in rows
        ],
        "employees": [
            {"id": u.id, "full_name": u.full_name, "email": u.email}
            for u in sorted(users_by_id.values(), key=lambda x: x.full_name.lower())
        ],
    }


@router.put("/users/{source_user_id}/shares")
def replace_user_workspace_shares(
    source_user_id: int,
    payload: UpdateUserSharesRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Replace the exact set of peer employees allowed to view source_user_id's work."""
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    if actor_access.role != "admin":
        raise HTTPException(status_code=403, detail="Only a company Admin can change work sharing.")

    company_emp_ids = {
        int(r.user_id)
        for r in db.query(UserAccess)
        .filter(UserAccess.role == "employee", UserAccess.created_by_user_id == actor_id)
        .all()
    }
    if int(source_user_id) not in company_emp_ids:
        raise HTTPException(status_code=404, detail="Source employee not found in your company.")

    clean_viewer_ids = sorted({
        int(vid)
        for vid in (payload.viewer_user_ids or [])
        if int(vid) != int(source_user_id) and int(vid) in company_emp_ids
    })

    db.query(WorkspaceShare).filter(
        WorkspaceShare.owner_id == actor_id,
        WorkspaceShare.source_user_id == source_user_id,
    ).delete(synchronize_session=False)

    for vid in clean_viewer_ids:
        db.add(
            WorkspaceShare(
                owner_id=actor_id,
                source_user_id=source_user_id,
                viewer_user_id=vid,
                granted_by_user_id=actor_id,
            )
        )
    db.commit()

    viewers = (
        db.query(User).filter(User.id.in_(clean_viewer_ids)).all()
        if clean_viewer_ids
        else []
    )
    return {
        "message": f"Updated work-sharing settings ({len(clean_viewer_ids)} viewer(s) selected).",
        "source_user_id": source_user_id,
        "shared_with": [
            {"user_id": v.id, "full_name": v.full_name, "email": v.email}
            for v in sorted(viewers, key=lambda x: x.full_name.lower())
        ],
    }


@router.post("/shares", status_code=status.HTTP_201_CREATED)
def create_workspace_share(
    payload: CreateShareRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    if actor_access.role != "admin":
        raise HTTPException(status_code=403, detail="Only a company Admin can share employee work.")

    if payload.source_user_id == payload.viewer_user_id:
        raise HTTPException(status_code=400, detail="An employee already has access to their own work.")

    company_emp_ids = {
        int(r.user_id)
        for r in db.query(UserAccess)
        .filter(UserAccess.role == "employee", UserAccess.created_by_user_id == actor_id)
        .all()
    }
    if payload.source_user_id not in company_emp_ids or payload.viewer_user_id not in company_emp_ids:
        raise HTTPException(status_code=404, detail="Both employees must belong to your company.")

    existing = (
        db.query(WorkspaceShare)
        .filter(
            WorkspaceShare.source_user_id == payload.source_user_id,
            WorkspaceShare.viewer_user_id == payload.viewer_user_id,
        )
        .first()
    )
    if existing:
        return {"message": "Already shared.", "id": existing.id}

    row = WorkspaceShare(
        owner_id=actor_id,
        source_user_id=payload.source_user_id,
        viewer_user_id=payload.viewer_user_id,
        granted_by_user_id=actor_id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"message": "Work shared successfully.", "id": row.id}


@router.delete("/shares/{share_id}")
def delete_workspace_share(share_id: int, request: Request, db: Session = Depends(get_db)):
    actor_id = get_actor_user_id(request)
    actor_access = require_permission(actor_id, "admin_control", db)
    if actor_access.role != "admin":
        raise HTTPException(status_code=403, detail="Only a company Admin can remove shares.")

    row = (
        db.query(WorkspaceShare)
        .filter(WorkspaceShare.id == share_id, WorkspaceShare.owner_id == actor_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="Share entry not found.")
    db.delete(row)
    db.commit()
    return {"message": "Share removed."}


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
