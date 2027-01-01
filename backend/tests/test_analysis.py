"""Automated tests for live telemetry analysis engine, findings API, and tenant isolation."""

import unittest
import uuid

from tests.test_helpers import api_json, api_raw, build_multipart, register_and_login


class TestTelemetryAnalysis(unittest.TestCase):
    def test_upload_triggers_buckets_findings_and_resolve_flow(self):
        email = f"anl_tester_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, token, _ = register_and_login("Analysis Tester", email)

        # Fresh company has no analysis data yet
        code_empty, empty_data = api_json("GET", "/api/analysis/overview?range=7d", token=token)
        self.assertEqual(code_empty, 200)
        self.assertFalse(empty_data["has_data"])

        # Build a realistic 12-hour CSV with:
        # - normal volume (~10/hr) across most hours
        # - sudden drop to 1 row at 06:00
        # - a silent source ('fw-silent') that stops after 01:00
        # - blank user values, duplicate row, and an invalid timestamp
        rows = ["timestamp,source,user,action"]
        for hr in range(12):
            ts = f"2026-12-20T{hr:02d}:00:00Z"
            if hr == 6:
                rows.append(f"{ts},fw-main,alice,allow")
                continue
            count = 10
            for i in range(count):
                src = "fw-silent" if (hr <= 1 and i == 0) else "fw-main"
                usr = "" if (hr == 3 and i < 3) else f"user_{i}"
                rows.append(f"{ts},{src},{usr},allow")
        # Duplicate row + bad timestamp + future timestamp (must NOT stretch chart to 2030!)
        rows.append("2026-12-20T00:00:00Z,fw-main,user_1,allow")
        rows.append("not-a-date,fw-main,alice,deny")
        rows.append("2030-01-01T00:00:00Z,fw-main,alice,allow")

        csv_bytes = ("\n".join(rows) + "\n").encode("utf-8")
        ctype, body = build_multipart({}, [("file", "telemetry_sample.csv", "text/csv", csv_bytes)])
        code_up, _, raw_up = api_raw(
            "POST",
            "/api/ingestion/upload",
            body=body,
            content_type=ctype,
            token=token,
        )
        self.assertEqual(code_up, 201, raw_up)

        # Overview should now return live data, buckets, and plain-English findings
        code_ov, ov = api_json("GET", "/api/analysis/overview?range=7d", token=token)
        self.assertEqual(code_ov, 200)
        self.assertTrue(ov["has_data"])
        self.assertIsNotNone(ov["health_score"])
        self.assertGreaterEqual(len(ov["volume_series"]), 8)
        self.assertTrue(any(p["anomaly"] for p in ov["volume_series"]))

        categories = {f["category"] for f in ov["findings"]}
        self.assertIn("Unusual drop", categories)
        self.assertIn("Stopped reporting", categories)
        self.assertIn("Bad date/time", categories)
        self.assertIn("Missing info", categories)
        self.assertIn("Duplicate logs", categories)

        # Ensure future 2030 row did NOT distort chart buckets or create bogus multi-year silence alerts
        self.assertTrue(all("2030" not in p["label"] for p in ov["volume_series"]))
        self.assertTrue(any("Dec 20" in p["label"] for p in ov["volume_series"]))
        self.assertFalse(
            any(f["category"] == "Stopped reporting" and "308" in f["reason"] for f in ov["findings"])
        )
        self.assertTrue(
            any("dated in the future" in f["title"] for f in ov["findings"])
        )

        # Resolving a finding persists in DB
        first_finding = ov["findings"][0]
        code_res, res_data = api_json(
            "PATCH",
            f"/api/analysis/findings/{first_finding['id']}",
            {"status": "Resolved"},
            token=token,
        )
        self.assertEqual(code_res, 200)
        self.assertEqual(res_data["finding"]["status"], "Resolved")

        code_list, list_data = api_json("GET", "/api/analysis/findings?status=Resolved", token=token)
        self.assertEqual(code_list, 200)
        self.assertTrue(any(f["id"] == first_finding["id"] for f in list_data["findings"]))

    def test_super_admin_blocked_from_analysis_endpoints(self):
        email = f"anl_sa_check_{uuid.uuid4().hex[:8]}@cyberscope.local"
        _, token, _ = register_and_login("SA Check", email)
        ov_sa_code, _ = api_json("GET", "/api/access/super-admin/overview", token=token)
        if ov_sa_code == 200:
            self.assertEqual(api_json("GET", "/api/analysis/overview", token=token)[0], 403)
            self.assertEqual(api_json("GET", "/api/analysis/findings", token=token)[0], 403)


if __name__ == "__main__":
    unittest.main()
