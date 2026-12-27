"""Automated tests for CSV/JSON telemetry ingestion validation and Drive sync."""

import unittest
from unittest.mock import patch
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

    def test_google_oauth_connect_folder_incremental_sync_and_disconnect(self):
        email = f"oauth_tester_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, token, _ = register_and_login("Drive OAuth Tester", email)

        code_status, status_before = api_json("GET", "/api/ingestion/google/status", token=token)
        self.assertEqual(code_status, 200)
        self.assertFalse(status_before["connected"])

        with (
            patch(
                "app.ingestion.exchange_auth_code_for_tokens",
                return_value={
                    "access_token": "ya29.mock-access",
                    "refresh_token": "1//mock-refresh-token",
                    "expires_in": 3600,
                    "scope": "https://www.googleapis.com/auth/drive.readonly",
                },
            ),
            patch(
                "app.ingestion.fetch_google_user_email",
                return_value="soc-drive@example.com",
            ),
        ):
            code_ex, ex_data = api_json(
                "POST",
                "/api/ingestion/google/exchange",
                {"code": "mock-auth-code", "redirect_uri": "postmessage"},
                token=token,
            )
            self.assertEqual(code_ex, 200, ex_data)
            self.assertEqual(ex_data["connection"]["google_email"], "soc-drive@example.com")
            self.assertTrue(ex_data["connection"]["has_refresh_token"])

        code_after, status_after = api_json("GET", "/api/ingestion/google/status", token=token)
        self.assertEqual(code_after, 200)
        self.assertTrue(status_after["connected"])

        mock_files_v1 = [
            {
                "id": "drive-file-1",
                "name": "fw_batch_1.csv",
                "mime_type": "text/csv",
                "kind": "file",
                "is_folder": False,
                "size_bytes": 120,
                "modified_time": "2026-12-27T10:00:00Z",
            },
            {
                "id": "drive-sheet-1",
                "name": "SOC_Sheet_Logs",
                "mime_type": "application/vnd.google-apps.spreadsheet",
                "kind": "spreadsheet",
                "is_folder": False,
                "size_bytes": 0,
                "modified_time": "2026-12-27T10:05:00Z",
            },
        ]

        with patch("app.ingestion.list_drive_items", return_value=mock_files_v1):
            code_browse, browse_data = api_json(
                "GET",
                "/api/ingestion/google/files?parent_id=root",
                token=token,
            )
            self.assertEqual(code_browse, 200)
            self.assertEqual(len(browse_data["items"]), 2)

        code_src, src_data = api_json(
            "POST",
            "/api/ingestion/external-sources",
            {
                "name": "Private SOC Folder",
                "provider": "google_drive",
                "source_target": "drive://folder-soc-1",
                "auto_sync_enabled": True,
                "sync_interval_minutes": 15,
                "use_oauth": True,
                "drive_item_id": "folder-soc-1",
                "drive_item_kind": "folder",
            },
            token=token,
        )
        self.assertEqual(code_src, 201, src_data)
        source_id = src_data["source"]["id"]
        self.assertTrue(src_data["source"]["oauth_connected"])

        csv_payload = (
            b"timestamp,source,user,event,status\n"
            b"2026-12-27T10:00:00Z,fw-priv-1,alice,login,success\n"
        )

        def fake_download(_token, *, file_id, mime_type, file_name):
            if mime_type == "application/vnd.google-apps.spreadsheet":
                return (f"{file_name}.csv", csv_payload, "Google Sheets")
            return (file_name, csv_payload, "Google Drive")

        folder_meta = {
            "id": "folder-soc-1",
            "name": "Private SOC Folder",
            "mime_type": "application/vnd.google-apps.folder",
            "kind": "folder",
            "is_folder": True,
            "size_bytes": 0,
            "modified_time": "2026-12-27T10:05:00Z",
        }

        with (
            patch("app.ingestion.get_drive_item_metadata", return_value=folder_meta),
            patch("app.ingestion.list_drive_folder_telemetry_files", return_value=mock_files_v1),
            patch("app.ingestion.download_drive_file_bytes", side_effect=fake_download),
        ):
            code_sync, sync_data = api_json(
                "POST",
                f"/api/ingestion/external-sources/{source_id}/sync",
                {},
                token=token,
            )
            self.assertEqual(code_sync, 201, sync_data)
            self.assertIn("2 new/updated file(s)", sync_data["source"]["last_sync_message"])

            # Running sync-due again with identical modified_time skips duplicates
            code_due, due_data = api_json(
                "POST",
                "/api/ingestion/external-sources/sync-due",
                {},
                token=token,
            )
            self.assertEqual(code_due, 200, due_data)
            self.assertEqual(due_data["skipped_count"], 1)

        code_hist, hist_data = api_json("GET", "/api/ingestion/history", token=token)
        self.assertEqual(code_hist, 200)
        hist_names = [u["file_name"] for u in hist_data["uploads"]]
        self.assertIn("fw_batch_1.csv", hist_names)
        self.assertIn("SOC_Sheet_Logs.csv", hist_names)

        code_disc, disc_data = api_json("DELETE", "/api/ingestion/google/disconnect", token=token)
        self.assertEqual(code_disc, 200, disc_data)
        code_after_disc, status_after_disc = api_json("GET", "/api/ingestion/google/status", token=token)
        self.assertEqual(code_after_disc, 200)
        self.assertFalse(status_after_disc["connected"])


if __name__ == "__main__":
    unittest.main()
