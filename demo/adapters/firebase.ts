// Firebase prototype adapter scaffold for demo/Cloudflare preview only.
// Never export or import this module from src/ (published @hanabok/members package).
// Keeps saenuree3 contracts/v1 (MembersPort, LinkReviewPort, MembersWorkspacePort) intact.

import { MembersApiError } from "../../src/contracts/errors";
import type { LinkReviewPort, LinkState, MembersPort, MyMember } from "../../src/contracts/ports";
import type {
  AttendanceSessionItem,
  ChurchGroupItem,
  CreateAttendanceInput,
  CreateChurchGroupInput,
  CreateHouseholdInput,
  CreateMemberInput,
  CreatePastoralCareInput,
  HouseholdItem,
  ImportBatch,
  ListMembersParams,
  MemberDetail,
  MemberItem,
  MembershipEventType,
  MembershipHistoryItem,
  MembersListResponse,
  MembersWorkspacePort,
  NewcomerStage,
  NewcomerTrackItem,
  PastoralCareItem,
  UpdateMemberInput,
} from "../../src/contracts/workspace";
import type { DemoRole } from "./demo";

export interface FirebaseDemoConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
  churchId: number;
}

export interface FirebaseEnvLike {
  VITE_DEMO_BACKEND?: string;
  VITE_FIREBASE_API_KEY?: string;
  VITE_FIREBASE_AUTH_DOMAIN?: string;
  VITE_FIREBASE_PROJECT_ID?: string;
  VITE_FIREBASE_STORAGE_BUCKET?: string;
  VITE_FIREBASE_MESSAGING_SENDER_ID?: string;
  VITE_FIREBASE_APP_ID?: string;
  VITE_FIREBASE_CHURCH_ID?: string;
}

/**
 * Vite 환경변수(import.meta.env)에서 Firebase 설정을 읽습니다.
 * 필수 값이 비어 있으면 null을 반환하여 안전하게 메모리 데모로 폴백할 수 있습니다.
 */
export function readFirebaseConfigFromEnv(env: FirebaseEnvLike): FirebaseDemoConfig | null {
  if ((env.VITE_DEMO_BACKEND || "memory").toLowerCase() !== "firebase") {
    return null;
  }
  const apiKey = (env.VITE_FIREBASE_API_KEY || "").trim();
  const authDomain = (env.VITE_FIREBASE_AUTH_DOMAIN || "").trim();
  const projectId = (env.VITE_FIREBASE_PROJECT_ID || "").trim();
  const appId = (env.VITE_FIREBASE_APP_ID || "").trim();
  if (!apiKey || !authDomain || !projectId || !appId) {
    return null;
  }
  const parsedChurchId = Number(env.VITE_FIREBASE_CHURCH_ID || "1");
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || "").trim() || undefined,
    messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID || "").trim() || undefined,
    appId,
    churchId: Number.isFinite(parsedChurchId) && parsedChurchId > 0 ? parsedChurchId : 1,
  };
}

/**
 * Firestore 컬렉션 경로 규격 (saenuree3 테넌트 구조와 1:1 대응).
 */
export function buildChurchCollections(churchId: number) {
  const root = `churches/${churchId}`;
  return {
    root,
    members: `${root}/members`,
    linkRequests: `${root}/linkRequests`,
    userLinks: `${root}/userLinks`,
    households: `${root}/households`,
    groups: `${root}/groups`,
    attendanceSessions: `${root}/attendanceSessions`,
    pastoralCare: `${root}/pastoralCare`,
    importBatches: `${root}/importBatches`,
    counters: `${root}/counters`,
  } as const;
}

/**
 * Firebase SDK(`firebase/firestore`)에 직접 결합하지 않기 위한 최소 저장소 드라이버 인터페이스.
 * `npm install firebase` 후 Firestore SDK 래퍼를 주입하면 아래 포트 구현이 그대로 동작합니다.
 */
export interface FirestoreDriver {
  getDoc<T extends Record<string, unknown>>(collectionPath: string, docId: string): Promise<T | null>;
  listDocs<T extends Record<string, unknown>>(collectionPath: string): Promise<Array<T & { _docId: string }>>;
  setDoc<T extends Record<string, unknown>>(collectionPath: string, docId: string, data: T): Promise<void>;
  deleteDoc?(collectionPath: string, docId: string): Promise<void>;
  nextNumericId(counterName: string): Promise<number>;
}

interface StoredUserLink extends Record<string, unknown> {
  user_id: number;
  state: LinkState["state"];
  member_id: number | null;
  request_id: number | null;
  display_name: string;
  updated_at: string;
}

interface StoredMemberDoc extends Record<string, unknown> {
  id: number;
  member_no: string;
  user_id: number | null;
  name: string;
  phone: string;
  email: string;
  position: string;
  status: string;
  status_label: string;
  gender: string;
  is_minor: boolean;
  birth_date: string | null;
  address: string;
  registered_at: string | null;
  note: string;
  updated_at: string;
  households: MemberDetail["households"];
  groups: MemberDetail["groups"];
  departments: MemberDetail["departments"];
  histories: MemberDetail["histories"];
  educations?: MemberDetail["educations"];
  newcomer_track?: MemberDetail["newcomer_track"];
}

function sanitizeMemberForViewer<T extends MemberItem>(member: T): T {
  // AGENTS.md 개인정보 원칙: 아동(is_minor=true) 연락처·이메일 비노출
  if (!member.is_minor) return { ...member };
  return { ...member, phone: "", email: "" };
}

function toMyMember(doc: StoredMemberDoc): MyMember {
  return {
    id: doc.id,
    name: doc.name,
    birth_date: doc.birth_date,
    address: doc.address,
    updated_at: doc.updated_at,
  };
}

export interface FirebaseAdapterOptions {
  churchId: number;
  userId: number;
  displayName: string;
  role: DemoRole;
  driver: FirestoreDriver;
}

/**
 * 회원 내 교적 포트 (`MembersPort`) — Firestore 드라이버 기반 구현.
 * 미연결/반려 시 교인 명단 비노출, 409 CONFLICT 동시 수정 감지를 saenuree3 규격과 동일하게 보장합니다.
 */
export function createFirebaseMembersPort(options: FirebaseAdapterOptions): MembersPort {
  const { churchId, userId, displayName, driver } = options;
  const col = buildChurchCollections(churchId);
  const userDocId = String(userId);

  return {
    async readMine(): Promise<LinkState> {
      const link = await driver.getDoc<StoredUserLink>(col.userLinks, userDocId);
      if (!link || link.state !== "LINKED" || link.member_id == null) {
        if (link?.state === "PENDING" || link?.state === "REJECTED") {
          return { state: link.state };
        }
        return { state: "UNLINKED" };
      }
      const member = await driver.getDoc<StoredMemberDoc>(col.members, String(link.member_id));
      if (!member) {
        return { state: "UNLINKED" };
      }
      return { state: "LINKED", member: toMyMember(member) };
    },

    async requestLink(): Promise<void> {
      const existing = await driver.getDoc<StoredUserLink>(col.userLinks, userDocId);
      if (existing && (existing.state === "LINKED" || existing.state === "PENDING")) {
        throw new MembersApiError("CONFLICT", "이미 연결되었거나 심사 대기 중인 신청이 있습니다.", 409);
      }
      const requestId = await driver.nextNumericId("link_requests");
      const now = new Date().toISOString();
      await driver.setDoc(col.linkRequests, String(requestId), {
        request_id: requestId,
        user_id: userId,
        display_name: displayName,
        status: "PENDING",
        created_at: now,
      });
      await driver.setDoc<StoredUserLink>(col.userLinks, userDocId, {
        user_id: userId,
        state: "PENDING",
        member_id: null,
        request_id: requestId,
        display_name: displayName,
        updated_at: now,
      });
    },

    async changeMyAddress(address: string, expectedUpdatedAt: string): Promise<MyMember> {
      const link = await driver.getDoc<StoredUserLink>(col.userLinks, userDocId);
      if (!link || link.state !== "LINKED" || link.member_id == null) {
        throw new MembersApiError("FORBIDDEN", "교적 연결이 완료된 회원만 주소를 수정할 수 있습니다.", 403);
      }
      const member = await driver.getDoc<StoredMemberDoc>(col.members, String(link.member_id));
      if (!member) {
        throw new MembersApiError("NOT_FOUND", "연결된 교적 정보를 찾을 수 없습니다.", 404);
      }
      if (member.updated_at !== expectedUpdatedAt) {
        throw new MembersApiError("CONFLICT", "CONFLICT", 409);
      }
      const next: StoredMemberDoc = {
        ...member,
        address: address.trim(),
        updated_at: new Date(Math.max(Date.now(), Date.parse(member.updated_at) + 1000)).toISOString(),
      };
      await driver.setDoc(col.members, String(member.id), next);
      return toMyMember(next);
    },
  };
}

/**
 * 교적 연결 심사 포트 (`LinkReviewPort`) — Firestore 드라이버 기반 구현.
 */
export function createFirebaseLinkReviewPort(
  options: Pick<FirebaseAdapterOptions, "churchId" | "role" | "driver">,
): LinkReviewPort {
  const { churchId, role, driver } = options;
  const col = buildChurchCollections(churchId);

  function assertReviewer() {
    if (role === "MEMBER") {
      throw new MembersApiError("FORBIDDEN", "연결 심사 권한이 없습니다.", 403);
    }
  }

  return {
    async pending() {
      assertReviewer();
      const rows = await driver.listDocs<{
        request_id: number;
        user_id: number;
        display_name: string;
        status: string;
      }>(col.linkRequests);
      return rows
        .filter((r) => r.status === "PENDING")
        .map((r) => ({
          request_id: r.request_id,
          user_id: r.user_id,
          display_name: r.display_name,
        }));
    },

    async decide(requestId, decision) {
      assertReviewer();
      const req = await driver.getDoc<{
        request_id: number;
        user_id: number;
        display_name: string;
        status: string;
      }>(col.linkRequests, String(requestId));
      if (!req || req.status !== "PENDING") {
        throw new MembersApiError("CONFLICT", "이미 처리되었거나 유효하지 않은 신청입니다.", 409);
      }
      const now = new Date().toISOString();
      if (decision.approve) {
        const member = await driver.getDoc<StoredMemberDoc>(col.members, String(decision.member_id));
        if (!member) {
          throw new MembersApiError("NOT_FOUND", "대상 교인을 찾을 수 없습니다.", 404);
        }
        await driver.setDoc(col.members, String(member.id), {
          ...member,
          user_id: req.user_id,
          updated_at: now,
        });
        await driver.setDoc<StoredUserLink>(col.userLinks, String(req.user_id), {
          user_id: req.user_id,
          state: "LINKED",
          member_id: member.id,
          request_id: requestId,
          display_name: req.display_name,
          updated_at: now,
        });
        await driver.setDoc(col.linkRequests, String(requestId), {
          ...req,
          status: "APPROVED",
          member_id: member.id,
          decided_at: now,
        });
      } else {
        await driver.setDoc<StoredUserLink>(col.userLinks, String(req.user_id), {
          user_id: req.user_id,
          state: "REJECTED",
          member_id: null,
          request_id: requestId,
          display_name: req.display_name,
          updated_at: now,
        });
        await driver.setDoc(col.linkRequests, String(requestId), {
          ...req,
          status: "REJECTED",
          decided_at: now,
        });
      }
    },
  };
}

/**
 * 교적 워크스페이스 포트 (`MembersWorkspacePort`) — Firestore 드라이버 기반 뼈대.
 * 핵심 조회/등록/수정 및 권한 필터가 연결되어 있으며, 필요에 따라 출석·CSV·목양 저장 로직을 확장합니다.
 */
export function createFirebaseMembersWorkspacePort(options: FirebaseAdapterOptions): MembersWorkspacePort {
  const { churchId, userId, role, driver } = options;
  const col = buildChurchCollections(churchId);
  const canManage = role === "PASTOR" || role === "MINISTER";
  const canImport = role === "PASTOR";

  function assertManager() {
    if (!canManage) {
      throw new MembersApiError("FORBIDDEN", "교적 관리 권한이 없습니다.", 403);
    }
  }

  return {
    async listMembers(params?: ListMembersParams): Promise<MembersListResponse> {
      const all = await driver.listDocs<StoredMemberDoc>(col.members);
      const visible = canManage
        ? all
        : all.filter((m) => m.user_id === userId);
      const q = (params?.q || "").trim().toLowerCase();
      const filtered = visible.filter((m) => {
        if (params?.status && m.status !== params.status) return false;
        if (params?.position && m.position !== params.position) return false;
        if (q) {
          const hay = `${m.name} ${m.member_no} ${m.position}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const page = params?.page ?? 1;
      const pageSize = params?.page_size ?? 20;
      const start = (page - 1) * pageSize;
      const paged = filtered.slice(start, start + pageSize).map(sanitizeMemberForViewer);

      return {
        can_manage: canManage,
        can_import: canImport,
        summary: {
          total_members: visible.length,
          active_members: visible.filter((m) => m.status === "ACTIVE").length,
          newcomers: visible.filter((m) => m.status === "NEWCOMER").length,
        },
        pagination: { page, page_size: pageSize, total: filtered.length },
        members: paged,
      };
    },

    async getMemberDetail(memberId: number): Promise<MemberDetail> {
      const member = await driver.getDoc<StoredMemberDoc>(col.members, String(memberId));
      if (!member) {
        throw new MembersApiError("NOT_FOUND", "교인을 찾을 수 없습니다.", 404);
      }
      if (!canManage && member.user_id !== userId) {
        throw new MembersApiError("FORBIDDEN", "본인 교적만 열람할 수 있습니다.", 403);
      }
      return sanitizeMemberForViewer(member);
    },

    async createMember(input: CreateMemberInput): Promise<MemberDetail> {
      assertManager();
      const id = await driver.nextNumericId("members");
      const now = new Date().toISOString();
      const status = input.status || "ACTIVE";
      const created: StoredMemberDoc = {
        id,
        member_no: `M${new Date().getFullYear()}-${String(id).padStart(4, "0")}`,
        user_id: null,
        name: input.name.trim(),
        phone: input.is_minor ? "" : (input.phone || "").trim(),
        email: input.is_minor ? "" : (input.email || "").trim(),
        position: (input.position || "성도").trim(),
        status,
        status_label: status === "NEWCOMER" ? "새가족" : "재적",
        gender: input.gender || "U",
        is_minor: Boolean(input.is_minor),
        birth_date: input.birth_date ?? null,
        address: (input.address || "").trim(),
        registered_at: input.registered_at ?? now.slice(0, 10),
        note: (input.note || "").trim(),
        updated_at: now,
        households: [],
        groups: [],
        departments: [],
        histories: [],
        educations: [],
        newcomer_track: null,
      };
      await driver.setDoc(col.members, String(id), created);
      return sanitizeMemberForViewer(created);
    },

    async updateMember(memberId: number, input: UpdateMemberInput): Promise<MemberDetail> {
      assertManager();
      const current = await driver.getDoc<StoredMemberDoc>(col.members, String(memberId));
      if (!current) {
        throw new MembersApiError("NOT_FOUND", "교인을 찾을 수 없습니다.", 404);
      }
      const nextIsMinor = input.is_minor ?? current.is_minor;
      const updated: StoredMemberDoc = {
        ...current,
        ...input,
        is_minor: nextIsMinor,
        phone: nextIsMinor ? "" : (input.phone ?? current.phone),
        email: nextIsMinor ? "" : (input.email ?? current.email),
        updated_at: new Date().toISOString(),
      };
      await driver.setDoc(col.members, String(memberId), updated);
      return sanitizeMemberForViewer(updated);
    },

    async addMemberHistory(
      memberId: number,
      input: { event_type: MembershipEventType; event_date?: string; note?: string },
    ): Promise<MembershipHistoryItem> {
      assertManager();
      const current = await driver.getDoc<StoredMemberDoc>(col.members, String(memberId));
      if (!current) {
        throw new MembersApiError("NOT_FOUND", "교인을 찾을 수 없습니다.", 404);
      }
      const historyId = await driver.nextNumericId("member_histories");
      const item: MembershipHistoryItem = {
        id: historyId,
        event_type: input.event_type,
        event_type_label: input.event_type,
        event_date: input.event_date || new Date().toISOString().slice(0, 10),
        note: (input.note || "").trim(),
      };
      await driver.setDoc(col.members, String(memberId), {
        ...current,
        histories: [item, ...(current.histories || [])],
        updated_at: new Date().toISOString(),
      });
      return item;
    },

    async stageImport(_file: File): Promise<ImportBatch> {
      if (!canImport) {
        throw new MembersApiError("FORBIDDEN", "CSV 일괄 가져오기 권한이 없습니다.", 403);
      }
      throw new MembersApiError(
        "UNKNOWN",
        "Firebase 어댑터의 stageImport는 Firestore 드라이버 연결 후 구현해 주세요.",
      );
    },

    async applyImport(_batchId: number): Promise<{ created: number; skipped: number }> {
      if (!canImport) {
        throw new MembersApiError("FORBIDDEN", "CSV 반영 권한이 없습니다.", 403);
      }
      throw new MembersApiError(
        "UNKNOWN",
        "Firebase 어댑터의 applyImport는 Firestore 드라이버 연결 후 구현해 주세요.",
      );
    },

    async listAttendance(): Promise<AttendanceSessionItem[]> {
      assertManager();
      const rows = await driver.listDocs<AttendanceSessionItem & Record<string, unknown>>(col.attendanceSessions);
      return rows.map(({ _docId: _, ...rest }) => rest);
    },

    async createAttendance(input: CreateAttendanceInput): Promise<void> {
      assertManager();
      const id = await driver.nextNumericId("attendance_sessions");
      const presentCount = input.records.filter((r) => r.status === "PRESENT" || r.status === "LATE").length;
      await driver.setDoc(col.attendanceSessions, String(id), {
        id,
        title: input.title,
        event_date: input.event_date || new Date().toISOString().slice(0, 10),
        session_type: input.session_type || "WORSHIP",
        session_type_label: input.session_type || "WORSHIP",
        present_count: presentCount,
        total_count: input.records.length,
        records: input.records,
      });
    },

    async listPastoralCare(): Promise<PastoralCareItem[]> {
      assertManager();
      const rows = await driver.listDocs<PastoralCareItem & Record<string, unknown>>(col.pastoralCare);
      return rows
        .filter((item) => role === "PASTOR" || item.visibility !== "PASTOR_ONLY")
        .map(({ _docId: _, ...rest }) => rest);
    },

    async createPastoralCare(input: CreatePastoralCareInput): Promise<void> {
      assertManager();
      const member = await driver.getDoc<StoredMemberDoc>(col.members, String(input.member_id));
      if (!member) {
        throw new MembersApiError("NOT_FOUND", "교인을 찾을 수 없습니다.", 404);
      }
      const id = await driver.nextNumericId("pastoral_care");
      await driver.setDoc(col.pastoralCare, String(id), {
        id,
        member_id: input.member_id,
        member_name: member.name,
        care_type: input.care_type || "VISIT",
        care_type_label: input.care_type || "VISIT",
        visibility: input.visibility || "MINISTRY_STAFF",
        visibility_label: input.visibility || "MINISTRY_STAFF",
        event_date: input.event_date || new Date().toISOString().slice(0, 10),
        protected_note: input.protected_note.trim(),
      });
    },

    async listHouseholds(): Promise<HouseholdItem[]> {
      assertManager();
      const rows = await driver.listDocs<HouseholdItem & Record<string, unknown>>(col.households);
      return rows.map(({ _docId: _, ...rest }) => rest);
    },

    async createHousehold(input: CreateHouseholdInput): Promise<HouseholdItem> {
      assertManager();
      const id = await driver.nextNumericId("households");
      const item: HouseholdItem = {
        id,
        household_no: input.household_no || `H${new Date().getFullYear()}-${String(id).padStart(3, "0")}`,
        display_name: input.display_name.trim(),
        address: (input.address || "").trim(),
        member_count: input.member_id ? 1 : 0,
      };
      await driver.setDoc(col.households, String(id), { ...item });
      return item;
    },

    async listGroups(): Promise<ChurchGroupItem[]> {
      assertManager();
      const rows = await driver.listDocs<ChurchGroupItem & Record<string, unknown>>(col.groups);
      return rows.map(({ _docId: _, ...rest }) => rest);
    },

    async createGroup(input: CreateChurchGroupInput): Promise<ChurchGroupItem> {
      assertManager();
      const id = await driver.nextNumericId("groups");
      const groupType = input.group_type || "CELL";
      const item: ChurchGroupItem = {
        id,
        name: input.name.trim(),
        group_type: groupType,
        group_type_label: groupType,
        department_id: input.department_id ?? null,
        member_count: input.member_id ? 1 : 0,
      };
      await driver.setDoc(col.groups, String(id), { ...item });
      return item;
    },

    async getNewcomerTrack(memberId: number): Promise<NewcomerTrackItem> {
      const detail = await this.getMemberDetail(memberId);
      if (!detail.newcomer_track) {
        throw new MembersApiError("NOT_FOUND", "새가족 과정 정보가 없습니다.", 404);
      }
      return detail.newcomer_track;
    },

    async updateNewcomerTrack(
      memberId: number,
      input: { stage: NewcomerStage; notes?: string; assigned_guide_id?: number | null },
    ): Promise<NewcomerTrackItem> {
      assertManager();
      const current = await driver.getDoc<StoredMemberDoc>(col.members, String(memberId));
      if (!current) {
        throw new MembersApiError("NOT_FOUND", "교인을 찾을 수 없습니다.", 404);
      }
      const now = new Date().toISOString();
      const track: NewcomerTrackItem = {
        member_id: memberId,
        stage: input.stage,
        stage_label: input.stage,
        assigned_guide_id: input.assigned_guide_id ?? null,
        notes: (input.notes || "").trim(),
        updated_at: now,
      };
      const nextStatus = input.stage === "REGISTERED" && current.status === "NEWCOMER" ? "ACTIVE" : current.status;
      await driver.setDoc(col.members, String(memberId), {
        ...current,
        status: nextStatus,
        status_label: nextStatus === "ACTIVE" ? "재적" : current.status_label,
        newcomer_track: track,
        updated_at: now,
      });
      return track;
    },
  };
}
