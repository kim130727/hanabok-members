# 하나복교적 (`@hanabok/members`)

[기술 문서](docs/README.md) · [향후 개발](todo/README.md)

하나복(Hanabok) 교회 통합 사역 플랫폼의 **교적관리 · 회원 마이페이지 연계** 독립 React/TypeScript 제품 패키지(`v0.1.0`)입니다.

- 기존 `C:\projects\saenuree3`의 교적관리(`MembersWorkspace`) 기능과 공통 연동 규격(`contracts/v1`)을 보존·이관하여 독립 패키지 및 정적 데모로 제공합니다.
- 자체 Django 서버나 DB를 포함하지 않으며, 실제 운영 시에는 호스트(`hanabok-os`)가 세션·권한·DB 저장을 담당하고 어댑터를 통해 연결합니다.

## 주요 제공 컴포넌트

| 컴포넌트 | 역할 | 주입 인터페이스 |
|---|---|---|
| `MyMemberPanel` | 회원 내 교적 조회, 미연결→연결 신청→심사 대기→승인/반려, 본인 개인 주소 수정 및 409 동시 수정 비교 | `MembersPort` |
| `LinkReviewPanel` | 교적 담당자의 연결 신청 목록 조회 및 `user_id` ↔ `member_id` 대조 승인·반려 | `LinkReviewPort` |
| `MembersWorkspace` | 교적 목록·검색·필터·요약, 성도 등록·수정·이력, 가정(세대)·목장 관리, 새가족 단계, CSV/XLSX 스테이징·중복검사·반영, 출석 관리, 목양·심방(제한) | `MembersWorkspacePort` |

## 호스트 어댑터

```ts
import {
  MembersWorkspace,
  MyMemberPanel,
  LinkReviewPanel,
  createDefaultHostApiRequest,
  createHostMembersPort,
  createHostLinkReviewPort,
  createHostMembersWorkspacePort,
} from "@hanabok/members";
import "@hanabok/members/styles.css";

const apiRequest = createDefaultHostApiRequest({
  getCsrfToken: () => currentCsrfToken,
});

const myMembersApi = createHostMembersPort(apiRequest);
const linkReviewApi = createHostLinkReviewPort(apiRequest);
const workspaceApi = createHostMembersWorkspacePort(apiRequest, {
  getCsrfToken: () => currentCsrfToken,
});
```

## 개발 및 검증 명령

```powershell
# 의존성 설치
npm.cmd install

# 정적 데모 로컬 실행 (가상 데이터 · 역할 전환 지원, http://localhost:5174)
npm.cmd run dev

# 타입 검사 + 단위/계약 테스트
npm.cmd test

# npm 배포용 라이브러리 빌드 (dist/)
npm.cmd run build

# Cloudflare Pages 등 정적 호스팅용 데모 빌드 (dist-demo/)
npm.cmd run build:demo

# 배포 패키지 포함 파일 검증 (데모·가상 데이터 제외 확인)
npm.cmd pack --dry-run
```

## 문서

- [이관 대상 인벤토리](docs/MIGRATION_INVENTORY.md)
- [기능 보존 검증표](docs/FEATURE_PARITY.md)

### 이관 당시 참고 자료

- [하나복 통합 기획안](docs/archive/HANABOK_PLAN.md)
- [하나복 공통 아키텍처](docs/archive/HANABOK_ARCHITECTURE.md)
- [하나복 API 규격 v1](docs/archive/HANABOK_API_CONTRACTS.md)
- [하나복교적 첫 개발 지침](docs/archive/HANABOK_MEMBERS_HANDOVER.md)

## 새누리3 웹 패키지 출시

공용 업무 포털에서는 `hanabok-os`가 인증과 데이터 연결을 담당한다. Members는 호스트가 제공한 포트로 기능을 실행한다. 독립 실행용 설정, 데모, 개발 의존성과 Firebase SDK는 출시 패키지에 포함하지 않는다.

- PR과 main에서는 계약 호환성, 테스트, 빌드와 배포 파일 목록을 검사한다.
- 버전을 0.1.0보다 높이고 잠금 파일과 일치시킨 뒤 main에 포함된 커밋에 동일한 안정 태그를 지정한다. 예를 들어 0.1.1에는 `v0.1.1`을 사용한다.
- 태그 검사 후 GitHub Release에 tgz와 `release-manifest.json`을 게시한다. 알림에는 호스트 저장소로 범위를 제한한 GitHub App의 `HANABOK_APP_ID` 변수와 `HANABOK_APP_PRIVATE_KEY` 비밀값이 필요하다. 알림만 실패하면 해당 작업만 재실행한다. 기존 출시 파일은 덮어쓰지 않는다.
