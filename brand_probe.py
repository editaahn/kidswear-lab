"""Daily discovery and read-only tests for operator-requested shops."""
import ipaddress
import json
import re
import socket
import time
from http.client import HTTPSConnection
from urllib.parse import urlencode, urlsplit
from urllib.robotparser import RobotFileParser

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


def read(url):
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
        if res.status != 200:
            raise ValueError(f"HTTP {res.status}")
        raw = res.read(3_000_001)
        if len(raw) > 3_000_000:
            raise ValueError("응답 크기 초과")
        return raw.decode(res.headers.get_content_charset() or "utf-8", "replace")
    finally:
        conn.close()


def inspect_shop(row, cache, *, listing=False):
    candidate = ""
    items = []
    try:
        source = row.get("url") or discover(row["brand"])
        if not source:
            return "", "공식몰을 특정하지 못했습니다. 검수에서 주소를 입력하세요.", []
        candidate = monitor.public_url(source)
        origin = "https://" + urlsplit(candidate).netloc
        if origin not in cache:
            cache[origin] = None
            rules = RobotFileParser()
            rules.parse(read(origin + "/robots.txt").splitlines())
            rate = rules.request_rate(collect.BOT)
            delay = max(2, rules.crawl_delay(collect.BOT) or 0, rate.seconds if rate else 0)
            cache[origin] = (rules, delay, {})
        if cache[origin] is None:
            return candidate, "동일 도메인 추가 조회 보류", []
        rules, delay, pages = cache[origin]
        if not rules.can_fetch(collect.BOT, candidate) or delay > 10:
            return candidate, "접근 규칙에 따라 테스트 보류", []
        if pages and candidate not in pages and not listing:
            return candidate, "동일 도메인 추가 조회 보류", []
        if candidate not in pages:
            time.sleep(delay)
            page = collect.Page()
            try:
                page.feed(read(candidate))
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
        return candidate, "공식몰 확인 필요 · " + reason, []


def run(start, batch):
    cache = {}
    batch["probes"] = []
    seen = {(item["brand"], item["url"]) for item in batch.get("items", [])}
    for row in start.get("reviewed", []):
        home = row["url"]
        for index, path in enumerate([""] + LISTING_PATHS.get(home, [])):
            source = home.rstrip("/") + path if path else home
            _, memo, items = inspect_shop(dict(row, url=source), cache, listing=bool(index))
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
