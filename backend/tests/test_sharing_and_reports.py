"""Tests for Option 2 employee isolation, editable peer sharing, attribution, and PDF/Excel reports."""

from io import BytesIO
import unittest
import urllib.parse
import uuid

from openpyxl import load_workbook

from tests.test_helpers import api_json, api_raw, build_multipart, register_and_login


def _extract_token(setup_link: str) -> str:
    parsed = urllib.parse.urlparse(setup_link)
    return urllib.parse.parse_qs(parsed.query)["token"][0]


def _create_and_accept_employee(adm_token: str, full_name: str, email: str) -> tuple[dict, str]:
    code, res = api_json(
        "POST",
        "/api/access/users",
        {
            "full_name": full_name,
            "email": email,
            "password": "TempPass123!",
            "role": "employee",
            "permissions": {"view_logs": True, "edit_logs": True, "admin_control": False},
        },
        token=adm_token,
    )
    if code != 201:
        raise AssertionError(f"Expected 201 creating employee, got {code}: {res}")
    token = _extract_token(res["email_status"]["preview"]["setup_link"])
    code_acc, _ = api_json("POST", "/api/auth/verify-email", {"token": token})
    if code_acc != 200:
        raise AssertionError("Failed accepting employee invite")
    code_login, login_res = api_json(
        "POST",
        "/api/auth/login",
        {"email": email, "password": "TempPass123!"},
    )
    if code_login != 200:
        raise AssertionError("Failed logging in employee")
    return login_res["user"], login_res["access_token"]


class TestSharingAndPdfExcelReports(unittest.TestCase):
    def test_employee_isolation_editable_sharing_and_pdf_excel_generation(self):
        # Ensure we have a company Admin (registering twice guarantees second is admin even in fresh DB)
        _, _ = register_and_login("Root Placeholder", f"root_{uuid.uuid4().hex[:8]}@cyberscope.local")[:2]
        adm_email = f"adm_sh_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, adm_token, _ = register_and_login("Company Head", adm_email)

        emp_a, tok_a = _create_and_accept_employee(
            adm_token, "Alice Analyst", f"alice_{uuid.uuid4().hex[:8]}@cyberscope.local"
        )
        emp_b, tok_b = _create_and_accept_employee(
            adm_token, "Bob Observer", f"bob_{uuid.uuid4().hex[:8]}@cyberscope.local"
        )

        # Employee A uploads a CSV with multiple hours, a drop, blank user, and bad timestamp
        rows = ["timestamp,source,user,action"]
        for hr in range(10):
            ts = f"2026-12-21T{hr:02d}:00:00Z"
            if hr == 4:
                rows.append(f"{ts},fw-edge,alice,allow")
                continue
            for i in range(8):
                usr = "" if (hr == 2 and i < 2) else f"u{i}"
                rows.append(f"{ts},fw-edge,{usr},allow")
        rows.append("bad-date,fw-edge,alice,deny")

        ctype, body = build_multipart(
            {}, [("file", "alice_firewall.csv", "text/csv", ("\n".join(rows) + "\n").encode("utf-8"))]
        )
        code_up, _, raw_up = api_raw("POST", "/api/ingestion/upload", body=body, content_type=ctype, token=tok_a)
        self.assertEqual(code_up, 201, raw_up)

        # Option 2 isolation: Employee B CANNOT see Employee A's upload or analysis
        _, hist_b = api_json("GET", "/api/ingestion/history", token=tok_b)
        self.assertEqual(len(hist_b["uploads"]), 0)
        self.assertEqual(
            api_json("GET", f"/api/analysis/overview?target_user_id={emp_a['id']}", token=tok_b)[0],
            403,
        )

        # Company Admin sees team summary & attribution
        code_team, team_data = api_json("GET", "/api/access/team-summary", token=adm_token)
        self.assertEqual(code_team, 200)
        alice_card = next(e for e in team_data["employees"] if e["id"] == emp_a["id"])
        self.assertEqual(alice_card["uploads_count"], 1)

        code_hist_adm, hist_adm = api_json("GET", "/api/ingestion/history", token=adm_token)
        self.assertEqual(code_hist_adm, 200)
        self.assertEqual(hist_adm["uploads"][0]["uploaded_by_name"], "Alice Analyst")
        upload_id = hist_adm["uploads"][0]["id"]

        # Admin shares Employee A's work with Employee B (editable anytime)
        code_sh, sh_data = api_json(
            "PUT",
            f"/api/access/users/{emp_a['id']}/shares",
            {"viewer_user_ids": [emp_b["id"]]},
            token=adm_token,
        )
        self.assertEqual(code_sh, 200)
        self.assertEqual(len(sh_data["shared_with"]), 1)

        # Now Employee B CAN view Employee A's upload and analysis (read-only)
        _, hist_b2 = api_json("GET", "/api/ingestion/history", token=tok_b)
        self.assertTrue(any(u["id"] == upload_id for u in hist_b2["uploads"]))

        code_ov_b, ov_b = api_json(
            "GET", f"/api/analysis/overview?target_user_id={emp_a['id']}", token=tok_b
        )
        self.assertEqual(code_ov_b, 200)
        self.assertTrue(ov_b["has_data"])
        first_finding = ov_b["findings"][0]
        self.assertFalse(first_finding["can_resolve"])

        # Employee B gets 403 trying to edit/delete Employee A's finding or upload
        self.assertEqual(
            api_json("PATCH", f"/api/analysis/findings/{first_finding['id']}", {"status": "Resolved"}, token=tok_b)[0],
            403,
        )
        self.assertEqual(api_json("DELETE", f"/api/ingestion/{upload_id}", token=tok_b)[0], 403)

        # Generate Visual PDF report for that exact file
        code_pdf, pdf_headers, pdf_bytes = api_raw(
            "POST",
            "/api/reports/generate",
            body={
                "report_format": "PDF",
                "time_range": "30d",
                "target_user_id": emp_a["id"],
                "upload_id": upload_id,
                "save_to_db": True,
            },
            token=adm_token,
        )
        self.assertEqual(code_pdf, 200, pdf_bytes[:300])
        self.assertTrue(pdf_bytes.startswith(b"%PDF-"))
        self.assertTrue(pdf_headers.get("X-Report-Id") or pdf_headers.get("x-report-id"))

        # Generate styled Excel (.xlsx) report for that exact file
        code_xlsx, _, xlsx_bytes = api_raw(
            "POST",
            "/api/reports/generate",
            body={
                "report_format": "XLSX",
                "time_range": "30d",
                "target_user_id": emp_a["id"],
                "upload_id": upload_id,
                "save_to_db": True,
            },
            token=adm_token,
        )
        self.assertEqual(code_xlsx, 200, xlsx_bytes[:200])
        self.assertTrue(xlsx_bytes.startswith(b"PK\x03\x04"))

        wb = load_workbook(BytesIO(xlsx_bytes))
        self.assertEqual(wb.sheetnames, ["Dashboard", "Summary", "Volume Trend", "Issues & Findings", "Uploads", "Chart Data"])
        self.assertEqual(wb.active.title, "Dashboard")
        self.assertEqual(len(wb["Dashboard"]._charts), 5)
        self.assertEqual(len(wb["Summary"]._charts), 0)
        self.assertEqual(len(wb["Volume Trend"]._charts), 0)
        self.assertEqual(len(wb["Uploads"]._charts), 0)
        summary_text = " ".join(
            str(c.value) for row in wb["Summary"].iter_rows() for c in row if c.value is not None
        )
        self.assertIn("alice_firewall.csv", summary_text)
        self.assertIn("Alice Analyst", summary_text)

        # Test Excel preview endpoint + dashboard_preview payload
        code_prev_x, prev_x = api_json(
            "POST",
            "/api/reports/preview-excel",
            {
                "report_format": "XLSX",
                "time_range": "30d",
                "target_user_id": emp_a["id"],
                "upload_id": upload_id,
                "save_to_db": False,
            },
            token=adm_token,
        )
        self.assertEqual(code_prev_x, 200, prev_x)
        self.assertEqual(prev_x["active_sheet"], "Dashboard")
        sheet_names = [s["name"] for s in prev_x["sheets"]]
        self.assertEqual(
            sheet_names,
            ["Dashboard", "Summary", "Volume Trend", "Issues & Findings", "Uploads", "Chart Data"],
        )
        self.assertEqual(len(prev_x["sheets"][0]["charts"]), 5)
        dp = prev_x.get("dashboard_preview")
        self.assertIsInstance(dp, dict)
        for key in (
            "report_title",
            "company_name",
            "scope_label",
            "generated_at_label",
            "health_score",
            "health_label",
            "stats",
            "quality_breakdown",
            "issues_by_type",
            "severity_breakdown",
            "uploads",
            "volume_series",
        ):
            self.assertIn(key, dp)
        self.assertEqual(
            [s["severity"] for s in dp["severity_breakdown"]],
            ["Critical", "High", "Medium", "Low"],
        )

        # Generate Interactive Live Dashboard HTML report for that exact file
        code_html, html_headers, html_bytes = api_raw(
            "POST",
            "/api/reports/generate",
            body={
                "report_format": "HTML",
                "time_range": "30d",
                "target_user_id": emp_a["id"],
                "upload_id": upload_id,
                "save_to_db": True,
            },
            token=adm_token,
        )
        self.assertEqual(code_html, 200, html_bytes[:300])
        self.assertTrue(html_headers.get("X-Report-Id") or html_headers.get("x-report-id"))
        html_text = html_bytes.decode("utf-8")
        self.assertIn("<!DOCTYPE html>", html_text)
        self.assertIn("alice_firewall.csv", html_text)
        self.assertIn("Alice Analyst", html_text)
        self.assertIn("Log Activity Over Time vs Normal Range", html_text)
        self.assertIn("Data Completeness Breakdown", html_text)
        self.assertIn("Open Issues by Type", html_text)
        self.assertIn("Issues by Severity", html_text)
        self.assertIn("Analyzed Telemetry Files", html_text)

        # Admin revokes share -> Employee B immediately loses access again
        self.assertEqual(
            api_json("PUT", f"/api/access/users/{emp_a['id']}/shares", {"viewer_user_ids": []}, token=adm_token)[0],
            200,
        )
        _, hist_b3 = api_json("GET", "/api/ingestion/history", token=tok_b)
        self.assertEqual(len(hist_b3["uploads"]), 0)


if __name__ == "__main__":
    unittest.main()
