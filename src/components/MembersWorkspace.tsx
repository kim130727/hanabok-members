import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Briefcase,
  CalendarCheck,
  Edit3,
  FolderTree,
  GraduationCap,
  Home,
  Inbox,
  Layers,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Tag,
  Upload,
  Users,
  X,
} from "lucide-react";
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
  /** Display-only role labels (never used for authorization). */
  roleLabels?: string[];
  /** Optional link to host's legacy profile/education management page. */
  legacyProfileUrl?: string;
  /** Optional LinkReviewPort to expose the link-review tab inside manager workspace. */
  linkReviewApi?: LinkReviewPort;
  /** Optional callback fired when a member record is created or updated. */
  onDataChanged?: () => void;
}

type MainCategory = "members" | "attendance" | "pastoral" | "education" | "stats" | "link-review";
type RailFilter = "all" | "org" | "unclassified" | "mygroup";

const NEWCOMER_STAGES: Array<{ value: NewcomerStage; label: string }> = [
  { value: "VISITED", label: "방문" },
  { value: "EDUCATION", label: "새가족 교육" },
  { value: "REGISTERED", label: "등록 완료" },
  { value: "GROUP_ASSIGNED", label: "목장 배정" },
];

const GENDER_LABELS: Record<string, string> = {
  M: "남",
  F: "여",
  U: "-",
};

export function MembersWorkspace({
  api,
  host,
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

  const [category, setCategory] = useState<MainCategory>("members");
  const [rail, setRail] = useState<RailFilter>("all");
  const [showOrgManage, setShowOrgManage] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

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

  const loadOrg = useCallback(async () => {
    try {
      if (api.listHouseholds) setHouseholds(await api.listHouseholds());
      if (api.listGroups) setGroups(await api.listGroups());
    } catch {
      // Ignore optional org endpoints if unauthorized
    }
  }, [api]);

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
      setError(classifyError(e).message || "목양 기록 열람 권한이 없습니다.");
    }
  }, [api]);

  useEffect(() => {
    setSelected(null);
    setEditingDetail(false);
    setStagedBatch(null);
    setSelectedIds([]);
    setSessions([]);
    setCares([]);
    setHouseholds([]);
    setGroups([]);
    setError("");
    setNotice("");
    setCategory("members");
    setRail("all");
  }, [api, userKey]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    void loadOrg();
  }, [loadOrg]);

  useEffect(() => {
    if (category === "attendance" || category === "stats") void loadAttendance();
    if (category === "pastoral") void loadPastoral();
  }, [category, loadAttendance, loadPastoral]);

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
      setNotice("성도가 등록되었습니다.");
      onDataChanged?.();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "등록에 실패했습니다.");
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
      setNotice("수정되었습니다.");
      onDataChanged?.();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "수정에 실패했습니다.");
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
      setNotice("이력이 추가되었습니다.");
      await openDetail(selected.id);
    } catch (err) {
      setError(classifyError(err).message || "이력 등록에 실패했습니다.");
    }
  }

  async function handleUpdateNewcomerStage(stage: NewcomerStage) {
    if (!selected || !api.updateNewcomerTrack) return;
    setError("");
    setNotice("");
    try {
      await api.updateNewcomerTrack(selected.id, { stage });
      setNotice("새가족 단계가 변경되었습니다.");
      onDataChanged?.();
      await loadMembers();
      await openDetail(selected.id);
    } catch (err) {
      setError(classifyError(err).message || "단계 변경에 실패했습니다.");
    }
  }

  async function handleStageImport(file: File) {
    setError("");
    setNotice("");
    try {
      const batch = await api.stageImport(file);
      setStagedBatch(batch);
      setNotice(
        `가져오기 준비: 신규 ${batch.summary.valid_rows} · 중복 ${batch.summary.duplicate_rows} · 오류 ${batch.summary.error_rows}`,
      );
    } catch (err) {
      setError(classifyError(err).message || "파일 업로드에 실패했습니다.");
    }
  }

  async function handleApplyImport() {
    if (!stagedBatch) return;
    setError("");
    try {
      const res = await api.applyImport(stagedBatch.id);
      setNotice(`반영 완료: 신규 ${res.created}건, 건너뜀 ${res.skipped}건`);
      setStagedBatch(null);
      onDataChanged?.();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "반영에 실패했습니다.");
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
      setNotice("출석이 등록되었습니다.");
      await loadAttendance();
    } catch (err) {
      setError(classifyError(err).message || "출석 등록에 실패했습니다.");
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
      setNotice("심방/사역 기록이 저장되었습니다.");
      await loadPastoral();
    } catch (err) {
      setError(classifyError(err).message || "저장에 실패했습니다.");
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
      setNotice("가정이 추가되었습니다.");
      await loadOrg();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "가정 추가에 실패했습니다.");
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
      setNotice("그룹이 추가되었습니다.");
      await loadOrg();
      await loadMembers();
    } catch (err) {
      setError(classifyError(err).message || "그룹 추가에 실패했습니다.");
    }
  }

  const displayedMembers = useMemo(() => {
    const list = data?.members ?? [];
    if (rail === "unclassified") {
      return list.filter((m) => !m.user_id || m.status === "NEWCOMER");
    }
    return list;
  }, [data?.members, rail]);

  const allChecked =
    displayedMembers.length > 0 && displayedMembers.every((m) => selectedIds.includes(m.id));

  function toggleAll() {
    if (allChecked) {
      setSelectedIds([]);
    } else {
      setSelectedIds(displayedMembers.map((m) => m.id));
    }
  }

  function toggleOne(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  const mainCategories: Array<{ key: MainCategory; label: string; icon: typeof Users }> = [
    { key: "members", label: "성도관리", icon: Users },
    { key: "attendance", label: "출석/기도", icon: CalendarCheck },
    { key: "pastoral", label: "심방/사역", icon: Briefcase },
    { key: "education", label: "교육관리", icon: GraduationCap },
    { key: "stats", label: "통계", icon: BarChart3 },
    ...(linkReviewApi && data?.can_manage
      ? [{ key: "link-review" as MainCategory, label: "연결심사", icon: ShieldCheck }]
      : []),
  ];

  const totalMembers = data?.summary?.total_members ?? data?.members.length ?? 0;
  const activeMembers = data?.summary?.active_members ?? 0;
  const newcomerCount = data?.summary?.newcomers ?? 0;
  const otherCount = Math.max(0, totalMembers - activeMembers - newcomerCount);
  const householdCount = data?.summary?.households ?? households.length;
  const groupCount = data?.summary?.groups ?? groups.length;
  const unlinkedCount = (data?.members ?? []).filter((m) => !m.user_id).length;

  return (
    <div className="hanabok-members space-y-4">
      <div className="hm-card overflow-hidden">
        {/* Top ChMS Category Bar — Hanabok Deep Navy + Royal Blue active tab */}
        <div className="bg-[#0D386E] text-white flex flex-wrap items-center justify-between border-b border-[#1A75D2]/40">
          <div className="flex items-stretch overflow-x-auto">
            {mainCategories.map(({ key, label, icon: Icon }) => {
              const active = category === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setError("");
                    setCategory(key);
                  }}
                  className={`flex flex-col items-center justify-center gap-1 px-4 py-2.5 min-w-[76px] text-xs font-semibold transition-colors border-r border-white/10 ${
                    active
                      ? "bg-[#1A75D2] text-white"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {legacyProfileUrl && (
            <a
              href={legacyProfileUrl}
              className="px-3 py-2 text-xs text-white/80 hover:text-white hover:underline"
            >
              기존 관리 →
            </a>
          )}
        </div>

        {(error || notice) && (
          <div className="px-4 pt-3 space-y-2">
            {error && (
              <div role="alert" className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {error}
              </div>
            )}
            {notice && (
              <div role="status" className="px-3 py-2 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs">
                {notice}
              </div>
            )}
          </div>
        )}

        {/* 1. 성도관리 (Left 2-Tier Sidebar + Status Tabs + Toolbar + Dense Table) */}
        {category === "members" && (
          <div className="flex flex-col md:flex-row min-h-[540px]">
            {/* Left Icon Rail */}
            <aside
              aria-label="분류 메뉴"
              className="md:w-16 bg-slate-100 border-b md:border-b-0 md:border-r border-slate-200 flex md:flex-col shrink-0"
            >
              {[
                { key: "all" as RailFilter, label: "전체", icon: Layers },
                { key: "org" as RailFilter, label: "위원회", icon: FolderTree },
                { key: "unclassified" as RailFilter, label: "미분류", icon: Inbox },
                { key: "mygroup" as RailFilter, label: "마이그룹", icon: Tag },
              ].map(({ key, label, icon: Icon }) => {
                const active = rail === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setRail(key);
                      if (key === "all") setStatusFilter("");
                    }}
                    className={`flex-1 md:flex-none flex flex-col items-center justify-center gap-1 py-3 px-2 text-[11px] font-semibold transition-colors border-r md:border-r-0 md:border-b border-slate-200 ${
                      active
                        ? "bg-white text-[#1A75D2] shadow-xs"
                        : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-900"
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </aside>

            {/* Tree Panel */}
            <aside
              aria-label="조직 트리"
              className="md:w-52 bg-slate-50/70 border-b md:border-b-0 md:border-r border-slate-200 flex flex-col shrink-0 text-xs"
            >
              <div className="px-3 py-2.5 border-b border-slate-200 flex items-center justify-between bg-white">
                <span className="font-bold text-slate-800">2026</span>
                {data?.can_manage && (api.createHousehold || api.createGroup) && (
                  <button
                    type="button"
                    onClick={() => setShowOrgManage((v) => !v)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                      showOrgManage
                        ? "bg-[#1A75D2] text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <Settings className="w-3 h-3" aria-hidden="true" />
                    관리
                  </button>
                )}
              </div>

              <div className="p-2.5 space-y-3 overflow-y-auto flex-1">
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      setRail("all");
                      setStatusFilter("");
                    }}
                    className={`w-full text-left px-2 py-1.5 rounded font-semibold flex items-center justify-between ${
                      rail === "all" && !statusFilter
                        ? "bg-indigo-50 text-[#0D386E]"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span>전체</span>
                    <span className="text-slate-500 tabular-nums">({totalMembers})</span>
                  </button>
                </div>

                {(rail === "all" || rail === "org" || rail === "mygroup") && (
                  <div className="space-y-1">
                    <div className="px-2 text-[11px] font-bold text-slate-500 flex items-center justify-between">
                      <span>위원회 · 목장</span>
                      <span>({groupCount})</span>
                    </div>
                    {groups.length === 0 ? (
                      <div className="px-2 py-1 text-slate-400">없음</div>
                    ) : (
                      <ul className="space-y-0.5 pl-2 border-l border-slate-200 ml-2">
                        {groups.map((g) => (
                          <li
                            key={g.id}
                            className="px-2 py-1 rounded text-slate-700 hover:bg-slate-100 flex items-center justify-between"
                          >
                            <span className="truncate">{g.name}</span>
                            <span className="text-slate-400 tabular-nums">({g.member_count})</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {(rail === "all" || rail === "org") && (
                  <div className="space-y-1">
                    <div className="px-2 text-[11px] font-bold text-slate-500 flex items-center justify-between">
                      <span>가정 · 세대</span>
                      <span>({householdCount})</span>
                    </div>
                    {households.length === 0 ? (
                      <div className="px-2 py-1 text-slate-400">없음</div>
                    ) : (
                      <ul className="space-y-0.5 pl-2 border-l border-slate-200 ml-2">
                        {households.map((hh) => (
                          <li
                            key={hh.id}
                            className="px-2 py-1 rounded text-slate-700 hover:bg-slate-100 flex items-center justify-between"
                          >
                            <span className="truncate">{hh.display_name}</span>
                            <span className="text-slate-400 tabular-nums">({hh.member_count})</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="px-2 text-[11px] font-bold text-slate-500">미분류 · 계정</div>
                  <button
                    type="button"
                    onClick={() => setRail("unclassified")}
                    className={`w-full text-left px-2 py-1 rounded flex items-center justify-between ${
                      rail === "unclassified"
                        ? "bg-indigo-50 text-[#0D386E] font-semibold"
                        : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <span>미연결/새가족</span>
                    <span className="text-slate-400 tabular-nums">({unlinkedCount})</span>
                  </button>
                </div>
              </div>
            </aside>

            {/* Right Main Panel */}
            <div className="flex-1 min-w-0 flex flex-col">
              {/* Status Filter Tabs (like 전체보기 78 | 일반재적 | 새가족 | 휴면/이명) */}
              <div className="px-4 pt-3 border-b border-slate-200 bg-slate-50/50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 -mb-px">
                  {[
                    { value: "", label: "전체보기", count: totalMembers },
                    { value: "ACTIVE", label: "일반재적", count: activeMembers },
                    { value: "NEWCOMER", label: "새가족", count: newcomerCount },
                    { value: "DORMANT", label: "휴면", count: otherCount },
                  ].map((tab) => {
                    const active = statusFilter === tab.value;
                    return (
                      <button
                        key={tab.label}
                        type="button"
                        onClick={() => setStatusFilter(tab.value)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-t-md border transition-colors ${
                          active
                            ? "bg-white text-[#0D386E] border-slate-200 border-b-white"
                            : "bg-transparent text-slate-600 border-transparent hover:text-slate-900"
                        }`}
                      >
                        <span>{tab.label}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                            active ? "bg-[#1A75D2] text-white" : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {data?.can_import && (
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 mb-1.5 rounded border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    엑셀/CSV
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

              {/* Compact Action Toolbar */}
              <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="px-2.5 py-1 rounded bg-[#1A75D2] text-white font-bold tabular-nums">
                    {displayedMembers.length}명
                  </span>
                  <span className="px-2.5 py-1 rounded bg-slate-100 border border-slate-200 text-slate-700 font-semibold tabular-nums">
                    {householdCount} 세대
                  </span>
                  {selectedIds.length > 0 && (
                    <span className="px-2 py-1 rounded bg-indigo-50 text-[#0D386E] font-semibold">
                      선택 {selectedIds.length}명
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" aria-hidden="true" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="이름검색"
                      className="w-36 sm:w-44 pl-8 pr-2.5 py-1.5 rounded border border-slate-300 text-xs bg-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setCategory("pastoral")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#0D386E] text-white text-xs font-semibold hover:bg-[#092952] transition-colors"
                  >
                    <Briefcase className="w-3.5 h-3.5" aria-hidden="true" />
                    심방입력
                  </button>
                  {data?.can_manage && (
                    <button
                      type="button"
                      onClick={() => setShowCreate((v) => !v)}
                      className="hm-btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      등록
                    </button>
                  )}
                </div>
              </div>

              {/* Inline Organization Manager (when tree '관리' clicked) */}
              {showOrgManage && data?.can_manage && (
                <div className="p-3 bg-slate-50 border-b border-slate-200 grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
                  {api.createHousehold && (
                    <form onSubmit={(e) => void handleCreateHousehold(e)} className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                      <div className="font-bold text-slate-800 flex items-center gap-1">
                        <Home className="w-3.5 h-3.5 text-[#1A75D2]" aria-hidden="true" />
                        가정(세대) 추가
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          required
                          value={hhName}
                          onChange={(e) => setHhName(e.target.value)}
                          placeholder="가정명 *"
                          className="px-2 py-1.5 rounded border border-slate-300"
                        />
                        <input
                          value={hhAddress}
                          onChange={(e) => setHhAddress(e.target.value)}
                          placeholder="세대 주소"
                          className="px-2 py-1.5 rounded border border-slate-300"
                        />
                      </div>
                      <div className="flex gap-1.5">
                        <select
                          value={hhMemberId}
                          onChange={(e) => setHhMemberId(e.target.value)}
                          className="flex-1 px-2 py-1.5 rounded border border-slate-300"
                        >
                          <option value="">성도 연결 (선택)</option>
                          {(data?.members || []).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.member_no})
                            </option>
                          ))}
                        </select>
                        <select
                          value={hhRelation}
                          onChange={(e) => setHhRelation(e.target.value as HouseholdRelation)}
                          className="px-2 py-1.5 rounded border border-slate-300"
                        >
                          <option value="HEAD">세대주</option>
                          <option value="SPOUSE">배우자</option>
                          <option value="CHILD">자녀</option>
                          <option value="PARENT">부모</option>
                          <option value="GUARDIAN">보호자</option>
                          <option value="OTHER">기타</option>
                        </select>
                        <button type="submit" className="hm-btn-primary px-2.5 py-1.5">
                          추가
                        </button>
                      </div>
                    </form>
                  )}

                  {api.createGroup && (
                    <form onSubmit={(e) => void handleCreateGroup(e)} className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2">
                      <div className="font-bold text-slate-800 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5 text-[#1A75D2]" aria-hidden="true" />
                        위원회 · 목장 추가
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          required
                          value={grpName}
                          onChange={(e) => setGrpName(e.target.value)}
                          placeholder="그룹명 *"
                          className="px-2 py-1.5 rounded border border-slate-300"
                        />
                        <select
                          value={grpType}
                          onChange={(e) => setGrpType(e.target.value as ChurchGroupType)}
                          className="px-2 py-1.5 rounded border border-slate-300"
                        >
                          <option value="CELL">목장/순</option>
                          <option value="PARISH">교구</option>
                          <option value="TEAM">위원회/사역팀</option>
                          <option value="CLASS">양육반</option>
                        </select>
                      </div>
                      <div className="flex gap-1.5">
                        <select
                          value={grpMemberId}
                          onChange={(e) => setGrpMemberId(e.target.value)}
                          className="flex-1 px-2 py-1.5 rounded border border-slate-300"
                        >
                          <option value="">성도 배정 (선택)</option>
                          {(data?.members || []).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name} ({m.member_no})
                            </option>
                          ))}
                        </select>
                        <select
                          value={grpRole}
                          onChange={(e) => setGrpRole(e.target.value as GroupMemberRole)}
                          className="px-2 py-1.5 rounded border border-slate-300"
                        >
                          <option value="LEADER">리더</option>
                          <option value="SUB_LEADER">부리더</option>
                          <option value="MEMBER">구성원</option>
                        </select>
                        <button type="submit" className="hm-btn-primary px-2.5 py-1.5">
                          추가
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Staged CSV/XLSX Import */}
              {stagedBatch && (
                <div className="p-3 bg-amber-50 border-b border-amber-200 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong>{stagedBatch.filename}</strong> · 전체 {stagedBatch.summary.total_rows} / 신규{" "}
                      {stagedBatch.summary.valid_rows} / 중복 {stagedBatch.summary.duplicate_rows} / 오류{" "}
                      {stagedBatch.summary.error_rows}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleApplyImport()}
                        className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700"
                      >
                        반영
                      </button>
                      <button
                        type="button"
                        onClick={() => setStagedBatch(null)}
                        className="px-2.5 py-1 rounded border border-amber-300 text-amber-900"
                      >
                        닫기
                      </button>
                    </div>
                  </div>
                  {stagedBatch.rows && stagedBatch.rows.length > 0 && (
                    <div className="max-h-32 overflow-y-auto bg-white rounded border border-amber-200 divide-y divide-amber-100">
                      {stagedBatch.rows.slice(0, 10).map((r) => (
                        <div key={r.id} className="px-2.5 py-1 flex items-center justify-between gap-2">
                          <span>
                            #{r.row_number} <strong>{r.name || "-"}</strong> {r.member_no ? `(${r.member_no})` : ""}
                          </span>
                          <span className="text-slate-600">
                            {r.errors.length > 0
                              ? `오류: ${r.errors.join(", ")}`
                              : r.duplicate_member_id
                                ? `중복 (#${r.duplicate_member_id})`
                                : "신규"}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Inline Create Member Form */}
              {showCreate && (
                <form
                  onSubmit={(e) => void handleCreateMember(e)}
                  className="p-3 bg-slate-50 border-b border-slate-200 space-y-2 text-xs"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <input
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="이름 *"
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                    <input
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="핸드폰"
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                    <input
                      value={newPosition}
                      onChange={(e) => setNewPosition(e.target.value)}
                      placeholder="직분"
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                    <select
                      value={newStatus}
                      onChange={(e) => setNewStatus(e.target.value)}
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    >
                      <option value="ACTIVE">일반재적</option>
                      <option value="NEWCOMER">새가족</option>
                      <option value="DORMANT">휴면</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
                    <input
                      type="date"
                      value={newBirthDate}
                      onChange={(e) => setNewBirthDate(e.target.value)}
                      aria-label="생년월일"
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                    <input
                      value={newAddress}
                      onChange={(e) => setNewAddress(e.target.value)}
                      placeholder="주소"
                      className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1 text-slate-600">
                        <input type="checkbox" checked={newIsMinor} onChange={(e) => setNewIsMinor(e.target.checked)} />
                        아동
                      </label>
                      <div className="flex items-center gap-1">
                        <button type="submit" className="hm-btn-primary px-3 py-1.5">
                          저장
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCreate(false)}
                          className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-700"
                        >
                          취소
                        </button>
                      </div>
                    </div>
                  </div>
                </form>
              )}

              {/* Dense ChMS Data Table */}
              <div className="overflow-x-auto flex-1">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 text-left font-semibold">
                      <th className="py-2 pl-3 pr-2 w-8">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          onChange={toggleAll}
                          aria-label="전체 선택"
                        />
                      </th>
                      <th className="py-2 px-2">교적번호</th>
                      <th className="py-2 px-2">이름</th>
                      <th className="py-2 px-2">직분</th>
                      <th className="py-2 px-2">상태</th>
                      <th className="py-2 px-2">성별</th>
                      <th className="py-2 px-2">핸드폰</th>
                      <th className="py-2 px-2">계정연결</th>
                      <th className="py-2 pl-2 pr-3">최초입력일</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-slate-400">
                          불러오는 중...
                        </td>
                      </tr>
                    ) : displayedMembers.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-10 text-center text-slate-400">
                          데이터가 없습니다.
                        </td>
                      </tr>
                    ) : (
                      displayedMembers.map((m) => (
                        <tr
                          key={m.id}
                          onClick={() => void openDetail(m.id)}
                          className={`border-b border-slate-100 hover:bg-indigo-50/50 transition-colors cursor-pointer ${
                            selected?.id === m.id ? "bg-indigo-50/70" : ""
                          }`}
                        >
                          <td className="py-2 pl-3 pr-2" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(m.id)}
                              onChange={() => toggleOne(m.id)}
                              aria-label={`${m.name} 선택`}
                            />
                          </td>
                          <td className="py-2 px-2 font-mono text-slate-600">{m.member_no}</td>
                          <td className="py-2 px-2 font-semibold text-slate-900">
                            {m.name}
                            {m.is_minor && <span className="ml-1 text-[10px] text-amber-700">(아동)</span>}
                          </td>
                          <td className="py-2 px-2 text-slate-700">{m.position}</td>
                          <td className="py-2 px-2">
                            <span className="hm-badge">{m.status_label}</span>
                          </td>
                          <td className="py-2 px-2 text-slate-600">{GENDER_LABELS[m.gender] ?? "-"}</td>
                          <td className="py-2 px-2 text-slate-700 tabular-nums">
                            {m.is_minor ? "보호됨" : m.phone || "-"}
                          </td>
                          <td className="py-2 px-2 text-slate-500">
                            {m.user_id ? `#${m.user_id}` : "미연결"}
                          </td>
                          <td className="py-2 pl-2 pr-3 text-slate-500 tabular-nums">
                            {m.registered_at || "-"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* 2. 출석/기도 */}
        {category === "attendance" && (
          <div className="p-4 space-y-3">
            <form onSubmit={(e) => void handleCreateAttendance(e)} className="flex flex-wrap gap-2">
              <input
                required
                value={attTitle}
                onChange={(e) => setAttTitle(e.target.value)}
                placeholder="모임명 (예: 주일 2부 예배)"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded border border-slate-300 text-xs"
              />
              <select
                value={attType}
                onChange={(e) => setAttType(e.target.value as AttendanceSessionType)}
                className="px-3 py-1.5 rounded border border-slate-300 text-xs"
              >
                <option value="WORSHIP">예배</option>
                <option value="CELL">목장</option>
                <option value="EDUCATION">교육</option>
              </select>
              <button type="submit" className="hm-btn-primary px-3.5 py-1.5 text-xs">
                출석 등록
              </button>
            </form>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600 font-semibold">
                    <th className="py-2 px-3">일자</th>
                    <th className="py-2 px-3">구분</th>
                    <th className="py-2 px-3">모임명</th>
                    <th className="py-2 px-3 text-right">출석 인원</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-400">
                        출석 기록이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    sessions.map((s) => (
                      <tr key={s.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-2 px-3 tabular-nums text-slate-600">{s.event_date}</td>
                        <td className="py-2 px-3">
                          <span className="hm-badge">{s.session_type_label}</span>
                        </td>
                        <td className="py-2 px-3 font-semibold text-slate-900">{s.title}</td>
                        <td className="py-2 px-3 text-right font-semibold text-[#0D386E] tabular-nums">
                          {s.present_count} / {s.total_count}명
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 3. 심방/사역 */}
        {category === "pastoral" && (
          <div className="p-4 space-y-3">
            <form onSubmit={(e) => void handleCreateCare(e)} className="grid grid-cols-1 sm:grid-cols-6 gap-2 text-xs">
              <select
                required
                value={careMemberId}
                onChange={(e) => setCareMemberId(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300"
              >
                <option value="">대상 성도 *</option>
                {(data?.members || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.member_no})
                  </option>
                ))}
              </select>
              <select
                value={careType}
                onChange={(e) => setCareType(e.target.value as PastoralCareType)}
                className="px-2.5 py-1.5 rounded border border-slate-300"
              >
                <option value="VISIT">심방</option>
                <option value="COUNSELING">상담</option>
                <option value="PRAYER">기도제목</option>
              </select>
              <select
                value={careVisibility}
                onChange={(e) => setCareVisibility(e.target.value as PastoralVisibility)}
                className="px-2.5 py-1.5 rounded border border-slate-300"
              >
                <option value="PASTOR_ONLY">목회자 전용</option>
                <option value="ASSIGNED_ONLY">담당자 전용</option>
                <option value="MINISTRY_STAFF">사역자 공유</option>
              </select>
              <input
                required
                value={careNote}
                onChange={(e) => setCareNote(e.target.value)}
                placeholder="심방/기도 내용 *"
                className="sm:col-span-2 px-2.5 py-1.5 rounded border border-slate-300"
              />
              <button type="submit" className="hm-btn-primary px-3 py-1.5">
                저장
              </button>
            </form>

            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600 font-semibold">
                    <th className="py-2 px-3">일자</th>
                    <th className="py-2 px-3">성도</th>
                    <th className="py-2 px-3">구분</th>
                    <th className="py-2 px-3">열람권한</th>
                    <th className="py-2 px-3">내용</th>
                  </tr>
                </thead>
                <tbody>
                  {cares.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        열람 가능한 심방/사역 기록이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    cares.map((c) => (
                      <tr key={c.id} className="border-b border-slate-100 last:border-b-0">
                        <td className="py-2 px-3 tabular-nums text-slate-600">{c.event_date}</td>
                        <td className="py-2 px-3 font-semibold text-slate-900">{c.member_name}</td>
                        <td className="py-2 px-3">
                          <span className="hm-badge">{c.care_type_label}</span>
                        </td>
                        <td className="py-2 px-3 text-slate-500">{c.visibility_label}</td>
                        <td className="py-2 px-3 text-slate-700">{c.protected_note}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 4. 교육관리 (새가족 단계 및 양육 대상) */}
        {category === "education" && (
          <div className="p-4 space-y-3">
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600 font-semibold">
                    <th className="py-2 px-3">교적번호</th>
                    <th className="py-2 px-3">이름</th>
                    <th className="py-2 px-3">상태</th>
                    <th className="py-2 px-3">직분</th>
                    <th className="py-2 px-3">등록일</th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.members || []).filter((m) => m.status === "NEWCOMER").length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        새가족/교육 대상이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    (data?.members || [])
                      .filter((m) => m.status === "NEWCOMER")
                      .map((m) => (
                        <tr
                          key={m.id}
                          onClick={() => void openDetail(m.id)}
                          className="border-b border-slate-100 last:border-b-0 hover:bg-indigo-50/50 cursor-pointer"
                        >
                          <td className="py-2 px-3 font-mono text-slate-600">{m.member_no}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900">{m.name}</td>
                          <td className="py-2 px-3">
                            <span className="hm-badge">{m.status_label}</span>
                          </td>
                          <td className="py-2 px-3 text-slate-700">{m.position}</td>
                          <td className="py-2 px-3 text-slate-500 tabular-nums">{m.registered_at || "-"}</td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 5. 통계 */}
        {category === "stats" && (
          <div className="p-4 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                ["전체 교적", totalMembers],
                ["일반재적", activeMembers],
                ["새가족", newcomerCount],
                ["가정(세대)", householdCount],
                ["위원회/목장", groupCount],
              ].map(([label, val]) => (
                <div key={String(label)} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">{label}</div>
                  <div className="text-2xl font-bold text-[#0D386E] mt-0.5 tabular-nums">{val}</div>
                </div>
              ))}
            </div>

            {sessions.length > 0 && (
              <div className="rounded-lg border border-slate-200 p-3 space-y-2 text-xs">
                <div className="font-bold text-slate-800">최근 출석 현황</div>
                <div className="divide-y divide-slate-100">
                  {sessions.slice(0, 5).map((s) => (
                    <div key={s.id} className="py-1.5 flex items-center justify-between">
                      <span>
                        <strong className="text-slate-800">{s.title}</strong>{" "}
                        <span className="text-slate-500">({s.event_date})</span>
                      </span>
                      <span className="font-semibold text-[#1A75D2] tabular-nums">
                        {s.present_count} / {s.total_count}명
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 6. 연결심사 */}
        {category === "link-review" && linkReviewApi && (
          <div className="p-4">
            <LinkReviewPanel
              api={linkReviewApi}
              candidates={(data?.members || [])
                .filter((m) => !m.user_id)
                .map((m) => ({
                  id: m.id,
                  member_no: m.member_no,
                  name: m.name,
                }))}
              onDecided={() => {
                onDataChanged?.();
                void loadMembers();
              }}
            />
          </div>
        )}
      </div>

      {/* Selected Member Detail Card (개인 교적카드) */}
      {selected && (
        <section className="hm-card-accent p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {selected.name} <span className="font-mono text-xs text-slate-500">({selected.member_no})</span>
              </h2>
              <p className="text-xs text-slate-500">
                #{selected.id} · {selected.position} · {selected.status_label} ·{" "}
                {selected.user_id ? `계정 #${selected.user_id}` : "계정 미연결"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {data?.can_manage && api.updateMember && (
                <button
                  type="button"
                  onClick={() => setEditingDetail((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  {editingDetail ? "닫기" : "편집"}
                </button>
              )}
              <button
                type="button"
                aria-label="교적카드 닫기"
                onClick={() => setSelected(null)}
                className="p-1.5 rounded hover:bg-slate-100 text-slate-600"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {editingDetail ? (
            <form onSubmit={(e) => void handleUpdateMember(e)} className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-500">이름 *</span>
                  <input
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">직분</span>
                  <input
                    value={editForm.position}
                    onChange={(e) => setEditForm((f) => ({ ...f, position: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">상태</span>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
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
                  <span className="text-slate-500">핸드폰</span>
                  <input
                    value={editForm.phone}
                    onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">생년월일</span>
                  <input
                    type="date"
                    value={editForm.birth_date}
                    onChange={(e) => setEditForm((f) => ({ ...f, birth_date: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">이메일</span>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-500">주소</span>
                  <input
                    value={editForm.address}
                    onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500">메모</span>
                  <input
                    value={editForm.note}
                    onChange={(e) => setEditForm((f) => ({ ...f, note: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white"
                  />
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="submit" className="hm-btn-primary px-3.5 py-1.5">
                  저장
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDetail(false)}
                  className="px-3 py-1.5 rounded border border-slate-300 bg-white text-slate-700"
                >
                  취소
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs p-3 rounded-lg bg-slate-50 border border-slate-200">
              <div>
                <span className="text-slate-500 block">생년월일</span>
                <span className="font-semibold text-slate-900">{selected.birth_date || "-"}</span>
              </div>
              <div>
                <span className="text-slate-500 block">연락처 / 이메일</span>
                <span className="font-semibold text-slate-900">
                  {selected.is_minor ? "아동 보호" : `${selected.phone || "-"} / ${selected.email || "-"}`}
                </span>
              </div>
              <div>
                <span className="text-slate-500 block">주소</span>
                <span className="font-semibold text-slate-900">{selected.address || "-"}</span>
              </div>
            </div>
          )}

          {data?.can_manage && api.updateNewcomerTrack && (selected.status === "NEWCOMER" || selected.newcomer_track) && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <strong className="text-amber-900">
                새가족 단계: {selected.newcomer_track?.stage_label ?? "방문"}
              </strong>
              <div className="flex flex-wrap gap-1">
                {NEWCOMER_STAGES.map((st) => (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => void handleUpdateNewcomerStage(st.value)}
                    className={`px-2 py-1 rounded font-medium ${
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

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="font-bold text-slate-700 mb-1">가정/세대</div>
              {selected.households.length === 0
                ? "-"
                : selected.households.map((h) => (
                    <div key={h.id}>
                      {h.display_name} ({h.relation_label})
                    </div>
                  ))}
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="font-bold text-slate-700 mb-1">위원회/목장</div>
              {selected.groups.length === 0
                ? "-"
                : selected.groups.map((g) => (
                    <div key={g.id}>
                      {g.group_name} ({g.role_label})
                    </div>
                  ))}
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
              <div className="font-bold text-slate-700 mb-1">부서 · 교육</div>
              {selected.departments.length === 0 && (!selected.educations || selected.educations.length === 0) ? (
                <span className="text-slate-400">-</span>
              ) : (
                <div className="space-y-0.5">
                  {selected.departments.map((d) => (
                    <div key={d.id}>
                      {d.department_name} ({d.role})
                    </div>
                  ))}
                  {selected.educations?.map((ed) => (
                    <div key={ed.id}>
                      {ed.program_name} · {ed.status}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70 space-y-2">
              <div className="font-bold text-slate-700">교적 이력</div>
              {selected.histories.length === 0 ? (
                <div className="text-slate-400">-</div>
              ) : (
                selected.histories.slice(0, 4).map((h) => (
                  <div key={h.id} className="text-slate-600">
                    {h.event_date} · {h.event_type_label} {h.note ? `(${h.note})` : ""}
                  </div>
                ))
              )}
              {data?.can_manage && api.addMemberHistory && (
                <form onSubmit={(e) => void handleAddHistory(e)} className="pt-2 border-t border-slate-200 space-y-1">
                  <div className="flex gap-1">
                    <select
                      value={historyType}
                      onChange={(e) => setHistoryType(e.target.value as MembershipEventType)}
                      className="flex-1 px-1.5 py-1 rounded border border-slate-300 bg-white"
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
                      className="px-1.5 py-1 rounded border border-slate-300 bg-white"
                    />
                  </div>
                  <div className="flex gap-1">
                    <input
                      value={historyNote}
                      onChange={(e) => setHistoryNote(e.target.value)}
                      placeholder="메모"
                      className="flex-1 px-1.5 py-1 rounded border border-slate-300 bg-white"
                    />
                    <button type="submit" className="px-2 py-1 rounded bg-[#1A75D2] text-white font-medium">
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
