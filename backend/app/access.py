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
from app.models.access import RefreshToken, SystemSetting, UserAccess
from app.models.analysis import TelemetryBucket, TelemetryFinding
from app.models.external_source import ExternalDriveSource
from app.models.ingestion import IngestionUpload
from app.models.report import SecurityReport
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
    if not email or not EMAIL_REGEX.match(email):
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
            db.query(TelemetryBucket).filter(
                TelemetryBucket.owner_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(TelemetryFinding).filter(
                TelemetryFinding.owner_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(SecurityReport).filter(
                SecurityReport.user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(IngestionUpload).filter(
                IngestionUpload.user_id.in_(company_user_ids)
            ).delete(synchronize_session=False)
            db.query(ExternalDriveSource).filter(
                ExternalDriveSource.user_id.in_(company_user_ids)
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
