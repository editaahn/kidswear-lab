"""Check approved open-ended pages without following redirects or publishing reviews."""
import ipaddress
import json
import os
import re
import socket
from html.parser import HTMLParser
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit
from urllib.request import Request, build_opener

WEB = Path(__file__).resolve().parent / "web"


class Heading(HTMLParser):
    def __init__(self):
        super().__init__()
        self.tag = None
        self.labels = []

    def handle_starttag(self, tag, attrs):
        if tag in ("title", "h1"):
            self.tag = tag
            self.labels.append("")

    def handle_endtag(self, tag):
        if tag == self.tag:
            self.tag = None

    def handle_data(self, data):
        if self.tag:
            self.labels[-1] += data


def closure(url, download):
    try:
        html = download(url)
    except HTTPError as error:
        if error.code in (404, 410):
            return f"HTTP {error.code}"
        raise
    parser = Heading()
    parser.feed(html)
    for label in parser.labels:
        if re.fullmatch(r"(?:이미\s*)?(?:종료된\s*(?:이벤트|행사|기획전)(?:입니다)?|(?:이벤트|행사|기획전)(?:가|이)?\s*종료(?:되었(?:습니다|어요)|됐습니다)?)[.!]?",
                        " ".join(label.split())):
            return "종료 안내 확인"
    return None


def public_url(url):
    u = urlsplit(url)
    if u.scheme != "https" or not u.hostname or u.username or u.password or u.port not in (None, 443):
        raise ValueError("invalid address")
    host = u.hostname.encode("idna").decode()
    addresses = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise ValueError("private address")
    return "https://" + host + quote(u.path or "/", safe="/%:@!$&'()*+,;=-") + (
        "?" + quote(u.query, safe="/%?:@!$&'()*+,;=-") if u.query else "")


def check(rows, download, close):
    deferred = 0
    results = {}
    for row in rows:
        try:
            url = public_url(row["url"])
            if url not in results:
                results[url] = None
                results[url] = closure(url, download)
            if results[url] and close(row, results[url]):
                print("자동 종료", row["id"], results[url])
        except Exception as exc:
            deferred += 1
            print("종료 확인 보류", type(exc).__name__)
    return deferred


def run(download, no_redirect):
    config = {}
    for name in (".env.local", ".env.monitor"):
        path = WEB / name
        if path.exists():
            for line in path.read_text().splitlines():
                k, _, v = line.partition("=")
                config[k] = v.strip().strip("\"'")
    config.update(os.environ)
    if not config.get("SUPABASE_URL"):
        return
    secret = config.get("MONITOR_SECRET")
    if not secret:
        print("자동 종료 미설정 · MONITOR_SECRET 필요")
        return

    def rpc(**params):
        request = Request(config["SUPABASE_URL"] + "/rest/v1/rpc/check_open_deals",
                          data=json.dumps(dict(secret=secret, **params)).encode(),
                          headers={"apikey": config["SUPABASE_ANON_KEY"], "Content-Type": "application/json"})
        with build_opener(no_redirect).open(request, timeout=15) as response:
            return json.load(response)

    try:
        rows = rpc()
        check(rows, download, lambda row, reason: rpc(target=row["id"], version=row["version"], reason=reason))
        print("종료 확인 대상", len(rows))
    except Exception as exc:
        print("종료 확인 연결 실패", type(exc).__name__)
