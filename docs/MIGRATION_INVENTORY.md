# 하나복교적(`hanabok-members`) 이관 대상 인벤토리 (`MIGRATION_INVENTORY.md`)

- **작성일**: 2026-12-24
- **원본 저장소**: `C:\projects\saenuree3` (읽기 전용 참조, 기준 커밋 `643c5c7`)
- **대상 저장소**: `C:\projects\hanabok-members` (초기 버전 `v0.1.0`)
- **공통 규격 해시 (SHA-256)**:
  - `contracts/v1/ports.ts`: `4C9A4EB45C5C1737A15F7E3E5FC0FF3B24E67A5A15A6103EA999D49A459F444B`
  - `contracts/v1/demo.ts`: `833826B41E1C9F467C6BE0BB95A54BE000402CF0CEFC8A8866205E21745EA31A`
  - `contracts/v1/routes.json`: `5D5239A0F114350F98CDA2470F2AE46FD3AF54D43E80171EB321F27BECAC8570`

---

## 1. 분류 기준

- **원본 그대로 복사**: 수정 없이 동일하게 복사
- **복사 후 독립 프로젝트에 맞게 수정**: 원본 소스를 기반으로 어댑터 주입/스타일 스코프/패키지 경계에 맞게 수정
- **공통 컴포넌트로 분리**: 호스트와 독립 데모 모두 재사용할 수 있도록 패키지 공개 컴포넌트로 분리
- **API Adapter로 대체**: 호스트의 Django REST/JSON API 호출을 추상화한 어댑터로 분리
- **Mock API로 대체**: 독립 정적 데모 및 테스트용 메모리 어댑터로 대체 (배포 패키지 제외)
- **Django 호스트에서 유지**: 인증, 권한, DB 모델, 감사 로그, 파일 저장 등은 `saenuree3` 호스트에 유지
- **참고용 문서**: 기획·아키텍처·규격·의사결정 문서
- **이관 제외**: 보안/운영 파일, 타 제품 전용 소스, 빌드 산출물 등

---

## 2. 프론트엔드 및 공통 규격 파일 목록

| 원본 경로 (`saenuree3`) | 분류 | 이관 대상 경로 (`hanabok-members`) | 비고 |
|---|---|---|---|
| `contracts/v1/ports.ts` | 원본 그대로 복사 | `src/contracts/ports.ts` | `HostContext`, `MyMember`, `LinkState`, `MembersPort`, `LinkReviewPort` 등 공통 규격 고정 |
| `contracts/v1/demo.ts` | 복사 후 독립 프로젝트에 맞게 수정 | `demo/adapters/demo.ts` | `createMembersDemo()` 원본 유지 + 워크스페이스 전체 시연용 `createMembersWorkspaceDemo()` 확장 (패키지 배포 제외) |
| `contracts/v1/routes.json` | 참고용 문서 / API Adapter로 대체 | `src/adapters/hostAdapter.ts` | `members:*` 및 제안 경로(`/api/v1/members/me/`, `link-requests/`) 매핑 기준 |
| `frontend/src/features/members/MembersWorkspace.tsx` | 복사 후 독립 프로젝트에 맞게 수정 / 공통 컴포넌트로 분리 | `src/components/MembersWorkspace.tsx` | 기존 검색/필터/요약/등록/상세/가져오기/출석/목양 UI 100% 보존 + 직접 `fetch`/CSRF 제거 후 `MembersWorkspacePort` 주입, 수정·세대·목장·새가족·양육 UI 보강 |
| `frontend/src/eapproval/Members.tsx` | 참고용 문서 / 공통 컴포넌트로 분리 | `src/components/MyMemberPanel.tsx` | 기존 프로필 양육과정(`풍삶초`, `풍삶첫`, `풍삶기`, `이끄미`) 항목 참고. 결재 위원장(`CHAIR`) 관리는 `hanabok-erp`/호스트 영역 유지 |
| `frontend/src/api/client.ts` | API Adapter로 대체 | `src/adapters/hostAdapter.ts` | `apiRequest`, CSRF 헤더 처리 및 FormData 업로드 패턴을 `createHostMembersAdapter`로 분리 |
| `frontend/src/types/workspace.ts` | 복사 후 독립 프로젝트에 맞게 수정 | `src/contracts/workspace.ts` | 교적·회원·조직 관련 타입만 추출·정리 (Office/ERP/Bulletin 타입 제외) |
| `frontend/src/index.css` | 복사 후 독립 프로젝트에 맞게 수정 | `src/styles/members.css`, `demo/demo.css` | 새누리3교회 디자인 토큰(`--color-forest`, `--color-indigo-*`, `--color-slate-*`, Pretendard/Noto Sans KR) 보존. 패키지 스타일은 `.hanabok-members` 루트로 스코프 제한 |
| `frontend/tests/hanabok.test.mjs` | 복사 후 독립 프로젝트에 맞게 수정 | `tests/members.test.mjs` | `createMembersDemo()` 테스트 케이스 전부 유지 + 워크스페이스·어댑터·패키지 경계 테스트 추가 |
| `frontend/package.json` | 복사 후 독립 프로젝트에 맞게 수정 | `package.json` | `@hanabok/members@0.1.0`, React/React-DOM `peerDependencies`, `lucide-react` 유지. Office 전용 패키지(`@rhwp/*`, `@betteroffice/*`, `pptxgenjs`, `pdf-lib` 등) 제외 |
| `frontend/vite.config.ts` | 복사 후 독립 프로젝트에 맞게 수정 | `vite.lib.config.ts`, `vite.demo.config.ts` | 라이브러리 빌드(`dist/`)와 정적 데모 빌드(`dist-demo/`) 분리. Django 프록시 제거 |
| `frontend/tsconfig.json` | 복사 후 독립 프로젝트에 맞게 수정 | `tsconfig.json`, `tsconfig.build.json` | 엄격 타입 검사(`strict: true`) 유지 + `.d.ts` 생성용 빌드 설정 추가 |
| `frontend/index.html` | 복사 후 독립 프로젝트에 맞게 수정 | `index.html` | 정적 데모 진입점 (`/demo/main.tsx`), PWA manifest/운영 아이콘 경로 제거 |
| `frontend/src/features/erp/*`, `frontend/src/adapters/office/*`, `frontend/src/components/*Editor*`, `frontend/src/devstudio/*`, `frontend/src/eapproval/*` | 이관 제외 | — | Office, ERP, DevStudio, 전자결재 전용 소스 |
| `frontend/public/bulletin.png`, `frontend/public/saenuree3.jpg`, `frontend/public/manifest.webmanifest` | 이관 제외 | — | 특정 교회 운영 자산 및 호스트 PWA 설정 (독립 제품은 교회 중립 자산 유지) |
| `frontend/worker/*`, `wrangler.jsonc` | 이관 제외 | — | 운영 Cloudflare Worker 라우팅 및 계정 설정 |

---

## 3. 백엔드(Django) 분석 대상 목록 (호스트 유지 · 업무 규칙 참조)

| 원본 경로 (`saenuree3`) | 분류 | 분석 결과 및 이관 반영 사항 |
|---|---|---|
| `backend/members/models.py` | Django 호스트에서 유지 | `Member`(Status 6종, Gender, `is_minor`, `user` 선택적 1:1), `Household`, `HouseholdMembership`, `MemberRelationship`, `MembershipHistory`, `ChurchGroup`, `GroupMembership`, `MemberDepartment`, `MemberImportBatch`/`Row`, `NewcomerTrack`, `AttendanceSession`/`Record`, `PastoralCare`, `EducationHistory`, `VolunteerHistory` 도메인 모델 분석 완료 → `src/contracts/workspace.ts` 및 Mock API에 반영 |
| `backend/members/permissions.py` | Django 호스트에서 유지 | `can_manage_members`(CHURCH_ADMIN/PASTOR/MINISTER/superuser), `can_view_member`(관리자 또는 본인 `member.user_id == user.id`, 가족관계만으로 타인 열람 불가), `can_import_members`(admin/PASTOR), `can_manage_pastoral_care` / `can_view_pastoral_care`(PASTOR_ONLY/ASSIGNED_ONLY/MINISTRY_STAFF) 규칙을 데모 역할 권한 시뮬레이션에 반영 |
| `backend/members/services.py` | Django 호스트에서 유지 | 교적번호 자동 채번(`MYYYY-NNNN`), CSV/XLSX 헤더 별칭 매핑 및 중복 검사(교적번호 또는 성명+연락처 일치), 감사로그 PII 원문 비기록 규칙 분석 → Mock 가져오기 파서/검증기에 동일 규칙 반영 |
| `backend/members/views.py` | Django 호스트에서 유지 | 10개 API 엔드포인트 입출력 스키마 및 아동 연락처 마스킹(`phone=""`, `email=""`), 새가족 `REGISTERED`/`GROUP_ASSIGNED` 도달 시 `Member.status` → `ACTIVE` 자동 전환 규칙 반영 |
| `backend/members/urls.py` | Django 호스트에서 유지 | `/api/v1/members/` 하위 URL 구조를 `src/adapters/hostAdapter.ts`에 매핑 |
| `backend/members/tests.py` | Django 호스트에서 유지 | 아동 마스킹, 타인/가족 열람 차단, CSV 스테이징/중복/오류/반영, 새가족 상태 전이, 출석/목양 권한 격리 시나리오를 프론트엔드 테스트(`tests/members.test.mjs`)에 대응 반영 |
| `backend/accounts/models.py` | Django 호스트에서 유지 | `Profile`(`full_name`, `phone`, `pungsam_cho`/`first`/`gi`, `leader_course`, `leader_status`, `role` 캐시) 구조 확인. 생년월일/개인주소는 `Profile`에 추가하지 않고 `Member`를 단일 원본으로 사용 |
| `backend/accounts/views.py`, `forms.py` | Django 호스트에서 유지 | 기존 로그인/회원가입/비밀번호 변경/프로필 수정 흐름 보존 확인. 마이페이지와 교적 통합은 `MembersPort`(`/api/v1/members/me/`)를 통해 점진 연계 |
| `backend/workspace/models.py` | Django 호스트에서 유지 | `Church`, `Department`, `DepartmentMembership`(업무 권한) 구조 확인. 교적의 `MemberDepartment`(사역 소속)와 엄격히 구분 |
| `backend/workspace/permissions.py` | Django 호스트에서 유지 | `is_workspace_admin`, `get_user_roles` 권한 판정 원칙(`Profile.role` 단독 판정 금지) 확인 |
| `backend/workspace/test_hanabok_contracts.py` | Django 호스트에서 유지 | 단일 세션 및 `members:api_members`, `members:api_pastoral_care` 계약 동작 확인 |

---

## 4. 문서 및 보안 제외 대상

| 대상 | 분류 | 비고 |
|---|---|---|
| `docs/HANABOK_PLAN.md`, `HANABOK_ARCHITECTURE.md`, `HANABOK_API_CONTRACTS.md`, `HANABOK_VERSION_POLICY.md`, `HANABOK_MEMBERS_HANDOVER.md`, `OPEN_SOURCE_REFERENCES.md`, `DECISIONS.md` 등 | 참고용 문서 | `docs/`에 보존 완료 |
| `.git`, `.env`, `node_modules`, `.venv`, `db.sqlite3`, `backups/`, `.wrangler/`, `wrangler.jsonc`, `tsconfig.tsbuildinfo`, 운영 데이터/개인정보, 사용자 업로드 파일 | 이관 제외 | 보안 원칙에 따라 일절 복사하지 않음 |

---

## 5. 기존 구현 vs 신규 개발 항목 구분

| 구분 | 항목 | 상태 |
|---|---|---|
| **기존 구현 이관** | 교적 목록·검색·상태필터·요약 카드, 성도 등록, 개인 교적카드 상세, CSV/XLSX 스테이징 및 반영, 출석 일괄 생성/조회, 목양·심방 제한 기록/조회, 아동 연락처 마스킹 | `src/components/MembersWorkspace.tsx`로 이관 완료 (어댑터 분리) |
| **기존 백엔드 API → UI 확장** | 성도 정보 수정(`PATCH`), 교적 이력 추가(`POST /history/`), 가정/세대 관리(`/households/`), 목장/조직 관리(`/groups/`), 새가족 단계 관리(`/newcomer/`) | `MembersWorkspace` 상세/탭에 통합 구현 |
| **신규 개발 (v0.1 핸드오버 핵심)** | `MyMemberPanel`(회원 교적 연결 신청·대기·반려·승인·본인 주소 수정 및 409 충돌 비교), `LinkReviewPanel`(담당자 연결 심사), `MembersWorkspacePort` & `createHostMembersAdapter`, 역할별 독립 정적 데모 | `src/components/`, `src/adapters/`, `demo/`에 신규 구축 |

## 2026-12-29 · Members 웹 패키지 자동 출시

- 기존 업무 기능을 호스트 포트로 제공한다. 새누리3의 인증·권한·DB를 사용하며 제품에서 DB를 이관하거나 배포하지 않는다.
- CI와 안정 태그 출시, 계약 대조, 소비자용 패키지 생성과 호스트 알림을 추가했다. 배포본에는 dist와 소비자용 메타데이터 및 문서만 담는다.
- 로컬에서 npm test 8건, 자동화 테스트 8건, 타입 계약 검사, 라이브러리와 데모 빌드, 미리보기 패키지 생성을 확인했다.
- 원격 태그 게시, GitHub App 알림, 실데이터 연동은 시험하지 않았다.

## H-02 · 2027-01-02

`src/importBatch.ts`의 검사와 중복 대조를 데모와 공유한다. `hostAdapter`와 `MembersWorkspace`에서 빈 결과를 차단한다. 추가 의존성 없음. [합성 검증 결과와 미검증 범위](FEATURE_PARITY.md#h-02--2027-01-02)를 참고한다.

## H-05A · 2027-01-02

- [교회 설정 포트](../src/configuration.ts)와 [설정 기반 화면](../src/components/ConfiguredWorkspace.tsx)을 선택적으로 연결했다. 기존 MembersWorkspacePort와 기존 시연은 유지한다.
- [독립 합성 호스트](../demo/adapters/church.ts)에서만 설치·버전·복구와 역할 전환을 시험한다. 패키지에 시연 데이터나 역할 선택기를 포함하지 않는다.
- [H-02 CSV 검사기](../src/importBatch.ts)에 선택적 열 검사를 추가했다. 실제 DB와 외부 파일 전환은 [인수 계획](../todo/External_Members_Migration_Plan_v1.0.md)을 따른다.

## H-05B · 2027-01-02

- [선택형 이관 포트](../src/migration.ts)와 [명부 이관 화면](../src/components/MigrationPanel.tsx)을 추가했다. 기존 CSV 포트의 호출 형식은 유지한다.
- [합성 파일 리더](../demo/adapters/source.ts)와 [배치 처리](../demo/adapters/migration.ts)는 시연 전용이다. ExcelJS는 개발 의존성으로 분리했다.
- [읽기 전용 점검 도구](../scripts/external_members_check.py)는 main dd6725a의 원문을 사용한다. Python용 openpyxl 3.1 계열 패키지 디렉터리를 H05B_PY에 지정하여 npm test를 실행하면 외부 대조가 포함된다. 미지정 시 해당 1건은 건너뛴다.

## H-05C · 2027-01-02

- [선택형 관계 포트](../src/relations.ts)와 [교적카드·기준일 조회](../src/components/RelationsPanel.tsx)를 구성했다. 기존 포트에서 관계 기능을 제공하지 않으면 새 화면을 열지 않는다.
- [교회별 합성 어댑터](../demo/adapters/church.ts)는 H-05B 원본 대응과 저장 방식을 유지하고 [관계 이력](../demo/adapters/relations.ts)을 추가한다. [파일 리더](../demo/adapters/source.ts)의 ExcelJS 지연 로딩을 재사용한다.
- [이관 규칙과 후속 인수](../todo/External_Members_Migration_Plan_v1.0.md)에서 성도·세대·조직 키를 확인한다. H-05D의 출석 회차·목양 담당자·교육 상태를 관계 자료에서 자동 추정하지 않는다.

## H-05D · 2027-01-02

[이력 포트](../src/history.ts)를 선택적으로 추가했다. [기존 화면](../src/components/ConfiguredWorkspace.tsx)에 통합한 [이력 패널](../src/components/HistoryPanel.tsx)은 허용된 유형만 선택하고 20행씩 조회한다. H-05B 파일 리더와 H-05C 관계 원장을 [합성 어댑터](../demo/adapters/history.ts)에서 재사용했다. 시연 계정과 합성 자료는 패키지 밖에 둔다. [후속 계약](../todo/README.md) 확정 전에는 운영 API 성공을 가정하지 않는다.

## H-05E · 계정과 위임 (2027-01-02)

[계정 화면](../src/components/IdentityPanel.tsx)은 선택형 [IdentityPort](../src/identity.ts)로 지연 로드한다. [합성 인증과 권한](../demo/adapters/identity.ts), [ERP 모의 경계](../demo/adapters/erpSelf.ts)는 데모 전용이다. 운영 호스트의 본인·연결 요청 및 abundant-life 프로필 인터페이스와 이력 단위 버전 편집을 구분한다. 공통 ports.ts 및 ERP 저장소는 변경하지 않았다.

- 계정·위임·필드 변경에는 현재 교회와 설정 버전, 대상 키, 사유를 보낸다. 성공 시 다음 버전을 반환하고 원상태·승인자·시각 등 이력을 남긴다. 불일치 시 다시 조회한다. 본인 조회는 연도만 선택하며 서버의 연결 키와 다른 응답, 미지원·빈 응답은 거절한다. 반환 값은 연도·총액·신청 및 발급 상태로 제한한다.
- [이력](../src/history.ts)은 과정·기수별 조회와 검토 토큰 → 반영을 재사용한다. 교육 담당자는 담당 교인에 대해 기록 ID, 원본 교인 ID, 과정 코드·과정명·기수, 시작일과 담당자를 확인해 등록한다. 동일 교인·과정·기수 중복을 차단한다. 변경 시 기록 ID·기대 버전·목표 상태·사유가 필요하다. 응답 ID와 증가 버전을 검사하며 충돌은 409로 거절한다. 취소는 상태 이력으로 남긴다.
- [후속 운영 계약](../todo/README.md)은 H-06에서 확정한다. 공개 패키지에 시연 계정이나 원장이 포함되지 않아야 한다.

## H-05F · 합성 이관·복구 인수 (2027-01-02)

- [명부](../demo/adapters/migration.ts)는 기존 CSV·XLSX 판독, 교회별 열 매핑과 행 승인에 추가 필드를 연결한다. 원본 값과 입력용 값을 구분하고 취소 시 후속 값 변경을 검사한다.
- [회차 원장](../demo/adapters/history.ts)은 조직·일자·모임·회차와 개최 여부를 버전별로 기록한다. 저장된 회차가 있으면 미개최·취소 회차의 신규 출석을 거절한다. 기존 출석과 정책 비교는 유지한다.
- [복구 포트](../src/recovery.ts), [합성 호스트](../demo/adapters/recovery.ts), [사본 보관](../demo/adapters/vault.ts). 현재 시연 자료는 localStorage, 백업은 별도 IndexedDB에 추가 전용으로 저장한다. Node 검사는 독립 메모리 보관소를 사용한다. 원문은 복구 화면에 전달하지 않는다. 합성 프로필은 실자료 보관용이 아니다.
- 백업의 교회·계보·버전·체크섬과 관계를 검증한다. 현재 설정과 접근 권한을 재확인하고 이후 쓰기가 발생한 영역은 유지한다. 현재 자료를 별도 보존한 후 한 번에 기록하고 재검사한다. 같은 영역에서 수정과 손실이 겹치면 임의 병합하지 않는다. 체크섬은 우발적 손상 검사에 사용한다. 실환경 접근 통제·감사·백업 신뢰 및 복구 절차는 [후속 인수](../todo/README.md)에서 합의한다.
