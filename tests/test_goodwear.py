import unittest
from unittest.mock import patch
import collect


def card(n, brands, title):
    logos = ''.join(f'<a href="https://www.goodwearmall.com/brand/{b}?id=1">{b}</a>' for b in brands)
    return (f'<div class="marketspot st-featured"><a href="/special/{n}/view"><img alt="{title}"></a>'
            f'<div>{logos}</div><a href="/special/{n}/view">{title}</a></div>')


class GoodwearTests(unittest.TestCase):
    def test_cards(self):
        origin = "https://display.goodwearmall.com"
        group = collect.sources()[origin]
        mixed = card(1, ["TOPTEN10", "POLHAM%20KIDS", "TOPTENKIDS"], "연말 세일")
        listing = (mixed + mixed + card(2, ["PROJECT%20KIDS"], "봄 특가")
                   + card(3, ["TOPTEN10"], "성인 할인")
                   + card(4, ["TOPTENKIDS"], "담요 증정")
                   + '<a href="/special/5/view">폴햄키즈 특가</a>')
        pages = {origin+"/robots.txt":"", collect.GOODWEAR:listing,
                 collect.GOODWEAR_HOME:'<a href="/special/1/view">폴햄키즈 연말 세일</a>'}
        with patch.object(collect, "download", side_effect=pages.__getitem__) as get, patch("collect.time.sleep"):
            items, reports = collect.collect_host((origin, group))
        self.assertEqual(get.call_count, 3)
        self.assertEqual([(x["brand"], x["title"]) for x in items],
                         [("탑텐키즈, 폴햄키즈", "[성인·키즈] 연말 세일"), ("프로젝트키즈", "봄 특가")])
        self.assertEqual(sum(n for _, _, n in reports), 3)

    def test_shared_shop_with_audience_in_title(self):
        page = collect.Page()
        page.feed('<a href="/special/12">가상키즈, 샘플키즈 성인·아동 겨울 세일</a>')
        names = [("가상키즈","B"), ("샘플키즈","B"), ("별도키즈","B")]
        items = list(collect.candidates("https://mall.example.org/", names, page))
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["brand"], "가상키즈, 샘플키즈")
        self.assertTrue(items[0]["title"].startswith(collect.MIXED))
        self.assertEqual(collect.audience_title("키즈 세일 (성인 제외)"), "키즈 세일 (성인 제외)")
