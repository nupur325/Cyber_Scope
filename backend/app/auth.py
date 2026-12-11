from datetime import datetime, timedelta, timezone
import logging
import os
import re

import bcrypt
from dotenv import load_dotenv
import jwt
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User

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

JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 24
JWT_REMEMBER_DAYS = 7
MAX_BCRYPT_BYTES = 72
EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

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


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str
    confirm_password: str


class UpdateProfileRequest(BaseModel):
    full_name: str


def serialize_user(user: User) -> dict:
    """Return safe public user fields without exposing password_hash."""
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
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


def create_access_token(user: User, remember_me: bool = False) -> str:
    """Generate a signed JWT token containing basic user claims."""
    lifetime = timedelta(days=JWT_REMEMBER_DAYS) if remember_me else timedelta(hours=JWT_EXPIRE_HOURS)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "full_name": user.full_name,
        "exp": datetime.now(timezone.utc) + lifetime,
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT token, enforcing signature and expiration."""
    return jwt.decode(
        token,
        JWT_SECRET,
        algorithms=[JWT_ALGORITHM],
        options={"require": ["exp", "sub"]},
    )


@router.post("/register", status_code=status.HTTP_201_CREATED)
def register_user(payload: RegisterRequest, db: Session = Depends(get_db)):
    full_name = payload.full_name.strip()
    email = payload.email.strip().lower()
    password = payload.password
    confirm_password = payload.confirm_password

    if not full_name:
        raise HTTPException(status_code=400, detail="Full name is required.")

    if not email or not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    validate_password_rules(password, confirm_password)

    existing_user = db.query(User).filter(User.email == email).first()
    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="An account with this email already exists.",
        )

    new_user = User(
        full_name=full_name,
        email=email,
        password_hash=hash_password(password),
    )
    try:
        db.add(new_user)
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
        "user": serialize_user(new_user),
    }


@router.post("/login")
def login_user(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    password = payload.password

    if not email or not password:
        raise HTTPException(
            status_code=400,
            detail="Email and password are required.",
        )

    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    token = create_access_token(user, remember_me=payload.remember_me)

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": serialize_user(user),
    }


def create_reset_token(user: User) -> str:
    """Generate a short-lived JWT token for password reset."""
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "purpose": "password_reset",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if not email or not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(
            status_code=404,
            detail="No account found with this email address.",
        )

    reset_token = create_reset_token(user)
    return {
        "message": "Password reset link generated. Use the link below to set a new password.",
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

    user.password_hash = hash_password(new_password)
    db.commit()

    return {"message": "Password reset successful. Please sign in with your new password."}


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

    return {"user": serialize_user(user)}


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

    updated_token = create_access_token(user)
    return {
        "message": "Profile updated successfully.",
        "access_token": updated_token,
        "user": serialize_user(user),
    }
