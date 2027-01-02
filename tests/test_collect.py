import unittest
from unittest.mock import patch
from urllib.error import HTTPError

import collect


class CollectorTests(unittest.TestCase):
    def test_sources(self):
        pairs = [p for group in collect.sources().values() for brands in group.values() for p in brands]
        self.assertEqual(sorted(g for _,g in set(pairs)), ["A"]*5+["B"]*33)

        self.assertEqual(len(pairs), 50)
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
                '<a href="/event/detail.html?id=1">겨울 아우터 30% 할인</a>'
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

    def test_navigation_and_editorial_are_not_promotions(self):
        for brand, path, title in [
            ("에뜨와", "/myshop/coupon/coupon.html", "쿠폰"),
            ("에뜨와", "/board/기획전/2/", "기획전"),
            ("에뜨와", "/event/event.html", "이벤트/쿠폰"),
            ("에뜨와", "/category/겨울/370/", "자세히보기"),
            ("에뜨와", "/board/공지사항/1/", "고객센터"),
            ("노스페이스키즈", "/event/view/1", "키즈 겨울 아이템"),
            ("노스페이스키즈", "/event/view/2", "키즈 다운 자켓 착용 FOLLOW YOUR FLOW"),
            ("노스페이스키즈", "/event/view/3", "키즈 신학기 가방 기획전"),
            ("테스트", "/event/view/4", "면 100% 티셔츠"),
            ("테스트", "/event/view/7", "최대 10% 적립"),
            ("테스트", "/event/view/8", "할인 상품 전체보기"),
            ("테스트", "/event/view/5", "12월 카드사 프로모션"),
            ("테스트", "/sale", "키즈 SALE"),
            ("테스트", "/event/view/6", "친구 추가 시 3,000원 할인"),
            ("테스트", "/product/detail.html", "겨울 패딩 30% 할인"),
        ]:
            with self.subTest(title=title):
                page = collect.Page()
                page.links = [(path, title)]
                self.assertFalse(list(collect.candidates("https://shop.invalid/", [(brand,"B")], page)))

    def test_named_sale_and_quantified_offer(self):
        page = collect.Page()
        page.links = [("/event/view/1", "키즈 겨울 시즌오프"),
                      ("/event/view/2", "키즈 패딩 기획전 최대 40%"),
                      ("/event/view/3", "키즈 10% 쿠폰"),
                      ("/event/view/4", "성인 겨울 특가")]
        rows = list(collect.candidates("https://shop.invalid/", [("노스페이스키즈","B")], page))
        self.assertEqual([r["title"] for r in rows], [t for _, t in page.links[:3]])

    def test_filter_diagnostics(self):
        page = collect.Page()
        page.links = [("/event/1", ""), ("https://[", "겨울 할인"),
                      ("/event/2", "겨울 신상"), ("/event/3", "폴햄키즈 겨울 특가")]
        rows = list(collect.candidates("https://shop.invalid/", [("폴햄키즈","B"),("탑텐키즈","B")], page))
        self.assertEqual([r["brand"] for r in rows], ["폴햄키즈"])
        status = collect.no_match(page)
        self.assertIn("해당 브랜드명 없음", status)
        self.assertIn("설명 없음 1, 주소 오류 1, 범위 통과 2, 할인·행사 1", status)

    def test_missing_discount_is_not_unreadable(self):
        url = "https://shop.invalid/"
        for html, expected in [("<script></script>", "목록 판독 불가"),
                               ('<a href="/event/1">신상 기획전</a>', "유효한 할인 근거 없음"),
                               ('<a href="/event/1"><img></a>', "판정 가능한 내부 링크 없음")]:
            with patch.object(collect, "LISTINGS", {url}), patch.object(collect, "download", return_value=html):
                _, reports = collect.collect_host((url[:-1], {url:[("테스트","B")]}))
                self.assertIn(expected, reports[0][1])

    def test_fetch_errors_and_encoding(self):
        self.assertEqual(collect.reason(collect.URLError(TimeoutError())), "응답 시간 초과")
        self.assertEqual(collect.reason(collect.URLError(collect.socket.gaierror())), "DNS 조회 실패")
        self.assertEqual(collect.reason(ValueError("large response")), "응답 크기 초과")
        with patch.object(collect, "build_opener") as opener:
            opener.return_value.open.side_effect = TimeoutError
            with self.assertRaises(TimeoutError):
                collect.download("https://shop.invalid/한 글?q=%20")
            self.assertEqual(opener.return_value.open.call_args.args[0].full_url,
                             "https://shop.invalid/%ED%95%9C%20%EA%B8%80?q=%20")
