"""Synthetic listings only. Never contact a merchant or modify the review DB."""
import unittest
from unittest.mock import patch

import collect


def listing(brand, html):
    source = next(x["url"] for x in collect.catalog() if x["brand"] == brand)
    origin = "https://" + collect.urlsplit(source).netloc
    with patch.object(collect, "download", return_value=html) as fetch:
        items, reports = collect.collect_host((origin, collect.sources()[origin]))
        fetch.assert_called_once_with(source)
    return items, reports


class CampaignTests(unittest.TestCase):
    def test_numbered_event_and_split_labels(self):
        for brand in ("베베드피노", "아이스비스킷"):
            with self.subTest(brand=brand):
                rows, reports = listing(brand, """
                   <a href="/event_detail.html?product_no=123&amp;cate_no=7"><img alt="연말"></a>
                   <a href="/event_detail.html?product_no=123&amp;cate_no=7#info">감사제</a>
                   <a href="/event_detail.html?product_no=124"><img title="겨울 30% 할인"></a>
                """)
                self.assertEqual(reports, [(brand, "후보 발견", 2)])
                self.assertEqual(rows[0]["title"], "연말 감사제")
                self.assertIn("할인 여부", rows[0]["memo"])
                self.assertNotIn("할인 여부", rows[1]["memo"])
                self.assertNotIn("state", rows[0])

    def test_bamboo_matches_registered_host_and_deduplicates(self):
        rows, _ = listing("밤부베베", """
            <a href="https://bamboo-bebe.com/product/list.html?cate_no=42">고객 감사제</a>
            <a href="/product/list.html?cate_no=42">고객 감사제</a>
            <a href="/product/list.html?cate_no=43">가격인하</a>
            <a href="/event/event_view.html?idx=8" data-title="패밀리 데이"></a>
            <a href="/product/list.html?cate_no=44">신생아 의류</a>
            <a href="/product/detail.html?product_no=45">감사제 30% 할인</a>
            <a href="https://bamboo-bebe.com.evil.invalid/product/list.html?cate_no=42">감사제</a>
        """)
        self.assertEqual(len(rows), 3)
        self.assertTrue(all(r["url"].startswith("https://bamboo-bebe.com/") for r in rows))
        self.assertIn("상설", rows[1]["memo"])

    def test_unrelated_and_ended_events_stay_out(self):
        html = """
            <a href="/event_detail.html">연말 감사제 최대 30%</a>
            <a href="/event_detail.html?product_no=bad">연말 감사제</a>
            <a href="/event_detail.html?product_no=3&product_no=4">연말 감사제</a>
            <a href="/event_detail.html?product_no=5">신상품 출시</a>
            <a href="/event_detail.html?product_no=6">감사제</a>
            <a href="/event_detail.html?product_no=6">종료</a>
            <a href="/event_detail.html?product_no=7">감사제 당첨자 발표</a>
            <a href="/event_detail.html?product_no=8">감사제 사은품 증정</a>
            <a href="/event_detail.html?product_no=9">쿠폰</a>
            <a href="/board/기획전/2/">연말 감사제</a>
            <a href="/product/list.html?cate_no=4">겨울 할인</a>
            <a href="https://other.invalid/event_detail.html?product_no=9">감사제</a>
        """
        self.assertEqual(listing("베베드피노", html)[0], [])

    def test_shared_shop_requires_brand_and_a_specific_event(self):
        page = collect.Page()
        page.links = [("/shop/exhibit/1", "고객감사제"),
                      ("/shop/exhibit/2", "가상A 브랜드 위크"),
                      ("/board/gallery/list.html", "가상A 연말 감사제"),
                      ("/shop/exhibit/3", "가상B 패밀리데이 응모")]
        pairs = [("가상A", "B"), ("가상B", "B")]
        rows = list(collect.candidates("https://shop.invalid/", pairs, page))
        self.assertEqual([r["title"] for r in rows], ["가상A 브랜드 위크"])

    def test_season_off_only_on_supported_categories(self):
        html = '<a href="/product/list.html?cate_no=99">Winter SEASON OFF</a>'
        self.assertEqual(len(listing("젤리멜로", html)[0]), 1)
        self.assertFalse(listing("오즈키즈", html)[0])

    def test_only_explicit_dates_and_labelled_images(self):
        rows, _ = listing("베베드피노", """
           <a href="/event_detail.html?product_no=88"><img data-alt="고객감사제 2027.12.10 ~ 2027.12.31"></a>
           <area href="/event_detail.html?product_no=89" alt="연말 감사제 2027.13.10 ~ 2027.13.31">
        """)
        self.assertEqual((rows[0]["start"], rows[0]["end"]), ("2027-12-10","2027-12-31"))
        self.assertFalse(rows[1]["end"])
        self.assertIn("날짜 형식", rows[1]["memo"])
        rows, reports = listing("베베드피노", '<a href="/event_detail.html?product_no=5"><img></a>')
        self.assertEqual(rows, [])
        self.assertIn("이미지 확인 필요", reports[0][1])
