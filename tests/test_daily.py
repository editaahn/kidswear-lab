import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import daily


class DailyTests(unittest.TestCase):
    def test_repeat_skips_network(self):
        with patch("daily.request", return_value={"skip": True}), patch("collect.scan") as scan:
            daily.main()
            scan.assert_not_called()

    def test_submit_and_summary(self):
        target = dict(id="test", version="snapshot")
        def check(rows, download, mark):
            mark(rows[0], "HTTP 410")
            return 0
        batch = dict(time="2026-12-25", items=[], reports=[["test", "일치 링크 없음", 0]])
        result = dict(added=0, skipped=0, closed=1)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "summary"
            with patch.dict(os.environ, GITHUB_STEP_SUMMARY=str(path)), patch(
                "daily.request", side_effect=[{"targets": [target]}, result]
            ) as rpc, patch("monitor.check", side_effect=check), patch("collect.scan", return_value=batch):
                daily.main()
                self.assertEqual(rpc.call_args.args[0]["closures"], [dict(target, reason="HTTP 410")])
                self.assertIn("종료 1건", path.read_text())

    def test_all_failed(self):
        with patch("daily.request", return_value={"targets":[]}) as rpc, patch(
            "collect.scan", return_value={"reports":[["test", "HTTP 403", 0]]}
        ):
            with self.assertRaises(RuntimeError):
                daily.main()
            rpc.assert_called_once()
