import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { RotateCcw, ShieldCheck, Type, UserCheck, Users, Zap } from "lucide-react";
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
    const updated = suite.simulateConcurrentManagerEdit(`담당자 선행수정 주소 (${new Date().toLocaleTimeString("ko-KR")})`);
    setSyncTick((t) => t + 1);
    setBannerNote(
      `담당자가 교인 #42 주소를 "${updated.address}"로 먼저 변경했습니다. 이제 '내 교적'에서 기존 화면의 주소를 저장하면 409 충돌 비교가 동작합니다.`,
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" data-demo-font={font}>
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10">
        <div className="max-w-6xl mx-auto px-4 py-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700">
                  @hanabok/members v0.1.0
                </span>
                <h1 className="text-base font-bold text-slate-900">하나복교적 독립 정적 데모</h1>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                메모리 가상 데이터 전용 · 새로고침 시 초기화 · 실제 API·DB·개인정보 미사용
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label="서체 선택">
                <span className="inline-flex items-center gap-1 px-2 text-xs font-semibold text-slate-500">
                  <Type className="w-3.5 h-3.5" />
                  서체
                </span>
                {DEMO_FONTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFont(item.id)}
                    aria-pressed={font === item.id}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      font === item.id
                        ? "bg-indigo-600 text-white"
                        : "text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleSimulateConflict}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100"
              >
                <Zap className="w-3.5 h-3.5" />
                동시 수정(409) 유발
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                데모 초기화
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-500 mr-1">역할 전환:</span>
              {(Object.keys(DEMO_PROFILES) as DemoRole[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => handleRoleChange(r)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    role === r
                      ? "bg-indigo-600 text-white"
                      : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                  }`}
                >
                  {DEMO_PROFILES[r].label}
                </button>
              ))}
            </div>

            <nav className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setView("mine")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  view === "mine" ? "bg-emerald-700 text-white" : "bg-white border border-slate-200 text-slate-700"
                }`}
              >
                <UserCheck className="w-3.5 h-3.5" /> 내 교적 (회원)
              </button>
              <button
                type="button"
                onClick={() => setView("review")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  view === "review" ? "bg-emerald-700 text-white" : "bg-white border border-slate-200 text-slate-700"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" /> 연결 심사 (담당자)
              </button>
              <button
                type="button"
                onClick={() => setView("workspace")}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold ${
                  view === "workspace" ? "bg-emerald-700 text-white" : "bg-white border border-slate-200 text-slate-700"
                }`}
              >
                <Users className="w-3.5 h-3.5" /> 교적 워크스페이스
              </button>
            </nav>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 space-y-4">
        <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div>
            <strong className="text-slate-900">{profile.label}</strong> — {profile.description}
          </div>
          <div className="font-mono text-[11px] text-slate-500">
            담당자 기준 교인 #42 현재 주소: <strong className="text-indigo-700">{managerSnapshot.address}</strong>
          </div>
        </div>

        {bannerNote && (
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs">
            {bannerNote}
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

        {view === "review" && (
          role === "MEMBER" ? (
            <div className="p-6 rounded-2xl bg-white border border-rose-200 text-sm text-rose-700">
              일반 성도 역할은 교적 연결 심사 화면에 접근할 수 없습니다. 상단에서 <strong>교적 담당자 (목회자)</strong>로
              전환해 신청 건을 심사해 주세요.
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
          )
        )}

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
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <DemoApp />
  </StrictMode>,
);
