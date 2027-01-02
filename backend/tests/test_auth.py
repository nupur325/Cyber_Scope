"""Automated tests for authentication, JWT/refresh rotation, password reset OTP, and logout."""

import unittest
import uuid

from tests.test_helpers import api_json, api_raw, register_and_login


class TestAuthenticationFlow(unittest.TestCase):
    def test_register_duplicate_email_and_password_byte_limit(self):
        email = f"auth_dup_{uuid.uuid4().hex[:8]}@cyberscope.local"
        user, _, _ = register_and_login("Auth Tester", email)
        self.assertEqual(user["email"], email)

        code_dup, err_dup = api_json(
            "POST",
            "/api/auth/register",
            {
                "full_name": "Duplicate",
                "email": email,
                "password": "Password123!",
                "confirm_password": "Password123!",
            },
        )
        self.assertEqual(code_dup, 400)
        self.assertIn("already exists", err_dup.get("detail", "").lower())

        long_pw = "a" * 73
        code_long, err_long = api_json(
            "POST",
            "/api/auth/register",
            {
                "full_name": "Long Password User",
                "email": f"long_{uuid.uuid4().hex[:8]}@cyberscope.local",
                "password": long_pw,
                "confirm_password": long_pw,
            },
        )
        self.assertEqual(code_long, 400)
        self.assertIn("72 bytes", err_long.get("detail", ""))

    def test_login_refresh_rotation_and_logout_revocation(self):
        email = f"auth_rot_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, access_1, refresh_1 = register_and_login("Rotation Tester", email, remember_me=False)

        # Standard session uses 48h access token and 14d refresh token
        code_login, login_res = api_json(
            "POST",
            "/api/auth/login",
            {"email": email, "password": "Password123!", "remember_me": True},
        )
        self.assertEqual(code_login, 200)
        self.assertEqual(login_res["expires_in"], 10 * 86400)
        self.assertEqual(login_res["refresh_expires_in"], 30 * 86400)

        # Refresh token cannot be used as Bearer access token
        code_misuse, _ = api_json("GET", "/api/auth/me", token=refresh_1)
        self.assertEqual(code_misuse, 401)

        # Protected /me works with valid access token
        code_me, me_data = api_json("GET", "/api/auth/me", token=access_1)
        self.assertEqual(code_me, 200)
        self.assertEqual(me_data["user"]["email"], email)

        # Refresh endpoint rotates tokens and rejects replayed refresh_1
        code_ref, ref_data = api_json("POST", "/api/auth/refresh", {"refresh_token": refresh_1})
        self.assertEqual(code_ref, 200)
        self.assertNotEqual(ref_data["refresh_token"], refresh_1)

        code_replay, _ = api_json("POST", "/api/auth/refresh", {"refresh_token": refresh_1})
        self.assertEqual(code_replay, 401)

        # Logout revokes the new refresh token
        code_logout, _ = api_json(
            "POST",
            "/api/auth/logout",
            {"refresh_token": ref_data["refresh_token"]},
        )
        self.assertEqual(code_logout, 200)
        code_after_logout, _ = api_json(
            "POST",
            "/api/auth/refresh",
            {"refresh_token": ref_data["refresh_token"]},
        )
        self.assertEqual(code_after_logout, 401)

    def test_forgot_password_otp_and_change_password_flow(self):
        email = f"auth_otp_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, _, refresh_1 = register_and_login("OTP Tester", email)

        # Trigger OTP without SMTP configured (returns dev_otp + otp_challenge)
        code_fp, fp_data = api_json("POST", "/api/auth/forgot-password", {"email": email})
        self.assertEqual(code_fp, 200)
        otp_code = fp_data["dev_otp"]
        challenge = fp_data["otp_challenge"]
        self.assertEqual(len(otp_code), 6)

        # Wrong OTP fails
        code_bad, _ = api_json(
            "POST",
            "/api/auth/verify-reset-otp",
            {"email": email, "otp": "000000" if otp_code != "000000" else "999999", "otp_challenge": challenge},
        )
        self.assertEqual(code_bad, 400)

        # Correct OTP returns reset_token
        code_ok, otp_res = api_json(
            "POST",
            "/api/auth/verify-reset-otp",
            {"email": email, "otp": otp_code, "otp_challenge": challenge},
        )
        self.assertEqual(code_ok, 200)
        reset_token = otp_res["reset_token"]

        # Reset password revokes existing refresh tokens
        code_rst, _ = api_json(
            "POST",
            "/api/auth/reset-password",
            {
                "token": reset_token,
                "new_password": "NewPassword123!",
                "confirm_password": "NewPassword123!",
            },
        )
        self.assertEqual(code_rst, 200)

        code_revoked, _ = api_json("POST", "/api/auth/refresh", {"refresh_token": refresh_1})
        self.assertEqual(code_revoked, 401)

        # Old password fails; new password succeeds
        code_old_login, _ = api_json(
            "POST",
            "/api/auth/login",
            {"email": email, "password": "Password123!"},
        )
        self.assertEqual(code_old_login, 401)

        code_new_login, new_login = api_json(
            "POST",
            "/api/auth/login",
            {"email": email, "password": "NewPassword123!"},
        )
        self.assertEqual(code_new_login, 200)
        self.assertNotEqual(new_login["refresh_token"], refresh_1)

        code_me, _ = api_json("GET", "/api/auth/me", token=new_login["access_token"])
        self.assertEqual(code_me, 200)

    def test_strict_email_validation_anti_enumeration_and_rate_limiting(self):
        # 1. Strict email validation rejects malformed emails
        for bad_email in ("a..b@c.d", "user@-bad.com", "a@b.c", "user@bad-.com", ".lead@example.com"):
            code_reg, _ = api_json(
                "POST",
                "/api/auth/register",
                {
                    "full_name": "Bad Email",
                    "email": bad_email,
                    "password": "Password123!",
                    "confirm_password": "Password123!",
                },
            )
            self.assertEqual(code_reg, 400, f"Expected 400 for invalid email {bad_email!r}")

        # 2. Forgot password does not enumerate unknown emails (returns 200 + dummy challenge, no dev_otp)
        unknown_email = f"ghost_{uuid.uuid4().hex[:8]}@cyberscope.local"
        code_fp, fp_data = api_json("POST", "/api/auth/forgot-password", {"email": unknown_email})
        self.assertEqual(code_fp, 200)
        self.assertTrue(fp_data.get("otp_challenge"))
        self.assertNotIn("dev_otp", fp_data)

        # Wrong OTP against the dummy challenge returns generic 400 (never 404)
        code_verify, verify_err = api_json(
            "POST",
            "/api/auth/verify-reset-otp",
            {
                "email": unknown_email,
                "otp": "123456",
                "otp_challenge": fp_data["otp_challenge"],
            },
        )
        self.assertEqual(code_verify, 400)
        self.assertIn("incorrect otp", verify_err.get("detail", "").lower())

        # 3. Repeated failed logins trigger HTTP 429 with Retry-After header
        target_email = f"ratelimit_{uuid.uuid4().hex[:8]}@cyberscope.local"
        for _ in range(10):
            code_fail, _ = api_json(
                "POST",
                "/api/auth/login",
                {"email": target_email, "password": "WrongPassword123!"},
            )
            self.assertEqual(code_fail, 401)

        code_429, headers_429, _ = api_raw(
            "POST",
            "/api/auth/login",
            body={"email": target_email, "password": "WrongPassword123!"},
        )
        self.assertEqual(code_429, 429)
        lower_headers = {k.lower(): v for k, v in headers_429.items()}
        self.assertIn("retry-after", lower_headers)


if __name__ == "__main__":
    unittest.main()
