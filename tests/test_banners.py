import json
import unittest
from unittest.mock import patch

import banners
import brand_probe


class BannerTests(unittest.TestCase):
    def test_evidence(self):
        for text in ["면 100%", "회원가입 10% 할인", "쿠폰 20% OFF", "신상품 기획전",
                     "시즌오프 종료", "최대 20% 적립", "50%"]:
            self.assertFalse(banners.evidence(text))
        self.assertEqual(banners.evidence("winter\nUP TO 30% + 기타"), "UP TO 30%")

    @patch("brand_probe.time.sleep")
    @patch("brand_probe.monitor.public_url", side_effect=lambda u: u)
    @patch("banners.ocr", return_value="ALL ITEMS 15% OFF")
    @patch("brand_probe.read")
    def test_notice_image_only(self, read, ocr, validate, sleep):
        home = banners.ARIM
        src = banners.CDN[home] + "test.jpg"
        link = f'<a href="/article/notice/1/42/"><img src="{src}"></a>'
        read.side_effect = ["", link * 2 + link.replace('/article', '//other.invalid/article')
                            + link.replace(src, "https://other.invalid/x.jpg"), "", b"test"]
        batch = dict(time="2026-11-11 06:00", reports=[], items=[])
        brand_probe.run({"reviewed": [dict(brand="테스트", url=home)]}, batch)
        self.assertEqual(len(batch["items"]), 1)
        self.assertEqual(batch["items"][0]["title"], "ALL ITEMS 15% OFF")
        self.assertEqual(read.call_count, 4)
        ocr.assert_called_once()

    @patch("banners.ocr", side_effect=["가을", "최대 30% 할인"])
    def test_scheduled_project(self, ocr):
        prefix = banners.CDN[banners.TARTINE]
        page = banners.Page()
        page.feed(f'<script>id="d1-banner-script" src="{prefix[6:]}appfiles/x/a.js"</script>')
        slide = dict(type="image", state="on", reservstate="on", reservstarttime="2026-10-01 00:00",
                     reservendtime="2026-11-30 23:59", preview=prefix+"a.jpg",
                     linkurl="/product/project.html?cate_no=1")
        script = json.dumps(dict(code="mainslide_pc", state="on", data=[
            dict(slide, state="off"), dict(slide, reservendtime="2026-10-02 00:00"), slide
        ]), separators=(",", ":"))
        detail = ('<meta property="og:description" content="가을 기획전">'
                  f'<div class="topimg"><img src="{prefix}b.jpg"></div>')
        def fetch(url, binary=False):
            return b"test" if binary else script if url.endswith(".js") else detail
        result, count, projects, errors = banners.scan(banners.TARTINE, page, "2026-11-11 06:00", fetch)
        self.assertEqual((count, projects, errors), (2, 1, 0))
        self.assertEqual(list(result.values()), ["가을 기획전 최대 30% 할인"])

    @patch("brand_probe.monitor.public_url", side_effect=lambda u: u)
    @patch("brand_probe.time.sleep")
    @patch("brand_probe.read", side_effect=["", ValueError("HTTP 403")])
    def test_stop_on_block(self, read, sleep, validate):
        cache = {}
        for name in ("a", "b"):
            with self.assertRaises(ValueError):
                brand_probe.extra("https://shop.invalid/" + name, cache, binary=True)
        self.assertEqual(read.call_count, 2)

    @patch("brand_probe.monitor.public_url", side_effect=lambda u: u)
    @patch("brand_probe.time.sleep")
    @patch("brand_probe.read")
    def test_scoped_redirect(self, read, sleep, validate):
        rules = brand_probe.RobotFileParser()
        rules.parse(["User-agent: *", "Disallow: /index.html"])
        for target in ("//other.invalid/", "/index.html", "/login", "/"):
            read.side_effect = [brand_probe.Redirect(302, target)]
            with self.assertRaises(brand_probe.Redirect):
                brand_probe.read_page(banners.TARTINE, rules)
        read.side_effect = [brand_probe.Redirect(302, "/?lang=ko"), "home"]
        self.assertEqual(brand_probe.read_page(banners.TARTINE, rules), "home")
        sleep.assert_called_once_with(2)
