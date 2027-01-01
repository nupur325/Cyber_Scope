from email.message import EmailMessage
import json
import logging
import os
import smtplib
from typing import Optional
import urllib.error
import urllib.request

from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(BASE_DIR, ".env"))
load_dotenv()

logger = logging.getLogger(__name__)


def is_brevo_configured() -> bool:
    """Return True when Brevo HTTPS API key is configured (works on Render free tier)."""
    api_key = (os.getenv("BREVO_API_KEY") or "").strip()
    sender = (
        os.getenv("BREVO_SENDER_EMAIL")
        or os.getenv("SMTP_FROM_EMAIL")
        or os.getenv("SMTP_USER")
        or ""
    ).strip()
    return bool(api_key and sender)


def is_smtp_configured() -> bool:
    """Return True when Brevo HTTP API or SMTP credentials are configured."""
    if is_brevo_configured():
        return True
    host = (os.getenv("SMTP_HOST") or "").strip()
    user = (os.getenv("SMTP_USER") or "").strip()
    password = (os.getenv("SMTP_PASSWORD") or "").strip()
    return bool(host and user and password)


def _send_brevo_message(
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str,
    preview_payload: Optional[dict] = None,
) -> dict:
    """Send transactional email over HTTPS (port 443) via Brevo REST API."""
    api_key = (os.getenv("BREVO_API_KEY") or "").strip()
    from_email = (
        os.getenv("BREVO_SENDER_EMAIL")
        or os.getenv("SMTP_FROM_EMAIL")
        or os.getenv("SMTP_USER")
        or ""
    ).strip()
    from_name = (os.getenv("SMTP_FROM_NAME") or "CyberScope Security").strip()

    payload = json.dumps(
        {
            "sender": {"name": from_name, "email": from_email},
            "to": [{"email": to_email}],
            "subject": subject,
            "htmlContent": body_html,
            "textContent": body_text,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=payload,
        method="POST",
        headers={
            "api-key": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if 200 <= resp.status < 300:
                return {
                    "sent": True,
                    "provider": "brevo",
                    "detail": f"Email sent to {to_email} via Brevo API.",
                    "preview": preview_payload,
                }
            raise RuntimeError(f"Unexpected HTTP {resp.status}")
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="ignore")[:300]
        logger.warning("Brevo email delivery failed for %s: HTTP %s %s", to_email, exc.code, err_body)
        return {
            "sent": False,
            "provider": "preview",
            "detail": f"Could not deliver email via Brevo (HTTP {exc.code}); using preview fallback.",
            "preview": preview_payload,
        }
    except Exception as exc:
        logger.warning("Brevo email delivery failed for %s: %s", to_email, exc)
        return {
            "sent": False,
            "provider": "preview",
            "detail": f"Could not deliver email via Brevo ({exc}); using preview fallback.",
            "preview": preview_payload,
        }


def get_frontend_base_url() -> str:
    return (os.getenv("FRONTEND_URL") or "http://localhost:5173").strip().rstrip("/")


def _send_smtp_message(
    to_email: str,
    subject: str,
    body_text: str,
    body_html: str,
    preview_payload: Optional[dict] = None,
) -> dict:
    """Shared email sender: prefers Brevo HTTPS API (port 443), else SMTP (587/465), else preview fallback."""
    if is_brevo_configured():
        return _send_brevo_message(to_email, subject, body_text, body_html, preview_payload=preview_payload)

    if not is_smtp_configured():
        return {
            "sent": False,
            "provider": "preview",
            "detail": "SMTP is not configured in backend/.env; using preview fallback.",
            "preview": preview_payload,
        }

    smtp_host = (os.getenv("SMTP_HOST") or "smtp.gmail.com").strip()
    smtp_port = int((os.getenv("SMTP_PORT") or "587").strip())
    smtp_user = (os.getenv("SMTP_USER") or "").strip()
    smtp_password = (os.getenv("SMTP_PASSWORD") or "").strip()
    from_email = (os.getenv("SMTP_FROM_EMAIL") or smtp_user).strip()
    from_name = (os.getenv("SMTP_FROM_NAME") or "CyberScope Security").strip()
    use_tls = (os.getenv("SMTP_USE_TLS") or "true").strip().lower() != "false"

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{from_name} <{from_email}>" if from_name else from_email
    msg["To"] = to_email
    msg.set_content(body_text)
    msg.add_alternative(body_html, subtype="html")

    try:
        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15) as server:
                server.login(smtp_user, smtp_password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                if use_tls:
                    server.starttls()
                server.login(smtp_user, smtp_password)
                server.send_message(msg)

        return {
            "sent": True,
            "provider": "smtp",
            "detail": f"Email sent to {to_email} via {smtp_host}.",
            "preview": preview_payload,
        }
    except Exception as exc:
        logger.warning("SMTP email delivery failed for %s: %s", to_email, exc)
        return {
            "sent": False,
            "provider": "preview",
            "detail": f"Could not deliver SMTP email ({exc}); using preview fallback.",
            "preview": preview_payload,
        }


def send_account_setup_email(
    to_email: str,
    full_name: str,
    role: str,
    created_by_name: str,
    setup_link: str,
    require_confirmation: bool,
    permissions_summary: str,
) -> dict:
    """Send account setup / confirmation email via SMTP, with safe preview fallback."""
    role_label = "Admin" if role == "admin" else "Employee"
    login_url = f"{get_frontend_base_url()}/login"

    if require_confirmation:
        subject = f"Action Required: Accept Your CyberScope {role_label} Setup Invitation"
        action_line = (
            f"Your {role_label} account was invited by {created_by_name} with access: {permissions_summary}.\n"
            f"Status: Pending Setup — click the Accept & Complete Setup link below before signing in:\n{setup_link}\n"
        )
    else:
        subject = f"Welcome to CyberScope — Your {role_label} Login Setup"
        action_line = (
            f"Your {role_label} account has been registered by {created_by_name}.\n"
            f"Login Page: {login_url}\n"
            f"Login Email: {to_email}\n"
            f"Permissions Granted: {permissions_summary}\n"
            f"(Use the password shared by your administrator, or verify setup here: {setup_link})\n"
        )

    body_text = (
        f"Hello {full_name},\n\n"
        f"{action_line}\n"
        f"Role: {role_label}\n\n"
        "— CyberScope Security Telemetry Platform"
    )

    body_html = f"""
    <div style="font-family: Inter, Arial, sans-serif; color: #14213d; line-height: 1.6; max-width: 560px;">
      <h2 style="color: #15233e; margin-bottom: 8px;">CyberScope Account Setup</h2>
      <p>Hello <strong>{full_name}</strong>,</p>
      <p>Your <strong>{role_label}</strong> account was created by <strong>{created_by_name}</strong>.</p>
      <p><strong>Login Email:</strong> {to_email}<br/>
         <strong>Permissions:</strong> {permissions_summary}</p>
      <p style="margin: 20px 0;">
        <a href="{setup_link}"
           style="background:#166bf1;color:#ffffff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:600;display:inline-block;">
          {"Accept Invitation & Complete Setup" if require_confirmation else "Confirm Setup & Sign In"}
        </a>
      </p>
      <p style="font-size: 13px; color: #50648a;">
        Login URL: <a href="{login_url}">{login_url}</a>
      </p>
    </div>
    """

    preview_payload = {
        "to": to_email,
        "subject": subject,
        "body_text": body_text,
        "setup_link": setup_link,
        "require_confirmation": require_confirmation,
    }
    return _send_smtp_message(to_email, subject, body_text, body_html, preview_payload=preview_payload)


def send_password_reset_otp_email(
    to_email: str,
    full_name: str,
    otp_code: str,
    expire_minutes: int = 10,
) -> dict:
    """Send a 6-digit password reset OTP email via SMTP (with non-secret dev fallback when unconfigured)."""
    subject = "CyberScope Password Reset OTP Code"
    body_text = (
        f"Hello {full_name},\n\n"
        f"Your CyberScope password reset OTP is: {otp_code}\n\n"
        f"This OTP will expire in {expire_minutes} minutes.\n"
        "If you did not request a password reset, please ignore this email.\n\n"
        "— CyberScope Security Telemetry Platform"
    )
    body_html = f"""
    <div style="font-family: Inter, Arial, sans-serif; color: #14213d; line-height: 1.6; max-width: 520px;">
      <h2 style="color: #15233e; margin-bottom: 8px;">Password Reset Verification</h2>
      <p>Hello <strong>{full_name}</strong>,</p>
      <p>Use the 6-digit OTP below to reset your CyberScope password:</p>
      <div style="margin: 18px 0; padding: 14px 20px; background: #eef4ff; border: 1px solid #bfd7ff; border-radius: 10px; font-size: 28px; font-weight: 700; letter-spacing: 8px; color: #124ed1; text-align: center;">
        {otp_code}
      </div>
      <p style="font-size: 13px; color: #50648a;">
        This OTP is valid for <strong>{expire_minutes} minutes</strong>. Never share this code with anyone.
      </p>
    </div>
    """

    res = _send_smtp_message(to_email, subject, body_text, body_html, preview_payload=None)
    # Only include dev_otp when SMTP did NOT send (so testing works before SMTP setup, without leaking live SMTP OTPs)
    res["dev_otp"] = None if res["sent"] else otp_code
    return res


def send_smtp_test_email(to_email: str, full_name: str) -> dict:
    """Send a diagnostic test email to verify SMTP credentials configured in backend/.env."""
    subject = "CyberScope SMTP Test Email"
    body_text = (
        f"Hello {full_name},\n\n"
        "Your CyberScope SMTP mail configuration is working properly.\n\n"
        "— CyberScope Security Telemetry Platform"
    )
    body_html = f"""
    <div style="font-family: Inter, Arial, sans-serif; color: #14213d; line-height: 1.6; max-width: 520px;">
      <h2 style="color: #15233e; margin-bottom: 8px;">CyberScope Mail Test</h2>
      <p>Hello <strong>{full_name}</strong>,</p>
      <p>Your SMTP mail server settings in <code>backend/.env</code> are active and delivering emails properly.</p>
    </div>
    """
    return _send_smtp_message(to_email, subject, body_text, body_html, preview_payload=None)


def mask_smtp_config_summary() -> Optional[dict]:
    """Return safe non-secret email status summary for Settings UI."""
    if is_brevo_configured():
        return {
            "configured": True,
            "host": "api.brevo.com (HTTPS)",
            "port": "443",
        }
    return {
        "configured": is_smtp_configured(),
        "host": (os.getenv("SMTP_HOST") or "smtp.gmail.com").strip(),
        "port": (os.getenv("SMTP_PORT") or "587").strip(),
    }
