"""Collect public promotion links into the local review inbox."""
import argparse
import monitor
import json
import re
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.robotparser import RobotFileParser

ADMIN = Path(__file__).resolve().parent / "admin"
FEED = ADMIN / "inbox.json"
KST = timezone(timedelta(hours=9))
BOT = "Kidsdeal"
ALIASES = dict(zip(["탑텐키즈","폴햄키즈","프로젝트키즈","네파키즈","비키즈","리키즈","지프키즈"],
                   ["toptenkids","polhamkids","projectkids","nepakids","bekiz","leekids","jeepkids"]))
PROMO = re.compile(r"기획전|할인|특가|세일|시즌오프|쿠폰|기간한정|[0-9]%|sale|/special/|/shop/exhibit/|event_sale|plan_view|/promotion/view|/event/planning/|/_exh/|/event/view/", re.I)


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.words = [], []
        self.href = None
        self.skip = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "style"):
            self.skip = True
        if tag == "a":
            self.href = a.get("href")
            self.label = [a.get("title") or "", a.get("aria-label") or ""]
        if tag == "img" and self.href:
            self.label.append(a.get("alt") or "")

    def handle_data(self, text):
        if not self.skip:
            self.words.append(text)
            if self.href:
                self.label.append(text)

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = False
        if tag == "a" and self.href:
            self.links.append((self.href, " ".join(" ".join(self.label).split())))
            self.href = None


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url):
    req = Request(url, headers={"User-Agent": BOT + "/1.0"})
    with build_opener(NoRedirect).open(req, timeout=12) as response:
        raw = response.read(6_000_001)
        if len(raw) > 6_000_000:
            raise ValueError("large response")
        charset = response.headers.get_content_charset() or "utf-8"
        if b"euc-kr" in raw[:4000].lower():
            charset = "cp949"
        return raw.decode(charset, "replace")


def compact(text):
    return re.sub(r"\s+", "", text.lower())


def relevant(brand,title):
    if brand == "내셔널지오그래픽키즈":
        return bool(re.search(r"할인|쿠폰|특가|세일|얼리버드|카플친|[0-9]%|sale",title,re.I))
    if brand == "블랙야크키즈":
        return bool(re.search(r"할인|쿠폰|특가|세일|[0-9]%|시즌 off",title,re.I))
    if brand in ("프렌치캣","티파니","핑크드래곤"):
        return bool(re.search(r"할인|쿠폰|특가|세일|sale",title,re.I))
    return title != "키즈"


def clean(title):
    return re.sub(r"kv_banner_\d+|<br\s*/?>|이벤트 배너 이미지", " ", title,flags=re.I).strip()


def candidates(source, brands, page):
    seen = set()
    for href, title in page.links:
        if not title or href.startswith("#"):
            continue
        if href.lower().startswith("javascript:"):
            match = re.search(r"exhibitNo\s*:\s*['\"](\d+)['\"]", href)
            if not match or urlsplit(source).hostname != "www.digital-akplaza.com":
                continue
            href = "/shop/exhibit/" + match[1]
        url = urljoin(source, href).split("#")[0]
        if url.startswith("http://happylandmall.com/"):
            url = url.replace("http://happylandmall.com/", "https://www.happylandmall.com/")
        if urlsplit(url)[:2] != urlsplit(source)[:2] or url == source:
            continue
        path = urlsplit(url).path.lower()
        if re.search(r"goods_view|shopdetail|/goods/detail|^/(search|p|account|cscenter|raffle|workfootwear)|/kr/(help|membership)",path):
            continue
        if (source in OFFICIAL and brands[0][0] in ("휠라키즈","지프키즈","리키즈","커버낫키즈","베네통키즈") or brands[0][0] in ("노스페이스키즈","나이키키즈","크록스키즈","스케쳐스키즈")) and not re.search("키즈|아동|주니어|kids",title+path,re.I):
            continue
        if source not in OFFICIAL and len(brands)==1 and brands[0][1]=="A" and "/event/planning/" not in path:
            continue
        if source in LISTINGS:
            if not re.search(r"/(article|board|product|events?)(/|\.)", path):
                continue
            if re.search("당첨자|리뷰|종료|발표|공지사항|마이쿠폰", title):
                continue
            if not re.search(r"할인|쿠폰|특가|혜택|프로모션|세일|\d+%|증정|시즌오프|sale",title,re.I):
                continue
        elif not PROMO.search(title+" "+path) or re.search("mypage|login|장바구니|쿠폰내역", url+title, re.I):
            continue
        for brand, grade in brands:
            if len(brands)>1 and not any(compact(n) in compact(title) for n in (brand, ALIASES.get(brand,brand))):
                continue
            if relevant(brand,title) and (brand,url) not in seen:
                seen.add((brand,url))
                yield dict(brand=brand, grade=grade, title=clean(title)[:150], url=url, start="", end="", memo="기간과 할인 조건 확인 필요")


def period(text):
    match = re.search(r"(20\d\d[.-]\d\d[.-]\d\d)(?:\(.\))?\s*[~–]\s*(20\d\d[.-]\d\d[.-]\d\d)", text)
    if match:
        a,b = [date.fromisoformat(x.replace(".","-")) for x in match.groups()]
        if a <= b:
            return a.isoformat(), b.isoformat()
    return "", ""


def reason(error):
    if isinstance(error, HTTPError):
        return f"HTTP {error.code}"
    return "조회 보류" if isinstance(error, PermissionError) else "조회 오류"


def collect_host(group):
    origin, sources = group
    items, reports = [], []
    if len(sources) == 1 and next(iter(sources)) in OFFICIAL:
        url, brands = next(iter(sources.items()))
        try:
            page = Page()
            page.feed(download(url))
            page.close()
            items = list(candidates(url, brands, page))
            status = "일치 링크 없음" if page.links else "목록 판독 불가"
        except Exception as error:
            status = reason(error)
        for brand, _ in brands:
            count = sum(item["brand"] == brand for item in items)
            reports.append((brand+" · 공식몰", "후보 발견" if count else status, count))
        return items, reports

    # These eight B listings use a single direct request, without detail fetches.
    if len(sources) == 1 and next(iter(sources)) in LISTINGS:
        url, brands = next(iter(sources.items()))
        brand = brands[0][0]
        try:
            page = Page()
            page.feed(download(url))
            page.close()
            if not page.links:
                return [], [(brand, "목록 판독 불가", 0)]
            items = list(candidates(url, brands, page))
            return items, [(brand, "후보 발견" if items else "일치 링크 없음", len(items))]
        except Exception as error:
            return [], [(brand, reason(error), 0)]

    rules = RobotFileParser()
    stopped = False
    try:
        try:
            rules.parse(download(origin+"/robots.txt").splitlines())
        except HTTPError as exc:
            if exc.code != 404:
                raise
            rules.parse([])
    except Exception as error:
        return [], [(b, "규칙 "+reason(error), 0) for brands in sources.values() for b,_ in brands]
    rate = rules.request_rate(BOT)
    delay = max(2, rules.crawl_delay(BOT) or 0, rate.seconds if rate else 0)

    def read(url):
        nonlocal stopped
        if stopped or not rules.can_fetch(BOT,url):
            raise PermissionError()
        time.sleep(delay)
        page = Page()
        try:
            page.feed(download(url))
        except HTTPError as error:
            if error.code in (401,403,429,503):
                stopped = True
            raise
        page.close()
        return page

    remaining = 5
    for source, brands in sources.items():
        try:
            page = read(source)
            if not page.links:
                raise ValueError("empty listing")
            batch = list(candidates(source, brands, page))
        except Exception as error:
            reports.extend((b,reason(error),0) for b,_ in brands)
            continue
        for item in batch:
            if item["grade"] == "A" and remaining:
                remaining -= 1
                try:
                    text = " ".join(" ".join(read(item["url"]).words).split())
                    if item["brand"] == "내셔널지오그래픽키즈":
                        text = next((s[:500] for s in text.split("프로모션 기간")[1:]), "")
                    item["start"],item["end"] = period(text)
                    offer = re.search(r"할인 \d+ % 판매가 [\d,]+ 원|[\d,]+원 [\d,]+원 \d+%|\d+만원 이상.{1,24}할인",text)
                    if offer:
                        item["memo"] = "상세 표시 예시 · "+offer[0]+" (대상 확인 필요)"
                except Exception as error:
                    item["memo"] = "상세 "+reason(error)+" · 직접 확인 필요"
            items.append(item)
        for b,_ in brands:
            count = sum(x["brand"]==b for x in batch)
            reports.append((b,"후보 발견" if count else "일치 링크 없음",count))
    return items,reports


def catalog():
    return json.loads((ADMIN / "catalog.json").read_text(encoding="utf-8"))["brands"]


LISTINGS = {x["url"] for x in catalog() if x.get("listingOnly") and x["grade"] == "B"}


OFFICIAL = {x["officialUrl"] for x in catalog() if x.get("officialUrl") and x["officialUrl"] != x["url"]}


def sources():
    groups = defaultdict(lambda:defaultdict(list))
    for x in catalog():
        if x["grade"] in ("A","B"):
            for url in dict.fromkeys([x.get("officialUrl", x["url"]), x["url"]]):
                groups["https://"+urlsplit(url).netloc][url].append((x["brand"],x["grade"]))
    return groups


def retain_daily_reports(groups, previous):
    """Skip direct listings already attempted today, including failed requests."""
    done = {row[0]: row for row in previous}
    kept = []
    for sources_by_host in groups.values():
        for url in OFFICIAL.intersection(sources_by_host):
            labels = [brand+" · 공식몰" for brand, _ in sources_by_host[url]]
            if all(label in done for label in labels):
                kept.extend(done[label] for label in labels)
                del sources_by_host[url]
        for url in LISTINGS.intersection(sources_by_host):
            brand = sources_by_host[url][0][0]
            if brand in done:
                kept.append(done[brand])
                del sources_by_host[url]
    return kept


def scan(old):
    today = datetime.now(KST).date().isoformat()
    history = {x["id"]:x for x in old["items"] if (not x["end"] or x["end"]>=today) and (date.fromisoformat(today)-date.fromisoformat(x["found"])).days<7}
    reports = []
    groups = sources()
    if old.get("time", "")[:10] == today:
        reports = retain_daily_reports(groups, old.get("reports", []))
    with ThreadPoolExecutor(4) as pool:
        for items, rows in pool.map(collect_host,[(k,v) for k,v in groups.items() if v]):
            reports.extend(rows)
            for x in items:
                if x["end"] and x["end"]<today:
                    continue
                identity = json.dumps([x["brand"],x["url"],x["start"] or x["title"]],ensure_ascii=False)
                history[identity] = dict(x,id=identity,found=today)
    result = dict(time=datetime.now(KST).strftime("%Y-%m-%d %H:%M"),items=list(history.values()),reports=reports)
    return result


def collect():
    monitor.run(download, NoRedirect)
    result = scan(json.loads(FEED.read_text()) if FEED.exists() else {"items":[]})
    tmp = FEED.with_suffix(".tmp")
    tmp.write_text(json.dumps(result,ensure_ascii=False))
    tmp.replace(FEED)
    print(result["time"],len(result["items"]),result["reports"],flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--daily",action="store_true")
    args = parser.parse_args()
    while True:
        if not args.daily or not FEED.exists() or json.loads(FEED.read_text())["time"][:10]!=datetime.now(KST).date().isoformat():
            collect()
        if not args.daily:
            break
        time.sleep(300)
