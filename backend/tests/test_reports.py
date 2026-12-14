"""Automated tests for CyberScope interactive report archiving, upload, preview, and deletion."""

import json
import unittest
import uuid

from tests.test_helpers import api_json, api_raw, build_multipart, register_and_login


class TestReportsApi(unittest.TestCase):
    def test_archive_upload_preview_and_delete_report(self):
        email = f"rep_tester_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, token, _ = register_and_login("Reports Tester", email)

        html_doc = b"<!DOCTYPE html><html><body><h1>CyberScope Dashboard Report</h1></body></html>"
        ctype, body = build_multipart(
            {
                "report_title": "Weekly Dashboard Snapshot",
                "scope": "Last 7 days, all sources",
                "report_format": "HTML",
                "time_range": "7d",
                "target_path": "weekly-dashboard.html",
            },
            [("file", "weekly-dashboard.html", "text/html", html_doc)],
        )
        code, _, raw = api_raw("POST", "/api/reports", body=body, content_type=ctype, token=token)
        self.assertEqual(code, 201, raw)
        report_id = json.loads(raw.decode("utf-8"))["report"]["id"]

        # PDF uploads should be rejected cleanly
        ctype_pdf, body_pdf = build_multipart(
            {"report_title": "Disallowed PDF"},
            [("file", "audit.pdf", "application/pdf", b"%PDF-1.4\n...")],
        )
        code_pdf, _, _ = api_raw(
            "POST",
            "/api/reports/upload",
            body=body_pdf,
            content_type=ctype_pdf,
            token=token,
        )
        self.assertEqual(code_pdf, 400)

        # Inline preview download returns exact archived HTML
        code_dl, dl_headers, dl_bytes = api_raw(
            "GET",
            f"/api/reports/{report_id}/download?inline=1",
            token=token,
        )
        self.assertEqual(code_dl, 200)
        self.assertEqual(dl_bytes, html_doc)
        self.assertIn("inline", (dl_headers.get("content-disposition") or dl_headers.get("Content-Disposition") or "").lower())

        # List includes archived report and DELETE cleans it up
        code_list, list_data = api_json("GET", "/api/reports", token=token)
        self.assertEqual(code_list, 200)
        self.assertTrue(any(r["id"] == report_id for r in list_data["reports"]))

        code_del, _ = api_json("DELETE", f"/api/reports/{report_id}", token=token)
        self.assertEqual(code_del, 200)


if __name__ == "__main__":
    unittest.main()
