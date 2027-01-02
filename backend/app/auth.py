from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import threading
import time
import uuid

import bcrypt
from dotenv import load_dotenv
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.emailer import send_password_reset_otp_email
from app.models.access import RefreshToken, UserAccess
from app.models.user import User
from app.rbac import (
    FULL_PERMISSIONS,
    SUPER_ADMIN_PERMISSIONS,
    ensure_primary_super_admin,
    get_or_create_user_access,
    is_parent_company_disabled,
    normalize_permissions,
    serialize_user_with_access,
)

logger = logging.getLogger(__name__)

# Ensure environment variables are loaded even if auth.py is imported directly
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BASE_DIR, ".env"))
load_dotenv()

JWT_SECRET = (os.getenv("JWT_SECRET") or "").strip()
if not JWT_SECRET:
    JWT_SECRET = "cyberscope-dev-fallback-secret-set-jwt-secret-in-env"
    logger.warning(
        "JWT_SECRET is not set in backend/.env; using temporary development fallback secret."
    )

def _parse_positive_int(env_name: str, default: int) -> int:
    raw = (os.getenv(env_name) or "").strip()
    if not raw:
        return default
    try:
        parsed = int(raw)
        return parsed if parsed > 0 else default
    except ValueError:
        return default


JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = _parse_positive_int("ACCESS_TOKEN_EXPIRE_HOURS", 48)
ACCESS_REMEMBER_DAYS = _parse_positive_int("ACCESS_REMEMBER_DAYS", 10)
REFRESH_TOKEN_EXPIRE_DAYS = _parse_positive_int("REFRESH_TOKEN_EXPIRE_DAYS", 14)
REFRESH_REMEMBER_DAYS = _parse_positive_int("REFRESH_REMEMBER_DAYS", 30)
JWT_EXPIRE_HOURS = ACCESS_TOKEN_EXPIRE_HOURS
JWT_REMEMBER_DAYS = ACCESS_REMEMBER_DAYS
OTP_EXPIRE_MINUTES = 10
MAX_OTP_ATTEMPTS = 5
MAX_BCRYPT_BYTES = 72
EMAIL_REGEX = re.compile(
    r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$"
)
OTP_REGEX = re.compile(r"^\d{6}$")
_OTP_FAILED_ATTEMPTS: dict[str, int] = {}

# In-memory sliding-window rate limits for auth endpoints
LOGIN_WINDOW_SECONDS = 300
LOGIN_MAX_FAILURES_PER_ACCOUNT = 10
LOGIN_MAX_FAILURES_PER_IP = 30
FORGOT_WINDOW_SECONDS = 600
FORGOT_MAX_PER_EMAIL = 5
FORGOT_MAX_PER_IP = 20

_RATE_LOCK = threading.Lock()
_LOGIN_FAILURE_EVENTS: dict[str, list[float]] = {}
_FORGOT_PASSWORD_EVENTS: dict[str, list[float]] = {}


def is_valid_email(email: str) -> bool:
    """Strict practical email validation without external dependencies."""
    value = (email or "").strip()
    if not value or len(value) > 254 or value.count("@") != 1:
        return False
    if not EMAIL_REGEX.match(value):
        return False
    local, domain = value.split("@", 1)
    if not (1 <= len(local) <= 64) or not (3 <= len(domain) <= 253):
        return False
    if local.startswith(".") or local.endswith(".") or ".." in local:
        return False
    if ".." in domain:
        return False
    labels = domain.split(".")
    if len(labels) < 2:
        return False
    for label in labels:
        if not (1 <= len(label) <= 63) or label.startswith("-") or label.endswith("-"):
            return False
    return True


def _client_ip(request: Request) -> str:
    if request.client and request.client.host:
        return str(request.client.host)
    return "unknown"


def _prune_window(events: list[float], now: float, window_seconds: int) -> list[float]:
    cutoff = now - window_seconds
    return [ts for ts in events if ts > cutoff]


def _check_rate_limit(
    bucket: dict[str, list[float]],
    key: str,
    limit: int,
    window_seconds: int,
    detail: str,
) -> None:
    now = time.monotonic()
    with _RATE_LOCK:
        active = _prune_window(bucket.get(key, []), now, window_seconds)
        if active:
            bucket[key] = active
        else:
            bucket.pop(key, None)
        if len(active) >= limit:
            retry_after = max(1, int(window_seconds - (now - active[0])) + 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=detail,
                headers={"Retry-After": str(retry_after)},
            )


def _record_rate_event(
    bucket: dict[str, list[float]],
    key: str,
    window_seconds: int,
) -> None:
    now = time.monotonic()
    with _RATE_LOCK:
        if len(bucket) > 2000:
            stale_keys = [
                k for k, vals in bucket.items() if not _prune_window(vals, now, window_seconds)
            ]
            for stale_key in stale_keys:
                bucket.pop(stale_key, None)
        active = _prune_window(bucket.get(key, []), now, window_seconds)
        active.append(now)
        bucket[key] = active


def _clear_rate_key(bucket: dict[str, list[float]], key: str) -> None:
    with _RATE_LOCK:
        bucket.pop(key, None)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


class RegisterRequest(BaseModel):
    full_name: str
    email: str
    password: str
    confirm_password: str


class LoginRequest(BaseModel):
    email: str
    password: str
    remember_me: bool = False


class ForgotPasswordRequest(BaseModel):
    email: str


class VerifyResetOtpRequest(BaseModel):
    email: str
    otp: str
    otp_challenge: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str
    confirm_password: str


class UpdateProfileRequest(BaseModel):
    full_name: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str
    confirm_password: str


class VerifyEmailRequest(BaseModel):
    token: str
    new_password: str | None = None
    confirm_password: str | None = None


class RefreshTokenRequest(BaseModel):
    refresh_token: str


class LogoutRequest(BaseModel):
    refresh_token: str | None = None


def serialize_user(user: User, db: Session | None = None) -> dict:
    """Return safe public user fields without exposing password_hash."""
    if db is not None:
        return serialize_user_with_access(user, db)
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": "admin",
        "permissions": dict(FULL_PERMISSIONS),
        "email_confirmed": True,
        "is_active": True,
    }


def validate_password_rules(password: str, confirm_password: str) -> None:
    """Validate minimum length, bcrypt 72-byte UTF-8 limit, and confirmation match."""
    if len(password) < 6:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 6 characters long.",
        )

    if len(password.encode("utf-8")) > MAX_BCRYPT_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Password cannot exceed 72 bytes.",
        )

    if password != confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")


def hash_password(plain_password: str) -> str:
    """Hash a plain-text password using bcrypt."""
    password_bytes = plain_password.encode("utf-8")
    if len(password_bytes) > MAX_BCRYPT_BYTES:
        raise HTTPException(
            status_code=400,
            detail="Password cannot exceed 72 bytes.",
        )
    hashed = bcrypt.hashpw(password_bytes, bcrypt.gensalt())
    return hashed.decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    """Verify a plain-text password against a stored bcrypt hash."""
    password_bytes = plain_password.encode("utf-8")
    if len(password_bytes) > MAX_BCRYPT_BYTES:
        return False
    return bcrypt.checkpw(password_bytes, password_hash.encode("utf-8"))


def _hash_token(raw_token: str) -> str:
    """Compute a SHA-256 hex digest before persisting refresh tokens."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _as_utc(dt: datetime) -> datetime:
    """Normalize naive datetimes (e.g. SQLite) to timezone-aware UTC."""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def create_access_token(user: User, remember_me: bool = False, role: str = "admin") -> str:
    """Generate a signed JWT access token containing basic user claims."""
    lifetime = (
        timedelta(days=ACCESS_REMEMBER_DAYS)
        if remember_me
        else timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
    )
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "role": role,
        "remember_me": bool(remember_me),
        "token_type": "access",
        "exp": datetime.now(timezone.utc) + lifetime,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_refresh_token(user: User, db: Session, remember_me: bool = False) -> tuple[str, int]:
    """Generate and persist a hashed, revocable JWT refresh token."""
    lifetime = (
        timedelta(days=REFRESH_REMEMBER_DAYS)
        if remember_me
        else timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    )
    expires_at = datetime.now(timezone.utc) + lifetime
    jti = uuid.uuid4().hex
    payload = {
        "sub": str(user.id),
        "jti": jti,
        "token_type": "refresh",
        "remember_me": bool(remember_me),
        "exp": expires_at,
    }
    raw_token = jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)
    db.add(
        RefreshToken(
            user_id=user.id,
            token_jti=jti,
            token_hash=_hash_token(raw_token),
            remember_me=bool(remember_me),
            expires_at=expires_at,
        )
    )
    return raw_token, int(lifetime.total_seconds())


def issue_session_tokens(
    user: User,
    access: UserAccess,
    remember_me: bool,
    db: Session,
) -> dict:
    """Mint access + refresh token pair, commit DB state, and build auth payload."""
    access_token = create_access_token(user, remember_me=remember_me, role=access.role)
    refresh_token, refresh_expires_in = create_refresh_token(
        user,
        db,
        remember_me=remember_me,
    )
    db.commit()

    access_expires_in = int(
        (
            timedelta(days=ACCESS_REMEMBER_DAYS)
            if remember_me
            else timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
        ).total_seconds()
    )
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": access_expires_in,
        "refresh_expires_in": refresh_expires_in,
        "user": serialize_user(user, db),
    }


def revoke_refresh_token(raw_token: str, db: Session) -> bool:
    """Mark a single refresh token as revoked by hash."""
    clean_token = (raw_token or "").strip()
    if not clean_token:
        return False
    record = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.token_hash == _hash_token(clean_token),
            RefreshToken.revoked_at.is_(None),
        )
        .first()
    )
    if not record:
        return False
    record.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return True


def revoke_user_refresh_tokens(user_id: int, db: Session, *, commit: bool = False) -> int:
    """Revoke all active refresh tokens belonging to a user."""
    now = datetime.now(timezone.utc)
    updated = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.user_id == user_id,
            RefreshToken.revoked_at.is_(None),
        )
        .update({"revoked_at": now}, synchronize_session=False)
    )
    if commit:
        db.commit()
    return updated


def create_email_verify_token(user: User) -> str:
    """Generate a 48-hour signed JWT token for email setup/confirmation."""
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "purpose": "email_confirmation",
        "exp": datetime.now(timezone.utc) + timedelta(hours=48),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT access/purpose token, rejecting refresh tokens."""
    decoded = jwt.decode(
        token,
        JWT_SECRET,
        algorithms=[JWT_ALGORITHM],
        options={"require": ["exp", "sub"]},
    )
    if decoded.get("token_type") == "refresh":
        raise jwt.InvalidTokenError("Refresh token cannot be used as an access token.")
    return decoded


def decode_refresh_token(token: str) -> dict:
    """Decode and validate a JWT refresh token."""
    decoded = jwt.decode(
        token,
        JWT_SECRET,
        algorithms=[JWT_ALGORITHM],
        options={"require": ["exp", "sub", "jti"]},
    )
    if decoded.get("token_type") != "refresh":
        raise jwt.InvalidTokenError("Invalid refresh token type.")
    return decoded


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest, db: Session = Depends(get_db)):
    full_name = payload.full_name.strip()
    email = payload.email.strip().lower()
    password = payload.password
    confirm_password = payload.confirm_password

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")

    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    validate_password_rules(password, confirm_password)

    existing_user = db.query(User).filter(User.email == email).first()
    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="An account with this email already exists.",
        )

    ensure_primary_super_admin(db)
    has_any_user = db.query(User).first() is not None
    assigned_role = "admin" if has_any_user else "super_admin"
    initial_perms = SUPER_ADMIN_PERMISSIONS if assigned_role == "super_admin" else FULL_PERMISSIONS

    new_user = User(
        full_name=full_name,
        email=email,
        password_hash=hash_password(password),
    )
    try:
        db.add(new_user)
        db.flush()
        db.add(
            UserAccess(
                user_id=new_user.id,
                role=assigned_role,
                created_by_user_id=None,
                permissions=json.dumps(initial_perms),
                email_confirmed=True,
                is_active=True,
            )
        )
        db.commit()
        db.refresh(new_user)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="An account with this email already exists or conflicts with database constraints.",
        ) from exc

    return {
        "message": "Registration successful. Please log in.",
        "user": serialize_user(new_user, db),
    }


@router.post("/login")
def login_user(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    password = payload.password

    if not email or not password:
        raise HTTPException(
            status_code=400,
            detail="Email and password are required.",
        )

    ip = _client_ip(request)
    ip_key = f"ip:{ip}"
    acct_key = f"acct:{ip}:{email}"
    _check_rate_limit(
        _LOGIN_FAILURE_EVENTS,
        ip_key,
        LOGIN_MAX_FAILURES_PER_IP,
        LOGIN_WINDOW_SECONDS,
        "Too many failed login attempts from this network. Please wait a few minutes and try again.",
    )
    _check_rate_limit(
        _LOGIN_FAILURE_EVENTS,
        acct_key,
        LOGIN_MAX_FAILURES_PER_ACCOUNT,
        LOGIN_WINDOW_SECONDS,
        "Too many failed login attempts for this account. Please wait a few minutes and try again.",
    )

    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(password, user.password_hash):
        _record_rate_event(_LOGIN_FAILURE_EVENTS, ip_key, LOGIN_WINDOW_SECONDS)
        _record_rate_event(_LOGIN_FAILURE_EVENTS, acct_key, LOGIN_WINDOW_SECONDS)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    _clear_rate_key(_LOGIN_FAILURE_EVENTS, acct_key)

    access = get_or_create_user_access(user, db)
    if not access.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been disabled by an administrator.",
        )

    if is_parent_company_disabled(access, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your company account has been disabled by the platform administrator.",
        )

    if not access.email_confirmed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your setup request is pending. Please open your setup email link and click Accept & Complete Setup before signing in.",
        )

    return issue_session_tokens(user, access, bool(payload.remember_me), db)


@router.post("/refresh")
def refresh_session(payload: RefreshTokenRequest, db: Session = Depends(get_db)):
    """Exchange a valid refresh token for a rotated access + refresh token pair."""
    clean_token = (payload.refresh_token or "").strip()
    if not clean_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token is missing.",
        )

    try:
        decoded = decode_refresh_token(clean_token)
        user_id = int(decoded["sub"])
        jti = str(decoded["jti"])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        ) from exc
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
        ) from exc

    record = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.token_hash == _hash_token(clean_token),
            RefreshToken.token_jti == jti,
            RefreshToken.user_id == user_id,
        )
        .first()
    )
    now = datetime.now(timezone.utc)
    if not record or record.revoked_at is not None or _as_utc(record.expires_at) <= now:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token is expired or revoked. Please sign in again.",
        )

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        record.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists.",
        )

    access = get_or_create_user_access(user, db)
    if not access.is_active:
        record.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your account has been disabled by an administrator.",
        )

    if is_parent_company_disabled(access, db):
        record.revoked_at = now
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your company account has been disabled by the platform administrator.",
        )

    if not access.email_confirmed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your setup request is pending. Please open your setup email link and click Accept & Complete Setup before signing in.",
        )

    # Rotate: invalidate the used refresh token before issuing the replacement pair
    record.revoked_at = now
    return issue_session_tokens(user, access, bool(record.remember_me), db)


@router.post("/logout")
def logout_session(
    payload: LogoutRequest | None = None,
    db: Session = Depends(get_db),
):
    """Revoke the provided refresh token on logout."""
    if payload and payload.refresh_token:
        revoke_refresh_token(payload.refresh_token, db)
    return {"message": "Logged out successfully."}


def _password_fingerprint(password_hash: str) -> str:
    """Short hash of current password_hash so OTP/reset tokens become one-time-use automatically."""
    return hashlib.sha256((password_hash or "").encode("utf-8")).hexdigest()[:16]


def _compute_otp_mac(user_id: int, otp: str, pw_fp: str, jti: str) -> str:
    raw = f"{user_id}:{otp}:{pw_fp}:{jti}".encode("utf-8")
    return hmac.new(JWT_SECRET.encode("utf-8"), raw, hashlib.sha256).hexdigest()


def create_reset_token(user: User, pw_fp: str | None = None) -> str:
    """Generate a short-lived single-use JWT token for password reset."""
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "pw_fp": pw_fp or _password_fingerprint(user.password_hash),
        "purpose": "password_reset",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_otp_challenge_token(user: User, otp_code: str) -> str:
    """Create a signed 10-minute OTP challenge without storing OTP rows in DB."""
    jti = uuid.uuid4().hex[:16]
    pw_fp = _password_fingerprint(user.password_hash)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "jti": jti,
        "pw_fp": pw_fp,
        "otp_mac": _compute_otp_mac(user.id, otp_code, pw_fp, jti),
        "purpose": "password_reset_otp",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=OTP_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def _create_dummy_otp_challenge(email: str) -> str:
    """Create a structurally identical challenge token for non-existent emails to prevent enumeration."""
    jti = secrets.token_urlsafe(16)
    dummy_pw_fp = hashlib.sha256(secrets.token_bytes(32)).hexdigest()[:16]
    dummy_mac = hmac.new(
        JWT_SECRET.encode("utf-8"),
        f"dummy:{email}:{jti}:{secrets.token_hex(16)}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    payload = {
        "sub": "0",
        "email": email,
        "jti": jti,
        "pw_fp": dummy_pw_fp,
        "otp_mac": dummy_mac,
        "purpose": "password_reset_otp",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=OTP_EXPIRE_MINUTES),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if not is_valid_email(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    ip = _client_ip(request)
    ip_key = f"ip:{ip}"
    email_key = f"email:{ip}:{email}"
    _check_rate_limit(
        _FORGOT_PASSWORD_EVENTS,
        ip_key,
        FORGOT_MAX_PER_IP,
        FORGOT_WINDOW_SECONDS,
        "Too many password reset requests from this network. Please wait a few minutes and try again.",
    )
    _check_rate_limit(
        _FORGOT_PASSWORD_EVENTS,
        email_key,
        FORGOT_MAX_PER_EMAIL,
        FORGOT_WINDOW_SECONDS,
        "Too many password reset requests for this email. Please wait a few minutes and try again.",
    )
    _record_rate_event(_FORGOT_PASSWORD_EVENTS, ip_key, FORGOT_WINDOW_SECONDS)
    _record_rate_event(_FORGOT_PASSWORD_EVENTS, email_key, FORGOT_WINDOW_SECONDS)

    user = db.query(User).filter(User.email == email).first()
    if not user:
        return {
            "message": (
                f"If an account exists for {email}, a 6-digit OTP has been sent. "
                f"Check your inbox (valid for {OTP_EXPIRE_MINUTES} minutes)."
            ),
            "email": email,
            "otp_challenge": _create_dummy_otp_challenge(email),
            "email_sent": True,
            "expires_in_minutes": OTP_EXPIRE_MINUTES,
        }

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    otp_challenge = create_otp_challenge_token(user, otp_code)
    email_res = send_password_reset_otp_email(
        to_email=user.email,
        full_name=user.full_name,
        otp_code=otp_code,
        expire_minutes=OTP_EXPIRE_MINUTES,
    )

    msg = (
        f"If an account exists for {user.email}, a 6-digit OTP has been sent. "
        f"Check your inbox (valid for {OTP_EXPIRE_MINUTES} minutes)."
        if email_res["sent"]
        else f"6-digit OTP generated for {user.email}. {email_res['detail']}"
    )

    response = {
        "message": msg,
        "email": user.email,
        "otp_challenge": otp_challenge,
        "email_sent": email_res["sent"],
        "expires_in_minutes": OTP_EXPIRE_MINUTES,
    }
    if email_res.get("dev_otp"):
        response["dev_otp"] = email_res["dev_otp"]
    return response


@router.post("/verify-reset-otp")
def verify_reset_otp(payload: VerifyResetOtpRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    otp = (payload.otp or "").strip()
    challenge_token = (payload.otp_challenge or "").strip()

    if not OTP_REGEX.match(otp):
        raise HTTPException(status_code=400, detail="Please enter a valid 6-digit OTP.")

    if not challenge_token:
        raise HTTPException(status_code=400, detail="OTP session is missing. Please request a new OTP.")

    try:
        decoded = decode_access_token(challenge_token)
        if decoded.get("purpose") != "password_reset_otp":
            raise HTTPException(status_code=400, detail="Invalid OTP session.")
        user_id = int(decoded["sub"])
        token_email = str(decoded["email"]).lower()
        jti = str(decoded["jti"])
        pw_fp = str(decoded["pw_fp"])
        expected_mac = str(decoded["otp_mac"])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=400,
            detail="OTP has expired. Please request a new OTP.",
        ) from exc
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid OTP session.") from exc

    if token_email != email:
        raise HTTPException(status_code=400, detail="Email does not match the requested OTP.")

    failed_count = _OTP_FAILED_ATTEMPTS.get(jti, 0)
    if failed_count >= MAX_OTP_ATTEMPTS:
        raise HTTPException(
            status_code=400,
            detail="Too many incorrect OTP attempts. Please request a new OTP.",
        )

    user = db.query(User).filter(User.id == user_id).first() if user_id > 0 else None
    if not user:
        if len(_OTP_FAILED_ATTEMPTS) > 500:
            _OTP_FAILED_ATTEMPTS.clear()
        failed_count += 1
        _OTP_FAILED_ATTEMPTS[jti] = failed_count
        remaining = MAX_OTP_ATTEMPTS - failed_count
        if remaining <= 0:
            raise HTTPException(
                status_code=400,
                detail="Too many incorrect OTP attempts. Please request a new OTP.",
            )
        raise HTTPException(
            status_code=400,
            detail=f"Incorrect OTP. {remaining} attempt(s) remaining.",
        )

    current_pw_fp = _password_fingerprint(user.password_hash)
    if current_pw_fp != pw_fp:
        raise HTTPException(
            status_code=400,
            detail="This OTP has already been used. Please request a new OTP.",
        )

    provided_mac = _compute_otp_mac(user.id, otp, pw_fp, jti)
    if not hmac.compare_digest(expected_mac, provided_mac):
        if len(_OTP_FAILED_ATTEMPTS) > 500:
            _OTP_FAILED_ATTEMPTS.clear()
        failed_count += 1
        _OTP_FAILED_ATTEMPTS[jti] = failed_count
        remaining = MAX_OTP_ATTEMPTS - failed_count
        if remaining <= 0:
            raise HTTPException(
                status_code=400,
                detail="Too many incorrect OTP attempts. Please request a new OTP.",
            )
        raise HTTPException(
            status_code=400,
            detail=f"Incorrect OTP. {remaining} attempt(s) remaining.",
        )

    _OTP_FAILED_ATTEMPTS.pop(jti, None)
    reset_token = create_reset_token(user, pw_fp=current_pw_fp)
    return {
        "message": "OTP verified successfully. Please enter your new password.",
        "reset_token": reset_token,
    }


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    token = payload.token.strip()
    new_password = payload.new_password
    confirm_password = payload.confirm_password

    if not token:
        raise HTTPException(status_code=400, detail="Reset token is missing.")

    validate_password_rules(new_password, confirm_password)

    try:
        decoded = decode_access_token(token)
        if decoded.get("purpose") != "password_reset":
            raise HTTPException(status_code=400, detail="Invalid password reset token.")
        user_id = int(decoded["sub"])
        pw_fp = decoded.get("pw_fp")
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=400,
            detail="Reset link has expired. Please request a new one.",
        ) from exc
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail="Invalid password reset token.",
        ) from exc

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    if pw_fp and pw_fp != _password_fingerprint(user.password_hash):
        raise HTTPException(
            status_code=400,
            detail="This reset session has already been used. Please request a new OTP.",
        )

    user.password_hash = hash_password(new_password)
    revoke_user_refresh_tokens(user.id, db)
    db.commit()

    return {"message": "Password reset successful. Please sign in with your new password."}


def _decode_email_verify_token(token: str, db: Session) -> tuple[User, UserAccess]:
    clean_token = (token or "").strip()
    if not clean_token:
        raise HTTPException(status_code=400, detail="Verification token is missing.")

    try:
        decoded = decode_access_token(clean_token)
        if decoded.get("purpose") != "email_confirmation":
            raise HTTPException(status_code=400, detail="Invalid email confirmation token.")
        user_id = int(decoded["sub"])
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=400,
            detail="Confirmation link has expired. Ask your administrator to resend the setup request.",
        ) from exc
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail="Invalid email confirmation token.",
        ) from exc

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    access = get_or_create_user_access(user, db)
    return user, access


def _confirm_email_from_token(
    token: str,
    db: Session,
    new_password: str | None = None,
    confirm_password: str | None = None,
) -> dict:
    user, access = _decode_email_verify_token(token, db)

    if new_password or confirm_password:
        validate_password_rules(new_password or "", confirm_password or "")
        user.password_hash = hash_password(new_password or "")

    access.email_confirmed = True
    db.commit()

    return {
        "message": "Invitation accepted and account setup confirmed! You can now sign in to CyberScope.",
        "email": user.email,
        "role": access.role,
    }


@router.get("/verify-email/preview")
def verify_email_preview(token: str = Query(...), db: Session = Depends(get_db)):
    """Read-only preview of an invitation link before the user clicks Accept."""
    user, access = _decode_email_verify_token(token, db)
    perms = normalize_permissions(access.permissions, access.role)
    return {
        "valid": True,
        "full_name": user.full_name,
        "email": user.email,
        "role": access.role,
        "permissions": perms,
        "already_confirmed": bool(access.email_confirmed),
        "is_active": bool(access.is_active),
    }


@router.get("/verify-email")
def verify_email_get(token: str = Query(...), db: Session = Depends(get_db)):
    return _confirm_email_from_token(token, db)


@router.post("/verify-email")
def verify_email_post(payload: VerifyEmailRequest, db: Session = Depends(get_db)):
    return _confirm_email_from_token(
        payload.token,
        db,
        new_password=payload.new_password,
        confirm_password=payload.confirm_password,
    )


@router.get("/me")
def get_current_user(request: Request, db: Session = Depends(get_db)):
    """Protected endpoint verified by JWT middleware and database user lookup."""
    token_user = getattr(request.state, "user", None)
    if not token_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )

    user = db.query(User).filter(User.id == token_user["id"]).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account no longer exists.",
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

    return {"user": serialize_user(user, db)}


@router.put("/profile")
def update_profile(
    payload: UpdateProfileRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Update the authenticated user's full name."""
    token_user = getattr(request.state, "user", None)
    if not token_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )

    full_name = payload.full_name.strip()
    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")

    if len(full_name) > 100:
        raise HTTPException(
            status_code=400,
            detail="Full name cannot exceed 100 characters.",
        )

    user = db.query(User).filter(User.id == token_user["id"]).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    user.full_name = full_name
    db.commit()
    db.refresh(user)

    access = get_or_create_user_access(user, db)
    updated_token = create_access_token(
        user,
        remember_me=bool(token_user.get("remember_me", False)),
        role=access.role,
    )
    return {
        "message": "Profile updated successfully.",
        "access_token": updated_token,
        "user": serialize_user(user, db),
    }


@router.put("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Change password for the currently signed-in user after verifying current password."""
    token_user = getattr(request.state, "user", None)
    if not token_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated.",
        )

    if not payload.current_password:
        raise HTTPException(status_code=400, detail="Current password is required.")

    validate_password_rules(payload.new_password, payload.confirm_password)

    user = db.query(User).filter(User.id == token_user["id"]).first()
    if not user:
        raise HTTPException(status_code=404, detail="User account not found.")

    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect.")

    user.password_hash = hash_password(payload.new_password)
    revoke_user_refresh_tokens(user.id, db)
    access = get_or_create_user_access(user, db)
    session_payload = issue_session_tokens(
        user,
        access,
        bool(token_user.get("remember_me", False)),
        db,
    )
    return {
        "message": "Password changed successfully.",
        **session_payload,
    }
