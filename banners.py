"""Review-only image evidence for two Cafe24 storefronts."""
import io
import json
import re
import subprocess
from urllib.parse import urljoin

import collect

ARIM = "https://arimcloset.com/"
TARTINE = "https://tartineetchocolat.co.kr/"
CDN = {
    ARIM: "https://file.cafe24cos.com/banner-admin-live/upload/arimcloset/",
    TARTINE: "https://ecimg.cafe24img.com/pg2316b89927061020/medience03/web/upload/",
}


class Page(collect.Page):
    def __init__(self):
        super().__init__()
        self.images = []
        self.script = ""
        self.description = ""
        self.hero = ""

    def handle_data(self, text):
        super().handle_data(text)
        if self.skip and "d1-banner-script" in text:
            self.script = text

    def handle_starttag(self, tag, attrs):
        super().handle_starttag(tag, attrs)
        a = dict(attrs)
        if tag == "meta" and a.get("property") == "og:description":
            self.description = a.get("content") or ""
        if tag == "div":
            self.in_top = "topimg" in (a.get("class") or "").split()
        if tag == "img":
            src = a.get("data-src") or a.get("src") or ""
            if self.href:
                self.images.append((self.href, src))
            if getattr(self, "in_top", False):
                self.hero = src

    def handle_endtag(self, tag):
        if tag == "div":
            self.in_top = False
        super().handle_endtag(tag)


def slides(script, now):
    # Decode only JSON objects. Never execute the merchant's JavaScript.
    for match in re.finditer(r'\{"code":"(?:mainslide_pc|mainbanner\d+(?:_pc)?)"', script):
        module, _ = json.JSONDecoder().raw_decode(script, match.start())
        if module["state"] != "on":
            continue
        for slide in module["data"]:
            if slide.get("state") != "on" or slide.get("type") != "image":
                continue
            if slide.get("reservstate") == "on" and not (
                    slide["reservstarttime"] <= now <= slide["reservendtime"]):
                continue
            yield slide["linkurl"], slide["preview"]


def ocr(raw):
    from PIL import Image
    with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG"]) as image:
        if image.width * image.height > 8_000_000:
            raise ValueError("이미지 크기 초과")
    result = subprocess.run(["tesseract", "stdin", "stdout", "-l", "kor+eng", "--psm", "11"],
                            input=raw, capture_output=True, check=True, timeout=10)
    return result.stdout.decode("utf-8", "replace")


def evidence(text):
    if re.search(r"종료된 행사|행사 종료|이벤트 종료|회원가입|적립금|첫 구매|할인 제외", text):
        return ""
    for line in text.splitlines():
        line = " ".join(line.split())
        if re.search(r"적립|환급|캐시백|쿠폰|포인트|응모|증정|종료|가입", line):
            continue
        if (re.search(r"(?:최대|up\s*to)\s*[1-9]\d?\s*%|(?<!\d)[1-9]\d?\s*%\s*(?:off\b|할인)|"
                      r"시즌\s*(?:오프|off)|\b(?:season off|clearance|winter sale|summer sale)\b|"
                      r"균일가전|특가전|연말\s*세일", line, re.I)
                and not collect.excluded(line, "")):
            return line.split(" + ")[0][:80]
    return ""


def scan(home, page, now, fetch):
    prefix = CDN[home]
    pairs = page.images
    if home == TARTINE:
        script = re.search(re.escape(prefix[6:]) + r'appfiles/[\w-]+/[\w-]+\.js', page.script)
        if not script:
            raise ValueError("배너 설정 없음")
        pairs = slides(fetch("https:" + script.group()), now)
    found = {}
    images = {}
    projects = errors = 0

    def recognize(src):
        url = urljoin(home, src)
        if not url.startswith(prefix) or not re.fullmatch(r'[\w/-]+\.(?:jpe?g|png)', url[len(prefix):], re.I):
            return ""
        if url not in images and len(images) < 6:
            images[url] = ""
            images[url] = evidence(ocr(fetch(url, binary=True)))
        return images.get(url, "")

    for href, src in pairs:
        try:
            target = urljoin(home, href).split("#")[0]
            if not target.startswith(home) or target in found:
                continue
            path = target[len(home):]
            project = re.fullmatch(r'product/project\.html\?cate_no=\d+', path)
            if not project and not re.fullmatch(r'article/(?:notice|event)/\d+/\d+/?|category/[^/?]+/\d+/?', path):
                continue
            if len(images) >= 6:
                break
            offer = recognize(src)
            name = ""
            if project and projects < 3:
                projects += 1
                try:
                    detail = Page()
                    detail.feed(fetch(target))
                    name = " ".join(detail.description.split())[:60]
                    if re.search("종료|마감된", name):
                        continue
                    offer = offer or evidence(name) or recognize(detail.hero)
                except Exception:
                    errors += 1
            if offer:
                found[target] = (name + " " + offer if name and name != offer else offer)
        except Exception:
            errors += 1
    return found, len(images), projects, errors
