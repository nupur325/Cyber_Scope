"""Automated tests for 3-tier SaaS RBAC, Super Admin privacy isolation, cascade disable, and permanent delete."""

import unittest
import urllib.parse
import uuid

from tests.test_helpers import api_json, api_raw, build_multipart, register_and_login


def _extract_token(setup_link: str) -> str:
    parsed = urllib.parse.urlparse(setup_link)
    return urllib.parse.parse_qs(parsed.query)["token"][0]


class TestAccessAndInviteLifecycle(unittest.TestCase):
    def test_super_admin_privacy_isolation_cascade_disable_and_permanent_delete(self):
        # First registered user in fresh test DB becomes super_admin
        super_email = f"sa_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, sa_token, _ = register_and_login("Super Admin QA", super_email)

        # Confirm whether this test got the root super_admin role (shared test DB ordering)
        sa_check_code, _ = api_json("GET", "/api/access/super-admin/overview", token=sa_token)

        if sa_check_code == 200:
            # 1. Super Admin MUST be blocked from all client telemetry & reports APIs (403)
            self.assertEqual(api_json("GET", "/api/ingestion/history", token=sa_token)[0], 403)
            self.assertEqual(api_json("GET", "/api/ingestion/external-sources", token=sa_token)[0], 403)
            self.assertEqual(api_json("GET", "/api/reports", token=sa_token)[0], 403)

            # 2. Super Admin cannot create individual client employees (403)
            self.assertEqual(
                api_json(
                    "POST",
                    "/api/access/users",
                    {
                        "full_name": "Blocked Emp",
                        "email": f"sa_emp_{uuid.uuid4().hex[:8]}@cyberscope.local",
                        "password": "Password123!",
                        "role": "employee",
                    },
                    token=sa_token,
                )[0],
                403,
            )

            # 3. Creating a company Admin requires company_name (400 if missing)
            adm_email = f"adm_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local"
            code_missing_co, _ = api_json(
                "POST",
                "/api/access/users",
                {
                    "full_name": "Priya Sharma",
                    "email": adm_email,
                    "password": "Password123!",
                    "role": "admin",
                },
                token=sa_token,
            )
            self.assertEqual(code_missing_co, 400)

            company_name = f"Acme FinTech {uuid.uuid4().hex[:4]}"
            code_adm, adm_res = api_json(
                "POST",
                "/api/access/users",
                {
                    "company_name": company_name,
                    "full_name": "Priya Sharma",
                    "email": adm_email,
                    "password": "Password123!",
                    "role": "admin",
                },
                token=sa_token,
            )
            self.assertEqual(code_adm, 201)
            adm_id = adm_res["user"]["id"]
            self.assertEqual(adm_res["user"]["company_name"], company_name)

            # 3b. Duplicate company_name (case-insensitive / trimmed) is rejected on POST
            code_dup_co, dup_co_err = api_json(
                "POST",
                "/api/access/users",
                {
                    "company_name": f"  {company_name.upper()}  ",
                    "full_name": "Duplicate Owner",
                    "email": f"dup_co_{uuid.uuid4().hex[:8]}@cyberscope.local",
                    "password": "Password123!",
                    "role": "admin",
                },
                token=sa_token,
            )
            self.assertEqual(code_dup_co, 400)
            self.assertIn("already registered", dup_co_err.get("detail", "").lower())

            # 3c. Duplicate company_name is rejected on PATCH rename (but own name is allowed)
            second_company = f"Beta Cloud {uuid.uuid4().hex[:4]}"
            code_adm2, adm2_res = api_json(
                "POST",
                "/api/access/users",
                {
                    "company_name": second_company,
                    "full_name": "Rohan Verma",
                    "email": f"adm2_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local",
                    "password": "Password123!",
                    "role": "admin",
                },
                token=sa_token,
            )
            self.assertEqual(code_adm2, 201)
            adm2_id = adm2_res["user"]["id"]
            code_dup_patch, dup_patch_err = api_json(
                "PATCH",
                f"/api/access/users/{adm2_id}",
                {"company_name": f" {company_name.lower()} "},
                token=sa_token,
            )
            self.assertEqual(code_dup_patch, 400)
            self.assertIn("already registered", dup_patch_err.get("detail", "").lower())
            self.assertEqual(
                api_json("PATCH", f"/api/access/users/{adm_id}", {"company_name": company_name}, token=sa_token)[0],
                200,
            )
            # Clean up second company
            self.assertEqual(api_json("DELETE", f"/api/access/users/{adm2_id}", token=sa_token)[0], 200)

            # Confirm Admin account if confirmation is required by default
            if adm_res["email_confirmation_required"]:
                adm_token_setup = _extract_token(adm_res["email_status"]["preview"]["setup_link"])
                self.assertEqual(
                    api_json("POST", "/api/auth/verify-email", {"token": adm_token_setup})[0],
                    200,
                )

            code_adm_login, adm_login = api_json(
                "POST",
                "/api/auth/login",
                {"email": adm_email, "password": "Password123!"},
            )
            self.assertEqual(code_adm_login, 200)
            adm_token = adm_login["access_token"]
        else:
            # Fallback if an earlier test already registered user ID 1 as super_admin
            adm_email = f"adm_rbac_{uuid.uuid4().hex[:8]}@cyberscope.local"
            _, adm_token, _ = register_and_login("Workspace Admin", adm_email)
            adm_id = None
            company_name = None

        # Non-super-admin cannot create Admin accounts (403)
        code_forbidden, _ = api_json(
            "POST",
            "/api/access/users",
            {
                "company_name": "Blocked Corp",
                "full_name": "Blocked Admin",
                "email": f"blk_{uuid.uuid4().hex[:8]}@cyberscope.local",
                "password": "Password123!",
                "role": "admin",
            },
            token=adm_token,
        )
        self.assertEqual(code_forbidden, 403)

        # Admin uploads a telemetry file & archives a report inside their company workspace
        csv_bytes = (
            b"timestamp,source,user,status\n"
            b"2026-12-20T10:00:00Z,fw-01,alice,success\n"
        )
        ctype, body = build_multipart({}, [("file", "company_secret.csv", "text/csv", csv_bytes)])
        self.assertEqual(
            api_raw("POST", "/api/ingestion/upload", body=body, content_type=ctype, token=adm_token)[0],
            201,
        )

        # Admin registers an Employee -> starts Pending until explicit accept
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
        if company_name:
            self.assertEqual(emp["company_name"], company_name)

        # Unaccepted employee cannot log in yet
        self.assertEqual(
            api_json(
                "POST",
                "/api/auth/login",
                {"email": emp_email, "password": "InitialPass123!"},
            )[0],
            403,
        )

        setup_token = _extract_token(emp_res["email_status"]["preview"]["setup_link"])

        # Preview does NOT mark confirmed
        code_prev, prev_data = api_json(
            "GET",
            f"/api/auth/verify-email/preview?token={urllib.parse.quote(setup_token)}",
        )
        self.assertEqual(code_prev, 200)
        self.assertFalse(prev_data["already_confirmed"])

        # Accept & set personal password
        self.assertEqual(
            api_json(
                "POST",
                "/api/auth/verify-email",
                {
                    "token": setup_token,
                    "new_password": "AcceptedPass123!",
                    "confirm_password": "AcceptedPass123!",
                },
            )[0],
            200,
        )

        # Employee logs in and obtains refresh token
        code_ok_login, emp_login = api_json(
            "POST",
            "/api/auth/login",
            {"email": emp_email, "password": "AcceptedPass123!"},
        )
        self.assertEqual(code_ok_login, 200)
        emp_refresh = emp_login["refresh_token"]

        if sa_check_code == 200 and adm_id is not None:
            # 4. Super Admin overview shows company + counts only (NO employee list, NO telemetry counts)
            code_ov, ov_data = api_json("GET", "/api/access/super-admin/overview", token=sa_token)
            self.assertEqual(code_ov, 200)
            self.assertNotIn("total_uploads", ov_data["stats"])
            self.assertNotIn("total_external_sources", ov_data["stats"])
            self.assertNotIn("direct_employees", ov_data)

            matched = [c for c in ov_data["companies"] if c["id"] == adm_id]
            self.assertEqual(len(matched), 1)
            co = matched[0]
            self.assertEqual(co["company_name"], company_name)
            self.assertEqual(co["full_name"], "Priya Sharma")
            self.assertEqual(co["total_employees"], 1)
            self.assertEqual(co["total_users"], 2)
            self.assertEqual(co["active_users"], 2)
            self.assertNotIn("employees", co)

            # Super Admin /api/access/users hides client employees
            code_sa_users, sa_users_data = api_json("GET", "/api/access/users", token=sa_token)
            self.assertEqual(code_sa_users, 200)
            self.assertFalse(any(u["email"] == emp_email for u in sa_users_data["users"]))

            # Super Admin cannot directly edit or delete an individual client employee (403)
            self.assertEqual(
                api_json("PATCH", f"/api/access/users/{emp['id']}", {"is_active": False}, token=sa_token)[0],
                403,
            )
            self.assertEqual(
                api_json("DELETE", f"/api/access/users/{emp['id']}", token=sa_token)[0],
                403,
            )

            # 5. Disabling company Admin cascades to ALL employees & revokes their sessions
            code_dis, dis_data = api_json(
                "PATCH",
                f"/api/access/users/{adm_id}",
                {"is_active": False},
                token=sa_token,
            )
            self.assertEqual(code_dis, 200)
            self.assertEqual(dis_data["cascaded_employees_count"], 1)
            self.assertEqual(api_json("POST", "/api/auth/refresh", {"refresh_token": emp_refresh})[0], 401)
            self.assertEqual(
                api_json("POST", "/api/auth/login", {"email": emp_email, "password": "AcceptedPass123!"})[0],
                403,
            )

            # Re-enabling Admin restores Admin login, keeps employee disabled until Admin re-enables
            self.assertEqual(
                api_json("PATCH", f"/api/access/users/{adm_id}", {"is_active": True}, token=sa_token)[0],
                200,
            )
            self.assertEqual(
                api_json("POST", "/api/auth/login", {"email": adm_email, "password": "Password123!"})[0],
                200,
            )
            self.assertEqual(
                api_json("POST", "/api/auth/login", {"email": emp_email, "password": "AcceptedPass123!"})[0],
                403,
            )

            # 6. Permanent delete removes company Admin, all employees, and company data atomically
            code_del, del_data = api_json("DELETE", f"/api/access/users/{adm_id}", token=sa_token)
            self.assertEqual(code_del, 200)
            self.assertEqual(del_data["deleted_employees_count"], 1)

            _, ov_after = api_json("GET", "/api/access/super-admin/overview", token=sa_token)
            self.assertFalse(any(c["id"] == adm_id for c in ov_after["companies"]))
            self.assertEqual(
                api_json("POST", "/api/auth/login", {"email": adm_email, "password": "Password123!"})[0],
                401,
            )
        else:
            # Workspace admin disabling employee revokes session immediately
            code_dis, dis_data = api_json(
                "PATCH",
                f"/api/access/users/{emp['id']}",
                {"is_active": False},
                token=adm_token,
            )
            self.assertEqual(code_dis, 200)
            self.assertEqual(dis_data["user"]["account_status"], "disabled")
            self.assertEqual(api_json("POST", "/api/auth/refresh", {"refresh_token": emp_refresh})[0], 401)


if __name__ == "__main__":
    unittest.main()
