"""Two-layer telemetry analyzer: Pandas/NumPy quality & statistical rules + optional IsolationForest.

Produces compact time-window buckets, plain-English findings, and a 0–100 health score.
"""

from datetime import datetime, timezone
import logging
from typing import Optional

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from app.models.analysis import TelemetryBucket, TelemetryFinding

logger = logging.getLogger(__name__)

SOURCE_HINTS = ("source", "host", "device", "sensor", "agent", "service", "system", "app")

try:
    from sklearn.ensemble import IsolationForest  # type: ignore[import-not-found]

    HAS_SKLEARN = True
except Exception:
    IsolationForest = None
    HAS_SKLEARN = False


def _detect_source_column(df: pd.DataFrame) -> Optional[str]:
    for col in df.columns:
        col_lower = str(col).strip().lower()
        if any(hint in col_lower for hint in SOURCE_HINTS):
            return str(col)
    return None


def _format_bucket_label(ts: pd.Timestamp, hourly: bool) -> str:
    if hourly:
        return ts.strftime("%b %d %H:%M")
    return ts.strftime("%b %d")


def _health_label(score: float) -> str:
    if score >= 85:
        return "Healthy"
    if score >= 65:
        return "Needs Attention"
    return "Action Needed"


def analyze_dataframe(
    df: pd.DataFrame,
    timestamp_col: Optional[str],
    file_name: str = "uploaded file",
) -> dict:
    """Analyze a cleaned telemetry DataFrame and return buckets, findings, and health metrics."""
    total_rows = int(len(df))
    columns = [str(c) for c in df.columns]
    total_cells = max(1, total_rows * max(1, len(columns)))
    source_col = _detect_source_column(df)

    # 1. Basic data quality checks
    missing_by_col: dict[str, int] = {}
    for col in columns:
        cnt = int(df[col].isna().sum())
        if cnt > 0:
            missing_by_col[col] = cnt
    total_missing_cells = sum(missing_by_col.values())
    completeness_pct = round(((total_cells - total_missing_cells) / total_cells) * 100, 1)

    # Count exact duplicates safely (stringify unhashable nested JSON values if any)
    try:
        duplicate_count = int(df.duplicated().sum())
    except TypeError:
        duplicate_count = int(df.astype(str).duplicated().sum())

    findings: list[dict] = []
    buckets: list[dict] = []
    invalid_ts_count = 0
    unique_sources = 0

    if source_col is not None:
        unique_sources = int(df[source_col].dropna().astype(str).str.strip().replace("", pd.NA).dropna().nunique())

    # Plain-English missing-data findings
    if missing_by_col:
        top_cols = sorted(missing_by_col.items(), key=lambda kv: kv[1], reverse=True)
        for col_name, miss_cnt in top_cols[:3]:
            if col_name == timestamp_col:
                continue
            pct = round((miss_cnt / max(1, total_rows)) * 100, 1)
            severity = "High" if pct >= 25 else "Medium" if pct >= 5 else "Low"
            findings.append(
                {
                    "source_name": file_name,
                    "category": "Missing info",
                    "severity": severity,
                    "title": f"Missing values in '{col_name}'",
                    "reason": f"{miss_cnt:,} of {total_rows:,} log rows ({pct}%) are blank in '{col_name}'.",
                    "recommendation": f"Check why '{col_name}' is not being filled by the logging source.",
                }
            )

    if duplicate_count > 0:
        dup_pct = round((duplicate_count / max(1, total_rows)) * 100, 1)
        findings.append(
            {
                "source_name": file_name,
                "category": "Duplicate logs",
                "severity": "Medium" if dup_pct >= 10 else "Low",
                "title": f"{duplicate_count:,} repeated log rows found",
                "reason": f"{dup_pct}% of rows in '{file_name}' are exact copies of another row.",
                "recommendation": "Verify that logs are not being exported or sent twice.",
            }
        )

    # 2. Timestamp checks, time-window baseline, silent sources & optional ML
    if timestamp_col is not None:
        parsed_ts = pd.to_datetime(df[timestamp_col], errors="coerce", utc=True)
        invalid_mask = parsed_ts.isna()
        invalid_ts_count = int(invalid_mask.sum())

        if invalid_ts_count > 0:
            bad_pct = round((invalid_ts_count / max(1, total_rows)) * 100, 1)
            findings.append(
                {
                    "source_name": file_name,
                    "category": "Bad date/time",
                    "severity": "High" if bad_pct >= 15 else "Medium",
                    "title": f"{invalid_ts_count:,} logs have invalid date/time",
                    "reason": f"Column '{timestamp_col}' had {invalid_ts_count:,} unreadable or blank date values ({bad_pct}%).",
                    "recommendation": "Use a standard date format such as YYYY-MM-DDTHH:MM:SSZ.",
                }
            )

        valid_df = df.loc[~invalid_mask].copy()
        valid_df["_ts"] = parsed_ts.loc[~invalid_mask]

        if not valid_df.empty:
            now_utc = pd.Timestamp.now(tz="UTC")
            future_mask = valid_df["_ts"] > now_utc + pd.Timedelta(minutes=10)
            future_count = int(future_mask.sum())
            if future_count > 0:
                findings.append(
                    {
                        "source_name": file_name,
                        "category": "Bad date/time",
                        "severity": "Medium",
                        "title": f"{future_count:,} logs are dated in the future",
                        "reason": f"{future_count:,} rows have timestamps ahead of the current UTC time (excluded from timeline and silence checks).",
                        "recommendation": "Check the system clock or timezone on the device creating these logs.",
                    }
                )
                # Exclude future timestamps so a few bad dates (e.g. 2030-01-01) don't stretch the chart or fake silent sources
                valid_df = valid_df.loc[~future_mask].copy()

        if not valid_df.empty:
            ts_min = valid_df["_ts"].min()
            ts_max = valid_df["_ts"].max()
            span_hours = max(0.0, (ts_max - ts_min).total_seconds() / 3600.0)
            use_hourly = span_hours <= 72
            freq = "1h" if use_hourly else "1D"

            indexed = valid_df.set_index("_ts")
            counts_series = indexed.resample(freq).size()
            row_missing = valid_df[columns].isna().sum(axis=1)
            row_missing.index = valid_df["_ts"]
            missing_series = row_missing.resample(freq).sum().reindex(counts_series.index, fill_value=0)

            bucket_df = pd.DataFrame(
                {
                    "event_count": counts_series.astype(float),
                    "missing_cells": missing_series.astype(float),
                }
            ).fillna(0.0)

            # Cap bucket rows for very wide time spans so Neon stays fast & tiny
            if len(bucket_df) > 120:
                bucket_df = bucket_df.tail(120)

            counts = bucket_df["event_count"].to_numpy(dtype=float)
            median = float(np.median(counts))
            q1, q3 = np.percentile(counts, [25, 75])
            iqr = max(float(q3 - q1), median * 0.2, 1.0)
            exp_min = round(max(0.0, median - 1.5 * iqr), 1)
            exp_max = round(max(exp_min + 1.0, median + 1.5 * iqr), 1)

            # Optional Layer 2: IsolationForest on multi-metric bucket behavior
            ml_flags = np.zeros(len(bucket_df), dtype=bool)
            ml_scores = np.zeros(len(bucket_df), dtype=float)
            if HAS_SKLEARN and len(bucket_df) >= 8 and float(np.std(counts)) > 0:
                try:
                    features = bucket_df[["event_count", "missing_cells"]].to_numpy(dtype=float)
                    iso = IsolationForest(contamination=0.12, random_state=42)
                    preds = iso.fit_predict(features)
                    ml_scores = -iso.decision_function(features)
                    ml_flags = preds == -1
                except Exception as exc:
                    logger.warning("IsolationForest skipped for %s: %s", file_name, exc)

            drop_findings_added = 0
            spike_findings_added = 0
            outlier_findings_added = 0

            for idx, (bucket_dt, row) in enumerate(bucket_df.iterrows()):
                cnt = float(row["event_count"])
                miss_c = int(row["missing_cells"])
                label = _format_bucket_label(bucket_dt, hourly=use_hourly)

                is_drop = len(bucket_df) >= 3 and cnt < exp_min
                is_spike = len(bucket_df) >= 3 and cnt > exp_max
                is_outlier = bool(ml_flags[idx]) and not (is_drop or is_spike)

                anomaly_type: Optional[str] = None
                if is_drop:
                    anomaly_type = "drop"
                elif is_spike:
                    anomaly_type = "spike"
                elif is_outlier:
                    anomaly_type = "outlier"

                buckets.append(
                    {
                        "bucket_time": bucket_dt.to_pydatetime().replace(tzinfo=timezone.utc)
                        if bucket_dt.tzinfo is None
                        else bucket_dt.to_pydatetime().astimezone(timezone.utc),
                        "bucket_label": label,
                        "event_count": int(cnt),
                        "missing_cells": miss_c,
                        "invalid_ts_count": 0,
                        "expected_min": exp_min,
                        "expected_max": exp_max,
                        "is_anomaly": bool(anomaly_type is not None),
                        "anomaly_type": anomaly_type,
                        "anomaly_score": round(float(ml_scores[idx]), 4),
                    }
                )

                if is_drop and drop_findings_added < 5:
                    drop_pct = int(round(((max(exp_min, 1.0) - cnt) / max(exp_min, 1.0)) * 100))
                    findings.append(
                        {
                            "source_name": file_name,
                            "category": "Unusual drop",
                            "severity": "Critical" if drop_pct >= 50 or cnt == 0 else "High",
                            "title": f"Sudden drop in logs on {label}",
                            "reason": (
                                f"Only {int(cnt):,} log(s) arrived during {label} "
                                f"(usually {int(round(exp_min)):,}–{int(round(exp_max)):,}) — "
                                f"{drop_pct}% lower than normal."
                            ),
                            "recommendation": "Check whether a firewall, server, or log forwarder stopped reporting during this window.",
                        }
                    )
                    drop_findings_added += 1
                elif is_spike and spike_findings_added < 3:
                    findings.append(
                        {
                            "source_name": file_name,
                            "category": "Unusual spike",
                            "severity": "Medium",
                            "title": f"Unusual spike in logs on {label}",
                            "reason": (
                                f"{int(cnt):,} log(s) arrived during {label} "
                                f"(usually {int(round(exp_min)):,}–{int(round(exp_max)):,})."
                            ),
                            "recommendation": "Review what triggered the burst — it could be a noisy rule, loop, or real security event.",
                        }
                    )
                    spike_findings_added += 1
                elif is_outlier and outlier_findings_added < 2:
                    findings.append(
                        {
                            "source_name": file_name,
                            "category": "Unusual pattern",
                            "severity": "Low",
                            "title": f"Unusual activity pattern on {label}",
                            "reason": (
                                f"The mix of log volume ({int(cnt):,}) and blank fields ({miss_c:,}) "
                                f"looked different from other time windows in '{file_name}'."
                            ),
                            "recommendation": "Quickly inspect the records from this time window for format changes.",
                        }
                    )
                    outlier_findings_added += 1

            # 3. Silent / stopped-reporting source check
            if source_col is not None and span_hours >= 1.0:
                gap_threshold = pd.Timedelta(hours=6 if span_hours > 24 else max(1.0, span_hours * 0.4))
                silent_added = 0
                for src_val, grp in valid_df.groupby(source_col):
                    clean_src = str(src_val).strip()
                    if not clean_src or clean_src.lower() in ("nan", "none"):
                        continue
                    last_seen = grp["_ts"].max()
                    silence = ts_max - last_seen
                    if silence > gap_threshold and silent_added < 8:
                        hrs = round(silence.total_seconds() / 3600.0, 1)
                        findings.append(
                            {
                                "source_name": clean_src,
                                "category": "Stopped reporting",
                                "severity": "Critical" if hrs >= 12 else "High",
                                "title": f"'{clean_src}' went quiet early",
                                "reason": f"No logs from '{clean_src}' for the last {hrs} hour(s) of '{file_name}'.",
                                "recommendation": f"Confirm that '{clean_src}' is online and still forwarding logs.",
                            }
                        )
                        silent_added += 1

    # 4. Simple, transparent 0–100 Health Score
    invalid_pct = (invalid_ts_count / max(1, total_rows)) * 100.0
    dup_pct = (duplicate_count / max(1, total_rows)) * 100.0
    critical_cnt = sum(1 for f in findings if f["severity"] == "Critical")
    high_cnt = sum(1 for f in findings if f["severity"] == "High")
    penalty = (invalid_pct * 0.5) + (dup_pct * 0.25) + min(20, critical_cnt * 6 + high_cnt * 3)
    health_score = round(max(0.0, min(100.0, completeness_pct - penalty)), 1)

    return {
        "health_score": health_score,
        "health_label": _health_label(health_score),
        "completeness_pct": completeness_pct,
        "duplicate_count": duplicate_count,
        "invalid_timestamps": invalid_ts_count,
        "unique_sources": unique_sources,
        "source_column": source_col,
        "used_ml": bool(HAS_SKLEARN and len(buckets) >= 8),
        "buckets": buckets,
        "findings": findings,
    }


def persist_analysis_for_upload(
    db: Session,
    *,
    owner_id: int,
    upload_id: int,
    analysis: dict,
) -> None:
    """Save aggregated buckets and plain-English findings for an upload."""
    now = datetime.now(timezone.utc)

    for b in analysis.get("buckets") or []:
        db.add(
            TelemetryBucket(
                owner_id=owner_id,
                upload_id=upload_id,
                bucket_time=b["bucket_time"],
                bucket_label=b["bucket_label"][:40],
                event_count=int(b["event_count"]),
                missing_cells=int(b["missing_cells"]),
                invalid_ts_count=int(b.get("invalid_ts_count", 0)),
                expected_min=float(b["expected_min"]),
                expected_max=float(b["expected_max"]),
                is_anomaly=bool(b["is_anomaly"]),
                anomaly_type=b.get("anomaly_type"),
                anomaly_score=float(b.get("anomaly_score", 0.0)),
            )
        )

    for f in analysis.get("findings") or []:
        db.add(
            TelemetryFinding(
                owner_id=owner_id,
                upload_id=upload_id,
                source_name=str(f["source_name"])[:150],
                category=str(f["category"])[:60],
                severity=str(f["severity"])[:20],
                title=str(f["title"])[:200],
                reason=str(f["reason"]),
                recommendation=str(f["recommendation"]),
                status="Open",
                detected_at=now,
            )
        )
