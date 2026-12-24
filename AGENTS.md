# AGENTS.md — 하나복교적(`hanabok-members`) 개발 지침

이 문서는 `@hanabok/members` 저장소에서 작업하는 모든 AI 에이전트와 개발자가 지켜야 하는 원칙을 정의한다.

## 1. 제품 경계 및 아키텍처 원칙

- **저장소 역할**: 하나복교적(Hanabok Members) React + TypeScript 패키지(`@hanabok/members`)와 독립 정적 시연 데모.
- **호스트 분리**: 로그인, Django 앱(`members`, `accounts`, `workspace`), DB 모델, 권한 검증, 감사 로그는 `C:\projects\saenuree3` 호스트에 유지한다. 이 저장소에 자체 Django 서버, 로그인 서버, 실제 DB를 구축하지 않는다.
- **원본 보존**: `C:\projects\saenuree3`를 참조할 때는 읽기 전용으로만 접근하며 수정·삭제하지 않는다.
- **패키지 격리**:
  - `src/index.ts`는 호스트에 제공할 컴포넌트, 타입, 호스트 어댑터, 스코프된 스타일만 내보낸다.
  - `demo/`의 가상 명부, 메모리 어댑터, 역할 전환기는 배포 패키지(`dist/`)에 절대 포함하지 않는다.
  - 컴포넌트 내부에서 호스트 쿠키(`document.cookie`), 직접 `fetch`, `workspaceApi`, 타 제품(`office`, `erp`) 내부 코드를 import하지 않는다.
  - 패키지 CSS는 `.hanabok-members` 루트 범위로 제한한다.

## 2. 개인정보 및 보안 원칙

- 실제 교회 성도 명부, 전화번호, 주소, 가족관계, 상담 기록, `.env`, 쿠키, CSRF 토큰, Cloudflare 운영 설정을 이 저장소에 넣지 않는다.
- 미연결/반려 상태의 회원 화면(`MyMemberPanel`)에 교인 명단이나 후보 이름을 노출하지 않는다.
- 아동(`is_minor=true`) 연락처·이메일 비노출, 목양 기록 열람 제한(`PASTOR_ONLY`/`ASSIGNED_ONLY`/`MINISTRY_STAFF`), 동시 수정(`409 CONFLICT`) 시 작성 중인 값 보존 원칙을 유지한다.
- 로그인 계정 권한(`DepartmentMembership`)과 교적의 사역 소속(`MemberDepartment`/직분/목장)을 혼동하지 않는다.

## 3. 공통 규격(`contracts/v1`) 관리

- `src/contracts/ports.ts`는 `saenuree3/contracts/v1/ports.ts`의 검증된 사본이다.
- 인터페이스 변경이 필요하면 입력·출력·권한·예외 및 테스트를 먼저 제안하고, 호스트 계약 테스트와 동기화한 뒤 갱신한다.

## 4. 필수 검증 명령

변경 후 반드시 아래 명령을 실행해 통과를 확인한다:

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run build:demo
npm.cmd pack --dry-run
```

- 원격 저장소 생성, `git push`, npm 게시, Cloudflare 운영 배포는 사용자 명시적 승인 없이 수행하지 않는다.
- 기능 이관 현황은 `docs/MIGRATION_INVENTORY.md`와 `docs/FEATURE_PARITY.md`에 최신 상태로 유지한다.
