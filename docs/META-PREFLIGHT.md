# 꼬마핏 게시 전 점검

main 반영 후 GitHub Actions에서 Verify Kkomafit social accounts를 수동 실행한다.
기본값은 계정만 확인한다. inspect_permissions를 선택하면 계정 확인에 성공한 채널에
한해 채널별 Bearer 인증 GET 요청을 한 번 더 보낸다. 게시물은 생성하지 않는다.

| 채널 | 확인할 권한 | 계정 식별 |
|---|---|---|
| Instagram | instagram_content_publish | 할당 목록에서 kkoma.fit과 일치하는 Instagram 계정의 id |
| Threads | threads_content_publish | 게시 구현 시 본인 조회에 id 필드를 추가해 username과 함께 확인 |

Instagram은 me/permissions를 조회한다. Threads는 [Meta 공식 진단](https://developers.facebook.com/documentation/threads/troubleshooting/debug-access-token)을 사용한다.
Threads 테스터 토큰으로 자기 자신을 조회하며 HTTPS 쿼리 input_token에도 토큰이 포함된다.
요청 주소나 HTTP 디버그 로그를 남기지 않는다. 테스터가 아니면 별도 앱 인증이 필요할 수 있다.
is_valid가 true이고 scopes에 게시 권한이 명시되어야 통과한다.
granted는 응답에 해당 권한이 명시됐다는 뜻이다. 자산별 게시 허용이나 할당량까지 보장하지 않는다.
unverified이면 계정 일치, 권한 조회 지원 여부, 실제 부여 상태를 순서대로 확인한다.
다음 페이지가 있으면 중단한다. 로그에 토큰, 응답 원문, 계정 ID를 남기지 않는다.

## 첫 게시 전

- 운영자가 Meta 발급 기록에서 채널별 실제 토큰 유형, 만료일, 데이터 접근 만료일을 확인한다.
  구성 화면의 무기한 표시를 실제 토큰에 적용하지 않는다. 미확인은 미확인으로 기록한다.
- 만료형이면 만료 7일 전 운영자에게 알림을 보내도록 계획한다. 발급 방식별 갱신 가능 여부를
  확인하고 갱신 또는 재발급 후 계정 및 권한을 다시 검증한다. 현재 자동 갱신은 없다.
- 게시 전 채널, 최종 문안, 이미지, 공개 시각을 승인받는다. 첫 게시에는 자동 재시도를 끈다.
  향후 채널과 콘텐츠 버전 조합에 고유 제약을 두고 발행 전 잠근다.
  응답 유실 시 상태를 미확인으로 남기고 계정 게시 내역을 대조하기 전까지 재전송하지 않는다.

## 첫 게시 문안 초안

Instagram

아이 옷 세일, 매번 공식몰마다 찾아보셨나요? 👀
꼬마핏에서 이번 주 아동복 할인 행사를 한눈에 확인해 보세요.
관심 브랜드를 골라두면 새 할인 소식이 있는 날에만 하루 한 번 알려드려요.
이번 주 할인 일정은 www.kkoma.fit에서 확인하세요!

Threads

아이 옷 사자마자 다음 날 세일이 시작되면 아쉽잖아요.
그래서 아동복 브랜드별 할인 일정을 모아보는 꼬마핏을 만들었어요.
어떤 브랜드 소식을 가장 먼저 받아보고 싶으세요?
https://www.kkoma.fit/
