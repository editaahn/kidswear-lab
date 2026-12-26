import unittest
from unittest.mock import patch

import brand_probe


class BrandProbeTests(unittest.TestCase):
    def setUp(self):
        self.row = dict(brand="테스트", key="test", version="original")
        self.batch = dict(items=[], reports=[], time="2026-12-26")

    @patch("brand_probe.discover", return_value="")
    @patch("brand_probe.read")
    def test_unknown_shop(self, read, discover):
        brand_probe.run({"probes": [self.row]}, self.batch)
        read.assert_not_called()
        self.assertIn("주소", self.batch["probes"][0]["memo"])

    @patch("brand_probe.time.sleep")
    @patch("brand_probe.monitor.public_url", side_effect=lambda url: url)
    @patch("brand_probe.read")
    def test_manual_url_and_approval(self, read, validate, sleep):
        self.row["url"] = "https://shop.invalid/"
        html = '<a href="/event/view/1">겨울 특가</a>'
        read.side_effect = ["", html, "", html]
        brand_probe.run({"probes":[self.row]}, self.batch)
        self.assertEqual(self.batch["items"], [])
        self.assertIn("할인 후보 1건", self.batch["probes"][0]["memo"])
        brand_probe.run({"reviewed":[self.row]}, self.batch)
        self.assertEqual(self.batch["items"][0]["brand"], "테스트")

    @patch("brand_probe.monitor.public_url", side_effect=lambda url: url)
    @patch("brand_probe.read", return_value="User-agent: *\nDisallow: /")
    def test_rules(self, read, validate):
        self.row["url"] = "https://shop.invalid/"
        brand_probe.run({"probes":[self.row]}, self.batch)
        self.assertIn("보류", self.batch["probes"][0]["memo"])
        read.assert_called_once_with("https://shop.invalid/robots.txt")

    @patch("brand_probe.collect.download", return_value='{"results":{"bindings":[{"site":{"value":"https://shop.invalid/about"}}]}}')
    def test_discovery(self, download):
        self.assertEqual(brand_probe.discover("Test"), "https://shop.invalid/")
        self.assertFalse(brand_probe.discover("http://localhost"))
        download.assert_called_once()
