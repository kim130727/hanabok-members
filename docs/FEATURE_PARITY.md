# 하나복교적(`hanabok-members`) 기능 보존 검증표 (`FEATURE_PARITY.md`)

- **작성일**: 2026-12-24
- **대상 버전**: `v0.1.0`
- **원본 기준**: `C:\projects\saenuree3@643c5c7`

## 상태 범례

- **정상 이관**: 기존 기능과 UI/동작이 그대로 이관되어 단위 테스트 및 빌드로 검증됨
- **부분 이관**: 핵심 흐름은 이관되었으나 일부 부가 기능·상세 UI 고도화 예정
- **호스트 연동 필요**: 프론트엔드 컴포넌트와 어댑터는 준비되었으나 `saenuree3` Django 호스트의 신규 API 구현/연동이 필요함
- **미구현**: 향후 단계에서 개발 예정
- **추가 검증 필요**: 실제 호스트 환경(PostgreSQL 동시성, 운영 세션/CSRF, 브라우저 E2E 등)에서 추가 확인 필요

---

## 1. 기존 `MembersWorkspace` 이관 기능 비교

| 기능 | 기존 구현 (`saenuree3`) | 이관 위치 (`hanabok-members`) | 이관 상태 | 검증 | 비고 |
|---|---|---|---|---|---|
| 교적 목록 조회 및 검색(성명/교적번호/직분) | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | `MembersWorkspacePort.listMembers`로 분리 |
| 교적 상태 필터 (재적/새가족/휴면/이명) | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | 기존 필터 옵션 보존 |
| 교적 요약 KPI 카드 (전체/재적/새가족/가정/목장) | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | `can_manage` 시 표시 |
| 성도 신규 등록 | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | 생년월일/개인주소 입력 확장 포함 |
| 개인 교적카드 상세 (가족·목장·부서·이력) | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | 양육 이력 표시 추가 |
| 아동(`is_minor`) 연락처 보호 마스킹 | 있음 | `MembersWorkspace.tsx`, `demo.ts` | 정상 이관 | 통과 | 목록 "보호됨", API 응답 `phone=""`, `email=""` 검증 |
| CSV/XLSX 가져오기 스테이징 및 중복/오류 검사 | 있음 (직접 `fetch`/CSRF) | `MembersWorkspace.tsx`, `hostAdapter.ts` | 정상 이관 | 통과 | 직접 `fetch`·`document.cookie` 제거 후 어댑터 주입, 행 미리보기 보강 |
| 가져오기 유효 행 반영 (`apply`) | 있음 | `MembersWorkspace.tsx`, `hostAdapter.ts` | 정상 이관 | 통과 | 신규/건너뜀 건수 검증 완료 |
| 출석 모임 일괄 생성 및 목록 조회 | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | 모임 유형(예배/목장/교육) 선택 보강 |
| 목양·심방 제한 기록 및 권한별 조회 | 있음 | `MembersWorkspace.tsx` | 정상 이관 | 통과 | `PASTOR_ONLY`/`ASSIGNED_ONLY`/`MINISTRY_STAFF` 격리 검증 |
| 기존 회원/교육 관리 링크 | 있음 (`/accounts/profiles/`) | `MembersWorkspace.tsx` | 정상 이관 | 통과 | `legacyProfileUrl` prop으로 호스트 주입 방식 전환 |

---

## 2. 기존 백엔드 API 기반 UI 확장 항목

| 기능 | 기존 구현 (`saenuree3`) | 이관 위치 (`hanabok-members`) | 이관 상태 | 검증 | 비고 |
|---|---|---|---|---|---|
| 교적 상세 정보 수정 (`PATCH /members/{id}/`) | 백엔드 API 있음 (UI 미노출) | `MembersWorkspace.tsx` | 정상 이관 | 통과 | 상세 카드 내 인라인 수정 폼 추가, 상태/직분 변경 이력 자동 기록 |
| 교적 이력 수동 추가 (`POST /members/{id}/history/`) | 백엔드 API 있음 (UI 미노출) | `MembersWorkspace.tsx` | 정상 이관 | 통과 | 세례/입교/직분변경/전입/이명 추가 UI |
| 가정(세대) 목록·생성·성도 연결 (`/households/`) | 백엔드 API 있음 (UI 미노출) | `MembersWorkspace.tsx` (`세대 · 목장 관리` 탭) | 정상 이관 | 통과 | 세대주/배우자/자녀 등 관계 연결 |
| 목장/교구/사역팀/양육반 관리 (`/groups/`) | 백엔드 API 있음 (UI 미노출) | `MembersWorkspace.tsx` (`세대 · 목장 관리` 탭) | 정상 이관 | 통과 | 목자/부리더/구성원 역할 배정 |
| 새가족 단계 관리 (`PATCH /members/{id}/newcomer/`) | 백엔드 API 있음 (UI 미노출) | `MembersWorkspace.tsx` | 정상 이관 | 통과 | `REGISTERED`/`GROUP_ASSIGNED` 도달 시 `ACTIVE` 자동 전환 검증 |
| 교육 및 양육 이력 (`EducationHistory` / `Profile` 양육과정) | 모델 및 `eapproval/Members.tsx` 참고 | `MembersWorkspace.tsx` 상세 카드 | 부분 이관 | 추가 검증 필요 | 상세 카드 조회 구현; 호스트 전용 CRUD API 확정 후 편집 UI 확장 예정 |

---

## 3. 신규 개발 항목 (`HANABOK_MEMBERS_HANDOVER.md` v0.1 핵심)

| 기능 | 기존 구현 (`saenuree3`) | 이관 위치 (`hanabok-members`) | 이관 상태 | 검증 | 비고 |
|---|---|---|---|---|---|
| 회원 내 교적 조회 (`MyMemberPanel`) | 규격/예제만 있음 | `src/components/MyMemberPanel.tsx` | 호스트 연동 필요 | 통과 (데모·어댑터) | 미연결/대기/반려 시 교인 정보 비노출, 생년월일 읽기 전용 |
| 교적 연결 신청 및 재신청 (`MembersPort.requestLink`) | 규격/예제만 있음 | `src/components/MyMemberPanel.tsx` | 호스트 연동 필요 | 통과 (데모·어댑터) | 중복 신청 409 차단, 반려 후 재신청 지원 |
| 본인 개인 주소 수정 및 409 동시 수정 비교 | 규격/예제만 있음 | `src/components/MyMemberPanel.tsx` | 호스트 연동 필요 | 통과 (데모·어댑터) | 충돌 시 작성 중인 값 보존 + 서버 최신 주소 비교 UI 제공 |
| 담당자 교적 연결 심사 (`LinkReviewPanel`) | 규격/예제만 있음 | `src/components/LinkReviewPanel.tsx` | 호스트 연동 필요 | 통과 (데모·어댑터) | `user_id`와 `member_id` 명확 구분, 오래된 신청 409 처리 |
| 회원 ↔ 교적관리자 공통 데이터 인터페이스 | 규격만 있음 | `src/contracts/ports.ts`, `src/contracts/workspace.ts` | 정상 이관 | 통과 | 데모에서 단일 교적(#42) 공유 및 실시간 동기화 검증 |
| 역할별 독립 정적 데모 환경 | 없음 | `demo/main.tsx`, `demo/adapters/demo.ts` | 정상 이관 | 통과 | 일반 성도 / 교적 담당자(목회자) / 사역자 전환 및 초기화 지원 |
| npm 패키지 배포 구조 (`dist/`) | 없음 | `package.json`, `vite.lib.config.ts` | 정상 이관 | 통과 | `dist/`에 ESM + `.d.ts` + 스코프 CSS만 포함 (`demo/` 제외) |

---

## 4. 미구현 및 후속 단계 항목 (기획 범위 외 / v0.2+)

| 항목 | 상태 | 비고 |
|---|---|---|
| 미성년자 보호자 대리 수정, 개명/생년월일 정정 신청 승인 워크플로우 | 미구현 | `HANABOK_PLAN.md` v0.1 이후 후속 범위 |
| 교적 연결 해제(Unlink) UI 및 감사 절차 | 미구현 | 호스트 정책·권한 확정 후 추가 |
| 호스트 Django 신규 API (`/api/v1/members/me/`, `/api/v1/members/link-requests/`) 실제 통합 시험 | 추가 검증 필요 | `saenuree3` 호스트 작업 1 완료 후 실제 세션/PostgreSQL 동시성 검증 예정 |
| 개별 출석자 상태(출석/결석/지각/사유결석) 상세 체크 편집 | 미구현 | 기존 일괄 생성 기능은 정상 이관, 개별 토글은 v0.2 고도화 예정 |

## 2026-12-29 · Members 웹 패키지 자동 출시

- 기존 업무 기능을 호스트 포트로 제공한다. 새누리3의 인증·권한·DB를 사용하며 제품에서 DB를 이관하거나 배포하지 않는다.
- CI와 안정 태그 출시, 계약 대조, 소비자용 패키지 생성과 호스트 알림을 추가했다. 배포본에는 dist와 소비자용 메타데이터 및 문서만 담는다.
- 로컬에서 npm test 8건, 자동화 테스트 8건, 타입 계약 검사, 라이브러리와 데모 빌드, 미리보기 패키지 생성을 확인했다.
- 원격 태그 게시, GitHub App 알림, 실데이터 연동은 시험하지 않았다.

## H-02 · 2027-01-02

- 합성 UTF-8 CSV의 한글·영문 헤더, 인용부호, 빈 행과 오류 행을 구분한다. 사전 검사만으로 저장하지 않으며, 등록 직전 교적번호나 이름·전화번호를 다시 대조한다. 식별 단서가 이름뿐인 동명이인은 중복 후보로 보류한다.
- 호스트의 빈 사전 검사·등록 응답을 거부한다. 데모의 임의 엑셀 예시 행은 제거했다. 실제 XLSX 파싱은 호스트에 위임한다.
- `tests/members.test.mjs` 10건 통과. 실제 교적·Firebase와 가정·소속·이력 일괄 이관은 미검증이다.

## H-05A · 2027-01-02 · 합성 호스트 기준

- 기존 H-02 10건과 [설정·격리 검사](../tests/configuration.test.mjs) 23건을 npm test로 검증했다. 33건 통과, 실패·건너뜀 각 0건. TypeScript, 라이브러리, 데모, npm pack --dry-run 통과.
- [Chrome 시연 검사](../tests/browser.mjs)는 데모 빌드 후 Playwright 1.51.1과 로컬 Chrome으로 실행했다. 1280px·390px에서 명부 전용 조회, 명칭·필수값·상담 보존 설정, 저장·재조회·재로그인, 등록·상세, 역할 전환, 임시 입력 초기화, 이전 설정 복원과 화면 폭을 확인했다. 일반 교인에게 구역명이 보일 것으로 잘못 가정한 테스트를 수정하고 두 폭 모두 재검증했다.
- [필수 사례](../tests/configuration.test.mjs) 01–06 메뉴·역할·직접 호출·필드, 07–10 표시명·배정 상담 보존, 11–16 설치·복원·지연 응답, 17–18 CSV와 허위 성공 방지. 추가 5건은 동시 수정, 미리보기·권한 회수, 담당 조직, 카드 전용, 배정 교역자 범위다.

| 합성 기본 역할 | 명부 범위 | 등록 / 수정 / 내보내기 / 설정 | 돌봄 |
|---|---|---|---|
| 교회 관리자 | 전체 | 허용 / 허용 / 허용 / 허용 | 없음 |
| 교역자 | 담당 | 제한 / 허용 / 제한 / 제한 | 개별 배정된 심방·상담, 지정된 보존 조회 |
| 교적 담당자 | 전체 | 허용 / 허용 / 제한 / 제한 | 없음 |
| 부서·목장 담당자 | 담당 | 모두 제한 | 배정 심방 |
| 일반 교인 | 본인 | 모두 제한 | 없음 |
| 미배정 | 없음 | 모두 제한 | 없음 |

합성 세션과 메모리 저장소에서만 확인했다. 운영 로그인·DB·감사·백업과 분산 동시성은 검증하지 않았다. 후속 작업은 [교적 TODO](../todo/README.md)를 참조한다.

## H-05B · 2027-01-02 · 합성 이관

- [이관 검사](../tests/migration.test.mjs) 25건과 기존 33건을 직렬 실행했다. openpyxl 3.1.5 대조 포함 58건 통과, 실패·건너뜀 각 0건이다. 메모리 단독 호스트의 잘못된 409를 수정한 뒤 재검증했다.
- TypeScript·라이브러리·데모 빌드 및 npm pack --dry-run 통과. [Chrome](../tests/browser.mjs) 1280px·390px에서 열 지정, 100행 XLSX 승인, 새로고침·새 탭·교회 전환, 재이관·취소, CSV 2행 승인·재조회까지 확인했다. 별도 H05B_PROFILE 경로로 Chrome을 종료·재실행해 1행 등록과 대응표 복원, 해당 교회 초기화를 확인했다.
- Node 22에서 XLSX 1,000행 단일 측정값은 분석 59ms, 등록 5ms, 저장소 재구성·조회 3ms, 재검사 34ms였다. JS 힙 순증 11MiB, 검사 프로세스 최대 RSS 123MiB다. 파일 생성 시간은 제외했다. 브라우저나 운영 서버 성능 보장값은 아니다.
- 데모 초기 JS는 H-05A 284.93kB에서 306.28kB로 늘었다. ExcelJS 940.37kB(gzip 271.39kB)는 별도 지연 청크다. 초기 로딩 제외를 확인했고 500kB 경고는 유지한다. 명부는 처음 50명, 검사는 페이지당 10행만 표시한다.
- [원본 대조 상세](../todo/External_Members_Migration_Plan_v1.0.md)와 [저장 한계](../todo/Church_Members_Configuration_Plan_v1.0.md)를 참조한다. 실제 교인 자료, 운영 DB, 서버 복구와 분산 원자성은 시험하지 않았다.
