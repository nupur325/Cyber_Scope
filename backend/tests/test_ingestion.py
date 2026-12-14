"""Automated tests for CSV/JSON telemetry ingestion validation and Drive sync."""

import unittest
import uuid

from tests.test_helpers import api_json, api_raw, build_multipart, register_and_login


class TestTelemetryIngestion(unittest.TestCase):
    def test_csv_and_json_validation_and_history(self):
        email = f"ing_tester_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, token, _ = register_and_login("Ingestion Tester", email)

        csv_bytes = (
            b"timestamp,source,user,event,status\n"
            b"2026-12-12T08:00:00Z,fw-dc1,alice,login,success\n"
            b",fw-dc1,bob,login,failed\n"
            b"2026-12-12T08:02:00Z,srv-01,charlie,access,success\n"
        )
        ctype, body = build_multipart({}, [("file", "sample_logs.csv", "text/csv", csv_bytes)])
        code, _, raw = api_raw("POST", "/api/ingestion/upload", body=body, content_type=ctype, token=token)
        self.assertEqual(code, 201, raw)

        # Invalid JSON syntax rejected with 400
        ctype_bad, body_bad = build_multipart(
            {},
            [("file", "broken.json", "application/json", b"{not valid json")],
        )
        code_bad, _, _ = api_raw(
            "POST",
            "/api/ingestion/upload",
            body=body_bad,
            content_type=ctype_bad,
            token=token,
        )
        self.assertEqual(code_bad, 400)

        # Preset Google Drive sync succeeds
        code_drive, drive_data = api_json(
            "POST",
            "/api/ingestion/drive-sync",
            {"folder_name": "Auth & SSO Exports"},
            token=token,
        )
        self.assertEqual(code_drive, 201)
        self.assertEqual(drive_data["upload"]["source_type"], "Google Drive")

        # Ingestion history lists uploaded and synced files
        code_hist, hist_data = api_json("GET", "/api/ingestion/history", token=token)
        self.assertEqual(code_hist, 200)
        names = [item["file_name"] for item in hist_data["uploads"]]
        self.assertIn("sample_logs.csv", names)


if __name__ == "__main__":
    unittest.main()
