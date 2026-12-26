"""One GitHub Actions run. No long-lived database credentials on the runner."""
import json
import os
from collections import Counter
from urllib.parse import urlencode
from urllib.request import Request, build_opener

import collect
import brand_probe
import monitor

ENDPOINT = "https://crenbeebtckmuvhlrlnx.supabase.co/functions/v1/daily-collection"


def request(batch=None):
    opener = build_opener(collect.NoRedirect)
    url = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    url += ("&" if "?" in url else "?") + urlencode({"audience": ENDPOINT})
    headers = {"Authorization": "Bearer " + os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]}
    with opener.open(Request(url, headers=headers), timeout=30) as response:
        jwt = json.load(response)["value"]
    headers = {"Authorization": "Bearer " + jwt, "Content-Type": "application/json"}
    with opener.open(Request(ENDPOINT, data=json.dumps(batch, ensure_ascii=False).encode(),
                             headers=headers), timeout=45) as response:
        return json.load(response)


def main():
    start = request()
    if start.get("skip"):
        print("오늘 수집이 이미 완료됐거나 다른 실행이 진행 중입니다.")
        return
    targets = start["targets"]
    closures = []

    def mark(row, reason):
        closures.append(dict(id=row["id"], version=row["version"], reason=reason))

    deferred = monitor.check(targets, collect.download, mark)
    batch = collect.scan({"items": []})
    batch.update(closures=closures, monitor={"targets": len(targets), "deferred": deferred})
    counts = Counter(status for _, status, _ in batch["reports"])
    ok = counts["후보 발견"] + counts["일치 링크 없음"]
    if not ok:
        raise RuntimeError("전체 출처 확인 실패. 저장하지 않고 중단합니다.")
    brand_probe.run(start, batch)
    result = request(batch)
    failed = len(batch["reports"]) - ok
    summary = (
        f"### {batch['time']} KST\n"
        f"- 요청 브랜드 테스트 {len(batch['probes'])}건\n"
        f"- 출처 확인 {ok}건 · 실패 또는 보류 {failed}건\n"
        f"- 발견 {len(batch['items'])}건 · 신규 검수 대기 {result['added']}건 · 제외 {result['skipped']}건\n"
        f"- 종료 확인 대상 {len(targets)}건 · 보류 {deferred}건 · 종료 {result['closed']}건\n"
    )
    print(summary)
    if failed or deferred or result["skipped"]:
        print("::warning::확인이 필요한 출처가 있습니다. 실행 요약을 확인하세요.")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as output:
        output.write(summary + "\n|출처|결과|후보|\n|---|---|---:|\n")
        for brand, status, number in batch["reports"]:
            output.write(f"|{brand}|{status}|{number}|\n")


if __name__ == "__main__":
    main()
