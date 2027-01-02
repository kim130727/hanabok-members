# 하나복 교적 기술 문서

[저장소 안내](../README.md) · [향후 개발](../todo/README.md)

교인·가정·조직·출석 화면은 [패키지](../src/index.ts), 호스트와의 연동 기준은 [포트 정의](../src/contracts/ports.ts)에서 확인한다. 정적 데모는 운영 데이터와 분리한다. 공용 포털의 인증과 저장은 hanabok-os 담당이다.

## 설계와 검증

- [Cloudflare Pages + Firebase 프로토타입 배포 가이드](CLOUDFLARE_FIREBASE_DEV.md)
- [하나복교적(`hanabok-members`) 기능 보존 검증표](FEATURE_PARITY.md)
- [하나복교적(`@hanabok/members`) MCP 및 OS 에이전트 연동 기술명세서 v1.0](MEMBERS_MCP_AGENT_SPEC.md)
- [하나복교적(`hanabok-members`) 이관 대상 인벤토리](MIGRATION_INVENTORY.md)
- [오픈소스 참조 저장소 분석 및 관리 문서](OPEN_SOURCE_REFERENCES.md)

## [이전 설계와 이관 자료](archive/README.md)

초기 통합 플랫폼을 기준으로 작성한 기록이다. 당시 완료 표기와 배포 경로는 현재 제품의 동작을 보장하지 않는다.
