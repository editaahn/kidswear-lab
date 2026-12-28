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

    def test_reviewed_brand_and_duplicate_totals(self):
        def reviewed(start, batch):
            batch["reports"].append(("신규", "후보 없음 · 링크 문구에 유효한 할인 근거 없음", 0))
            batch["probes"] = []
        batch = dict(time="2026-12-28", items=[{}], reports=[
            ("공유몰1", "후보 발견", 1), ("공유몰2", "HTTP 403", 0)])
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "summary"
            with patch.dict(os.environ, GITHUB_STEP_SUMMARY=str(path)), patch(
                "daily.request", side_effect=[{"targets":[]},dict(added=0, skipped=0, closed=0)]
            ), patch("collect.scan", return_value=batch), patch("brand_probe.run", side_effect=reviewed):
                daily.main()
            self.assertIn("후보 발견 1건 · 후보 없음 1건 · 실패 또는 보류 1건", path.read_text())
            self.assertIn("중복 1건", path.read_text())
