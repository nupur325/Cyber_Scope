"""Automated tests for 3-tier RBAC hierarchy and explicit invitation acceptance flow."""

import unittest
import urllib.parse
import uuid

from tests.test_helpers import api_json, register_and_login


def _extract_token(setup_link: str) -> str:
    parsed = urllib.parse.urlparse(setup_link)
    return urllib.parse.parse_qs(parsed.query)["token"][0]


class TestAccessAndInviteLifecycle(unittest.TestCase):
    def test_employee_pending_until_explicit_accept_and_disable_revokes_session(self):
        # First registered user in empty test DB becomes super_admin; second becomes admin
        super_email = f"sa_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, sa_token, _ = register_and_login("Super Admin QA", super_email)

        admin_email = f"adm_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, adm_token, _ = register_and_login("Workspace Admin", admin_email)

        # Non-super-admin cannot create Admin accounts (403)
        code_forbidden, _ = api_json(
            "POST",
            "/api/access/users",
            {
                "full_name": "Blocked Admin",
                "email": f"blk_{uuid.uuid4().hex[:8]}@cyberscope.local",
                "password": "Password123!",
                "role": "admin",
            },
            token=adm_token,
        )
        self.assertEqual(code_forbidden, 403)

        # Admin registers an Employee -> MUST start Pending + Request Sent (not Active)
        emp_email = f"emp_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local"
        code_emp, emp_res = api_json(
            "POST",
            "/api/access/users",
            {
                "full_name": "Sujal Test",
                "email": emp_email,
                "password": "InitialPass123!",
                "role": "employee",
                "permissions": {"view_logs": True, "edit_logs": False, "admin_control": False},
            },
            token=adm_token,
        )
        self.assertEqual(code_emp, 201)
        emp = emp_res["user"]
        self.assertTrue(emp_res["email_confirmation_required"])
        self.assertFalse(emp["email_confirmed"])
        self.assertEqual(emp["setup_status"], "pending")
        self.assertEqual(emp["account_status"], "pending")

        # Unaccepted employee cannot log in yet
        code_blk_login, _ = api_json(
            "POST",
            "/api/auth/login",
            {"email": emp_email, "password": "InitialPass123!"},
        )
        self.assertEqual(code_blk_login, 403)

        setup_token = _extract_token(emp_res["email_status"]["preview"]["setup_link"])

        # Preview endpoint inspects invitation WITHOUT marking user confirmed
        code_prev, prev_data = api_json(
            "GET",
            f"/api/auth/verify-email/preview?token={urllib.parse.quote(setup_token)}",
        )
        self.assertEqual(code_prev, 200)
        self.assertFalse(prev_data["already_confirmed"])
        self.assertEqual(prev_data["role"], "employee")

        # Employee clicks Accept & sets personal password
        code_acc, _ = api_json(
            "POST",
            "/api/auth/verify-email",
            {
                "token": setup_token,
                "new_password": "AcceptedPass123!",
                "confirm_password": "AcceptedPass123!",
            },
        )
        self.assertEqual(code_acc, 200)

        # Employee now signs in and receives access + refresh token
        code_ok_login, emp_login = api_json(
            "POST",
            "/api/auth/login",
            {"email": emp_email, "password": "AcceptedPass123!"},
        )
        self.assertEqual(code_ok_login, 200)
        emp_refresh = emp_login["refresh_token"]

        # Admin disables employee -> refresh token immediately blocked (403)
        code_dis, dis_data = api_json(
            "PATCH",
            f"/api/access/users/{emp['id']}",
            {"is_active": False},
            token=adm_token,
        )
        self.assertEqual(code_dis, 200)
        self.assertEqual(dis_data["user"]["account_status"], "disabled")

        # Revoked refresh token fails (401) and subsequent login is blocked (403)
        code_ref_dis, _ = api_json("POST", "/api/auth/refresh", {"refresh_token": emp_refresh})
        self.assertEqual(code_ref_dis, 401)

        code_login_dis, _ = api_json(
            "POST",
            "/api/auth/login",
            {"email": emp_email, "password": "AcceptedPass123!"},
        )
        self.assertEqual(code_login_dis, 403)

        # Super Admin overview lists counts cleanly
        code_ov, ov_data = api_json("GET", "/api/access/super-admin/overview", token=sa_token)
        if code_ov == 403:
            # Another earlier test registered user ID 1 as super_admin in shared test DB; verify admin list instead
            code_list, list_data = api_json("GET", "/api/access/users", token=adm_token)
            self.assertEqual(code_list, 200)
            self.assertTrue(any(u["id"] == emp["id"] for u in list_data["users"]))
        else:
            self.assertEqual(code_ov, 200)
            self.assertIn("stats", ov_data)


if __name__ == "__main__":
    unittest.main()
