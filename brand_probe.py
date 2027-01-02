"""Daily discovery and read-only tests for operator-requested shops."""
import ipaddress
import json
import re
import socket
import time
from http.client import HTTPSConnection
from urllib.parse import urlencode, urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import banners
import collect
import monitor

# Additional audited paths only for reviewed shops whose registered homepage matches.
LISTING_PATHS = {
    "https://matildany.com/": ['/board/gallery/list.html?board_no=8'],
    "https://individuel.kr/": ['/board/이벤트/8/'],
    "https://bay-b.com/": ['/board/gallery/list.html?board_no=8'],
    "https://kangolkids.co.kr/": ['/product/projectlist.html'],
    "https://tlcollection.co.kr/": ['/product/project.html?cate_no=561'],
    "https://littledept.co.kr/": ['/product/magazine_list.html?cate_no=224'],
    "https://heartbaby.co.kr/": ['/board/gallery/list.html?board_no=8'],
    "https://berrycloset.co.kr/": ['/board/gallery/list.html?board_no=8'],
    "https://pimpollo.kr/": ['/event.html'],
    "https://unifriend.co.kr/": ['/board/gallery/list.html?board_no=8'],
    "https://www.takeasykids.co.kr/": ['/product/lookbook2.html?cate_no=134'],
    "https://tartineetchocolat.co.kr/": ['/board/gallery/list.html?board_no=8'],
}


def discover(name):
    # A public directory claim is a lead, never proof of ownership.
    if not re.fullmatch(r"[가-힣A-Za-z0-9 &.'-]{2,50}", name):
        return ""
    labels = " ".join(f'"{label}"@{lang}' for label in sorted({name, name.upper(), name.title()})
                      for lang in ("ko", "en"))
    query = ("SELECT DISTINCT ?site WHERE { VALUES ?name { " + labels +
             " } ?item rdfs:label ?name ; wdt:P856 ?site . } LIMIT 2")
    url = "https://query.wikidata.org/sparql?" + urlencode({"query": query, "format": "json"})
    matches = json.loads(collect.download(url))["results"]["bindings"]
    if len(matches) != 1:
        return ""
    site = urlsplit(matches[0]["site"]["value"])
    return "https://" + site.netloc + "/" if site.scheme == "https" else ""


class Redirect(ValueError):
    def __init__(self, status, location):
        super().__init__(f"HTTP {status}")
        self.location = location


def read_page(url, rules=None, delay=2):
    try:
        return read(url)
    except Redirect as redirect:
        if not url.startswith(banners.TARTINE) or not redirect.location:
            raise
        target = urljoin(url, redirect.location).split("#")[0]
        if target == url or not target.startswith(banners.TARTINE):
            raise
        target = monitor.public_url(target)
        path = urlsplit(target).path
        if rules is None:
            if path != "/robots.txt":
                raise
        elif path not in (urlsplit(url).path, "/index.html") or not rules.can_fetch(collect.BOT, target):
            raise
        time.sleep(delay)
        return read(target)


def read(url, *, binary=False):
    # Connect to the checked address without resolving again or following redirects.
    u = urlsplit(url)
    ip = socket.getaddrinfo(u.hostname, 443, type=socket.SOCK_STREAM)[0][4][0]
    address = ipaddress.ip_address(ip)
    if not address.is_global or address.is_multicast:
        raise ValueError("private address")
    conn = HTTPSConnection(u.hostname, timeout=8)
    conn._create_connection = lambda _, timeout, source: socket.create_connection((ip, 443), timeout)
    try:
        conn.request("GET", u.path + ("?" + u.query if u.query else ""),
                     headers={"User-Agent": "Kidsdeal/1.0"})
        res = conn.getresponse()
        if res.status == 404 and u.path == "/robots.txt":
            return ""
        if res.status in (301, 302, 303, 307, 308):
            raise Redirect(res.status, res.getheader("Location"))
        if res.status != 200:
            raise ValueError(f"HTTP {res.status}")
        raw = res.read(3_000_001)
        if len(raw) > 3_000_000:
            raise ValueError("응답 크기 초과")
        if binary:
            if res.headers.get_content_type() not in ("image/jpeg", "image/png"):
                raise ValueError("이미지 형식 오류")
            return raw
        return raw.decode(res.headers.get_content_charset() or "utf-8", "replace")
    finally:
        conn.close()


def policy(origin, cache):
    if origin not in cache:
        cache[origin] = None
        rules = RobotFileParser()
        rules.parse(read_page(origin + "/robots.txt").splitlines())
        rate = rules.request_rate(collect.BOT)
        delay = max(2, rules.crawl_delay(collect.BOT) or 0, rate.seconds if rate else 0)
        cache[origin] = (rules, delay, {})
    return cache[origin]


def extra(url, cache, *, binary=False):
    url = monitor.public_url(url)
    origin = "https://" + urlsplit(url).netloc
    entry = policy(origin, cache)
    if entry is None:
        raise ValueError("조회 보류")
    rules, delay, _ = entry
    if delay > 10 or not rules.can_fetch(collect.BOT, url):
        raise ValueError("접근 규칙")
    time.sleep(delay)
    try:
        return read(url, binary=binary)
    except Exception:
        cache[origin] = None
        raise


def inspect_shop(row, cache, *, listing=False):
    stage = "주소"
    candidate = ""
    items = []
    try:
        source = row.get("url") or discover(row["brand"])
        if not source:
            return "", "공식몰을 특정하지 못했습니다. 검수에서 주소를 입력하세요.", []
        candidate = monitor.public_url(source)
        origin = "https://" + urlsplit(candidate).netloc
        stage = "접근 규칙"
        policy(origin, cache)
        stage = "페이지"
        if cache[origin] is None:
            return candidate, "동일 도메인 추가 조회 보류", []
        rules, delay, pages = cache[origin]
        if not rules.can_fetch(collect.BOT, candidate) or delay > 10:
            return candidate, "접근 규칙에 따라 테스트 보류", []
        if pages and candidate not in pages and not listing:
            return candidate, "동일 도메인 추가 조회 보류", []
        if candidate not in pages:
            time.sleep(delay)
            page = banners.Page() if candidate in banners.CDN else collect.Page()
            try:
                page.feed(read_page(candidate, rules, delay))
                page.close()
            except Exception:
                cache[origin] = None
                raise
            pages[candidate] = page
        page = pages[candidate]
        items = list(collect.candidates(candidate, [(row["brand"], "B")], page))
        if listing:
            for item in items:
                try:
                    item["start"], item["end"] = collect.period(item["title"])
                except ValueError:
                    item["memo"] += " · 날짜 형식 확인 필요"
        if not items:
            return candidate, collect.no_match(page), []
        memo = f"링크 {len(page.links)}개 · 할인 후보 {len(items)}건"
        if items:
            memo += " · " + items[0]["title"][:70]
        return candidate, memo, items
    except Exception as exc:
        reason = str(exc) if re.fullmatch(r"HTTP \d{3}", str(exc)) else type(exc).__name__
        return candidate, f"공식몰 확인 필요 · {stage} {reason}", []


def run(start, batch):
    cache = {}
    batch["probes"] = []
    seen = {(item["brand"], item["url"]) for item in batch.get("items", [])}
    for row in start.get("reviewed", []):
        home = row["url"]
        for index, path in enumerate([""] + LISTING_PATHS.get(home, [])):
            source = home.rstrip("/") + path if path else home
            _, memo, items = inspect_shop(dict(row, url=source), cache, listing=bool(index))
            if not index and home in banners.CDN and cache.get(home[:-1]):
                label = row["brand"] + " · 배너"
                try:
                    page = cache[home[:-1]][2][home]
                    offers, count, details, errors = banners.scan(
                        home, page, batch["time"], lambda url, **kw: extra(url, cache, **kw))
                    label += f" (이미지 {count} · 기획전 {details} · 오류 {errors})"
                    status = "후보 발견" if offers else (
                        "배너 확인 필요" if errors or not count else "후보 없음 · 할인 근거 없음")
                    batch["reports"].append((label, status, len(offers)))
                    for url, title in offers.items():
                        items.append(dict(brand=row["brand"], grade="B", title=collect.audience_title(title)[:150], url=url,
                                          start="", end="", memo="배너·기획전 분석 · 할인 문구와 기간 원본 확인 필요"))
                except Exception as exc:
                    batch["reports"].append((label, "배너 분석 보류 · " + type(exc).__name__, 0))
            live = [x for x in items if not x["end"] or x["end"] >= batch["time"][:10]]
            if items and not live:
                memo = "후보 없음 · 표시 기간 종료"
            items = live
            label = row["brand"] + (f" · 행사목록 {index}" if index else "")
            batch["reports"].append((label, "후보 발견" if items else memo, len(items)))
            for item in items:
                key = item["brand"], item["url"]
                if key in seen:
                    continue
                seen.add(key)
                identity = json.dumps([*key, item["title"]], ensure_ascii=False)
                batch["items"].append(dict(item, id=identity, found=batch["time"][:10]))
    for row in start.get("probes", []):
        candidate, memo, _ = inspect_shop(row, cache)
        batch["probes"].append(dict(key=row["key"], version=row["version"],
                                    candidate=candidate, memo=memo))
