# 일간 가격 관측

`config/happyland_products.json`의 압소바 상품 20개를 같은 URL로 다시 확인합니다.

```sh
python3 scripts/daily_history.py run
```

완료된 일간 관측 시작 시각으로부터 24시간 후 다음 회차를 만듭니다. 실행 도중 멈추면 같은 명령으로 남은 상품부터 이어갑니다.

## 기록 보기

```sh
python3 scripts/daily_history.py report
```

- `data/history/history.html`: 회차별 성공률과 상품별 최근 가격·90사이즈 상태
- `data/history/latest.json`: 누적 관측 요약
- `data/history/history.sqlite3`: 회차·상품 관측·변화 이벤트
- `data/history/runs/`: 회차별 응답 근거와 요청 기록

가격·옵션 변화는 직전 유효 관측과 비교합니다. 조회 실패는 오류 원인과 `unknown` 상태로 저장하고 이전 정상 관측을 보존합니다.

## 기존 기록 가져오기

20개 전체의 관측 JSON을 가져올 수 있습니다. 같은 파일을 다시 가져오면 기존 이력을 재사용합니다.

```sh
python3 scripts/daily_history.py import --input /path/to/products.json
```

가져온 기록과 새 일간 관측은 각각 구분합니다. M2의 통과 목표는 하루 간격 관측 3회, 회차별 20개 중 19개 이상 성공입니다.

## 실행 예약

Codex의 로컬 일간 작업에서 저장소를 작업 위치로 선택하고 `python3 scripts/daily_history.py run`을 실행합니다. 완료 후 `report`로 결과표를 갱신합니다. 일정은 Codex 예약 작업에서 관리합니다.

## 브라우저로 외부 상품 옵션 조회

Node.js 20 이상과 Chrome이 설치된 컴퓨터에서 상품 설정 이름으로 한 건을 조회합니다.

```sh
npm ci
npm run probe -- ak-cream-90
```

같은 판매처의 다른 상품이나 사이즈는 `config/browser_targets.json`에 등록합니다. 모델·색상·사이즈와 URL을 지정하고, 화면의 표기가 다르면 `labels`에 표시 문구를 적습니다. 예를 들어 사이즈 `90`의 버튼 문구는 `90(18M)`입니다.

새 판매처는 `config/browser_stores.json`에 상품을 식별할 위치와 필드, 옵션을 고르는 순서, 선택 결과 행을 지정합니다. 각 단계에서 버튼(`button`) 또는 HTML 드롭다운(`select`)을 사용할 수 있습니다. 색상과 사이즈를 순서대로 고르는 설정 예시는 `tests/browser_probe.test.cjs`에 있습니다.

관측은 `data/browser/history.jsonl`에 누적합니다. 결과는 선택 가능, 옵션 비활성, 확인 불가로 구분합니다. 선택한 옵션의 수량이 1이고 원화 가격이 하나로 확인될 때 금액을 기록합니다.

## 관심 상품 여러 판매처에서 갱신

```sh
python3 scripts/watch_offers.py
python3 scripts/watch_offers.py --sku AB2672SE05
python3 scripts/watch_offers.py --report-only --danawa data/watch/danawa.json
```

첫 명령은 활성 관심 상품을 조회하고, 두 번째는 지정한 모델만 조회합니다. 같은 대상은 24시간 뒤 다시 조회합니다. 세 번째는 `compare_danawa.py` 형식의 판매처별 가격 파일을 가져와 비교표만 갱신합니다. [상품 설정](../config/browser_targets.json)에서 `enabled`를 false로 두면 추적을 멈춥니다.

- `watchRestock`이 true이면 매회 옵션을 확인합니다.
- 가격만 추적할 때는 최초 조회, 가격 하락, `targetKrw` 이하 도달, `recheckDays` 경과(기본 3일)에 상세 조회를 합니다. 첫 응답에 옵션이 있으면 함께 기록합니다.
- [판매처 설정](../config/browser_stores.json)의 `source`는 디지털AK의 상품·옵션 JSON에 `digital-ak`, 해피랜드몰 형식에 `godomall`, 색상과 사이즈가 있는 Schema.org Product·ProductGroup JSON 또는 JSON-LD에 `structured`를 사용합니다. 판매처의 조회 조건과 상품 형식을 확인한 뒤 등록합니다.

같은 상품의 여러 사이즈는 한 실행에서 응답을 공유합니다. 옵션을 판독하기 어려우면 등록된 브라우저 선택 규칙으로 확인합니다. 접근 제한을 받으면 해당 판매처의 남은 조회를 중단합니다.

`data/watch/index.html`에서 옵션별 표시가와 다나와 후보 가격의 조회 시각을 확인할 수 있습니다. `data/watch/latest.json`에 최신 결과를, `data/watch/watch.sqlite3`에 관측과 변동 이력을 저장합니다.

### 키즈 상품 옵션 JSON 갱신

```sh
python3 scripts/watch_offers.py --xhr
```

디지털AK, MLB키즈, 디스커버리 키즈, 엔스테이션몰, 뉴발란스 키즈, 굿웨어몰의 등록 상품을 조회합니다. 조회 간격은 판매처별 최소 10초이며 최근 24시간 안에 관측한 상품은 다음 회차에 확인합니다.

각 몰에서 확인한 상품을 추가하려면 같은 판매처 설정을 복사하고 URL, 상품 코드, 색상과 사이즈를 수정합니다. 뉴발란스는 `colorCode`도 지정합니다. 엔스테이션몰의 `sku`에는 상품번호를 사용합니다. F&F 두 브랜드몰은 상품 페이지에서 현재 배포 버전을 읽어 옵션 JSON 주소를 구성합니다.

신규 5개 몰의 `size_states`는 같은 색상의 사이즈별 상태입니다. 알림 이벤트는 관심 상품에 지정한 사이즈를 기준으로 기록합니다.
