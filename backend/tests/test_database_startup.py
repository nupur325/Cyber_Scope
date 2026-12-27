"""Unit tests for resilient database schema initialization retries."""

import unittest
from unittest.mock import MagicMock, patch

from sqlalchemy.exc import OperationalError

from app.database import init_db_with_retry


class TestDatabaseStartupRetry(unittest.TestCase):
    def test_retries_transient_operational_error_then_succeeds(self):
        metadata = MagicMock()
        err = OperationalError("SELECT 1", {}, Exception("timeout expired"))
        metadata.create_all.side_effect = [err, err, None]
        fake_engine = object()

        with patch("app.database.time.sleep") as mock_sleep:
            init_db_with_retry(
                metadata,
                bind_engine=fake_engine,
                max_attempts=3,
                retry_delay_seconds=2.0,
            )

        self.assertEqual(metadata.create_all.call_count, 3)
        self.assertEqual([call.args[0] for call in mock_sleep.call_args_list], [2.0, 4.0])

    def test_raises_operational_error_after_exhausting_retries(self):
        metadata = MagicMock()
        err = OperationalError("SELECT 1", {}, Exception("timeout expired"))
        metadata.create_all.side_effect = err

        with patch("app.database.time.sleep") as mock_sleep:
            with self.assertRaises(OperationalError):
                init_db_with_retry(
                    metadata,
                    bind_engine=object(),
                    max_attempts=2,
                    retry_delay_seconds=1.5,
                )

        self.assertEqual(metadata.create_all.call_count, 2)
        mock_sleep.assert_called_once_with(1.5)
