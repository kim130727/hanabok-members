import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Database,
  RotateCcw,
  ShieldCheck,
  Type,
  UserCheck,
  Users,
  Zap,
} from "lucide-react";
import { LinkReviewPanel, MembersWorkspace, MyMemberPanel } from "../src";
import { createHanabokMembersDemoSuite, DEMO_PROFILES, type DemoRole } from "./adapters/demo";
import "./demo.css";

type DemoView = "mine" | "review" | "workspace";
type DemoFont = "gothic" | "myungjo" | "script";

const DEMO_FONTS: ReadonlyArray<{ id: DemoFont; label: string }> = [
  { id: "gothic", label: "김정철고딕" },
  { id: "myungjo", label: "김정철명조" },
  { id: "script", label: "김정철필기" },
];

const NAV_ITEMS: ReadonlyArray<{
  id: DemoView;
  label: string;
  shortDesc: string;
  icon: typeof UserCheck;
}> = [
  { id: "mine", label: "내 교적", shortDesc: "회원 마이페이지", icon: UserCheck },
  { id: "review", label: "연결 심사", shortDesc: "담당자 대조 승인", icon: ShieldCheck },
  { id: "workspace", label: "교적 워크스페이스", shortDesc: "성도 · 세대 · 목장 · 출석 · 목양", icon: Users },
];

function DemoApp() {
  const [suite, setSuite] = useState(() => createHanabokMembersDemoSuite());
  const [role, setRole] = useState<DemoRole>("MEMBER");
  const [view, setView] = useState<DemoView>("mine");
  const [font, setFont] = useState<DemoFont>("gothic");
  const [syncTick, setSyncTick] = useState(0);
  const [bannerNote, setBannerNote] = useState("");

  useEffect(() => {
    document.documentElement.dataset.demoFont = font;
  }, [font]);

  const profile = DEMO_PROFILES[role];
  const workspaceApi = useMemo(() => suite.workspaceForRole(role), [suite, role]);
  const managerSnapshot = useMemo(() => suite.inspectAsManager(), [suite, syncTick]);

  function handleReset() {
    setSuite(createHanabokMembersDemoSuite());
    setRole("MEMBER");
    setView("mine");
    setSyncTick((t) => t + 1);
    setBannerNote("가상 데모 데이터를 초기 상태(미연결)로 재설정했습니다.");
  }

  function handleRoleChange(nextRole: DemoRole) {
    setRole(nextRole);
    setBannerNote("");
    if (nextRole === "MEMBER") {
      setView("mine");
    } else if (view === "mine") {
      setView("review");
    }
  }

  function handleSimulateConflict() {
    const updated = suite.simulateConcurrentManagerEdit(
      `담당자 선행수정 주소 (${new Date().toLocaleTimeString("ko-KR")})`,
    );
    setSyncTick((t) => t + 1);
    setBannerNote(
      `담당자가 교인 #42 주소를 "${updated.address}"로 먼저 변경했습니다. 이제 '내 교적'에서 기존 화면의 주소를 저장하면 409 충돌 비교가 동작합니다.`,
    );
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === view) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900" data-demo-font={font}>
      {/* Top Utility Bar — Hanabok Deep Navy (#0D386E) */}
      <div className="bg-[#0D386E] text-white border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-white/90">
            <span className="font-semibold tracking-tight text-white">하나복DNA네트워크</span>
            <span className="text-white/40" aria-hidden="true">|</span>
            <span>하나복교적</span>
            <span className="text-white/40 hidden sm:inline" aria-hidden="true">|</span>
            <span className="hidden sm:inline text-white/75 font-mono text-[11px]">@hanabok/members v0.1.0</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-0.5 rounded-md bg-white/10 p-0.5"
              role="group"
              aria-label="서체 선택"
            >
              <span className="inline-flex items-center gap-1 px-2 text-[11px] font-medium text-white/80">
                <Type className="w-3 h-3" aria-hidden="true" />
                서체
              </span>
              {DEMO_FONTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFont(item.id)}
                  aria-pressed={font === item.id}
                  className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors ${
                    font === item.id
                      ? "bg-white text-[#0D386E] shadow-xs"
                      : "text-white/85 hover:bg-white/15 hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-white/25 bg-white/10 text-white text-[11px] font-semibold hover:bg-white/20 transition-colors"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              데모 초기화
            </button>
          </div>
        </div>
      </div>

      {/* Main White Header — Logo + Horizontal Navigation + Primary Royal Blue CTA */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-[0_2px_10px_rgba(13,56,110,0.05)]">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src="/hanabok-logo.jpg"
              alt="하나님나라복음 DNA NETWORK 로고"
              className="h-11 w-auto object-contain select-none"
            />
            <div className="h-7 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />
            <div className="hidden sm:block">
              <div className="flex items-center gap-1.5">
                <h1 className="text-base font-bold text-[#0D386E] tracking-tight leading-tight">
                  하나복교적
                </h1>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#EFF6FF] text-[#1A75D2] border border-[#BFDBFE]">
                  Members
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                독립 시연 데모 · 메모리 가상 데이터
              </p>
            </div>
          </div>

          <nav aria-label="주요 화면" className="flex flex-wrap items-center gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold transition-colors ${
                    isActive
                      ? "bg-[#EFF6FF] text-[#0D386E] ring-1 ring-inset ring-[#BFDBFE]"
                      : "text-slate-700 hover:bg-slate-100 hover:text-[#0D386E]"
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 ${isActive ? "text-[#1A75D2]" : "text-slate-500"}`}
                    aria-hidden="true"
                  />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleSimulateConflict}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1A75D2] text-white text-xs font-semibold hover:bg-[#145CA8] active:bg-[#0F4785] transition-colors shadow-xs"
            title="담당자가 교인 #42 주소를 먼저 수정한 상황을 시뮬레이션합니다"
          >
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            동시 수정(409) 시뮬레이션
          </button>
        </div>
      </header>

      {/* Signature Hanabok Deep Navy + Diagonal Royal Blue Workspace Banner */}
      <section className="hanabok-hero-banner text-white">
        <div className="relative z-10 max-w-6xl mx-auto px-4 py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs text-white/85">
              <span className="inline-block w-2 h-2 rounded-full bg-[#E5B71F]" aria-hidden="true" />
              <span className="font-semibold tracking-wide">{activeNav.label}</span>
              <span className="text-white/40" aria-hidden="true">·</span>
              <span className="text-white/80">{activeNav.shortDesc}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="체험 역할 전환">
              <span className="text-xs font-semibold text-white/80 mr-1">역할 전환</span>
              {(Object.keys(DEMO_PROFILES) as DemoRole[]).map((r) => {
                const selectedRole = role === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleRoleChange(r)}
                    aria-pressed={selectedRole}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      selectedRole
                        ? "bg-white text-[#0D386E] shadow-xs"
                        : "bg-white/12 text-white border border-white/20 hover:bg-white/20"
                    }`}
                  >
                    {DEMO_PROFILES[r].label}
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-white/85 max-w-2xl leading-relaxed">
              <strong className="text-white">{profile.label}</strong> — {profile.description}
            </p>
          </div>

          <div className="lg:max-w-sm w-full rounded-lg bg-[#092952]/70 border border-white/15 backdrop-blur-xs px-4 py-3 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-white/75">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Database className="w-3.5 h-3.5 text-[#93C5FD]" aria-hidden="true" />
                실시간 가상 교적 스냅샷
              </span>
              <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-white/90">
                교인 #42
              </span>
            </div>
            <div className="text-white/85">
              현재 주소:{" "}
              <strong className="text-white font-semibold">{managerSnapshot.address}</strong>
            </div>
            <p className="text-[11px] text-white/65">
              새로고침 시 초기화 · 실제 API·DB·개인정보 미사용
            </p>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-6 space-y-4">
        {bannerNote && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#0D386E] text-xs font-medium flex items-center justify-between gap-3"
          >
            <span>{bannerNote}</span>
            <button
              type="button"
              onClick={() => setBannerNote("")}
              className="text-[#1A75D2] hover:underline font-semibold shrink-0"
            >
              닫기
            </button>
          </div>
        )}

        {view === "mine" && (
          <MyMemberPanel
            api={suite.mine}
            host={profile.host}
            accountInfo={{ email: profile.email, roles: profile.roleLabels }}
            onMemberUpdated={() => setSyncTick((t) => t + 1)}
          />
        )}

        {view === "review" &&
          (role === "MEMBER" ? (
            <div className="hanabok-members">
              <div className="hm-card p-6 border-rose-200 bg-rose-50/70 text-sm text-rose-800 space-y-2">
                <div className="font-bold text-rose-900">접근 권한 안내</div>
                <p>
                  일반 성도 역할은 교적 연결 심사 화면에 접근할 수 없습니다. 상단 배너에서{" "}
                  <strong>교적 담당자 (목회자)</strong>로 전환해 신청 건을 심사해 주세요.
                </p>
              </div>
            </div>
          ) : (
            <LinkReviewPanel
              api={suite.review}
              candidates={[
                {
                  id: managerSnapshot.id,
                  member_no: "M2026-0042",
                  name: managerSnapshot.name,
                  birth_date: managerSnapshot.birth_date,
                  address: managerSnapshot.address,
                },
              ]}
              onDecided={() => setSyncTick((t) => t + 1)}
            />
          ))}

        {view === "workspace" && (
          <MembersWorkspace
            api={workspaceApi}
            host={profile.host}
            roleLabels={profile.roleLabels}
            linkReviewApi={role === "PASTOR" ? suite.review : undefined}
            onDataChanged={() => setSyncTick((t) => t + 1)}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-8">
        <div className="max-w-6xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#0D386E]">하나님나라복음 DNA NETWORK</span>
            <span aria-hidden="true">·</span>
            <span>하나복교적 (@hanabok/members)</span>
          </div>
          <span>독립 정적 데모 · 실제 성도 개인정보를 입력하지 마세요</span>
        </div>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DemoApp />
  </StrictMode>,
);
