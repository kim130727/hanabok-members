# Cloudflare Pages + Firebase 프로토타입 배포 가이드

이 문서는 `@hanabok/members`의 **독립 정적 데모(`demo/`)**를 Cloudflare Pages에 배포하고, 필요 시 Firebase(Firestore)를 임시 백엔드로 연결하면서 화면을 고쳐 나가는 방법을 설명합니다.

> **핵심 원칙**: 모든 Firebase 연동 코드는 `demo/adapters/firebase.ts`에만 격리합니다. `src/`(배포 패키지)는 `contracts/v1` 인터페이스만 참조하므로, 나중에 `saenuree3` 통합 시 호스트 어댑터(`createHost*Port`)로 그대로 교체할 수 있습니다.

## 1. Cloudflare Pages 배포 설정

Cloudflare Pages 대시보드에서 저장소를 연결할 때 아래 값을 사용합니다:

- **Framework preset**: `Vite` (또는 `None`)
- **Build command**: `npm run build:demo`
- **Build output directory**: `dist-demo`
- **Node.js version**: `20` 이상

저장소에 포함된 정적 배포 보조 파일:
- `public/_headers`: 기본 보안 헤더 및 `/assets/*`(김정철서체 OTF, JS/CSS) 장기 캐싱(`max-age=31536000, immutable`)
- Cloudflare Pages/Workers Static Assets에서 `/* /index.html 200` 규칙은 무한 리다이렉트 오류(`code: 100324`)를 유발하므로 `_redirects`를 두지 않습니다 (Pages는 `404.html`이 없으면 기본 SPA 폴백으로 동작하며, Workers는 `--assets=./dist-demo`로 정적 자산을 서빙합니다).
- `vite.lib.config.ts`에 `publicDir: false`가 설정되어 있어, `public/` 자산은 `dist-demo/`에만 들어가고 npm 배포용 `dist/`에는 포함되지 않습니다.

## 2. Firebase 임시 백엔드 연결 방법

### 2-1. 환경변수 설정
1. `.env.example`을 복사해 로컬에 `.env`를 생성합니다 (`.env`는 `.gitignore`에 포함되어 Git에 올라가지 않습니다).
2. Cloudflare Pages에서는 대시보드 **Settings → Environment variables**에 동일한 `VITE_FIREBASE_*` 키를 입력합니다.
3. 기본값은 `VITE_DEMO_BACKEND=memory`이며, Firebase를 쓰려면 `VITE_DEMO_BACKEND=firebase`로 전환합니다.

### 2-2. Firebase SDK 드라이버 연결
`demo/adapters/firebase.ts`는 `FirestoreDriver` 인터페이스를 통해 `MembersPort`, `LinkReviewPort`, `MembersWorkspacePort`를 구현해 두었습니다.

```powershell
# 데모 전용으로 firebase SDK 설치 시 (src/에서는 절대 import하지 않음)
npm.cmd install -D firebase
```

설치 후 `firebase/app` + `firebase/firestore`로 `FirestoreDriver`(`getDoc`, `listDocs`, `setDoc`, `nextNumericId`)를 구현해 `createFirebaseMembersPort`, `createFirebaseLinkReviewPort`, `createFirebaseMembersWorkspacePort`에 주입하면 됩니다.

### 2-3. Firestore 컬렉션 구조 (`saenuree3` 테넌트 구조 대응)
- `churches/{churchId}/members/{memberId}`
- `churches/{churchId}/linkRequests/{requestId}`
- `churches/{churchId}/userLinks/{userId}`
- `churches/{churchId}/households/{householdId}`
- `churches/{churchId}/groups/{groupId}`
- `churches/{churchId}/attendanceSessions/{sessionId}`
- `churches/{churchId}/pastoralCare/{careId}`
- `churches/{churchId}/counters/{counterName}`

## 3. 보안 및 `saenuree3` 통합 체크리스트

- 실제 교회 성도 개인정보(실명, 전화번호, 주소, 목양 상담 내용)는 Firebase 테스트 환경에 입력하지 마세요.
- Firestore Security Rules에서 인증된 테스트 계정만 `churches/{churchId}`에 접근하도록 제한하세요.
- 화면을 고치다가 새 필드나 새 API가 필요해지면 `src/contracts/ports.ts` 또는 `src/contracts/workspace.ts`와 `src/adapters/hostAdapter.ts`를 함께 업데이트하고 `docs/MIGRATION_INVENTORY.md`에 기록하세요.
- 매 변경 후 아래 4개 검증 명령을 통과시키면 `saenuree3` 통합 호환성이 유지됩니다:

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run build:demo
npm.cmd pack --dry-run
```
