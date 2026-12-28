// Memory-only demo. Never include this module in a product's published exports.
// Base createMembersDemo() sourced from saenuree3@643c5c7 contracts/v1/demo.ts
// SHA-256: 833826B41E1C9F467C6BE0BB95A54BE000402CF0CEFC8A8866205E21745EA31A
import { MembersApiError } from "../../src/contracts/errors";
import type { HostContext, LinkReviewPort, LinkState, MembersPort, MyMember } from "../../src/contracts/ports";
import type {
  AbundantLifeRecord,
  AttendanceSessionItem,
  ChurchGroupItem,
  CreateAttendanceInput,
  CreateChurchGroupInput,
  CreateHouseholdInput,
  CreateMemberInput,
  CreateOrgNodeInput,
  CreatePastoralCareInput,
  HouseholdItem,
  ImportBatch,
  ImportBatchRow,
  ListMembersParams,
  MemberDetail,
  MembershipEventType,
  MembershipHistoryItem,
  MembersListResponse,
  MembersWorkspacePort,
  NewcomerStage,
  NewcomerTrackItem,
  OrgTreeNode,
  PastoralCareItem,
  UpdateMemberInput,
  UpsertAbundantLifeInput,
} from "../../src/contracts/workspace";

export type DemoRole = "MEMBER" | "PASTOR" | "MINISTER";

export interface DemoUserProfile {
  role: DemoRole;
  label: string;
  description: string;
  host: HostContext;
  roleLabels: string[];
  email: string;
}

export const DEMO_PROFILES: Record<DemoRole, DemoUserProfile> = {
  MEMBER: {
    role: "MEMBER",
    label: "일반 성도 (회원)",
    description: "계정 #7 · 미연결 상태에서 교적 연결 신청 → 승인 후 본인 주소 수정 체험",
    host: {
      church: { id: 1, name: "하나복 예시교회", slug: "demo-church" },
      user: { id: 7, display_name: "가상 신청자" },
    },
    roleLabels: ["MEMBER"],
    email: "member7@example.invalid",
  },
  PASTOR: {
    role: "PASTOR",
    label: "교적 담당자 (목회자)",
    description: "계정 #1 · 전체 교적 관리, 연결 심사, CSV 가져오기, 출석, 목양 전체 열람",
    host: {
      church: { id: 1, name: "하나복 예시교회", slug: "demo-church" },
      user: { id: 1, display_name: "김목사 (가상)" },
    },
    roleLabels: ["PASTOR", "CHURCH_ADMIN"],
    email: "pastor1@example.invalid",
  },
  MINISTER: {
    role: "MINISTER",
    label: "사역자 (교구/목장)",
    description: "계정 #2 · 교적 조회·수정·출석 가능, CSV 가져오기 및 목회자 전용 목양 기록 차단",
    host: {
      church: { id: 1, name: "하나복 예시교회", slug: "demo-church" },
      user: { id: 2, display_name: "이사역 (가상)" },
    },
    roleLabels: ["MINISTER"],
    email: "minister2@example.invalid",
  },
};

/**
 * Exact v1 contract demo factory from saenuree3/contracts/v1/demo.ts.
 */
export function createMembersDemo() {
  let member: MyMember = {
    id: 42,
    name: "가상 교인",
    birth_date: "1990-01-01",
    address: "예시마을 1",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
  let state: LinkState["state"] = "UNLINKED";
  let requestId = 0;
  const mine: MembersPort = {
    async readMine() {
      return state === "LINKED" ? { state, member: { ...member } } : { state };
    },
    async requestLink() {
      if (state === "LINKED" || state === "PENDING") throw new Error("CONFLICT");
      requestId++;
      state = "PENDING";
    },
    async changeMyAddress(address, expectedUpdatedAt) {
      if (state !== "LINKED") throw new Error("FORBIDDEN");
      if (expectedUpdatedAt !== member.updated_at) throw new Error("CONFLICT");
      member = {
        ...member,
        address: address.trim(),
        updated_at: new Date(Date.parse(member.updated_at) + 1000).toISOString(),
      };
      return { ...member };
    },
  };
  const review: LinkReviewPort = {
    async pending() {
      return state === "PENDING"
        ? [{ request_id: requestId, user_id: 7, display_name: "가상 신청자" }]
        : [];
    },
    async decide(id, decision) {
      if (state !== "PENDING" || id !== requestId) throw new Error("CONFLICT");
      if (decision.approve && decision.member_id !== member.id) throw new Error("NOT_FOUND");
      state = decision.approve ? "LINKED" : "REJECTED";
    },
  };
  return { mine, review, inspectAsManager: () => ({ ...member }) };
}

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: "재적",
  NEWCOMER: "새가족",
  DORMANT: "휴면",
  TRANSFERRED: "이명",
  DECEASED: "소천",
  WITHDRAWN: "탈퇴",
};

const RELATION_LABELS: Record<string, string> = {
  HEAD: "세대주",
  SPOUSE: "배우자",
  CHILD: "자녀",
  PARENT: "부모",
  GUARDIAN: "보호자",
  OTHER: "기타",
};

const GROUP_TYPE_LABELS: Record<string, string> = {
  CELL: "목장/순",
  PARISH: "교구",
  TEAM: "사역팀",
  CLASS: "양육반",
};

const GROUP_ROLE_LABELS: Record<string, string> = {
  LEADER: "목자/리더",
  SUB_LEADER: "부리더",
  MEMBER: "구성원",
};

const EVENT_TYPE_LABELS: Record<MembershipEventType, string> = {
  REGISTERED: "등록",
  BAPTIZED: "세례/침례",
  CONFIRMED: "입교",
  POSITION_CHANGED: "직분 변경",
  TRANSFERRED_IN: "전입",
  TRANSFERRED_OUT: "이명",
  STATUS_CHANGED: "상태 변경",
};

const NEWCOMER_STAGE_LABELS: Record<NewcomerStage, string> = {
  VISITED: "방문",
  EDUCATION: "새가족 교육",
  REGISTERED: "등록 완료",
  GROUP_ASSIGNED: "목장 배정",
};

const SESSION_TYPE_LABELS: Record<string, string> = {
  WORSHIP: "예배",
  CELL: "목장",
  EDUCATION: "교육",
};

const CARE_TYPE_LABELS: Record<string, string> = {
  VISIT: "심방",
  COUNSELING: "상담",
  PRAYER: "기도제목",
};

const VISIBILITY_LABELS: Record<string, string> = {
  PASTOR_ONLY: "담임/목회자 전용",
  ASSIGNED_ONLY: "담당 교역자 전용",
  MINISTRY_STAFF: "사역자 공유",
};

const HEADER_ALIASES: Record<string, string> = {
  교적번호: "member_no",
  번호: "member_no",
  member_no: "member_no",
  성명: "name",
  이름: "name",
  name: "name",
  연락처: "phone",
  전화번호: "phone",
  휴대폰: "phone",
  phone: "phone",
  이메일: "email",
  email: "email",
  직분: "position",
  position: "position",
  상태: "status",
  status: "status",
  주소: "address",
  address: "address",
};

const STATUS_ALIASES: Record<string, string> = {
  재적: "ACTIVE",
  ACTIVE: "ACTIVE",
  새가족: "NEWCOMER",
  NEWCOMER: "NEWCOMER",
  휴면: "DORMANT",
  DORMANT: "DORMANT",
  이명: "TRANSFERRED",
  TRANSFERRED: "TRANSFERRED",
};

interface InternalMember extends MemberDetail {
  raw_phone: string;
  raw_email: string;
  updated_at: string;
}

interface InternalPastoralCare extends PastoralCareItem {
  assigned_staff_id: number;
}

interface InternalImportBatch extends ImportBatch {
  rawRows: Array<{
    row_number: number;
    data: Record<string, string>;
    duplicate_member_id: number | null;
    errors: string[];
    resolution: string;
  }>;
}

function parseCsvLines(text: string): Record<string, string>[] {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const rawHeaders = lines[0].split(",").map((h) => h.trim());
  const keys = rawHeaders.map((h) => HEADER_ALIASES[h] ?? HEADER_ALIASES[h.toLowerCase()] ?? h);
  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    const rec: Record<string, string> = {};
    keys.forEach((k, idx) => {
      if (k) rec[k] = cols[idx] ?? "";
    });
    return rec;
  });
}

/**
 * Full in-memory demo suite sharing a single member store across:
 * - MyMemberPanel (MembersPort)
 * - LinkReviewPanel (LinkReviewPort)
 * - MembersWorkspace (MembersWorkspacePort per DemoRole)
 */
export function createHanabokMembersDemoSuite() {
  let nextMemberId = 46;
  let nextHistoryId = 100;
  let nextHouseholdId = 10;
  let nextGroupId = 20;
  let nextBatchId = 1;
  let nextSessionId = 50;
  let nextCareId = 80;
  let nextOrgNodeId = 100;

  const orgTree: OrgTreeNode[] = [
    { id: 1, parent_id: null, name: "목장", member_ids: [] },
    { id: 11, parent_id: 1, name: "은혜 1목장", member_ids: [42, 45] },
    { id: 12, parent_id: 1, name: "사랑 2목장", member_ids: [] },
    { id: 2, parent_id: null, name: "위원회", member_ids: [] },
    { id: 21, parent_id: 2, name: "예배위원회", member_ids: [42] },
    { id: 22, parent_id: 2, name: "새가족팀", member_ids: [44, 45] },
    { id: 3, parent_id: null, name: "가정 · 세대", member_ids: [] },
    { id: 31, parent_id: 3, name: "가상 교인 가정", member_ids: [42, 43] },
    { id: 32, parent_id: 3, name: "박목자 가정", member_ids: [45] },
  ];

  let linkState: LinkState["state"] = "UNLINKED";
  let requestId = 0;

  const members: InternalMember[] = [
    {
      id: 42,
      member_no: "M2026-0042",
      user_id: null,
      name: "가상 교인",
      phone: "010-0000-0042",
      raw_phone: "010-0000-0042",
      email: "saint42@example.invalid",
      raw_email: "saint42@example.invalid",
      position: "집사",
      status: "ACTIVE",
      status_label: "재적",
      gender: "M",
      is_minor: false,
      birth_date: "1990-01-01",
      address: "예시마을 1",
      registered_at: "2024-03-10",
      updated_at: "2026-01-01T00:00:00.000Z",
      note: "가상 시연용 성도 (계정 #7 연결 대상)",
      households: [
        { id: 1, household_id: 1, household_no: "H-0001", display_name: "가상 교인 가정", relation: "HEAD", relation_label: "세대주" },
      ],
      groups: [
        { id: 1, group_id: 1, group_name: "은혜 1목장", group_type: "CELL", role: "MEMBER", role_label: "구성원" },
      ],
      departments: [{ id: 1, department_id: 1, department_name: "예배위원회", role: "부원" }],
      histories: [
        { id: 1, event_type: "REGISTERED", event_type_label: "등록", event_date: "2024-03-10", note: "교적 신규 등록" },
        { id: 2, event_type: "BAPTIZED", event_type_label: "세례/침례", event_date: "2024-11-17", note: "추수감사주일 세례" },
      ],
      educations: [
        { id: 1, program_name: "풍삶초", completed_date: "2024-06-30", status: "수료" },
        { id: 2, program_name: "풍삶첫", completed_date: "2025-02-15", status: "수료" },
      ],
      newcomer_track: null,
    },
    {
      id: 43,
      member_no: "M2026-0043",
      user_id: null,
      name: "가상 어린이",
      phone: "",
      raw_phone: "010-0000-0043",
      email: "",
      raw_email: "child43@example.invalid",
      position: "유초등부",
      status: "ACTIVE",
      status_label: "재적",
      gender: "F",
      is_minor: true,
      birth_date: "2016-05-05",
      address: "예시마을 1",
      registered_at: "2024-03-10",
      updated_at: "2026-01-01T00:00:00.000Z",
      note: "아동 연락처 비노출 검증용",
      households: [
        { id: 2, household_id: 1, household_no: "H-0001", display_name: "가상 교인 가정", relation: "CHILD", relation_label: "자녀" },
      ],
      groups: [],
      departments: [{ id: 2, department_id: 2, department_name: "교육부", role: "유초등부" }],
      histories: [
        { id: 3, event_type: "REGISTERED", event_type_label: "등록", event_date: "2024-03-10", note: "가족 동반 등록" },
      ],
      educations: [],
      newcomer_track: null,
    },
    {
      id: 44,
      member_no: "M2026-0044",
      user_id: null,
      name: "이새가족 (가상)",
      phone: "010-0000-0044",
      raw_phone: "010-0000-0044",
      email: "new44@example.invalid",
      raw_email: "new44@example.invalid",
      position: "성도",
      status: "NEWCOMER",
      status_label: "새가족",
      gender: "F",
      is_minor: false,
      birth_date: "1995-08-20",
      address: "평화동 예시로 22",
      registered_at: "2026-12-01",
      updated_at: "2026-12-01T00:00:00.000Z",
      note: "새가족 2주차 진행 중",
      households: [],
      groups: [],
      departments: [],
      histories: [
        { id: 4, event_type: "REGISTERED", event_type_label: "등록", event_date: "2026-12-01", note: "새가족 방문 등록" },
      ],
      educations: [{ id: 3, program_name: "새가족반", completed_date: null, status: "진행" }],
      newcomer_track: {
        member_id: 44,
        stage: "EDUCATION",
        stage_label: "새가족 교육",
        assigned_guide_id: 45,
        notes: "2주차 교육 참석",
        updated_at: "2026-12-10T00:00:00.000Z",
      },
    },
    {
      id: 45,
      member_no: "M2026-0045",
      user_id: 2,
      name: "박목자 (가상)",
      phone: "010-0000-0045",
      raw_phone: "010-0000-0045",
      email: "leader45@example.invalid",
      raw_email: "leader45@example.invalid",
      position: "권사",
      status: "ACTIVE",
      status_label: "재적",
      gender: "F",
      is_minor: false,
      birth_date: "1978-11-03",
      address: "은혜로 예시길 8",
      registered_at: "2020-01-05",
      updated_at: "2026-01-01T00:00:00.000Z",
      note: "은혜 1목장 목자",
      households: [
        { id: 3, household_id: 2, household_no: "H-0002", display_name: "박목자 가정", relation: "HEAD", relation_label: "세대주" },
      ],
      groups: [
        { id: 2, group_id: 1, group_name: "은혜 1목장", group_type: "CELL", role: "LEADER", role_label: "목자/리더" },
      ],
      departments: [{ id: 3, department_id: 3, department_name: "새가족팀", role: "팀장" }],
      histories: [
        { id: 5, event_type: "REGISTERED", event_type_label: "등록", event_date: "2020-01-05", note: "교적 신규 등록" },
      ],
      educations: [
        { id: 4, program_name: "풍삶기", completed_date: "2022-11-20", status: "수료" },
        { id: 5, program_name: "이끄미 수료", completed_date: "2023-05-14", status: "수료" },
      ],
      newcomer_track: null,
    },
  ];

  const households: HouseholdItem[] = [
    { id: 1, household_no: "H-0001", display_name: "가상 교인 가정", address: "예시마을 1", member_count: 2 },
    { id: 2, household_no: "H-0002", display_name: "박목자 가정", address: "은혜로 예시길 8", member_count: 1 },
  ];

  const abundantLifeMap = new Map<number, Omit<AbundantLifeRecord, "member_id" | "member_no" | "member_name" | "position">>([
    [
      42,
      {
        follower_invite: "COMPLETED",
        follower_first: "COMPLETED",
        follower_foundation: "DONE",
        leader_certified: "",
        leader_statuses: [],
        completion_dates: "[따]초('24 6/30), 첫('25 2/15)",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    [
      44,
      {
        follower_invite: "IN_PROGRESS",
        follower_first: "",
        follower_foundation: "",
        leader_certified: "",
        leader_statuses: [],
        completion_dates: "",
        updated_at: "2026-12-10T00:00:00.000Z",
      },
    ],
    [
      45,
      {
        follower_invite: "COMPLETED",
        follower_first: "COMPLETED",
        follower_foundation: "COMPLETED",
        leader_certified: "COMPLETED",
        leader_statuses: ["[이]풍삶초 수료", "[이]풍삶기 1회", "[이]풍삶기 수료"],
        completion_dates: "[따]기('22) [이]초/기('23 5/14)",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
  ]);

  function getAbundantLifeRecord(m: InternalMember): AbundantLifeRecord {
    const existing = abundantLifeMap.get(m.id);
    return {
      member_id: m.id,
      member_no: m.member_no,
      member_name: m.name,
      position: m.position,
      follower_invite: existing?.follower_invite ?? "",
      follower_first: existing?.follower_first ?? "",
      follower_foundation: existing?.follower_foundation ?? "",
      leader_certified: existing?.leader_certified ?? "",
      leader_statuses: [...(existing?.leader_statuses ?? [])],
      completion_dates: existing?.completion_dates ?? "",
      updated_at: existing?.updated_at,
    };
  }

  const groups: ChurchGroupItem[] = [
    { id: 1, name: "은혜 1목장", group_type: "CELL", group_type_label: "목장/순", department_id: null, member_count: 2 },
    { id: 2, name: "새가족 양육반", group_type: "CLASS", group_type_label: "양육반", department_id: 3, member_count: 1 },
  ];

  const sessions: AttendanceSessionItem[] = [
    {
      id: 1,
      title: "주일 2부 예배 (예시)",
      event_date: "2026-12-20",
      session_type: "WORSHIP",
      session_type_label: "예배",
      present_count: 4,
      total_count: 4,
    },
  ];

  const cares: InternalPastoralCare[] = [
    {
      id: 1,
      member_id: 44,
      member_name: "이새가족 (가상)",
      care_type: "VISIT",
      care_type_label: "심방",
      visibility: "MINISTRY_STAFF",
      visibility_label: "사역자 공유",
      event_date: "2026-12-12",
      protected_note: "새가족 정착 인사 및 목장 안내 완료 (가상 기록)",
      assigned_staff_id: 2,
    },
    {
      id: 2,
      member_id: 42,
      member_name: "가상 교인",
      care_type: "COUNSELING",
      care_type_label: "상담",
      visibility: "PASTOR_ONLY",
      visibility_label: "담임/목회자 전용",
      event_date: "2026-12-15",
      protected_note: "목회자 전용 비공개 기도제목 (사역자·일반성도 비노출)",
      assigned_staff_id: 1,
    },
  ];

  const batches = new Map<number, InternalImportBatch>();

  function getTargetMember(): InternalMember {
    const m = members.find((item) => item.id === 42);
    if (!m) throw new Error("NOT_FOUND");
    return m;
  }

  function toMyMember(m: InternalMember): MyMember {
    return {
      id: m.id,
      name: m.name,
      birth_date: m.birth_date,
      address: m.address,
      updated_at: m.updated_at,
    };
  }

  function bumpTimestamp(prev: string): string {
    return new Date(Math.max(Date.now(), Date.parse(prev) + 1000)).toISOString();
  }

  function toPublicDetail(m: InternalMember): MemberDetail {
    return {
      id: m.id,
      member_no: m.member_no,
      user_id: m.user_id,
      name: m.name,
      phone: m.is_minor ? "" : m.raw_phone,
      email: m.is_minor ? "" : m.raw_email,
      position: m.position,
      status: m.status,
      status_label: STATUS_LABELS[m.status] ?? m.status,
      gender: m.gender,
      is_minor: m.is_minor,
      registered_at: m.registered_at,
      updated_at: m.updated_at,
      birth_date: m.birth_date,
      address: m.address,
      note: m.note,
      households: [...m.households],
      groups: [...m.groups],
      departments: [...m.departments],
      histories: [...m.histories],
      educations: m.educations ? [...m.educations] : [],
      newcomer_track: m.newcomer_track ? { ...m.newcomer_track } : null,
    };
  }

  const mine: MembersPort = {
    async readMine(): Promise<LinkState> {
      if (linkState === "LINKED") {
        return { state: "LINKED", member: toMyMember(getTargetMember()) };
      }
      return { state: linkState };
    },
    async requestLink(): Promise<void> {
      if (linkState === "LINKED" || linkState === "PENDING") {
        throw new MembersApiError("CONFLICT", "CONFLICT", 409);
      }
      requestId += 1;
      linkState = "PENDING";
    },
    async changeMyAddress(address: string, expectedUpdatedAt: string): Promise<MyMember> {
      if (linkState !== "LINKED") {
        throw new MembersApiError("FORBIDDEN", "FORBIDDEN", 403);
      }
      const target = getTargetMember();
      if (expectedUpdatedAt !== target.updated_at) {
        throw new MembersApiError("CONFLICT", "CONFLICT", 409);
      }
      target.address = address.trim();
      target.updated_at = bumpTimestamp(target.updated_at);
      return toMyMember(target);
    },
  };

  const review: LinkReviewPort = {
    async pending() {
      return linkState === "PENDING"
        ? [{ request_id: requestId, user_id: 7, display_name: "가상 신청자" }]
        : [];
    },
    async decide(id, decision) {
      if (linkState !== "PENDING" || id !== requestId) {
        throw new MembersApiError("CONFLICT", "CONFLICT", 409);
      }
      if (decision.approve) {
        const target = members.find((m) => m.id === decision.member_id);
        if (!target) {
          throw new MembersApiError("NOT_FOUND", "NOT_FOUND", 404);
        }
        if (target.user_id !== null && target.user_id !== 7) {
          throw new MembersApiError("CONFLICT", "CONFLICT", 409);
        }
        target.user_id = 7;
        linkState = "LINKED";
      } else {
        linkState = "REJECTED";
      }
    },
  };

  function workspaceForRole(role: DemoRole): MembersWorkspacePort {
    const canManage = role === "PASTOR" || role === "MINISTER";
    const canImport = role === "PASTOR";
    const canPastoral = role === "PASTOR" || role === "MINISTER";
    const currentUserId = DEMO_PROFILES[role].host.user?.id ?? 0;

    return {
      async listMembers(params: ListMembersParams = {}): Promise<MembersListResponse> {
        let list = canManage
          ? [...members]
          : members.filter((m) => m.user_id === currentUserId);

        const q = (params.q || "").trim().toLowerCase();
        if (q) {
          list = list.filter(
            (m) =>
              m.name.toLowerCase().includes(q) ||
              m.member_no.toLowerCase().includes(q) ||
              m.position.toLowerCase().includes(q),
          );
        }
        if (params.status) {
          list = list.filter((m) => m.status === params.status);
        }

        const items = list.map((m) => {
          const d = toPublicDetail(m);
          return {
            id: d.id,
            member_no: d.member_no,
            user_id: d.user_id,
            name: d.name,
            phone: d.phone,
            email: d.email,
            position: d.position,
            status: d.status,
            status_label: d.status_label,
            gender: d.gender,
            is_minor: d.is_minor,
            registered_at: d.registered_at,
            updated_at: d.updated_at,
          };
        });

        const summary = canManage
          ? {
              total_members: members.length,
              active_members: members.filter((m) => m.status === "ACTIVE").length,
              newcomers: members.filter((m) => m.status === "NEWCOMER").length,
              households: households.length,
              groups: groups.length,
            }
          : {};

        return {
          can_manage: canManage,
          can_import: canImport,
          summary,
          pagination: { page: 1, page_size: 25, total: items.length },
          members: items,
        };
      },

      async getMemberDetail(memberId: number): Promise<MemberDetail> {
        const m = members.find((item) => item.id === memberId);
        if (!m) throw new MembersApiError("NOT_FOUND", "교적 정보를 찾을 수 없습니다.", 404);
        if (!canManage && m.user_id !== currentUserId) {
          throw new MembersApiError("FORBIDDEN", "교적 열람 권한이 없습니다.", 403);
        }
        return toPublicDetail(m);
      },

      async createMember(input: CreateMemberInput): Promise<MemberDetail> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "교적 등록 권한이 없습니다.", 403);
        const name = (input.name || "").trim();
        if (!name) throw new MembersApiError("VALIDATION", "성명은 필수입니다.", 400);
        const id = nextMemberId++;
        const status = STATUS_ALIASES[input.status || "ACTIVE"] ?? "ACTIVE";
        const today = new Date().toISOString().slice(0, 10);
        const created: InternalMember = {
          id,
          member_no: `M2026-${String(id).padStart(4, "0")}`,
          user_id: null,
          name,
          phone: input.is_minor ? "" : (input.phone || "").trim(),
          raw_phone: (input.phone || "").trim(),
          email: input.is_minor ? "" : (input.email || "").trim(),
          raw_email: (input.email || "").trim(),
          position: (input.position || "성도").trim() || "성도",
          status,
          status_label: STATUS_LABELS[status] ?? status,
          gender: input.gender || "U",
          is_minor: Boolean(input.is_minor),
          birth_date: input.birth_date || null,
          address: (input.address || "").trim(),
          registered_at: input.registered_at || today,
          updated_at: new Date().toISOString(),
          note: (input.note || "").trim(),
          households: [],
          groups: [],
          departments: [],
          histories: [
            {
              id: nextHistoryId++,
              event_type: "REGISTERED",
              event_type_label: "등록",
              event_date: today,
              note: "교적 신규 등록",
            },
          ],
          educations: [],
          newcomer_track:
            status === "NEWCOMER"
              ? {
                  member_id: id,
                  stage: "VISITED",
                  stage_label: "방문",
                  assigned_guide_id: null,
                  notes: "",
                  updated_at: new Date().toISOString(),
                }
              : null,
        };
        members.push(created);
        return toPublicDetail(created);
      },

      async updateMember(memberId: number, input: UpdateMemberInput): Promise<MemberDetail> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "교적 수정 권한이 없습니다.", 403);
        const m = members.find((item) => item.id === memberId);
        if (!m) throw new MembersApiError("NOT_FOUND", "교적 정보를 찾을 수 없습니다.", 404);
        const oldStatus = m.status;
        const oldPosition = m.position;
        if (input.name !== undefined) {
          const trimmed = input.name.trim();
          if (!trimmed) throw new MembersApiError("VALIDATION", "성명은 비워둘 수 없습니다.", 400);
          m.name = trimmed;
        }
        if (input.phone !== undefined) m.raw_phone = input.phone.trim();
        if (input.email !== undefined) m.raw_email = input.email.trim();
        if (input.address !== undefined) m.address = input.address.trim();
        if (input.position !== undefined) m.position = input.position.trim();
        if (input.note !== undefined) m.note = input.note.trim();
        if (input.birth_date !== undefined) m.birth_date = input.birth_date || null;
        if (input.status !== undefined && STATUS_LABELS[input.status]) {
          m.status = input.status;
          m.status_label = STATUS_LABELS[input.status];
        }
        m.updated_at = bumpTimestamp(m.updated_at);
        const today = new Date().toISOString().slice(0, 10);
        if (m.status !== oldStatus) {
          m.histories.unshift({
            id: nextHistoryId++,
            event_type: "STATUS_CHANGED",
            event_type_label: "상태 변경",
            event_date: today,
            note: `${oldStatus} → ${m.status}`,
          });
        }
        if (m.position !== oldPosition) {
          m.histories.unshift({
            id: nextHistoryId++,
            event_type: "POSITION_CHANGED",
            event_type_label: "직분 변경",
            event_date: today,
            note: `${oldPosition} → ${m.position}`,
          });
        }
        return toPublicDetail(m);
      },

      async addMemberHistory(
        memberId: number,
        input: { event_type: MembershipEventType; event_date?: string; note?: string },
      ): Promise<MembershipHistoryItem> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "교적 이력 등록 권한이 없습니다.", 403);
        const m = members.find((item) => item.id === memberId);
        if (!m) throw new MembersApiError("NOT_FOUND", "교적 정보를 찾을 수 없습니다.", 404);
        const item: MembershipHistoryItem = {
          id: nextHistoryId++,
          event_type: input.event_type,
          event_type_label: EVENT_TYPE_LABELS[input.event_type] ?? input.event_type,
          event_date: input.event_date || new Date().toISOString().slice(0, 10),
          note: (input.note || "").trim(),
        };
        m.histories.unshift(item);
        return item;
      },

      async stageImport(file: File): Promise<ImportBatch> {
        if (!canImport) throw new MembersApiError("FORBIDDEN", "교적 가져오기 권한이 없습니다.", 403);
        const lower = file.name.toLowerCase();
        if (!lower.endsWith(".csv") && !lower.endsWith(".xlsx")) {
          throw new MembersApiError("VALIDATION", "CSV 또는 XLSX 파일만 가져올 수 있습니다.", 400);
        }
        const text = lower.endsWith(".csv") ? await file.text() : "";
        const records = lower.endsWith(".csv")
          ? parseCsvLines(text)
          : [
              // Simulated row for browser demo if an XLSX binary is selected without server parser
              { member_no: "M2026-9001", name: "엑셀예시성도", phone: "010-0000-9001", position: "성도", status: "새가족" },
            ];

        let valid = 0;
        let duplicate = 0;
        let errCount = 0;
        const rawRows: InternalImportBatch["rawRows"] = [];
        const previewRows: ImportBatchRow[] = [];

        records.forEach((rec, i) => {
          const rowNum = i + 2;
          const errors: string[] = [];
          const name = (rec.name || "").trim();
          const memberNo = (rec.member_no || "").trim();
          const phone = (rec.phone || "").trim();
          if (!name) errors.push("성명이 비어 있습니다.");

          let dup: InternalMember | undefined;
          if (memberNo) dup = members.find((m) => m.member_no === memberNo);
          if (!dup && name && phone) dup = members.find((m) => m.name === name && m.raw_phone === phone);

          let resolution = "CREATE";
          if (errors.length > 0) {
            errCount += 1;
            resolution = "SKIP";
          } else if (dup) {
            duplicate += 1;
            resolution = "PENDING";
          } else {
            valid += 1;
            resolution = "CREATE";
          }
          rawRows.push({
            row_number: rowNum,
            data: rec,
            duplicate_member_id: dup?.id ?? null,
            errors,
            resolution,
          });
          previewRows.push({
            id: rowNum,
            row_number: rowNum,
            name,
            member_no: memberNo,
            duplicate_member_id: dup?.id ?? null,
            errors,
            resolution,
          });
        });

        const id = nextBatchId++;
        const batch: InternalImportBatch = {
          id,
          filename: file.name,
          status: "STAGED",
          summary: {
            total_rows: records.length,
            valid_rows: valid,
            duplicate_rows: duplicate,
            error_rows: errCount,
          },
          rows: previewRows,
          rawRows,
        };
        batches.set(id, batch);
        return {
          id: batch.id,
          filename: batch.filename,
          status: batch.status,
          summary: { ...batch.summary },
          rows: previewRows,
        };
      },

      async applyImport(batchId: number): Promise<{ created: number; skipped: number }> {
        if (!canImport) throw new MembersApiError("FORBIDDEN", "교적 가져오기 반영 권한이 없습니다.", 403);
        const batch = batches.get(batchId);
        if (!batch) throw new MembersApiError("NOT_FOUND", "가져오기 배치를 찾을 수 없습니다.", 404);
        if (batch.status === "APPLIED") return { created: 0, skipped: 0 };

        let created = 0;
        let skipped = 0;
        for (const row of batch.rawRows) {
          if (row.errors.length > 0 || row.resolution !== "CREATE") {
            skipped += 1;
            continue;
          }
          await this.createMember({
            name: row.data.name,
            phone: row.data.phone,
            email: row.data.email,
            position: row.data.position || "성도",
            status: row.data.status || "ACTIVE",
            address: row.data.address,
          });
          created += 1;
        }
        batch.status = "APPLIED";
        return { created, skipped };
      },

      async listAttendance(): Promise<AttendanceSessionItem[]> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "출석 관리 권한이 없습니다.", 403);
        return [...sessions];
      },

      async createAttendance(input: CreateAttendanceInput): Promise<void> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "출석 관리 권한이 없습니다.", 403);
        const title = (input.title || "").trim();
        if (!title) throw new MembersApiError("VALIDATION", "출석 모임명은 필수입니다.", 400);
        const stype = input.session_type ?? "WORSHIP";
        const present = input.records.filter((r) => r.status === "PRESENT").length;
        sessions.unshift({
          id: nextSessionId++,
          title,
          event_date: input.event_date || new Date().toISOString().slice(0, 10),
          session_type: stype,
          session_type_label: SESSION_TYPE_LABELS[stype] ?? stype,
          present_count: present,
          total_count: input.records.length,
        });
      },

      async listPastoralCare(): Promise<PastoralCareItem[]> {
        if (!canPastoral) {
          throw new MembersApiError("FORBIDDEN", "목양/심방/상담 기록 열람 권한이 없습니다.", 403);
        }
        return cares.filter((c) => {
          if (role === "PASTOR") return true;
          if (c.visibility === "PASTOR_ONLY") return false;
          if (c.visibility === "ASSIGNED_ONLY") return c.assigned_staff_id === currentUserId;
          return true;
        });
      },

      async createPastoralCare(input: CreatePastoralCareInput): Promise<void> {
        if (!canPastoral) {
          throw new MembersApiError("FORBIDDEN", "목양/심방/상담 기록 권한이 없습니다.", 403);
        }
        const m = members.find((item) => item.id === input.member_id);
        if (!m) throw new MembersApiError("NOT_FOUND", "대상 성도를 찾을 수 없습니다.", 404);
        const note = (input.protected_note || "").trim();
        if (!note) throw new MembersApiError("VALIDATION", "목양 기록 내용은 필수입니다.", 400);
        const careType = input.care_type ?? "VISIT";
        const visibility = input.visibility ?? "PASTOR_ONLY";
        cares.unshift({
          id: nextCareId++,
          member_id: m.id,
          member_name: m.name,
          care_type: careType,
          care_type_label: CARE_TYPE_LABELS[careType] ?? careType,
          visibility,
          visibility_label: VISIBILITY_LABELS[visibility] ?? visibility,
          event_date: input.event_date || new Date().toISOString().slice(0, 10),
          protected_note: note,
          assigned_staff_id: currentUserId,
        });
      },

      async listHouseholds(): Promise<HouseholdItem[]> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "가정/세대 관리 권한이 없습니다.", 403);
        return [...households];
      },

      async createHousehold(input: CreateHouseholdInput): Promise<HouseholdItem> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "가정/세대 관리 권한이 없습니다.", 403);
        const displayName = (input.display_name || "").trim();
        if (!displayName) throw new MembersApiError("VALIDATION", "가정명은 필수입니다.", 400);
        const id = nextHouseholdId++;
        const hhNo = (input.household_no || "").trim() || `H-${String(households.length + 1).padStart(4, "0")}`;
        const hh: HouseholdItem = {
          id,
          household_no: hhNo,
          display_name: displayName,
          address: (input.address || "").trim(),
          member_count: 0,
        };
        if (input.member_id) {
          const m = members.find((item) => item.id === input.member_id);
          if (m) {
            const rel = input.relation ?? "HEAD";
            m.households.push({
              id: id * 100 + m.id,
              household_id: id,
              household_no: hhNo,
              display_name: displayName,
              relation: rel,
              relation_label: RELATION_LABELS[rel] ?? rel,
            });
            hh.member_count = 1;
          }
        }
        households.push(hh);
        return hh;
      },

      async listGroups(): Promise<ChurchGroupItem[]> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "목장/조직 관리 권한이 없습니다.", 403);
        return [...groups];
      },

      async createGroup(input: CreateChurchGroupInput): Promise<ChurchGroupItem> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "목장/조직 관리 권한이 없습니다.", 403);
        const name = (input.name || "").trim();
        if (!name) throw new MembersApiError("VALIDATION", "그룹명은 필수입니다.", 400);
        const id = nextGroupId++;
        const gtype = input.group_type ?? "CELL";
        const group: ChurchGroupItem = {
          id,
          name,
          group_type: gtype,
          group_type_label: GROUP_TYPE_LABELS[gtype] ?? gtype,
          department_id: input.department_id ?? null,
          member_count: 0,
        };
        if (input.member_id) {
          const m = members.find((item) => item.id === input.member_id);
          if (m) {
            const gRole = input.role ?? "MEMBER";
            m.groups.push({
              id: id * 100 + m.id,
              group_id: id,
              group_name: name,
              group_type: gtype,
              role: gRole,
              role_label: GROUP_ROLE_LABELS[gRole] ?? gRole,
            });
            group.member_count = 1;
          }
        }
        groups.push(group);
        return group;
      },

      async getNewcomerTrack(memberId: number): Promise<NewcomerTrackItem> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "새가족 단계 관리 권한이 없습니다.", 403);
        const m = members.find((item) => item.id === memberId);
        if (!m) throw new MembersApiError("NOT_FOUND", "성도를 찾을 수 없습니다.", 404);
        if (!m.newcomer_track) {
          m.newcomer_track = {
            member_id: m.id,
            stage: "VISITED",
            stage_label: "방문",
            assigned_guide_id: null,
            notes: "",
            updated_at: new Date().toISOString(),
          };
        }
        return { ...m.newcomer_track };
      },

      async updateNewcomerTrack(
        memberId: number,
        input: { stage: NewcomerStage; notes?: string; assigned_guide_id?: number | null },
      ): Promise<NewcomerTrackItem> {
        if (!canManage) throw new MembersApiError("FORBIDDEN", "새가족 단계 관리 권한이 없습니다.", 403);
        const m = members.find((item) => item.id === memberId);
        if (!m) throw new MembersApiError("NOT_FOUND", "성도를 찾을 수 없습니다.", 404);
        m.newcomer_track = {
          member_id: m.id,
          stage: input.stage,
          stage_label: NEWCOMER_STAGE_LABELS[input.stage],
          assigned_guide_id: input.assigned_guide_id ?? m.newcomer_track?.assigned_guide_id ?? null,
          notes: input.notes ?? m.newcomer_track?.notes ?? "",
          updated_at: new Date().toISOString(),
        };
        if ((input.stage === "REGISTERED" || input.stage === "GROUP_ASSIGNED") && m.status === "NEWCOMER") {
          m.status = "ACTIVE";
          m.status_label = "재적";
        }
        return { ...m.newcomer_track };
      },

      async listAbundantLife(): Promise<AbundantLifeRecord[]> {
        if (!canManage) {
          throw new MembersApiError("FORBIDDEN", "교육 현황 열람 권한이 없습니다.", 403);
        }
        return members.filter((m) => !m.is_minor).map((m) => getAbundantLifeRecord(m));
      },

      async upsertAbundantLife(
        memberId: number,
        input: UpsertAbundantLifeInput,
      ): Promise<AbundantLifeRecord> {
        if (!canManage) {
          throw new MembersApiError("FORBIDDEN", "교육 현황 수정 권한이 없습니다.", 403);
        }
        const m = members.find((item) => item.id === memberId);
        if (!m) throw new MembersApiError("NOT_FOUND", "성도를 찾을 수 없습니다.", 404);
        const cur = getAbundantLifeRecord(m);
        const next = {
          follower_invite: input.follower_invite ?? cur.follower_invite,
          follower_first: input.follower_first ?? cur.follower_first,
          follower_foundation: input.follower_foundation ?? cur.follower_foundation,
          leader_certified: input.leader_certified ?? cur.leader_certified,
          leader_statuses: input.leader_statuses ?? cur.leader_statuses,
          completion_dates: input.completion_dates ?? cur.completion_dates,
          updated_at: new Date().toISOString(),
        };
        abundantLifeMap.set(m.id, next);
        return getAbundantLifeRecord(m);
      },

      async listOrgTree(): Promise<OrgTreeNode[]> {
        return orgTree.map((n) => ({ ...n, member_ids: [...n.member_ids] }));
      },

      async createOrgNode(input: CreateOrgNodeInput): Promise<OrgTreeNode> {
        if (!canManage) {
          throw new MembersApiError("FORBIDDEN", "조직 트리 편집 권한이 없습니다.", 403);
        }
        const name = (input.name || "").trim();
        if (!name) throw new MembersApiError("VALIDATION", "트리 이름은 필수입니다.", 400);
        if (input.parent_id !== null && !orgTree.some((n) => n.id === input.parent_id)) {
          throw new MembersApiError("NOT_FOUND", "상위 트리를 찾을 수 없습니다.", 404);
        }
        const node: OrgTreeNode = {
          id: nextOrgNodeId++,
          parent_id: input.parent_id,
          name,
          member_ids: [],
        };
        orgTree.push(node);
        return { ...node, member_ids: [] };
      },

      async renameOrgNode(nodeId: number, name: string): Promise<OrgTreeNode> {
        if (!canManage) {
          throw new MembersApiError("FORBIDDEN", "조직 트리 편집 권한이 없습니다.", 403);
        }
        const trimmed = (name || "").trim();
        if (!trimmed) throw new MembersApiError("VALIDATION", "트리 이름은 필수입니다.", 400);
        const node = orgTree.find((n) => n.id === nodeId);
        if (!node) throw new MembersApiError("NOT_FOUND", "트리를 찾을 수 없습니다.", 404);
        node.name = trimmed;
        return { ...node, member_ids: [...node.member_ids] };
      },

      async deleteOrgNode(nodeId: number): Promise<void> {
        if (!canManage) {
          throw new MembersApiError("FORBIDDEN", "조직 트리 편집 권한이 없습니다.", 403);
        }
        const toDelete = new Set<number>();
        const collect = (id: number) => {
          toDelete.add(id);
          for (const child of orgTree) {
            if (child.parent_id === id && !toDelete.has(child.id)) collect(child.id);
          }
        };
        collect(nodeId);
        for (let i = orgTree.length - 1; i >= 0; i--) {
          if (toDelete.has(orgTree[i].id)) orgTree.splice(i, 1);
        }
      },

      async assignMembersToOrgNode(
        nodeId: number,
        memberIds: number[],
        mode: "add" | "remove" | "replace" = "add",
      ): Promise<OrgTreeNode> {
        if (!canManage) {
          throw new MembersApiError("FORBIDDEN", "성도 분류 권한이 없습니다.", 403);
        }
        const node = orgTree.find((n) => n.id === nodeId);
        if (!node) throw new MembersApiError("NOT_FOUND", "트리를 찾을 수 없습니다.", 404);
        if (mode === "replace") {
          node.member_ids = Array.from(new Set(memberIds));
        } else if (mode === "remove") {
          const removeSet = new Set(memberIds);
          node.member_ids = node.member_ids.filter((id) => !removeSet.has(id));
        } else {
          node.member_ids = Array.from(new Set([...node.member_ids, ...memberIds]));
        }
        return { ...node, member_ids: [...node.member_ids] };
      },
    };
  }

  return {
    mine,
    review,
    workspaceForRole,
    inspectAsManager: () => toMyMember(getTargetMember()),
    simulateConcurrentManagerEdit(newAddress: string) {
      const target = getTargetMember();
      target.address = newAddress;
      target.updated_at = bumpTimestamp(target.updated_at);
      return toMyMember(target);
    },
  };
}
