import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from urllib.error import HTTPError

import collect


class SsfTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(collect, "SSF_RUNS", Path(folder)))
        self.enterContext(patch("collect.time.sleep"))

    def test_only_ssf_once(self):
        listing = """
        <a href="/special/123/view?utm_campaign=sale">KIDS, 겨울 세일</a>
        <a href="/special/123/view">KIDS, 겨울 세일</a>
        <a href="/special/456/view">WOMEN, 여름 특가</a>
        <a href="/special/789/view">KIDS, 신상품 소개</a>"""
        detail = """
        <a href="#tab1">아이스비스킷</a>
        <input id="promtSn" value="123">
        <input id="applcnBegDt" value="20270101100000">
        <input id="applcnEndDt" value="20990104095959">
        <a href="#tab5">BLUEDOG BABY</a>
        <span class="--mosa-god-brand">LAUGHING CHILD</span>"""
        pages = {collect.SSF_LIST:listing,collect.SSF+"/special/123/view":detail}
        with patch.object(collect, "download", side_effect=pages.__getitem__) as get:
            rows = collect.scan({"items":[]}, only_origin=collect.SSF)["items"]
            self.assertFalse(collect.scan({"items":[]}, only_origin=collect.SSF)["items"])
        self.assertEqual(get.call_count, 2)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["brand"], "래핑차일드, 블루독베이비")
        self.assertEqual(rows[0]["end"], "2099-01-04")

    def test_denied(self):
        with patch.object(collect,"download",side_effect=HTTPError(collect.SSF_LIST,429,"",{},None)) as get:
            result = collect.scan({"items":[]}, only_origin=collect.SSF)
        get.assert_called_once_with(collect.SSF_LIST)
        self.assertIn("429",result["reports"][0][1])
