import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import collect


class CollectorTests(unittest.TestCase):
    def test_sources(self):
        pairs = [p for group in collect.sources().values() for brands in group.values() for p in brands]
        self.assertEqual(sorted(g for _,g in set(pairs)), ["A"]*5+["B"]*33)

        self.assertEqual(len(pairs), 47)
        self.assertEqual(len(collect.OFFICIAL), 8)

    def test_shared_official_shop(self):
        groups = collect.sources()
        origin = "https://www.looxloo.com"
        with patch.object(collect, "download", return_value='<a href="/event/1">래핑차일드 할인</a>') as get:
            items, reports = collect.collect_host((origin, groups[origin]))
            get.assert_called_once_with(origin + "/")
        self.assertEqual([item["brand"] for item in items], ["래핑차일드"])
        self.assertEqual(len(reports), 2)
        self.assertCountEqual(collect.retain_daily_reports(groups, reports), reports)
        self.assertFalse(groups[origin])
        self.assertTrue(groups["https://www.digital-akplaza.com"])

    def test_list(self):
        page = collect.Page()
        page.feed('<a href="/special/1"><img alt="POLHAM KIDS 특가"></a>'
                  '<a href="/special/1">폴햄키즈</a>'
                  '<a href="/goods/goods_view.php">폴햄키즈 20%</a>'
                  '<a href="https://other.invalid/">폴햄키즈 세일</a>')
        result = list(collect.candidates("https://shop.invalid/",[("폴햄키즈","B"),("탑텐키즈","B")],page))
        self.assertEqual([x["brand"] for x in result],["폴햄키즈"])

    def test_rules(self):
        group = ("https://shop.invalid",{"https://shop.invalid/list":[("테스트","B")]})
        for failure in [HTTPError("",403,"",None,None),"User-agent: *\nDisallow: /list"]:
            with patch.object(collect,"download",side_effect=[failure]) as get:
                self.assertFalse(collect.collect_host(group)[0])
                self.assertEqual(get.call_count,1)

    @patch("collect.time.sleep")
    def test_detail(self,sleep):
        group = ("https://shop.invalid",{"https://shop.invalid/list":[("테스트","A")]})
        with patch.object(collect,"download",side_effect=[
            HTTPError("",404,"",None,None),'<a href="/event/planning/1">겨울세일</a>',
            "2026.12.10 ~ 2027.01.10 할인 30 % 판매가 70,000 원"
        ]):
            items,_ = collect.collect_host(group)
            self.assertEqual(items[0]["end"],"2027-01-10")
            self.assertIn("70,000",items[0]["memo"])

    def test_missing_year(self):
        self.assertEqual(collect.period("12/22 ~ 12/31"),("",""))

    def test_direct_listings(self):
        self.assertEqual(len(collect.LISTINGS),8)
        for url in collect.LISTINGS:
            origin = "https://" + collect.urlsplit(url).netloc
            group = collect.sources()[origin]
            with patch.object(collect,"download",return_value=(
                '<a href="/event/detail.html?id=1">12월 카드사 프로모션</a>'
                '<a href="/article/event/2">할인 쿠폰 당첨자 발표</a>'
            )) as get:
                items,_ = collect.collect_host((origin,group))
                get.assert_called_once_with(url)
                self.assertEqual(len(items),1)
            with patch.object(collect,"download",side_effect=HTTPError(url,403,"",None,None)) as get:
                items,rows = collect.collect_host((origin,group))
                get.assert_called_once_with(url)
                self.assertEqual(rows[0][1],"HTTP 403")
                self.assertFalse(items)

    def test_same_day(self):
        groups = collect.sources()
        previous = [(x["brand"],"HTTP 503",0) for x in collect.catalog() if x.get("listingOnly")]
        self.assertCountEqual(collect.retain_daily_reports(groups,previous),previous)
        self.assertFalse(any(url in collect.LISTINGS for g in groups.values() for url in g))
