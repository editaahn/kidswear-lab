from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
import unittest
from unittest.mock import patch

import collect


class ElandTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(collect, "ELAND_RUNS", Path(tmp.name)))

    def test_eland_only_stops_on_denial_and_skips_repeat(self):
        error = HTTPError(collect.ELAND_KIDS, 403, "blocked", {}, None)
        with patch.object(collect, "download", side_effect=error) as get:
            result = collect.scan({"items": []}, only_origin=collect.ELAND)
            again = collect.scan({"items": []}, only_origin=collect.ELAND)
        get.assert_called_once_with(collect.ELAND_KIDS)
        self.assertEqual(result["items"], [])
        self.assertIn("403", result["reports"][0][1])
        self.assertIn("오늘 이미", again["reports"][0][1])

    def test_campaign_id_and_scoped_sections(self):
        html = """
        <a href="/p/planshop?exhibitionNo=12&amp;utm_source=test">네파키즈 단독특가 네파키즈 단독특가</a>
        <a href="/i/item?itemNo=23">폴햄키즈 30% 할인</a>
        <a href="/p/planshop?exhibitionNo=42">키즈 신상품</a>
        <a href="https://other.example/p/planshop?exhibitionNo=1">폴햄키즈 세일</a>"""
        detail = """
        <a href="#" data-exhibitionNo="12" data-exhibitionSectionSn="1">블랙야크키즈</a>
        <a href="#" data-exhibitionNo="23" data-exhibitionSectionSn="2">폴햄키즈</a>"""
        pages = {collect.ELAND+"/robots.txt": "", collect.ELAND_KIDS: html,
                 collect.ELAND+"/": html, collect.ELAND+"/p/planshop?exhibitionNo=12": detail}
        with patch.object(collect, "download", side_effect=pages.__getitem__) as get, patch("collect.time.sleep"):
            result = collect.scan({"items":[]}, only_origin=collect.ELAND)
        self.assertEqual(get.call_count, 3)
        self.assertEqual(len(result["items"]), 1)
        item = result["items"][0]
        self.assertEqual(item["title"], "네파키즈 단독특가")
        self.assertEqual(set(item["brand"].split(", ")), {"블랙야크키즈", "네파키즈"})
