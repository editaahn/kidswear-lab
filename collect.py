"""Collect public promotion links into the local review inbox."""
import argparse
import json
import monitor
import re
import socket
import ssl
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, unquote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.robotparser import RobotFileParser

ADMIN = Path(__file__).resolve().parent / "admin"
FEED = ADMIN / "inbox.json"
KST = timezone(timedelta(hours=9))
BOT = "Kidsdeal"
ALIASES = dict(zip(["탑텐키즈","폴햄키즈","프로젝트키즈","네파키즈","비키즈","리키즈","지프키즈"],
                   ["toptenkids","polhamkids","projectkids","nepakids","bekiz","leekids","jeepkids"]))
# URL paths identify where to look, never whether the link offers a discount.
NON_OFFER = re.compile(
    r"신규\s*(?:회원|가입)|^회원\s*전용\s*특가$|카카오\s*(?:1초|간편)\s*가입|당첨자|리뷰|종료|발표|공지사항|고객센터|장바구니|마이쿠폰|쿠폰내역|쿠폰함|"
    r"친구\s*추가|회원\s*가입|첫\s*구매|카플친|할인\s*(?:제외|불가|안내)|정상가만|"
    r"할인율\s*순|다운로드\s*센터|적립률|무료배송\s*쿠폰", re.I)
SALE = re.compile(
    r"할인|특가|세일|시즌\s*(?:오프|off)|(?<![a-z])(?:sale|clearance)(?![a-z])|"
    r"(?<![a-z])season[ -]?off(?![a-z])|균일가|반값|가격\s*인하|1\s*\+\s*1", re.I)
GENERIC = re.compile(r"행사|기획전|이벤트|프로모션|혜택|쿠폰|전체|모음|보기|바로가기|키즈|kids|상품|카테고리|다운로드|받기|선택|정렬|목록|더보기", re.I)


# Named campaigns without a stated discount require operator confirmation.
CAMPAIGN = re.compile(r"감사\s*제|브랜드\s*위크|패밀리\s*(?:데이|위크)|"
                      r"\b(?:brand\s*week|family\s*(?:day|week))\b", re.I)
NON_CAMPAIGN = re.compile(r"룩북|신상품\s*출시|응모|추첨|증정|설문|체험단|출석|사은품|공지|안내|모음|목록|더보기")
CATEGORY_SHOPS = {"www.bamboo-bebe.com", "jellymallow.com"}
DETAIL_SHOPS = {"www.bebedepino.com", "www.icebiscuit.com"}


def excluded(title, path):
    return NON_OFFER.search(title) or re.search(
        r"/(?:myshop|mypage|login|coupon|cart|customer|notice)(?:[./]|$)|공지사항|"
        r"/board/기획전/\d+/?$|/event/event\.html$", unquote(path), re.I
    )


def promotion(title, path):
    if excluded(title, path):
        return False
    # A percentage alone may describe fabric composition, points or size.
    if re.search(r"(?:최대|추가|최고|up\s*to)\s*~?\s*[1-9]\d?\s*%(?!\s*(?:적립|캐시백|환급))|"
                 r"(?<!\d)(?:[1-9]\d?\s*%|[1-9][\d,]*\s*만?원)\s*(?:할인|쿠폰|off)", title, re.I):
        return True
    if not SALE.search(title):
        return False
    # Reject menu labels such as 'SALE', '키즈 할인 기획전' and '할인 쿠폰'.
    subject = GENERIC.sub("", SALE.sub("", title))
    return bool(re.search(r"[가-힣a-z0-9]", subject, re.I))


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
        if tag == "area" and a.get("href"):
            self.links.append((a["href"], a.get("alt") or a.get("title") or ""))
        if tag == "a":
            self.href = a.get("href")
            self.label = [a.get(k) or "" for k in ("title", "aria-label", "data-title", "data-product-name")]
        if tag == "img" and self.href:
            self.label.extend(a.get(k) or "" for k in ("alt", "title", "aria-label", "data-alt"))

    def handle_data(self, text):
        if not self.skip:
            self.words.append(text)
            if self.href:
                self.label.append(text)

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = False
        if tag == "a" and self.href:
            label = " ".join(dict.fromkeys(" ".join(part.split()) for part in self.label if part.strip()))
            self.links.append((self.href, label))
            self.href = None


GOODWEAR = "https://display.goodwearmall.com/special/list?category=KIDS"
GOODWEAR_HOME = "https://display.goodwearmall.com/category/main/SSMA03"
MIXED = "[성인·키즈] "
ADULT_LABELS = {"topten10", "polham", "projectm", "ziozia", "andz", "olzen", "edition"}


def audience_title(title, mixed=False):
    """Only infer a mixed audience from campaign evidence, never the mall name."""
    adults = re.search(r"성인|어른|어덜트|\b(?:adults?|men|women)\b", title, re.I)
    kids = re.search(r"아동|키즈|주니어|어린이|kids", title, re.I)
    if not title.startswith(MIXED) and (mixed or (adults and kids and "제외" not in title)):
        return MIXED + title
    return title


class GoodwearPage(Page):
    """Keep brand anchors local to their own marketspot, outside global navigation."""
    def __init__(self):
        super().__init__()
        self.cards = []
        self.depth = 0

    def handle_starttag(self, tag, attrs):
        if tag == "div":
            if "marketspot" in (dict(attrs).get("class") or "").split():
                self.depth = 1
                self.first = len(self.links)
            elif self.depth:
                self.depth += 1
        super().handle_starttag(tag, attrs)

    def handle_endtag(self, tag):
        super().handle_endtag(tag)
        if tag == "div" and self.depth:
            self.depth -= 1
            if not self.depth:
                self.cards.append(self.links[self.first:])


def goodwear_candidates(page, brands):
    page.stats = defaultdict(int)
    seen = set()
    for card in page.cards:
        labels, titles = set(), defaultdict(list)
        for href, label in card:
            url = urljoin(GOODWEAR, href)
            if url.startswith("https://www.goodwearmall.com/brand/"):
                labels.add(compact(unquote(urlsplit(url).path.split("/")[-1])))
            elif re.fullmatch(r"https://display[.]goodwearmall[.]com/special/[0-9]+/view", url):
                titles[url].append(clean(label))
        if len(titles) != 1:
            continue
        url, parts = next(iter(titles.items()))
        page.stats["internal"] += 1
        participants = [(b, g) for b, g in brands if ALIASES.get(b) in labels]
        if not participants or url in seen:
            continue
        page.stats["scope"] += 1
        title = max(parts, key=len)
        if not promotion(title, urlsplit(url).path):
            continue
        seen.add(url)
        page.stats["offers"] += 1
        title = audience_title(title, bool(labels & ADULT_LABELS))
        yield dict(brand=", ".join(b for b, _ in participants), grade=participants[0][1],
                   title=title[:150], url=url, start="", end="",
                   memo="굿웨어몰 · 참여 브랜드별 할인 적용 상품과 기간 확인 필요")


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url):
    url = quote(url, safe=":/?@!$&'()*+,;=%~-._")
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


def clean(title):
    return re.sub(r"kv_banner_\d+|<br\s*/?>|이벤트 배너 이미지", " ", title,flags=re.I).strip()


def listing_target(host, path, query):
    """Recognise only known detail layouts with a stable numeric identifier."""
    params = parse_qs(query, keep_blank_values=True)

    def numeric(key):
        values = params.get(key, [])
        return len(values) == 1 and re.fullmatch(r"[1-9][0-9]*", values[0])

    if host in DETAIL_SHOPS and path == "/event_detail.html" and numeric("product_no"):
        return "event"
    if host in CATEGORY_SHOPS and path == "/product/list.html" and numeric("cate_no"):
        return "category"
    if host == "www.bamboo-bebe.com" and path in ("/event/event_view.html", "/event/event_detail.html"):
        if any(numeric(k) for k in ("no", "event_no", "idx", "event_idx")):
            return "event"
    return None


def campaign_detail(path):
    return re.search(r"^/(?:event(?:s)?/(?:view|detail|[0-9]+)|article/[^/]+/[0-9]+/[0-9]+|"
                     r"shop/exhibit/[0-9]+|special/[0-9]+|event/planning/[0-9]+|"
                     r"goods/event_sale|product/project|promotion/view)(?:[./]|$)|/_exh/", path)


def candidates(source, brands, page):
    if source == GOODWEAR:
        yield from goodwear_candidates(page, brands)
        return
    origin = urlsplit(source)
    host = origin.netloc
    stats = page.stats = defaultdict(int)
    # Image and text anchors often refer to the same event. Join only exact targets.
    labels = defaultdict(dict)
    for href, title in page.links:
        title = clean(title)
        if not title:
            stats["unlabelled"] += 1
        if href.startswith("#"):
            continue
        if href.lower().startswith("javascript:"):
            match = re.search(r"exhibitNo\s*:\s*['\"](\d+)['\"]", href)
            if not match or urlsplit(source).hostname != "www.digital-akplaza.com":
                continue
            href = "/shop/exhibit/" + match[1]
        try:
            url = urljoin(source, href).split("#")[0]
            parsed = urlsplit(url)
        except ValueError:
            stats["invalid"] += 1
            continue
        if url.startswith("http://happylandmall.com/"):
            url = url.replace("http://happylandmall.com/", "https://www.happylandmall.com/")
            parsed = urlsplit(url)
        if (host == "www.bamboo-bebe.com" and parsed.scheme == "https"
                and parsed.netloc in {"www.bamboo-bebe.com", "bamboo-bebe.com"}):
            # Store the exact host registered as official in the admin database.
            parsed = parsed._replace(netloc="bamboo-bebe.com")
            url = parsed.geturl()
            if parsed.path == origin.path and parsed.query == origin.query:
                continue
        elif parsed[:2] != origin[:2] or url == source:
            continue
        if title:
            labels[url][title] = None
        elif source in LISTINGS and listing_target(host, parsed.path.lower(), parsed.query) == "event":
            labels.setdefault(url, {})  # A later text link may supply the title.

    for url, parts in labels.items():
        parsed = urlsplit(url)
        path = parsed.path.lower()
        if not parts:
            stats["unreadable_events"] += 1
            continue
        title = " ".join(parts)
        target = listing_target(host, path, parsed.query) if source in LISTINGS else None
        if not target and re.search(r"goods_view|shopdetail|/goods/detail|/product/(?!project[.])|^/(search|p/|account|cscenter|raffle|workfootwear)|/kr/(help|membership)",path):
            continue
        stats["internal"] += 1
        if (source in OFFICIAL and brands[0][0] in ("휠라키즈","지프키즈","리키즈","커버낫키즈","베네통키즈") or brands[0][0] in ("노스페이스키즈","나이키키즈","크록스키즈","스케쳐스키즈")) and not re.search("키즈|아동|주니어|kids",title+path,re.I):
            continue
        if source not in OFFICIAL and len(brands)==1 and brands[0][1]=="A" and "/event/planning/" not in path:
            continue
        if source in LISTINGS and not target and not re.search(r"/(article|board|product|events?)(/|\.)", path):
            continue
        stats["scope"] += 1
        if "${" in title or "{{" in title or excluded(title, path):
            continue
        memo = "기간과 할인 조건 확인 필요"
        if not promotion(title, path):
            if target == "category" and compact(title) == "가격인하":
                memo = "가격인하 목록 · 상설 여부와 대상 상품 확인 필요"
            elif (target or campaign_detail(path)) and CAMPAIGN.search(title) and not NON_CAMPAIGN.search(title):
                memo = "행사명으로 발견 · 할인 여부와 기간 확인 필요"
            else:
                continue
        stats["offers"] += 1
        start, end = "", ""
        if source in LISTINGS:
            try:
                start, end = period(title)
            except ValueError:
                memo += " · 날짜 형식 확인 필요"
        # One shared detail URL with explicitly named participants is one campaign.
        matches = defaultdict(list)
        for brand, grade in brands:
            if len(brands) == 1 or any(compact(n) in compact(title) for n in (brand, ALIASES.get(brand, brand))):
                matches[grade].append(brand)
        for grade, names in matches.items():
            yield dict(brand=", ".join(names), grade=grade, title=audience_title(title)[:150],
                       url=url, start=start, end=end, memo=memo)


def period(text):
    match = re.search(r"(20\d\d[.-]\d\d[.-]\d\d)(?:\(.\))?\s*[~–]\s*(20\d\d[.-]\d\d[.-]\d\d)", text)
    if match:
        a,b = [date.fromisoformat(x.replace(".","-")) for x in match.groups()]
        if a <= b:
            return a.isoformat(), b.isoformat()
    return "", ""


def no_match(page):
    if not page.links:
        return "목록 판독 불가 · 링크 0"
    stats = page.stats
    if stats["unreadable_events"]:
        stage = f"설명 없는 행사 상세 {stats['unreadable_events']}건 · 이미지 확인 필요"
    elif stats["offers"]:
        stage = "행사 후보에 해당 브랜드명 없음"
    elif stats["scope"]:
        stage = "링크 문구에 유효한 할인 근거 없음"
    elif stats["internal"]:
        stage = "키즈·행사 경로 조건 불일치"
    else:
        stage = "판정 가능한 내부 링크 없음"
    return (f"후보 없음 · {stage} (전체 {len(page.links)}, 설명 없음 {stats['unlabelled']}, "
            f"주소 오류 {stats['invalid']}, 범위 통과 {stats['scope']}, 할인·행사 {stats['offers']})")


def reason(error):
    if isinstance(error, HTTPError):
        return f"HTTP {error.code}"
    if isinstance(error, URLError):
        error = error.reason
    if isinstance(error, PermissionError):
        return "조회 보류"
    if isinstance(error, TimeoutError):
        return "응답 시간 초과"
    if isinstance(error, socket.gaierror):
        return "DNS 조회 실패"
    if isinstance(error, ssl.SSLError):
        return "TLS 연결 실패"
    if isinstance(error, ValueError) and str(error) == "large response":
        return "응답 크기 초과"
    return "조회 오류 · " + type(error).__name__


ELAND = "https://www.elandmall.co.kr"
ELAND_KIDS = ELAND + "/c/ctg?dispCategoryNo=2110554379"
ELAND_BRANDS = {"네파키즈", "뉴발란스키즈", "베베쥬", "폴햄키즈", "아디다스키즈",
                "아이스비스킷", "내셔널지오그래픽키즈", "블랙야크키즈"}


class ElandPage(Page):
    def __init__(self):
        super().__init__()
        self.sections = defaultdict(list)

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        if tag == "a":
            fields = dict(attrs)
            self.exhibition = fields.get("data-exhibitionno") if fields.get("data-exhibitionsectionsn") else None

    def handle_endtag(self, tag):
        if tag == "a" and self.href and self.exhibition:
            self.sections[self.exhibition].append(" ".join(self.label))
        super().handle_endtag(tag)


def eland_campaigns(read, brands):
    # Only the planshop number identifies a campaign. Ignore individual product discounts.
    listings, reports, items = defaultdict(list), [], []
    for source, label in [(ELAND_KIDS, "유아동패션"), (ELAND + "/", "홈")]:
        try:
            page = read(source)
        except Exception as exc:
            reports.append(("이랜드몰 · " + label, reason(exc), 0))
            continue
        for href, text in page.links:
            url = urlsplit(urljoin(source, href))
            if (url.scheme, url.netloc, url.path) != ("https", "www.elandmall.co.kr", "/p/planshop"):
                continue
            ids = parse_qs(url.query).get("exhibitionNo", [])
            if len(ids) == 1 and re.fullmatch("[0-9]{1,20}", ids[0]):
                # Image alt and visible banner copy can repeat the same phrase.
                label = " ".join(clean(text).split())
                listings[ids[0]].append(re.sub(r"(?<!\S)(.{3,80}?) \1(?= |$)", r"\1", label))

    remaining = 8
    for number, labels in listings.items():
        offers = [t for t in labels if promotion(t, "/p/planshop")]
        if not offers:
            continue
        evidence = " ".join(labels)
        if not any(compact(b) in compact(evidence) for b, _ in brands) and not re.search("키즈|아동|주니어", evidence):
            continue
        url = ELAND + "/p/planshop?exhibitionNo=" + number
        memo = "이랜드몰 · 참여 브랜드별 할인 조건과 기간 확인 필요"
        if remaining:
            remaining -= 1
            try:
                detail = read(url)
                evidence += " " + " ".join(detail.sections[number])
            except Exception as exc:
                memo += " · 상세 " + reason(exc)
        else:
            memo += " · 상세 미조회"
        names = [(b,g) for b,g in brands if compact(b) in compact(evidence)]
        if not names:
            continue
        items.append(dict(brand=", ".join(b for b,_ in names), grade=names[0][1],
                          title=audience_title(offers[0])[:150], url=url, start="", end="", memo=memo))
    if listings or not reports:
        reports.append(("이랜드몰 · 기획전", "후보 발견" if items else "후보 없음 · 브랜드 및 할인 근거 부족", len(items)))
    return items, reports


ELAND_RUNS = ADMIN.parent / "work" / "eland"


SSF = "https://www.ssfshop.com"
SSF_LIST = SSF + "/special/list?promtFlterBrndId="
SSF_RUNS = ADMIN.parent / "work" / "ssf"
# Registered, reviewed A/B sellers, including brands added after the seed catalog.
SSF_BRANDS = {
    "내셔널지오그래픽키즈": ("A", "National Geographic Kids"),
    "베네통키즈": ("A", "Benetton Kids"),
    "래핑차일드": ("B", "Laughing Child"), "블랙야크키즈": ("B", "Blackyak Kids"),
    "아디다스키즈": ("B", "Adidas Kids"), "베베드피노": ("B", "Bebedepino"),
    "아이스비스킷": ("B", "Icebiscuit"), "휠라키즈": ("B", "Fila Kids"),
    "블루독베이비": ("B", "Bluedog Baby"), "커버낫키즈": ("B", "Covernat Kids"),
    "리키즈": ("B", "Lee Kids"), "캉골키즈": ("B", "Kangol Kids"),
    "리틀뎁": ("B", "Little Dept"), "타티네쇼콜라": ("B", "Tartine et Chocolat"),
    "푸마키즈": ("B", "Puma Kids"), "오르시떼": ("B", "Orcitè"),
}


class SsfPage(Page):
    def __init__(self):
        super().__init__()
        self.fields = {}
        self.labels = set()
        self.capture = None

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        a = dict(attrs)
        if tag == "input" and a.get("id") in ("promtSn", "applcnBegDt", "applcnEndDt"):
            self.fields[a["id"]] = a.get("value") or ""
        if tag == "meta" and a.get("property") == "og:title":
            self.fields["title"] = a.get("content") or ""
        if "promtSn" in self.fields and (
            re.fullmatch(r"#tab[0-9]+", a.get("href") or "") or
            re.search(r"--mosa-(?:god-brand|tab[0-9]*-txt)\b", a.get("class") or "")
        ):
            self.capture = tag

    def handle_data(self, text):
        super().handle_data(text)
        if self.capture and not self.skip:
            self.labels.add(compact(text))

    def handle_endtag(self, tag):
        super().handle_endtag(tag)
        if tag == self.capture:
            self.capture = None


def ssf_campaigns(read, brands):
    listing = read(SSF_LIST)
    aliases = {compact(alias): b for b, _ in brands for alias in (b, SSF_BRANDS[b][1])}
    items, reports, seen = [], [], set()
    for href, label in listing.links:
        url = urlsplit(urljoin(SSF_LIST, href))
        match = re.fullmatch(r"/special/([0-9]{1,16})/view", url.path)
        if (url.scheme, url.netloc) != ("https", "www.ssfshop.com") or not match:
            continue
        number = match[1]
        text = label.split(", SSF 몰")[0]
        if not (re.search("kids|키즈|아동|주니어|baby", text, re.I) or
                any(alias in compact(text) for alias in aliases)):
            continue
        if not promotion(text, url.path) or number in seen:
            continue
        if len(seen) >= 8:
            reports.append(("SSF샵", "상세 조회 한도 도달", 0))
            break
        seen.add(number)
        target = SSF + url.path
        try:
            page = read(target)
        except Exception as exc:
            reports.append(("SSF샵 " + number, reason(exc), 0))
            if isinstance(exc, (PermissionError, HTTPError)):
                break
            continue
        if page.fields.get("promtSn") != number:
            reports.append(("SSF샵 " + number, "기획전 번호 확인 필요", 0))
            continue
        title = page.fields.get("title") or text
        if excluded(title, url.path):
            continue
        labels = page.labels | {compact(text.split(",")[0])}
        selected = {aliases[t] for t in labels if t in aliases}
        names = [(b, g) for b, g in brands if b in selected]
        if not names:
            reports.append(("SSF샵 " + number, "후보 없음 · 등록 브랜드 일치 근거 없음", 0))
            continue
        start = end = ""
        memo = "SSF샵 · 브랜드별 적용 상품과 실제 행사 기간 확인 필요"
        try:
            a, z = [datetime.strptime(page.fields[k], "%Y%m%d%H%M%S").replace(tzinfo=KST)
                    for k in ("applcnBegDt", "applcnEndDt")]
            if a > z or z < datetime.now(KST):
                continue
            start, end = a.date().isoformat(), z.date().isoformat()
            memo += " · 페이지 설정 " + a.strftime("%m.%d %H:%M") + " ~ " + z.strftime("%m.%d %H:%M")
        except (KeyError, ValueError):
            pass
        items.append(dict(brand=", ".join(b for b, _ in names), grade=names[0][1],
                          title=audience_title(title)[:150], url=target, start=start, end=end, memo=memo))
    reports.append(("SSF샵 · 기획전", "후보 발견" if items else "후보 없음 · 할인 근거 부족", len(items)))
    return items, reports


def mall_once(origin, brands):
    """One KST batch per workspace, public listing and campaign pages only."""
    today = datetime.now(KST).date().isoformat()
    ssf = origin == SSF
    folder, name = (SSF_RUNS, "SSF샵") if ssf else (ELAND_RUNS, "이랜드몰")
    folder.mkdir(parents=True, exist_ok=True)
    try:
        (folder / today).touch(exist_ok=False)
    except FileExistsError:
        return [], [(name, "오늘 이미 조회함", 0)]
    visited = set()
    stopped = False

    def read(url):
        nonlocal stopped
        detail = re.fullmatch(re.escape(ELAND) + r"/p/planshop[?]exhibitionNo=[0-9]{1,20}", url)
        allowed = detail or url in (ELAND_KIDS, ELAND + "/")
        if ssf:
            allowed = url == SSF_LIST or re.fullmatch(re.escape(SSF) + r"/special/[0-9]{1,16}/view", url)
        if stopped or url in visited or not allowed:
            raise PermissionError()
        if visited:
            time.sleep(3)
        visited.add(url)
        try:
            text = download(url)
        except HTTPError as error:
            if error.code in (401, 403, 429, 503):
                stopped = True
            raise
        page = SsfPage() if ssf else ElandPage()
        page.feed(text)
        page.close()
        return page

    try:
        return ssf_campaigns(read, brands) if ssf else eland_campaigns(read, brands)
    except Exception as exc:
        return [], [(name, reason(exc), 0)]


def collect_host(group):
    origin, sources = group
    items, reports = [], []
    if len(sources) == 1 and next(iter(sources)) in OFFICIAL | LISTINGS:
        url, brands = next(iter(sources.items()))
        suffix = " · 공식몰" if url in OFFICIAL else ""
        try:
            page = Page()
            page.feed(download(url))
            page.close()
            items = list(candidates(url, brands, page))
            status = no_match(page)
        except Exception as error:
            status = reason(error)
        for brand, _ in brands:
            count = sum(brand in item["brand"].split(", ") for item in items)
            reports.append((brand + suffix, "후보 발견" if count else status, count))
        return items, reports

    if origin in (ELAND, SSF):
        return mall_once(origin, sources[SSF_LIST if origin == SSF else ELAND_KIDS])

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
        page = GoodwearPage() if url == GOODWEAR else Page()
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
                reports.extend((b, no_match(page), 0) for b, _ in brands)
                continue
            batch = list(candidates(source, brands, page))
        except Exception as error:
            reports.extend((b,reason(error),0) for b,_ in brands)
            continue
        if source == GOODWEAR_HOME:
            # The dedicated list is authoritative when both surfaces link one campaign.
            batch = [x for x in batch if not any(y["url"] == x["url"] for y in items)]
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
                        item["memo"] += " · 상세 표시 예시 · "+offer[0]+" (대상 확인 필요)"
                except Exception as error:
                    item["memo"] = "상세 "+reason(error)+" · 직접 확인 필요 · "+item["memo"]
            items.append(item)
        for b,_ in brands:
            count = sum(b in x["brand"].split(", ") for x in batch)
            reports.append((b + (" · 키즈 기획전" if source == GOODWEAR else ""),"후보 발견" if count else no_match(page),count))
    return items,reports


def catalog():
    return json.loads((ADMIN / "catalog.json").read_text(encoding="utf-8"))["brands"]


LISTINGS = {x["url"] for x in catalog() if x.get("listingOnly") and x["grade"] == "B"}


OFFICIAL = {x["officialUrl"] for x in catalog() if x.get("officialUrl") and x["officialUrl"] != x["url"]}


def sources():
    groups = defaultdict(lambda:defaultdict(list))
    for x in catalog():
        if x["grade"] in ("A","B"):
            if x["brand"] in ELAND_BRANDS:
                groups[ELAND][ELAND_KIDS].append((x["brand"], x["grade"]))
            for url in dict.fromkeys([x.get("officialUrl", x["url"]), x["url"]]):
                group = groups["https://"+urlsplit(url).netloc]
                if url == GOODWEAR_HOME:
                    group[GOODWEAR].append((x["brand"], x["grade"]))
                group[url].append((x["brand"],x["grade"]))
    groups[SSF][SSF_LIST] = [(name, grade) for name, (grade, _) in SSF_BRANDS.items()]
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


def scan(old, *, only_origin=None):
    today = datetime.now(KST).date().isoformat()
    history = {x["id"]:x for x in old["items"] if (not x["end"] or x["end"]>=today) and (date.fromisoformat(today)-date.fromisoformat(x["found"])).days<7}
    reports = []
    groups = sources()
    if only_origin:
        groups = {only_origin: groups[only_origin]}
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
    scope = parser.add_mutually_exclusive_group()
    scope.add_argument("--ssf-only", action="store_true", help="SSF샵만 검사합니다. 저장 및 발행 없음")
    scope.add_argument("--eland-only", action="store_true", help="이랜드몰만 검사하고 결과를 출력합니다. 저장 및 발행 없음")
    args = parser.parse_args()
    if args.eland_only or args.ssf_only:
        print(json.dumps(scan({"items": []}, only_origin=SSF if args.ssf_only else ELAND), ensure_ascii=False))
        raise SystemExit
    while True:
        if not args.daily or not FEED.exists() or json.loads(FEED.read_text())["time"][:10]!=datetime.now(KST).date().isoformat():
            collect()
        if not args.daily:
            break
        time.sleep(300)
