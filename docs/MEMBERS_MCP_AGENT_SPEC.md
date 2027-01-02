# 하나복교적(`@hanabok/members`) MCP 및 OS 에이전트 연동 기술명세서 v1.0

> 관련 문서: [MCP 공통 아키텍처](archive/MCP_ARCHITECTURE.md) · [하나복 공통 아키텍처](archive/HANABOK_ARCHITECTURE.md) · [하나복 API 규격 v1](archive/HANABOK_API_CONTRACTS.md) · [AGENTS.md](../AGENTS.md)

## 1. 목적 및 적용 범위

이 문서는 하나복 OS(호스트 플랫폼)에서 업무 자동화를 위한 **MCP(Model Context Protocol) 서버와 AI 에이전트**를 개발할 때, 교적 도메인(`@hanabok/members`)이 준수해야 하는 **도구 계약, 개인정보(PII) 보호 규칙, 권한 통제, Human-in-the-Loop(승인 게이트) 및 UI 연동 규격**을 정의한다.

### 1.1 저장소 간 책임 경계

`@hanabok/members`는 자체 백엔드·DB·인증 서버를 포함하지 않는 독립 React/TypeScript 패키지다. MCP 및 에이전트 구성 요소의 책임은 아래와 같이 엄격히 분리한다.

| 계층 | 담당 저장소 / 구성요소 | 책임 범위 | 금지 사항 |
|---|---|---|---|
| **OS 에이전트 런타임** | 하나복 OS | 자연어 의도 파악, MCP 도구 호출 오케스트레이션, 승인 요청 UI/프롬프트 중계 | 교적 DB 직접 접근, 호스트 권한 우회, PII 원문 장기 메모리 저장 |
| **교적 MCP 서버** | 호스트(`saenuree3`) 또는 OS MCP 게이트웨이 | `members.*` MCP 도구/리소스 노출, 호출자 세션 위임 인증, PII 마스킹, 감사 로그 기록 | 공용 슈퍼유저/서비스 계정으로 권한 우회, 목양 기밀 외부 LLM 전달 |
| **호스트 업무 백엔드** | `saenuree3` (Django / Firebase) | 실제 DB 읽기·쓰기, `permissions.py` 권한 검증, 낙관적 잠금(`409`), 감사 로그 저장 | 클라이언트/에이전트가 전달한 `church_id`·`roles` 신뢰 |
| **교적 UI 패키지** | `@hanabok/members` (`src/`) | `MembersWorkspace`, `MyMemberPanel`, `LinkReviewPanel` 렌더링, 에이전트 초안 검토 및 최종 확정 UI | 패키지 내부에서 직접 `fetch`, MCP 클라이언트 내장, `document.cookie` 접근 |

---

## 2. 전체 연동 아키텍처

```mermaid
flowchart LR
    User["사용자 (교역자 · 간사 · 성도)"] --> Agent["하나복 OS 에이전트"]
    Agent -- "MCP Protocol (tools/resources)" --> MCP["Members MCP Server (호스트/OS)"]
    MCP -- "호출자 세션 위임 + CSRF/토큰" --> API["호스트 API (/api/v1/members/*)"]
    API --> Perm["서버 권한 검사 · PII 마스킹 · 감사 로그"]
    Perm --> DB[("통합 DB")]

    MCP -. "Tier B/C: 초안 ID · 딥링크 반환" .-> Agent
    Agent -. "검토/승인 요청" .-> UI["@hanabok/members UI (MembersWorkspace / LinkReviewPanel)"]
    User -- "최종 검토 및 확정 클릭" --> UI
    UI -- "Host Ports (MembersWorkspacePort / LinkReviewPort)" --> API
```

### 핵심 설계 원칙

1. **선택적 활성화(Graceful Degradation)**: MCP 서버나 AI 에이전트가 비활성화되어도 `@hanabok/members`의 모든 기능은 100% 정상 동작해야 한다.
2. **호출자 권한 위임(Delegated Authorization)**: MCP 서버는 항상 **현재 로그인한 사용자의 인증 컨텍스트**로 호스트 API를 호출한다. 에이전트 전용 만능 계정(슈퍼유저/서비스 키)을 사용하지 않는다.
3. **도메인 불변 조건 유지**:
   - 로그인 계정 권한(`DepartmentMembership`, `can_manage`, `can_import`)과 교적의 사역 소속(`MemberDepartment`, 직분, 목장/교구)을 절대 혼동하지 않는다.
   - 이름이나 전화번호가 일치한다는 이유만으로 로그인 계정(`user_id`)과 교인(`member_id`)을 자동 연결하지 않는다.

---

## 3. 보안 · 개인정보(PII) · 열람 제한 정책

교적 도메인은 교회 내 가장 민감한 개인정보와 목양 기밀을 다루므로, 모든 MCP 도구 응답에 아래 4단계 데이터 등급을 적용한다.

### 3.1 데이터 민감도 등급

| 등급 | 대상 데이터 예시 | MCP / 외부 LLM 전달 정책 |
|---|---|---|
| **L0 (비식별 집계)** | `MembersSummary`(총원, 재적, 새가족 수, 세대 수, 목장 수), 출석 인원수(`present_count`, `total_count`), 조직 트리 노드명, 풍성한 삶 과정별 통계 | **원문 허용** (호출자 권한 범위 내) |
| **L1 (최소 식별자)** | `member_id`, `member_no`, 마스킹된 이름(선택), 직분, 상태(`status`), 소속 그룹/조직명, 새가족 단계(`stage`), 풍성한 삶 수료 상태 | **기본 허용** (단, 미연결/반려 계정은 타인 정보 전면 차단) |
| **L2 (일반 개인정보)** | 성명 원문, 전화번호(`phone`), 이메일(`email`), 주소(`address`), 생년월일(`birth_date`), 가정(세대) 상세 구성 | **기본 마스킹 적용** (`010-****-1234`, `k***@domain`, 주소 시/구까지만). 원문 조회가 꼭 필요한 내부 승인 워크플로우는 호스트 정책에서 명시적으로 허용된 로컬/전용 환경으로 제한 |
| **L3 (원천 차단)** | 아동(`is_minor=true`) 연락처·이메일, 목양·심방 기록(`PastoralCareItem.protected_note`, `PASTOR_ONLY`/`ASSIGNED_ONLY`/`MINISTRY_STAFF`), 미연결/반려 상태의 후보 교인 명단 | **MCP 도구 응답에서 원천 제외** (도구 미노출 또는 빈 값 강제) |

### 3.2 도메인별 필수 차단 규칙

1. **아동 보호(`is_minor=true`)**: `is_minor === true`인 성도는 어떤 MCP 도구에서도 `phone`, `email` 필드를 반환하지 않는다(빈 문자열 또는 필드 생략).
2. **목양·심방 기록 격리**: `listPastoralCare` / `createPastoralCare` (`/api/v1/members/pastoral-care/`)는 기본적으로 **MCP 도구로 노출하지 않는다(Tier X)**. 외부 LLM으로 상담 내용·기도 제목이 전송되는 것을 구조적으로 차단한다.
3. **미연결·반려 계정 격리**: `MyMemberPanel`에 대응하는 본인 조회(`members.me_read`)는 상태가 `UNLINKED`, `PENDING`, `REJECTED`일 때 교인 명단이나 후보 이름을 절대 반환하지 않는다.
4. **자기 승인 금지**: 연결 심사(`LinkReview`)에서 신청자 본인(`user_id`)이 자기 요청을 승인하도록 에이전트가 시도하거나 우회할 수 없다.

---

## 4. MCP 도구(Tools) 및 리소스(Resources) 명세

모든 교적 MCP 식별자는 `members.` 네임스페이스를 사용한다.

### 4.1 실행 등급(Tier) 정의

| 등급 | 성격 | 에이전트 실행 조건 |
|---|---|---|
| **Tier A** | 읽기 전용 조회 · 비식별 집계 | 호출자 세션 권한 검증 후 에이전트 단독 실행 가능 |
| **Tier B** | 초안(Draft) · 스테이징(Staging) 생성 | DB 본 테이블을 변경하지 않는 준비 단계. 에이전트 실행 후 사용자 검토 링크 반환 |
| **Tier C** | 본 데이터 쓰기 · 상태 변경 | **Human-in-the-Loop 필수**. 사용자의 명시적 확인(승인 토큰 또는 UI 확정) 없이 단독 실행 금지 |
| **Tier X** | 노출 금지 | 보안·목양 기밀상 MCP 서버에 등록하지 않음 |

### 4.2 MCP 리소스(Resources)

읽기 전용 컨텍스트 제공용 URI 스킴이다.

| Resource URI | 등급 | 설명 | PII 등급 |
|---|---|---|---|
| `members://summary` | Tier A | 교회 교적 요약 집계(`total_members`, `active_members`, `newcomers`, `households`, `groups`) | L0 |
| `members://org-tree` | Tier A | 교구/목장/부서 조직 트리 구조(`OrgTreeNode[]`, `member_ids`는 인원수 또는 ID 목록) | L0~L1 |
| `members://groups` | Tier A | 목장·교구·팀·반 목록(`ChurchGroupItem[]`) | L0 |
| `members://abundant-life/summary` | Tier A | 풍성한 삶 과정별 진행/수료 집계 | L0 |

### 4.3 MCP 도구(Tools) 카탈로그

기존 `src/contracts/ports.ts`, `src/contracts/workspace.ts`, `src/adapters/hostAdapter.ts`의 포트와 호스트 API에 1:1 또는 안전 래퍼로 매핑한다.

#### A. 조회 및 분석 도구 (Tier A)

| 도구명 | 매핑 포트 / 호스트 API | 주요 입력 | 주요 출력 (마스킹 규칙) | 필요 권한 |
|---|---|---|---|---|
| `members.me_read` | `MembersPort.readMine`<br>`GET /api/v1/members/me/` | 없음 | `LinkState` (`UNLINKED`/`PENDING`/`REJECTED` 시 교인 정보 제외, `LINKED` 시 본인 정보) | 로그인 사용자 |
| `members.search` | `MembersWorkspacePort.listMembers`<br>`GET /api/v1/members/` | `q`, `status`, `position`, `department_id`, `page`, `page_size`(최대 50 권장) | `summary`, `pagination`, `members[]` (**`phone`/`email` L2 마스킹**, 아동 빈 값) | 교적 열람 권한 |
| `members.get_detail` | `MembersWorkspacePort.getMemberDetail`<br>`GET /api/v1/members/{id}/` | `member_id` | `MemberDetail` (연락처·주소·생년월일 L2 마스킹, 아동 연락처 제외, `note` 민감 키워드 필터) | 교적 열람 권한 |
| `members.attendance_list` | `MembersWorkspacePort.listAttendance`<br>`GET /api/v1/members/attendance/` | 선택적 기간/유형 필터 | `AttendanceSessionItem[]` | 출석 열람 권한 |
| `members.households_list` | `MembersWorkspacePort.listHouseholds`<br>`GET /api/v1/members/households/` | 선택적 검색어 | `HouseholdItem[]` (주소 L2 마스킹) | 교적 열람 권한 |
| `members.groups_list` | `MembersWorkspacePort.listGroups`<br>`GET /api/v1/members/groups/` | 선택적 `group_type` | `ChurchGroupItem[]` | 교적 열람 권한 |
| `members.newcomer_get` | `MembersWorkspacePort.getNewcomerTrack`<br>`GET /api/v1/members/{id}/newcomer/` | `member_id` | `NewcomerTrackItem` (`stage`, `stage_label`, `assigned_guide_id`) | 새가족 열람 권한 |
| `members.abundant_life_list` | `MembersWorkspacePort.listAbundantLife`<br>`GET /api/v1/members/abundant-life/` | 선택적 과정/상태 필터 | `AbundantLifeRecord[]` | 양육 열람 권한 |
| `members.org_tree_list` | `MembersWorkspacePort.listOrgTree`<br>`GET /api/v1/members/org-tree/` | 없음 | `OrgTreeNode[]` | 교적 열람 권한 |
| `members.link_requests_pending` | `LinkReviewPort.pending`<br>`GET /api/v1/members/link-requests/` | 없음 | `{ request_id, user_id, display_name }[]` | 연결 심사 권한 |

#### B. 초안 · 스테이징 도구 (Tier B)

본 테이블을 즉시 수정하지 않고, 검증 리포트와 검토용 ID를 생성한다.

| 도구명 | 매핑 포트 / 호스트 API | 주요 입력 | 주요 출력 | 비고 |
|---|---|---|---|---|
| `members.import_stage` | `MembersWorkspacePort.stageImport`<br>`POST /api/v1/members/imports/` | 업로드 파일 참조(호스트 스토리지/임시 파일 ID) | `ImportBatch` (`batch.id`, `summary`: 총/유효/중복/오류 건수, 오류 행 요약) | **`applyImport`는 자동 호출 금지**. UI에서 담당자 검토 후 반영 |
| `members.attendance_draft` | (신규 제안) 호스트 초안 저장소 또는 UI 프리필 페이로드 | `title`, `event_date`, `session_type`, `group_id`, `records[]` | `{ draft_id, summary, review_url }` | 에이전트가 카톡/문서에서 추출한 출석 목록을 초안으로 준비 |
| `members.newcomer_draft` | (신규 제안) 호스트 초안 저장소 | `CreateMemberInput` 일부 + `NewcomerStage` | `{ draft_id, duplicate_candidates_count, review_url }` | 동명이인/중복 여부를 사전 점검한 뒤 등록 화면으로 안내 |

#### C. 사람 승인 필수 쓰기 도구 (Tier C — Human-in-the-Loop)

호출 전 반드시 **사용자 확인 단계(변경 전/후 Diff 표시 + 명시적 승인)**를 거쳐야 하며, 호스트는 단기 승인 토큰(`confirmation_token`) 또는 UI 직접 제출을 요구한다.

| 도구명 | 매핑 포트 / 호스트 API | 주요 입력 | 동시성 · 안전 장치 | 필요 권한 |
|---|---|---|---|---|
| `members.me_request_link` | `MembersPort.requestLink`<br>`POST /api/v1/members/link-requests/` | `{}` | 중복 신청/기연결 시 `409 CONFLICT` | 로그인 본인 |
| `members.me_change_address` | `MembersPort.changeMyAddress`<br>`PATCH /api/v1/members/me/` | `address`, **`expected_updated_at`** | 성인 본인만 허용, 낙관적 잠금(`409`) | 연결된 성인 본인 |
| `members.create` | `MembersWorkspacePort.createMember`<br>`POST /api/v1/members/` | `CreateMemberInput`, `idempotency_key` | 중복 성도 사전 확인 필수 | `can_manage` |
| `members.update` | `MembersWorkspacePort.updateMember`<br>`PATCH /api/v1/members/{id}/` | `member_id`, `UpdateMemberInput`, `expected_updated_at` | 변경 필드 Diff 확인 필수, `409` 시 덮어쓰기 금지 | `can_manage` |
| `members.add_history` | `MembersWorkspacePort.addMemberHistory`<br>`POST /api/v1/members/{id}/history/` | `member_id`, `event_type`, `event_date`, `note` | 이력 유형/날짜 사용자 확인 | `can_manage` |
| `members.newcomer_update` | `MembersWorkspacePort.updateNewcomerTrack`<br>`PATCH /api/v1/members/{id}/newcomer/` | `member_id`, `stage`, `notes`, `assigned_guide_id` | 단계 전이 확인 | `can_manage` / 새가족 담당 |
| `members.abundant_life_upsert` | `MembersWorkspacePort.upsertAbundantLife`<br>`PATCH /api/v1/members/{id}/abundant-life/` | `member_id`, `UpsertAbundantLifeInput` | 수료 상태/태그 Diff 확인 | 양육 담당 권한 |
| `members.attendance_create` | `MembersWorkspacePort.createAttendance`<br>`POST /api/v1/members/attendance/` | `CreateAttendanceInput`, `idempotency_key` | 인원수 및 결석자 확인 후 저장 | 출석 관리 권한 |
| `members.org_tree_mutate` | `createOrgNode` / `renameOrgNode` / `assignMembersToOrgNode` | 노드/배정 변경 입력 | `deleteOrgNode`는 UI 전용 권장 | `can_manage` |

#### D. MCP 노출 금지 목록 (Tier X)

| 대상 기능 | 호스트 API | 금지 사유 |
|---|---|---|
| 목양·심방 기록 조회/작성 | `GET/POST /api/v1/members/pastoral-care/` | 민감 상담·기도 제목(`PASTOR_ONLY` 등)의 외부 AI 노출 원천 차단 |
| 계정 연결 최종 승인/반려 | `POST /api/v1/members/link-requests/{id}/decision/` | 오연결 시 타인 교적 정보 유출 위험. 반드시 `LinkReviewPanel` UI에서 사람이 대조 후 처리 |
| CSV/XLSX 일괄 반영 | `POST /api/v1/members/imports/{batch_id}/apply/` | 대량 데이터 오염 위험. `members.import_stage`까지만 에이전트가 수행하고 반영은 UI에서 확정 |
| 교적 원문 대량 내보내기 | 전체 성도 연락처/주소 벌크 조회 | 대량 PII 유출 방지 |

---

## 5. 오류 코드 · 동시성(`409`) · 멱등성 규격

### 5.1 오류 매핑

`src/contracts/errors.ts`의 `MembersErrorCode`를 MCP 도구 오류 응답 구조로 통일한다.

| `MembersErrorCode` | HTTP 상태 | MCP 오류 처리 및 에이전트 행동 지침 |
|---|---|---|
| `UNAUTHORIZED` | `401` | 세션 만료. 재시도하지 말고 사용자에게 재로그인 안내 |
| `FORBIDDEN` | `403` | 권한 부족. 우회 시도 금지, 필요한 권한(예: 교적 관리/연결 심사)을 평문으로 안내 |
| `NOT_FOUND` | `404` | 대상 없음 또는 소속 교회 범위 밖. 존재 여부를 추측하지 않음 |
| `CONFLICT` | `409` | **동시 수정 또는 중복 충돌**. 기존 작성/제안 값을 버리지 말고 최신 데이터를 재조회해 사용자에게 비교 제시 |
| `VALIDATION` | `400` | 입력 형식 또는 업무 규칙 위반. 서버 `detail`을 근거로 입력 수정 요청 |
| `NETWORK` / `UNKNOWN` | `5xx` 등 | 쓰기 작업(`POST`/`PATCH`)에서 발생 시 자동 재시도 금지. 먼저 조회 도구로 반영 여부를 확인한 뒤 사용자에게 보고 |

### 5.2 멱등성(Idempotency)

에이전트 재시도로 인한 중복 성도 등록이나 중복 출석 세션 생성을 막기 위해, 모든 Tier C 쓰기 도구는 `idempotency_key`(UUID v4)를 선택 또는 필수 파라미터로 수용하고 호스트에서 단기 중복 요청을 차단하도록 설계한다.

---

## 6. 감사 로그(Audit Log) 규격

OS 에이전트가 MCP 도구를 통해 교적 데이터를 조회·변경할 때, 호스트는 일반 사용자 요청과 구분되는 감사 로그를 남겨야 한다.

- **필수 기록 항목**: `timestamp`, `church_id`, `actor_user_id`, `via_agent: true`, `agent_id`, `tool_name`, `target_type`, `target_id`, `changed_fields`(필드명 목록), `result`(`SUCCESS` | `DENIED` | `CONFLICT` | `ERROR`)
- **기록 금지 항목**: 주소, 생년월일, 전화번호, 이메일 원문, 목양 메모 원문, 사용자 프롬프트 전문 내 PII

---

## 7. `@hanabok/members` UI 및 `contracts/v1` 연동 확장 제안

에이전트가 Tier B 초안을 만든 뒤 사용자가 `@hanabok/members` 화면에서 바로 검토·확정할 수 있도록, 향후 `contracts/v1` 협의 시 아래의 경량 UI 연동 포인트를 추가할 수 있다. (패키지 격리 원칙을 유지하며 props/포트 주입 방식만 사용)

1. **초기 포커스/딥링크 Props (선택적)**
   - `MembersWorkspace`에 `initialSection` (`"list" | "imports" | "attendance" | "abundant-life" | "org-tree"`), `initialMemberId`, `initialImportBatchId` 같은 선택적 props를 제공하면, OS 에이전트가 `"스테이징 완료(배치 #42)"` 링크를 띄웠을 때 사용자가 클릭 한 번으로 해당 검토 화면을 열 수 있다.
2. **초안 프리필(Draft Prefill) 포트 (선택적)**
   - 호스트가 에이전트 초안(출석 체크 초안, 새가족 등록 초안)을 보관하는 경우, `MembersWorkspacePort`에 선택적 메서드(`getAgentDraft?(draftId: string)`)를 추가해 폼 초기값으로 채워 넣고 최종 저장 버튼은 사용자가 직접 누르게 한다.
3. **계약 변경 절차 준수**
   - `src/contracts/ports.ts`는 `saenuree3/contracts/v1/ports.ts`의 검증된 사본이므로, 위 확장은 반드시 호스트 계약 테스트와 동기화한 뒤 반영한다.

---

## 8. 단계별 구현 로드맵 및 검증 체크리스트

### 8.1 단계별 구현 계획

- **1단계 (읽기 전용 · 집계 중심 — Tier A)**
  - `members://summary`, `members://org-tree`, `members.search`(마스킹 적용), `members.attendance_list`, `members.abundant_life_list`, `members.newcomer_get`
  - 대표 자동화: *"이번 주 새가족 현황과 단계별 대기 인원 요약해 줘"*, *"최근 4주 예배/목장 출석 추이 정리해 줘"*, *"풍성한 삶 기초 수료자 현황 알려줘"*
- **2단계 (스테이징 · 초안 보조 — Tier B)**
  - `members.import_stage`, `members.attendance_draft`, `members.newcomer_draft` + `MembersWorkspace` 딥링크 연동
  - 대표 자동화: *"엑셀 명부 중복 검사해서 스테이징 올려두고 결과 보고해 줘"* → 사용자가 UI에서 최종 `반영` 클릭
- **3단계 (승인 게이트 기반 제한 쓰기 — Tier C)**
  - `members.newcomer_update`, `members.abundant_life_upsert`, `members.attendance_create`, `members.update`(Diff + `expected_updated_at` + 승인 토큰)

### 8.2 출시 전 필수 보안·기능 검증 체크리스트

- [ ] **아동 PII 차단**: `is_minor=true` 성도 조회 시 `phone`, `email`이 MCP 응답에 전혀 포함되지 않음
- [ ] **목양 기록 격리**: MCP 도구 목록(`tools/list`)에 `pastoral-care` 관련 도구가 노출되지 않음
- [ ] **미연결 회원 격리**: `UNLINKED`/`PENDING`/`REJECTED` 사용자 세션으로 `members.me_read` 및 `members.search` 호출 시 타인 교인 정보 0건 반환
- [ ] **권한 위임 검증**: 일반 성도 세션으로 관리자 전용 도구(`members.import_stage`, `members.link_requests_pending` 등) 호출 시 `403 FORBIDDEN` 반환
- [ ] **자기 승인 차단**: 신청자 본인의 `LinkReview` 승인 시도 시 서버에서 거부됨
- [ ] **동시성 충돌 보존**: 오래된 `expected_updated_at`으로 수정 요청 시 `409 CONFLICT` 반환 및 기존 값 덮어쓰기 없음
- [ ] **감사 로그 무결성**: MCP 호출 기록에 `via_agent`와 `actor_user_id`가 남고, PII 원문은 로그에 기록되지 않음
- [ ] **패키지 격리**: `@hanabok/members`의 `dist/` 번들에 MCP SDK, `demo/`, 가상 명부, 직접 `fetch` 호출이 포함되지 않음
