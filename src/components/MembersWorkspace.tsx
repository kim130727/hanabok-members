import { useCallback, useEffect, useState } from "react";
import { Edit3, Home, Plus, Search, ShieldCheck, Upload, Users, X } from "lucide-react";
import { classifyError } from "../contracts/errors";
import type { HostContext, LinkReviewPort } from "../contracts/ports";
import type {
  AttendanceSessionItem,
  AttendanceSessionType,
  ChurchGroupItem,
  ChurchGroupType,
  GroupMemberRole,
  HouseholdItem,
  HouseholdRelation,
  ImportBatch,
  MemberDetail,
  MembershipEventType,
  MembersListResponse,
  MembersWorkspacePort,
  NewcomerStage,
  PastoralCareItem,
  PastoralCareType,
  PastoralVisibility,
} from "../contracts/workspace";
import { LinkReviewPanel } from "./LinkReviewPanel";

export interface MembersWorkspaceProps {
  api: MembersWorkspacePort;
  host?: HostContext;
  /** Display-only role labels for the header subtitle (never used for authorization). */
  roleLabels?: string[];
  /** Optional link to host's legacy profile/education management page. */
  legacyProfileUrl?: string;
  /** Optional LinkReviewPort to expose the link-review tab inside manager workspace. */
  linkReviewApi?: LinkReviewPort;
  /** Optional callback fired when a member record is created or updated. */
  onDataChanged?: () => void;
}

type SubTab = "members" | "org" | "attendance" | "pastoral" | "link-review";

const NEWCOMER_STAGES: Array<{ value: NewcomerStage; label: string }> = [
  { value: "VISITED", label: "방문" },
  { value: "EDUCATION", label: "새가족 교육" },
  { value: "REGISTERED", label: "등록 완료" },
  { value: "GROUP_ASSIGNED", label: "목장 배정" },
];

export function MembersWorkspace({
  api,
  host,
  roleLabels,
  legacyProfileUrl,
  linkReviewApi,
  onDataChanged,
}: MembersWorkspaceProps) {
  const [data, setData] = useState<MembersListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [selected, setSelected] = useState<MemberDetail | null>(null);
  const [editingDetail, setEditingDetail] = useState(false);
  const [editForm, setEditForm] = useState({
    name: "",
    phone: "",
    email: "",
    position: "",
    status: "ACTIVE",
    birth_date: "",
    address: "",
    note: "",
  });

  const [historyType, setHistoryType] = useState<MembershipEventType>("BAPTIZED");
  const [historyDate, setHistoryDate] = useState("");
  const [historyNote, setHistoryNote] = useState("");

  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPosition, setNewPosition] = useState("성도");
  const [newStatus, setNewStatus] = useState("ACTIVE");
  const [newBirthDate, setNewBirthDate] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newIsMinor, setNewIsMinor] = useState(false);

  const [stagedBatch, setStagedBatch] = useState<ImportBatch | null>(null);
  const [subTab, setSubTab] = useState<SubTab>("members");

  const [sessions, setSessions] = useState<AttendanceSessionItem[]>([]);
  const [attTitle, setAttTitle] = useState("");
  const [attType, setAttType] = useState<AttendanceSessionType>("WORSHIP");

  const [cares, setCares] = useState<PastoralCareItem[]>([]);
  const [careMemberId, setCareMemberId] = useState("");
  const [careType, setCareType] = useState<PastoralCareType>("VISIT");
  const [careVisibility, setCareVisibility] = useState<PastoralVisibility>("PASTOR_ONLY");
  const [careNote, setCareNote] = useState("");

  const [households, setHouseholds] = useState<HouseholdItem[]>([]);
  const [hhName, setHhName] = useState("");
  const [hhAddress, setHhAddress] = useState("");
  const [hhMemberId, setHhMemberId] = useState("");
  const [hhRelation, setHhRelation] = useState<HouseholdRelation>("HEAD");

  const [groups, setGroups] = useState<ChurchGroupItem[]>([]);
  const [grpName, setGrpName] = useState("");
  const [grpType, setGrpType] = useState<ChurchGroupType>("CELL");
  const [grpMemberId, setGrpMemberId] = useState("");
  const [grpRole, setGrpRole] = useState<GroupMemberRole>("MEMBER");

  const userKey = host?.user?.id ?? null;

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.listMembers({
        q: query.trim() || undefined,
        status: statusFilter || undefined,
      });
      setData(res);
    } catch (e) {
      setError(classifyError(e).message || "교적 목록을 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }, [api, query, statusFilter]);

  // Clear per-user state on user switch
  useEffect(() => {
    setSelected(null);
    setEditingDetail(false);
    setStagedBatch(null);
    setSessions([]);
    setCares([]);
    setHouseholds([]);
    setGroups([]);
    setError("");
    setNotice("");
    setSubTab("members");
  }, [api, userKey]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const loadAttendance = useCallback(async () => {
    try {
      setSessions(await api.listAttendance());
    } catch (e) {
      setError(classifyError(e).message || "출석 목록을 불러오지 못했습니다.");
    }
  }, [api]);

  const loadPastoral = useCallback(async () => {
    try {
      setCares(await api.listPastoralCare());
    } catch (e) {
      setError(classifyError(e).message || "목양 기록 열람 권한이 없거나 조회에 실패했습니다.");
    }
  }, [api]);

  const loadOrg = useCallback(async () => {
    try {
      if (api.listHouseholds) setHouseholds(await api.listHouseholds());
      if (api.listGroups) setGroups(await api.listGroups());
    } catch (e) {
      setError(classifyError(e).message || "가족/조직 목록을 불러오지 못했습니다.");
    }
  }, [api]);

  useEffect(() => {
    if (subTab === "attendance") void loadAttendance();
    if (subTab === "pastoral") void loadPastoral();
    if (subTab === "org") void loadOrg();
  }, [subTab, loadAttendance, loadPastoral, loadOrg]);

  async function openDetail(id: number) {
    setError("");
    setEditingDetail(false);
    try {
      const detail = await api.getMemberDetail(id);
      setSelected(detail);
      setEditForm({
        name: detail.name,
        phone: detail.phone,
        email: detail.email,
        position: detail.position,
        status: detail.status,
        birth_date: detail.birth_date || "",
        address: detail.address,
        note: detail.note,
      });
    } catch (e) {
      setError(classifyError(e).message || "교적 상세를 열 수 없습니다.");
    }
  }

  async function handleCreateMember(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.createMember({
        name: newName,
        phone: newPhone,
        position: newPosition,
        status: newStatus,
        birth_date: newBirthDate || null,
        address: newAddress,
        is_minor: newIsMinor,
      });
      setNewName("");
      setNewPhone("");
      setNewPosition("성도");
      setNewBirthDate("");
      setNewAddress("");
      setNewIsMinor(false);
      setShowCreate(false);
      setNotice("성도 교적이 등록되었습니다.");
      onDataChanged?.();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "교적 등록에 실패했습니다.");
    }
  }

  async function handleUpdateMember(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !api.updateMember) return;
    setError("");
    setNotice("");
    try {
      const updated = await api.updateMember(selected.id, {
        name: editForm.name,
        phone: editForm.phone,
        email: editForm.email,
        position: editForm.position,
        status: editForm.status,
        birth_date: editForm.birth_date || null,
        address: editForm.address,
        note: editForm.note,
      });
      setSelected(updated);
      setEditingDetail(false);
      setNotice("교적 정보가 수정되었습니다.");
      onDataChanged?.();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "교적 수정에 실패했습니다.");
    }
  }

  async function handleAddHistory(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !api.addMemberHistory) return;
    setError("");
    setNotice("");
    try {
      await api.addMemberHistory(selected.id, {
        event_type: historyType,
        event_date: historyDate || undefined,
        note: historyNote,
      });
      setHistoryNote("");
      setNotice("교적 이력이 추가되었습니다.");
      await openDetail(selected.id);
    } catch (err) {
      setError(classifyError(err).message || "교적 이력 등록에 실패했습니다.");
    }
  }

  async function handleUpdateNewcomerStage(stage: NewcomerStage) {
    if (!selected || !api.updateNewcomerTrack) return;
    setError("");
    setNotice("");
    try {
      await api.updateNewcomerTrack(selected.id, { stage });
      setNotice("새가족 진행 단계가 변경되었습니다.");
      onDataChanged?.();
      await loadMembers();
      await openDetail(selected.id);
    } catch (err) {
      setError(classifyError(err).message || "새가족 단계 변경에 실패했습니다.");
    }
  }

  async function handleStageImport(file: File) {
    setError("");
    setNotice("");
    try {
      const batch = await api.stageImport(file);
      setStagedBatch(batch);
      setNotice(
        `파일 스테이징 완료: 신규 ${batch.summary.valid_rows}건, 중복 ${batch.summary.duplicate_rows}건, 오류 ${batch.summary.error_rows}건`,
      );
    } catch (err) {
      setError(classifyError(err).message || "교적 파일 업로드에 실패했습니다.");
    }
  }

  async function handleApplyImport() {
    if (!stagedBatch) return;
    setError("");
    try {
      const res = await api.applyImport(stagedBatch.id);
      setNotice(`교적 반영 완료: 신규 등록 ${res.created}건, 건너뜀 ${res.skipped}건`);
      setStagedBatch(null);
      onDataChanged?.();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "교적 반영에 실패했습니다.");
    }
  }

  async function handleCreateAttendance(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.createAttendance({
        title: attTitle,
        session_type: attType,
        records: (data?.members || []).slice(0, 50).map((m) => ({ member_id: m.id, status: "PRESENT" })),
      });
      setAttTitle("");
      setNotice("출석 모임이 기록되었습니다.");
      await loadAttendance();
    } catch (err) {
      setError(classifyError(err).message || "출석 기록에 실패했습니다.");
    }
  }

  async function handleCreateCare(e: React.FormEvent) {
    e.preventDefault();
    if (!careMemberId) return;
    setError("");
    setNotice("");
    try {
      await api.createPastoralCare({
        member_id: Number(careMemberId),
        care_type: careType,
        visibility: careVisibility,
        protected_note: careNote,
      });
      setCareNote("");
      setNotice("목양 기록이 제한 열람으로 저장되었습니다.");
      await loadPastoral();
    } catch (err) {
      setError(classifyError(err).message || "목양 기록 저장에 실패했습니다.");
    }
  }

  async function handleCreateHousehold(e: React.FormEvent) {
    e.preventDefault();
    if (!api.createHousehold) return;
    setError("");
    setNotice("");
    try {
      await api.createHousehold({
        display_name: hhName,
        address: hhAddress,
        member_id: hhMemberId ? Number(hhMemberId) : undefined,
        relation: hhRelation,
      });
      setHhName("");
      setHhAddress("");
      setHhMemberId("");
      setNotice("가정(세대)이 등록되었습니다.");
      await loadOrg();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "가정 등록에 실패했습니다.");
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!api.createGroup) return;
    setError("");
    setNotice("");
    try {
      await api.createGroup({
        name: grpName,
        group_type: grpType,
        member_id: grpMemberId ? Number(grpMemberId) : undefined,
        role: grpRole,
      });
      setGrpName("");
      setGrpMemberId("");
      setNotice("목장/조직이 등록되었습니다.");
      await loadOrg();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "목장/조직 등록에 실패했습니다.");
    }
  }

  const tabs: Array<[SubTab, string]> = [
    ["members", "교적 · 가족 · 조직"],
    ...(api.listHouseholds || api.listGroups ? ([["org", "세대 · 목장 관리"]] as Array<[SubTab, string]>) : []),
    ["attendance", "출석 관리"],
    ["pastoral", "목양 · 심방 (제한)"],
    ...(linkReviewApi && data?.can_manage ? ([["link-review", "계정 연결 심사"]] as Array<[SubTab, string]>) : []),
  ];

  return (
    <div className="hanabok-members space-y-6">
      <section className="hm-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-600" />
            <div>
              <h1 className="text-xl font-bold text-slate-900">교적관리 · 회원 및 조직 (Hanabok Members)</h1>
              <p className="text-xs text-slate-500">
                {host?.church?.name ? `${host.church.name} · ` : ""}
                현재 로그인: {host?.user?.display_name ?? "-"}
                {roleLabels && roleLabels.length > 0 ? ` (${roleLabels.join(", ")})` : ""}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {legacyProfileUrl && (
              <a href={legacyProfileUrl} className="text-sm text-indigo-600 hover:underline px-2 py-1">
                기존 회원/교육 관리 →
              </a>
            )}
            {data?.can_manage && (
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="hm-btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-sm"
              >
                <Plus className="w-4 h-4" /> 성도 등록
              </button>
            )}
            {data?.can_import && (
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="w-4 h-4" /> CSV/XLSX 가져오기
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleStageImport(f);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            )}
          </div>
        </div>

        {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 text-rose-700 text-sm">{error}</div>}
        {notice && <div role="status" className="p-3 rounded-xl bg-emerald-50 text-emerald-700 text-sm">{notice}</div>}

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setError("");
                setSubTab(key);
              }}
              className={`px-3 py-1.5 rounded-xl text-sm font-medium ${
                subTab === key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              {key === "link-review" && <ShieldCheck className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />}
              {label}
            </button>
          ))}
        </div>

        {subTab === "link-review" && linkReviewApi && (
          <LinkReviewPanel
            api={linkReviewApi}
            candidates={(data?.members || []).filter((m) => !m.user_id).map((m) => ({
              id: m.id,
              member_no: m.member_no,
              name: m.name,
            }))}
            onDecided={() => {
              onDataChanged?.();
              void loadMembers();
            }}
          />
        )}

        {subTab === "org" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <Home className="w-4 h-4 text-indigo-600" />
                가정(세대) 관리 ({households.length})
              </div>
              {data?.can_manage && api.createHousehold && (
                <form onSubmit={(e) => void handleCreateHousehold(e)} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      required
                      value={hhName}
                      onChange={(e) => setHhName(e.target.value)}
                      placeholder="가정명 (예: 김성도 가정) *"
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                    <input
                      value={hhAddress}
                      onChange={(e) => setHhAddress(e.target.value)}
                      placeholder="세대 주소"
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={hhMemberId}
                      onChange={(e) => setHhMemberId(e.target.value)}
                      className="flex-1 min-w-[140px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value="">연결할 성도 (선택)</option>
                      {(data?.members || []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.member_no})
                        </option>
                      ))}
                    </select>
                    <select
                      value={hhRelation}
                      onChange={(e) => setHhRelation(e.target.value as HouseholdRelation)}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value="HEAD">세대주</option>
                      <option value="SPOUSE">배우자</option>
                      <option value="CHILD">자녀</option>
                      <option value="PARENT">부모</option>
                      <option value="GUARDIAN">보호자</option>
                      <option value="OTHER">기타</option>
                    </select>
                    <button type="submit" className="hm-btn-primary px-3 py-2 text-sm">
                      가정 추가
                    </button>
                  </div>
                </form>
              )}
              <div className="space-y-2">
                {households.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4 text-center">등록된 가정이 없습니다.</p>
                ) : (
                  households.map((hh) => (
                    <div key={hh.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm">
                      <div>
                        <span className="font-semibold text-slate-900">{hh.display_name}</span>{" "}
                        <span className="font-mono text-xs text-slate-500">({hh.household_no})</span>
                      </div>
                      <span className="text-xs font-semibold text-indigo-700">{hh.member_count}명</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center gap-2 font-semibold text-slate-800">
                <Users className="w-4 h-4 text-indigo-600" />
                목장 · 교구 · 사역팀 ({groups.length})
              </div>
              {data?.can_manage && api.createGroup && (
                <form onSubmit={(e) => void handleCreateGroup(e)} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      required
                      value={grpName}
                      onChange={(e) => setGrpName(e.target.value)}
                      placeholder="그룹명 (예: 은혜 1목장) *"
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                    <select
                      value={grpType}
                      onChange={(e) => setGrpType(e.target.value as ChurchGroupType)}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value="CELL">목장/순</option>
                      <option value="PARISH">교구</option>
                      <option value="TEAM">사역팀</option>
                      <option value="CLASS">양육반</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <select
                      value={grpMemberId}
                      onChange={(e) => setGrpMemberId(e.target.value)}
                      className="flex-1 min-w-[140px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value="">배정할 성도 (선택)</option>
                      {(data?.members || []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.member_no})
                        </option>
                      ))}
                    </select>
                    <select
                      value={grpRole}
                      onChange={(e) => setGrpRole(e.target.value as GroupMemberRole)}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    >
                      <option value="LEADER">목자/리더</option>
                      <option value="SUB_LEADER">부리더</option>
                      <option value="MEMBER">구성원</option>
                    </select>
                    <button type="submit" className="hm-btn-primary px-3 py-2 text-sm">
                      그룹 추가
                    </button>
                  </div>
                </form>
              )}
              <div className="space-y-2">
                {groups.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4 text-center">등록된 목장/그룹이 없습니다.</p>
                ) : (
                  groups.map((g) => (
                    <div key={g.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm">
                      <div>
                        <span className="hm-badge mr-2">{g.group_type_label}</span>
                        <span className="font-semibold text-slate-900">{g.name}</span>
                      </div>
                      <span className="text-xs font-semibold text-indigo-700">{g.member_count}명</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {subTab === "attendance" && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleCreateAttendance(e)} className="flex flex-wrap gap-2">
              <input
                required
                value={attTitle}
                onChange={(e) => setAttTitle(e.target.value)}
                placeholder="출석 모임명 (예: 주일 2부 예배)"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <select
                value={attType}
                onChange={(e) => setAttType(e.target.value as AttendanceSessionType)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="WORSHIP">예배</option>
                <option value="CELL">목장</option>
                <option value="EDUCATION">교육</option>
              </select>
              <button type="submit" className="hm-btn-primary px-4 py-2 text-sm">
                출석 일괄 생성
              </button>
            </form>
            <div className="space-y-2">
              {sessions.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">기록된 출석 모임이 없습니다.</p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-sm"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{s.title}</span>{" "}
                      <span className="text-xs text-slate-500">
                        ({s.event_date} · {s.session_type_label})
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-indigo-700">
                      출석 {s.present_count} / {s.total_count}명
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === "pastoral" && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleCreateCare(e)} className="grid grid-cols-1 sm:grid-cols-6 gap-2">
              <select
                required
                value={careMemberId}
                onChange={(e) => setCareMemberId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">대상 성도 선택 *</option>
                {(data?.members || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.member_no})
                  </option>
                ))}
              </select>
              <select
                value={careType}
                onChange={(e) => setCareType(e.target.value as PastoralCareType)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="VISIT">심방</option>
                <option value="COUNSELING">상담</option>
                <option value="PRAYER">기도제목</option>
              </select>
              <select
                value={careVisibility}
                onChange={(e) => setCareVisibility(e.target.value as PastoralVisibility)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="PASTOR_ONLY">담임/목회자 전용</option>
                <option value="ASSIGNED_ONLY">담당 교역자 전용</option>
                <option value="MINISTRY_STAFF">사역자 공유</option>
              </select>
              <input
                required
                value={careNote}
                onChange={(e) => setCareNote(e.target.value)}
                placeholder="심방/기도제목 기록 (제한 열람) *"
                className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
              <button type="submit" className="hm-btn-primary px-4 py-2 text-sm">
                제한 기록 저장
              </button>
            </form>
            <div className="space-y-2">
              {cares.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">열람 가능한 목양 기록이 없습니다.</p>
              ) : (
                cares.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl border border-slate-200 text-sm space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">
                        {c.member_name} · {c.care_type_label}
                      </span>
                      <span className="text-xs text-slate-500">
                        {c.event_date} · {c.visibility_label}
                      </span>
                    </div>
                    <p className="text-slate-700">{c.protected_note}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {subTab === "members" && (
          <>
            {stagedBatch && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <strong>가져오기 검토 대기:</strong> {stagedBatch.filename} · 전체 {stagedBatch.summary.total_rows}행 / 신규{" "}
                    {stagedBatch.summary.valid_rows} / 중복 {stagedBatch.summary.duplicate_rows} / 오류{" "}
                    {stagedBatch.summary.error_rows}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleApplyImport()}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-700"
                    >
                      유효 행 반영
                    </button>
                    <button
                      type="button"
                      onClick={() => setStagedBatch(null)}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800"
                    >
                      닫기
                    </button>
                  </div>
                </div>
                {stagedBatch.rows && stagedBatch.rows.length > 0 && (
                  <div className="max-h-40 overflow-y-auto text-xs bg-white rounded-lg border border-amber-200 divide-y divide-amber-100">
                    {stagedBatch.rows.slice(0, 10).map((r) => (
                      <div key={r.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                        <span>
                          행 {r.row_number}: <strong>{r.name || "(성명 없음)"}</strong>{" "}
                          {r.member_no ? `(${r.member_no})` : ""}
                        </span>
                        <span className="text-slate-600">
                          {r.errors.length > 0
                            ? `오류: ${r.errors.join(", ")}`
                            : r.duplicate_member_id
                              ? `중복 (교인 #${r.duplicate_member_id})`
                              : "신규 등록 예정"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {data?.can_manage && data.summary && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  ["전체 교적", data.summary.total_members ?? 0],
                  ["재적", data.summary.active_members ?? 0],
                  ["새가족", data.summary.newcomers ?? 0],
                  ["가정(세대)", data.summary.households ?? 0],
                  ["목장/그룹", data.summary.groups ?? 0],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-indigo-200 transition-colors"
                  >
                    <div className="text-xs font-medium text-slate-500">{label}</div>
                    <div className="text-xl font-bold text-indigo-900 mt-0.5 tabular-nums">{val}</div>
                  </div>
                ))}
              </div>
            )}

            {showCreate && (
              <form
                onSubmit={(e) => void handleCreateMember(e)}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <input
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="성명 *"
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                  <input
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="연락처"
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                  <input
                    value={newPosition}
                    onChange={(e) => setNewPosition(e.target.value)}
                    placeholder="직분 (성도/집사 등)"
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    <option value="ACTIVE">재적</option>
                    <option value="NEWCOMER">새가족</option>
                    <option value="DORMANT">휴면</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
                  <input
                    type="date"
                    value={newBirthDate}
                    onChange={(e) => setNewBirthDate(e.target.value)}
                    aria-label="생년월일"
                    className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                  <input
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    placeholder="개인 주소"
                    className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                      <input type="checkbox" checked={newIsMinor} onChange={(e) => setNewIsMinor(e.target.checked)} />
                      아동
                    </label>
                    <button type="submit" className="hm-btn-primary px-3 py-2 text-sm">
                      저장
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="성명, 교적번호, 직분 검색..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="">전체 상태</option>
                <option value="ACTIVE">재적</option>
                <option value="NEWCOMER">새가족</option>
                <option value="DORMANT">휴면</option>
                <option value="TRANSFERRED">이명</option>
              </select>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-600">
                    <th className="py-2.5 pl-3.5 pr-3">교적번호</th>
                    <th className="py-2.5 pr-3">성명</th>
                    <th className="py-2.5 pr-3">직분</th>
                    <th className="py-2.5 pr-3">상태</th>
                    <th className="py-2.5 pr-3">연락처</th>
                    <th className="py-2.5 pr-3">계정 연결</th>
                    <th className="py-2.5 pr-3.5">등록일</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        불러오는 중...
                      </td>
                    </tr>
                  ) : !data || data.members.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-500">
                        표시할 교적 정보가 없습니다.
                      </td>
                    </tr>
                  ) : (
                    data.members.map((m) => (
                      <tr
                        key={m.id}
                        onClick={() => void openDetail(m.id)}
                        className="border-b border-slate-100 last:border-b-0 hover:bg-indigo-50/50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 pl-3.5 pr-3 font-mono text-xs text-slate-600">{m.member_no}</td>
                        <td className="py-2.5 pr-3 font-semibold text-slate-900">
                          {m.name} {m.is_minor && <span className="text-xs font-medium text-amber-700">(아동)</span>}
                        </td>
                        <td className="py-2.5 pr-3 text-slate-700">{m.position}</td>
                        <td className="py-2.5 pr-3">
                          <span className="hm-badge">{m.status_label}</span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">{m.is_minor ? "보호됨" : m.phone || "-"}</td>
                        <td className="py-2.5 pr-3 text-xs text-slate-500">
                          {m.user_id ? `계정 #${m.user_id}` : "미연결"}
                        </td>
                        <td className="py-2.5 pr-3.5 text-slate-500">{m.registered_at || "-"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {selected && (
        <section className="hm-card-accent p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                개인 교적카드 — {selected.name} ({selected.member_no})
              </h2>
              <p className="text-xs text-slate-500">
                교인 #{selected.id} · 직분: {selected.position} · 상태: {selected.status_label} · 등록일:{" "}
                {selected.registered_at || "-"}
                {selected.user_id ? ` · 연결 계정 #${selected.user_id}` : " · 로그인 계정 미연결"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {data?.can_manage && api.updateMember && (
                <button
                  type="button"
                  onClick={() => setEditingDetail((v) => !v)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {editingDetail ? "수정 닫기" : "정보 수정"}
                </button>
              )}
              <button
                type="button"
                aria-label="개인 교적카드 닫기"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 transition-colors"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {editingDetail ? (
            <form onSubmit={(e) => void handleUpdateMember(e)} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">성명 *</span>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">직분</span>
                  <input
                    value={editForm.position}
                    onChange={(e) => setEditForm((f) => ({ ...f, position: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">교적 상태</span>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="ACTIVE">재적</option>
                    <option value="NEWCOMER">새가족</option>
                    <option value="DORMANT">휴면</option>
                    <option value="TRANSFERRED">이명</option>
                    <option value="DECEASED">소천</option>
                    <option value="WITHDRAWN">탈퇴</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">연락처</span>
                  <input
                    value={editForm.phone}
                    onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">생년월일</span>
                  <input
                    type="date"
                    value={editForm.birth_date}
                    onChange={(e) => setEditForm((f) => ({ ...f, birth_date: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-500">이메일</span>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">개인 주소</span>
                <input
                  value={editForm.address}
                  onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-slate-500">비고 (관리자 메모)</span>
                <input
                  value={editForm.note}
                  onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white"
                />
              </label>
              <div className="flex items-center gap-2">
                <button type="submit" className="hm-btn-primary px-4 py-1.5 text-sm">
                  수정 저장
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDetail(false)}
                  className="px-3 py-1.5 rounded-xl border border-slate-300 text-sm text-slate-700"
                >
                  취소
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <div>
                <span className="text-xs text-slate-500 block">생년월일</span>
                <span className="font-medium">{selected.birth_date || "미등록"}</span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">연락처 / 이메일</span>
                <span className="font-medium">
                  {selected.is_minor ? "아동 정보 보호됨" : `${selected.phone || "-"} / ${selected.email || "-"}`}
                </span>
              </div>
              <div>
                <span className="text-xs text-slate-500 block">개인 주소</span>
                <span className="font-medium">{selected.address || "미등록"}</span>
              </div>
            </div>
          )}

          {data?.can_manage && api.updateNewcomerTrack && (selected.status === "NEWCOMER" || selected.newcomer_track) && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <strong className="text-amber-900">새가족 단계:</strong>{" "}
                <span className="text-amber-800">{selected.newcomer_track?.stage_label ?? "방문"}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {NEWCOMER_STAGES.map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => void handleUpdateNewcomerStage(st.value)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium ${
                      selected.newcomer_track?.stage === st.value
                        ? "bg-amber-700 text-white"
                        : "bg-white border border-amber-300 text-amber-900 hover:bg-amber-100"
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div className="p-3 rounded-xl bg-slate-50">
              <div className="font-semibold text-slate-700 mb-1">가족/세대</div>
              {selected.households.length === 0
                ? "미등록"
                : selected.households.map((h) => (
                    <div key={h.id}>
                      {h.display_name} ({h.relation_label})
                    </div>
                  ))}
            </div>
            <div className="p-3 rounded-xl bg-slate-50">
              <div className="font-semibold text-slate-700 mb-1">목장/그룹</div>
              {selected.groups.length === 0
                ? "미배정"
                : selected.groups.map((g) => (
                    <div key={g.id}>
                      {g.group_name} ({g.role_label})
                    </div>
                  ))}
            </div>
            <div className="p-3 rounded-xl bg-slate-50">
              <div className="font-semibold text-slate-700 mb-1">부서 · 양육 이력</div>
              {selected.departments.length === 0 && (!selected.educations || selected.educations.length === 0) ? (
                <span className="text-slate-500">이력 없음</span>
              ) : (
                <div className="space-y-1 text-xs">
                  {selected.departments.map((d) => (
                    <div key={d.id}>
                      [부서] {d.department_name} ({d.role})
                    </div>
                  ))}
                  {selected.educations?.map((ed) => (
                    <div key={ed.id}>
                      [양육] {ed.program_name} · {ed.status} {ed.completed_date ? `(${ed.completed_date})` : ""}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="p-3 rounded-xl bg-slate-50 space-y-2">
              <div className="font-semibold text-slate-700">최근 교적 이력</div>
              {selected.histories.length === 0 ? (
                <div className="text-slate-500">이력 없음</div>
              ) : (
                selected.histories.slice(0, 5).map((h) => (
                  <div key={h.id} className="text-xs text-slate-600">
                    {h.event_date} · {h.event_type_label} {h.note ? `(${h.note})` : ""}
                  </div>
                ))
              )}
              {data?.can_manage && api.addMemberHistory && (
                <form onSubmit={(e) => void handleAddHistory(e)} className="pt-2 border-t border-slate-200 space-y-1.5">
                  <div className="flex gap-1">
                    <select
                      value={historyType}
                      onChange={(e) => setHistoryType(e.target.value as MembershipEventType)}
                      className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                    >
                      <option value="BAPTIZED">세례/침례</option>
                      <option value="CONFIRMED">입교</option>
                      <option value="POSITION_CHANGED">직분 변경</option>
                      <option value="TRANSFERRED_IN">전입</option>
                      <option value="TRANSFERRED_OUT">이명</option>
                    </select>
                    <input
                      type="date"
                      value={historyDate}
                      onChange={(e) => setHistoryDate(e.target.value)}
                      className="px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  <div className="flex gap-1">
                    <input
                      value={historyNote}
                      onChange={(e) => setHistoryNote(e.target.value)}
                      placeholder="이력 메모"
                      className="flex-1 px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                    />
                    <button type="submit" className="px-2.5 py-1 rounded bg-indigo-600 text-white text-xs font-medium">
                      추가
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default MembersWorkspace;
