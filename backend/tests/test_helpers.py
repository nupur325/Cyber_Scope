"""Shared isolated SQLite + Uvicorn test harness for CyberScope backend tests."""

import atexit
import json
import os
import shutil
import socket
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import uuid

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# Configure isolated test environment BEFORE importing app modules (load_dotenv keeps existing vars)
_TEST_TMP_DIR = tempfile.mkdtemp(prefix="cyberscope_test_")
_TEST_DB_PATH = os.path.join(_TEST_TMP_DIR, "test_cyberscope.db")
os.environ["DATABASE_URL"] = f"sqlite:///{_TEST_DB_PATH}"
os.environ["JWT_SECRET"] = "cyberscope-automated-test-secret-key-min-32bytes"
os.environ["SMTP_HOST"] = ""
os.environ["SMTP_USER"] = ""
os.environ["SMTP_PASSWORD"] = ""

import uvicorn  # noqa: E402
from app.database import engine  # noqa: E402
from app.main import app  # noqa: E402


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class _TestServerManager:
    def __init__(self) -> None:
        self._base_url: str | None = None
        self._server: uvicorn.Server | None = None
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()

    def ensure_running(self) -> str:
        with self._lock:
            if self._base_url is not None:
                return self._base_url

            port = _free_port()
            base_url = f"http://127.0.0.1:{port}"
            config = uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning")
            server = uvicorn.Server(config)
            thread = threading.Thread(target=server.run, daemon=True)
            thread.start()

            for _ in range(50):
                try:
                    req = urllib.request.Request(f"{base_url}/", method="GET")
                    with urllib.request.urlopen(req, timeout=2) as resp:
                        if resp.status == 200:
                            break
                except Exception:
                    time.sleep(0.05)
            else:
                raise RuntimeError("CyberScope test server failed to start.")

            self._server = server
            self._thread = thread
            self._base_url = base_url
            return base_url

    def shutdown(self) -> None:
        if self._server is not None:
            self._server.should_exit = True
        if self._thread is not None:
            self._thread.join(timeout=3)
        engine.dispose()
        shutil.rmtree(_TEST_TMP_DIR, ignore_errors=True)


_SERVER_MANAGER = _TestServerManager()
atexit.register(_SERVER_MANAGER.shutdown)


def get_base_url() -> str:
    return _SERVER_MANAGER.ensure_running()


def api_json(
    method: str,
    path: str,
    body: dict | None = None,
    token: str = "",
) -> tuple[int, dict]:
    status_code, _, raw = api_raw(method, path, body=body, token=token)
    parsed = json.loads(raw.decode("utf-8")) if raw else {}
    return status_code, parsed


def api_raw(
    method: str,
    path: str,
    *,
    body: dict | bytes | None = None,
    content_type: str = "application/json",
    token: str = "",
) -> tuple[int, dict, bytes]:
    base_url = get_base_url()
    headers: dict[str, str] = {}
    data: bytes | None = None

    if isinstance(body, (bytes, bytearray)):
        headers["Content-Type"] = content_type
        data = bytes(body)
    elif body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")

    if token:
        headers["Authorization"] = f"Bearer {token}"

    req = urllib.request.Request(f"{base_url}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers), exc.read()


def build_multipart(
    fields: dict[str, str],
    files: list[tuple[str, str, str, bytes]],
) -> tuple[str, bytes]:
    boundary = "----CyberScopeTest" + uuid.uuid4().hex[:10]
    buf = bytearray()
    for name, value in fields.items():
        buf.extend(f"--{boundary}\r\n".encode("ascii"))
        buf.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("ascii"))
        buf.extend(str(value).encode("utf-8"))
        buf.extend(b"\r\n")
    for field_name, filename, mime, content in files:
        buf.extend(f"--{boundary}\r\n".encode("ascii"))
        buf.extend(
            f'Content-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'.encode(
                "ascii"
            )
        )
        buf.extend(f"Content-Type: {mime}\r\n\r\n".encode("ascii"))
        buf.extend(content)
        buf.extend(b"\r\n")
    buf.extend(f"--{boundary}--\r\n".encode("ascii"))
    return f"multipart/form-data; boundary={boundary}", bytes(buf)


def register_and_login(
    full_name: str,
    email: str,
    password: str = "Password123!",
    remember_me: bool = False,
) -> tuple[dict, str, str]:
    reg_code, reg_data = api_json(
        "POST",
        "/api/auth/register",
        {
            "full_name": full_name,
            "email": email,
            "password": password,
            "confirm_password": password,
        },
    )
    if reg_code != 201:
        raise AssertionError(f"Expected 201 on register, got {reg_code}: {reg_data}")

    login_code, login_data = api_json(
        "POST",
        "/api/auth/login",
        {"email": email, "password": password, "remember_me": remember_me},
    )
    if login_code != 200:
        raise AssertionError(f"Expected 200 on login, got {login_code}: {login_data}")

    return login_data["user"], login_data["access_token"], login_data["refresh_token"]
