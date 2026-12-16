# M3 아동복 판매처 조사

2026년 12월 16일 국내 쇼핑몰 36곳의 공개 접근 규칙을 점검하고 후보 상품을 Mac에서 조회했습니다. 기존 디지털AK에 신규 5개 몰을 연결했습니다. MLB키즈와 디스커버리는 F&F 브랜드몰입니다.

## 동일 상품 가격 비교

해피랜드몰과 디지털AK에서 같은 품번·색상·사이즈를 선택할 수 있었습니다. 금액은 쿠폰과 배송비 적용 전 표시가입니다.

| 압소바 품번 | 옵션 | 해피랜드몰 | 디지털AK | 차액 |
|---|---|---:|---:|---:|
| AB2672SE05 | 크림 90 | 135,200원 | 105,460원 | 29,740원 |
| AB2672SE11 | 라이트블루 90 | 143,200원 | 111,700원 | 31,500원 |

디지털AK의 크림 상품은 초기 HTML에서 모든 사이즈의 수량이 0이었습니다. 옵션 JSON과 브라우저 화면을 대조한 결과 80은 일시품절, 90·100·110은 판매 가능으로 일치했습니다.

## 신규 판매처별 옵션 검증

각 몰에서 상품 한 건씩 두 번 조회했습니다. 상품 표시가와 JSON 가격이 일치했고 사이즈 27개 중 21개가 판매 가능, 6개가 품절로 표시됐습니다. 시각은 한국 시간입니다.

| 판매처 | 상품 | 색상·사이즈 | 표시가 | 판매 가능 | 품절 | 첫 조회 → 재확인 |
|---|---|---|---:|---|---|---|
| [MLB키즈](https://www.mlb-korea.com/product-detail/7ADJB1966-50BKS) | 커브 키즈 나노 경량다운 뉴욕양키스 | BLACK 130 | 169,000원 | 120, 130, 150, 160 | 140 | 20:39:52 → 20:46:43 |
| [디스커버리 키즈](https://www.discovery-expedition.com/product-detail/DKDJ5B066-BKS) | 여아 엘리아 글로시 다운 숏패딩 | BLACK 130 | 269,000원 | 130, 140, 150, 160 | 120 | 20:39:27 → 20:47:04 |
| [엔스테이션몰](https://www.nstationmall.com/goods/detail/27627) | 키즈 넵튠 익스트림 머스코비 다운 점퍼 CARBON BLACK | CARBON BLACK 130 | 269,000원 | 130, 140, 150, 160, 170 | — | 20:39:17 → 20:47:24 |
| [뉴발란스 키즈](https://www.nbkorea.com/product/productDetail.action?styleCode=NK9SG4112U&colCode=19) | 조거 스웻 팬츠 (기모) | (19)Black 110 | 59,900원 | 110, 140, 150 | 120, 130, 160 | 20:40:48 → 20:49:20 |
| [굿웨어몰](https://www.goodwearmall.com/product/MKG4UI3494GN/detail) | 공용) 가필드 코튼모달 파자마 세트 | 그린 130 | 39,900원 | 130, 140, 150, 160, 170 | 120 | 20:44:43 → 20:47:54 |

[갱신 명령과 설정 방법](DAILY_OBSERVATIONS.md#키즈-상품-옵션-json-갱신) · [상품 설정](../config/browser_targets.json)

## 접근 방식별 확인 결과

- 휠라 키즈 신상품 목록은 첫 HTTP 조회에서 429를 받았고, 이후 Playwright에서는 HTTP 200과 가격이 표시된 상품 링크 36개를 확인했습니다. 옵션별 재고는 추가 검증 대상입니다.
- 유니클로 한국몰의 신생아·키즈 상의 목록은 Playwright에서도 각각 403을 반환했습니다.
- H패션몰은 일반 수집기와 ChatGPT-User에 서로 다른 규칙을 적용합니다. 사용자 요청형 웹 조회에서는 타미힐피거 키즈의 표시가와 품절 문구를 읽을 수 있었습니다. 캐시된 결과여서 관측 시점의 재고는 확인이 필요합니다. [OpenAI 크롤러 설명](https://developers.openai.com/api/docs/bots)
- 다나와에서 압소바 3개 모델의 10개 채널 가격 21건을 추가 확인했습니다. 상품 단위 가격은 비교 후보로 저장하고 색상·사이즈가 확인된 관측으로 변동을 판단합니다. [다나와 MCP 문서](https://mcp.ai.cowave.kr/docs)

## 36개 몰 점검 내역

판매처 링크는 각 몰의 robots.txt입니다. 판정은 자체 수집기의 최초 조사 기준입니다. 장기 반복 조회와 상업적 이용 범위는 판매처별로 별도 확인이 필요합니다.

| 판매처 | 최초 판정 | 근거 |
|---|---|---|
| [디지털AK](https://www.digital-akplaza.com/robots.txt) | 기존 연동 | 옵션 상태 JSON · 압소바 크림 90 · 105,460원 (robots.txt 404) |
| [해피랜드몰](https://www.happylandmall.com/robots.txt) | HTML | 상품 HTML 가격·옵션 연동 |
| [아가방몰](https://www.agabangmall.com/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [아이러브제이](https://www.ilovej.net/robots.txt) | 추가 검증 | 상품 HTML 내 옵션값 확인 |
| [베베드피노](https://www.bebedepino.com/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [스타일24](https://www.style24.com/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [키디키디](https://kidikidi.elandmall.co.kr/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [이랜드몰](https://www.elandmall.co.kr/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [뉴발란스 키즈](https://www.nbkorea.com/robots.txt) | 신규 검증 | option JSON · 상품 표시가 및 사이즈별 상태 재조회 일치 |
| [굿웨어몰](https://www.goodwearmall.com/robots.txt) | 신규 검증 | option JSON · 상품 표시가 및 사이즈별 상태 재조회 일치 |
| [더한섬닷컴](https://www.thehandsome.com/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [LF몰](https://www.lfmall.co.kr/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [무신사](https://www.musinsa.com/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [패션플러스](https://www.fashionplus.co.kr/robots.txt) | 추가 검증 | 유아동 상품 목록 확인 |
| [SSF샵](https://www.ssfshop.com/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [코오롱몰](https://www.kolonmall.com/robots.txt) | 추가 검증 | 코닥키즈 패딩 상세 확인 · 별도 옵션 JSON 미확인 |
| [H패션몰](https://www.hfashionmall.com/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [롯데홈쇼핑](https://www.lotteimall.com/robots.txt) | 경로 제한 | 일반 수집기 루트 경로 제한으로 중단 |
| [MLB키즈](https://www.mlb-korea.com/robots.txt) | 신규 검증 | Next.js page data · 상품 표시가 및 사이즈별 상태 재조회 일치 |
| [디스커버리 키즈](https://www.discovery-expedition.com/robots.txt) | 신규 검증 | Next.js page data · 상품 표시가 및 사이즈별 상태 재조회 일치 |
| [블랙야크키즈](https://www.byn.kr/robots.txt) | 추가 검증 | 키즈 패딩 상세 확인 · 별도 옵션 JSON 미확인 |
| [노스페이스](https://www.thenorthfacekorea.co.kr/robots.txt) | 추가 검증 | 키즈 패딩 화면에 옵션 데이터 내장 |
| [엔스테이션몰](https://www.nstationmall.com/robots.txt) | 신규 검증 | option JSON · 상품 표시가 및 사이즈별 상태 재조회 일치 |
| [휠라](https://www.fila.co.kr/robots.txt) | 접근 제한 | 키즈 목록 HTTP 429 |
| [유니클로](https://www.uniqlo.com/robots.txt) | 접근 제한 | 한국몰 첫 화면 HTTP 403 |
| [젤리멜로](https://jellymallow.com/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [베베쥬](https://www.bebezoo.co.kr/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [유라비](https://www.uravi.co.kr/robots.txt) | 추가 검증 | 첫 화면 접근 확인 · 옵션 데이터 경로 추가 조사 필요 |
| [아이스비스킷](https://www.icebiscuit.com/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [밤부베베](https://www.bamboo-bebe.com/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [메르베](https://www.merebe.co.kr/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [코니](https://www.konny.co.kr/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [해피프린스](https://www.happyprince.co.kr/robots.txt) | 추가 검증 | 메이크샵 상품 링크 확인 |
| [미니도우](https://www.minidou.co.kr/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [오즈키즈](https://www.ozkiz.com/robots.txt) | 경로 제한 | 상품 화면 접근 가능 · /exec/front/ 자동 조회 제한 |
| [퍼스트키즈몰](https://www.firstkid.co.kr/robots.txt) | 추가 검증 | 첫 화면 접근 확인 · 옵션 데이터 경로 추가 조사 필요 |
