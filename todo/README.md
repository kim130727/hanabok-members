# 하나복 교적 향후 개발

[기술 문서](../docs/README.md) · [저장소 안내](../README.md)

## 설정과 이관 후속 작업

- [ ] 교회별로 설정한 메뉴와 필드가 역할별로 적용되는지 확인한다. 다른 교회로 전환했을 때 이전 설정과 명부가 남지 않아야 한다.
- [ ] [파일 사전 점검 도구](../scripts/external_members_check.py)의 열·건수 결과와 실제 이관을 구분한다. 합성 자료로 중복 교인, 가정 연결, 소속과 이력 누락을 대조하고 재실행 시 중복 등록을 확인한다.
- [ ] [기능 검증표](../docs/FEATURE_PARITY.md)의 교육·양육 이력 편집은 호스트 권한과 수정 API를 확정한 뒤 검증한다.
- [ ] [에이전트 명세 초안](../docs/MEMBERS_MCP_AGENT_SPEC.md)의 일괄 등록에서 사전 검사만으로 저장되지 않는지, 빈 응답이 성공 처리되지 않는지 시험한다.

## 관련 계획

- [하나복 Members 교회별 DB 및 맞춤 설정 설계 v1.0](Church_Members_Configuration_Plan_v1.0.md)
- [타프로그램에서 하나복 Members로 전환하는 기획안 v1.0](External_Members_Migration_Plan_v1.0.md)
