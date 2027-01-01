"""Automated tests for CyberScope Telemetry Sources DB registry and live health status."""

import json
import unittest
import uuid

from tests.test_helpers import api_json, api_raw, build_multipart, register_and_login


class TestTelemetrySourcesApi(unittest.TestCase):
    def test_source_crud_upload_linking_and_safe_delete(self):
        register_and_login("Root Placeholder", f"src_root_{uuid.uuid4().hex[:8]}@cyberscope.local")
        email = f"src_admin_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, token, _ = register_and_login("Sources Admin", email)

        # 1. Create a source -> starts as Awaiting Logs (no fake Active status)
        code_create, created = api_json(
            "POST",
            "/api/sources",
            {
                "name": "fw-dc1-edge01",
                "category": "Firewall",
                "endpoint": "10.24.8.15",
                "expected_interval_minutes": 60,
                "notes": "Edge firewall in primary DC",
            },
            token=token,
        )
        self.assertEqual(code_create, 201, created)
        src = created["source"]
        src_id = src["id"]
        self.assertEqual(src["status"], "Awaiting Logs")
        self.assertEqual(src["uploads_count"], 0)

        # Duplicate source name (case-insensitive) rejected with 409
        code_dup, _ = api_json(
            "POST",
            "/api/sources",
            {"name": "FW-DC1-EDGE01", "category": "Firewall", "endpoint": "10.24.8.16"},
            token=token,
        )
        self.assertEqual(code_dup, 409)

        # 2. Upload CSV directly linked to the source
        csv_data = (
            "timestamp,source,action,user\n"
            "2026-12-10T08:00:00Z,fw-dc1-edge01,allow,alice\n"
            "2026-12-10T08:05:00Z,fw-dc1-edge01,deny,bob\n"
            "2026-12-10T08:10:00Z,fw-dc1-edge01,allow,carol\n"
        ).encode("utf-8")
        ctype, body = build_multipart(
            {"telemetry_source_id": str(src_id)},
            [("file", "fw_edge.csv", "text/csv", csv_data)],
        )
        code_up, _, raw_up = api_raw("POST", "/api/ingestion/upload", body=body, content_type=ctype, token=token)
        self.assertEqual(code_up, 201, raw_up)
        upload_1 = json.loads(raw_up.decode("utf-8"))["upload"]
        self.assertEqual(upload_1["telemetry_source_id"], src_id)

        # Source now reports Active with exact 3 records
        code_list, list_data = api_json("GET", "/api/sources", token=token)
        self.assertEqual(code_list, 200, list_data)
        self.assertEqual(list_data["summary"]["total"], 1)
        self.assertEqual(list_data["summary"]["active"], 1)
        live_src = list_data["sources"][0]
        self.assertEqual(live_src["status"], "Active")
        self.assertEqual(live_src["uploads_count"], 1)
        self.assertEqual(live_src["total_records"], 3)

        # 3. Upload an unlinked CSV and link/unlink via API
        ctype2, body2 = build_multipart({}, [("file", "fw_extra.csv", "text/csv", csv_data)])
        code_up2, _, raw_up2 = api_raw("POST", "/api/ingestion/upload", body=body2, content_type=ctype2, token=token)
        self.assertEqual(code_up2, 201, raw_up2)
        upload_2_id = json.loads(raw_up2.decode("utf-8"))["upload"]["id"]

        code_unlinked, unlinked = api_json("GET", "/api/sources/unlinked-uploads", token=token)
        self.assertEqual(code_unlinked, 200)
        self.assertTrue(any(u["id"] == upload_2_id for u in unlinked["uploads"]))

        code_link, _ = api_json(
            "POST",
            f"/api/sources/{src_id}/link-upload",
            {"upload_id": upload_2_id},
            token=token,
        )
        self.assertEqual(code_link, 200)

        code_unlink, _ = api_json(
            "DELETE",
            f"/api/sources/{src_id}/unlink-upload/{upload_2_id}",
            token=token,
        )
        self.assertEqual(code_unlink, 200)

        # 4. Update source interval & notes
        code_patch, patched = api_json(
            "PATCH",
            f"/api/sources/{src_id}",
            {"expected_interval_minutes": 1440, "notes": "Updated to daily"},
            token=token,
        )
        self.assertEqual(code_patch, 200, patched)
        self.assertEqual(patched["source"]["expected_interval_label"], "Daily")

        # 5. Delete source -> historical uploads are preserved (not deleted!)
        code_del, _ = api_json("DELETE", f"/api/sources/{src_id}", token=token)
        self.assertEqual(code_del, 200)

        _, hist = api_json("GET", "/api/ingestion/history", token=token)
        kept = {u["id"]: u for u in hist["uploads"]}
        self.assertIn(upload_1["id"], kept)
        self.assertIsNone(kept[upload_1["id"]]["telemetry_source_id"])


if __name__ == "__main__":
    unittest.main()
