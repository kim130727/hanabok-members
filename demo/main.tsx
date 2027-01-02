import { browserVault } from "./adapters/vault";
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { RotateCcw, ShieldCheck, UserCheck, Users, Zap } from "lucide-react";
import { LinkReviewPanel, MembersWorkspace, MyMemberPanel } from "../src";
import { createHanabokMembersDemoSuite, DEMO_PROFILES, type DemoRole } from "./adapters/demo";
import "./demo.css";

type DemoView = "workspace" | "mine" | "review";
type DemoFont = "gothic" | "myungjo" | "script";

const DEMO_FONTS: ReadonlyArray<{ id: DemoFont; label: string }> = [
  { id: "gothic", label: "김정철고딕" },
  { id: "myungjo", label: "김정철명조" },
  { id: "script", label: "김정철필기" },
];

import { createChurchDemo } from "./adapters/church";
import { roles, type Role } from "../src";

function loginForDemo(host: ReturnType<typeof createChurchDemo>, church: string, role: Role, pastor: "P1" | "P2" = "P1", fixture = "U0") {
  const port = host.login(church, role, undefined, pastor, fixture);
  if (new URLSearchParams(location.search).has("audit")) {
    const list = port.list;
    port.list = (query) => {
      window.dispatchEvent(new CustomEvent("demo-query", { detail: query.feature }));
      return list(query);
    };
  }
  return port;
}

function DemoApp() {
  const [legacy, showLegacy] = useState(false);
  const [host] = useState(() => {
    const demo = createChurchDemo(localStorage, undefined, undefined, browserVault());
    demo.install("A");
    demo.install("B");
    return demo;
  });
  const [current, change] = useState(() => loginForDemo(host, "A", "admin"));
  const [fixture, setFixture]=useState("U0");
  const [role, choose] = useState<Role>("admin");
  const [pastor, assign] = useState<"P1" | "P2">("P1");
  useEffect(() => {
    function changed(e: StorageEvent) {
      if (e.storageArea === localStorage) host.sync(e.key);
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [host]);
  function login(church: string, next: Role, staff = pastor, account = fixture) {
    if (next !== role) account = next === "none" ? "N1" : "U0";
    setFixture(account);
    assign(staff);
    current.close();
    choose(next);
    change(loginForDemo(host, church, next, staff, account));
  }
  if (legacy) return <><button onClick={() => showLegacy(false)}>설정 시연으로</button><LegacyApp /></>;
  return (
    <main className="hanabok-members hm-config">
      <div className="hm-line">
        <strong>하나복 교적 · 합성 시연</strong>
        <select aria-label="교회 선택" value={current.churchId} onChange={e => login(e.target.value, role)}>
          <option value="A">교회 A</option><option value="B">교회 B</option>
        </select>
        <select aria-label="시연 역할" value={role} onChange={e => login(current.churchId, e.target.value as Role)}>
          {Object.entries(roles).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
        {role === "none" && <select aria-label="합성 수임자" value={fixture} onChange={e=>login(current.churchId,role,pastor,e.target.value)}><option>N1</option><option>N2</option></select>}
        {role === "member" && <select aria-label="합성 인증 계정" value={fixture} onChange={e=>login(current.churchId,role,pastor,e.target.value)}><option value="U0">U0 · 기연결</option><option>U1</option><option>U2</option><option value="unverified">미인증</option></select>}
        {role === "pastor" && <select aria-label="합성 담당자" value={pastor} onChange={e => login(current.churchId, role, e.target.value as "P1" | "P2")}>
          <option>P1</option><option>P2</option>
        </select>}
        <button onClick={() => login(current.churchId, role)}>재로그인</button>
        <button onClick={() => showLegacy(true)}>기존 시연</button>
      </div>
      <MembersWorkspace configuration={current} />
    </main>
  );
}

function LegacyApp() {
  const [suite, setSuite] = useState(() => createHanabokMembersDemoSuite());
  const [role, setRole] = useState<DemoRole>("PASTOR");
  const [view, setView] = useState<DemoView>("workspace");
  const [font, setFont] = useState<DemoFont>("gothic");
  const [syncTick, setSyncTick] = useState(0);
  const [toast, setToast] = useState("");

  useEffect(() => {
    document.documentElement.dataset.demoFont = font;
  }, [font]);

  const profile = DEMO_PROFILES[role];
  const workspaceApi = useMemo(() => suite.workspaceForRole(role), [suite, role]);
  const managerSnapshot = useMemo(() => suite.inspectAsManager(), [suite, syncTick]);

  function handleReset() {
    setSuite(createHanabokMembersDemoSuite());
    setRole("PASTOR");
    setView("workspace");
    setSyncTick((t) => t + 1);
    setToast("초기화되었습니다.");
  }

  function handleRoleChange(nextRole: DemoRole) {
    setRole(nextRole);
    setToast("");
    if (nextRole === "MEMBER") {
      setView("mine");
    } else if (view === "mine") {
      setView("workspace");
    }
  }

  function handleSimulateConflict() {
    const updated = suite.simulateConcurrentManagerEdit(
      `선행수정 주소 (${new Date().toLocaleTimeString("ko-KR")})`,
    );
    setSyncTick((t) => t + 1);
    setToast(`교인 #42 주소 변경됨: ${updated.address}`);
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900" data-demo-font={font}>
      {/* Full-Width Compact ChMS Header with Official Hanabok Logo */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20 w-full">
        <div className="w-full px-5 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <img
              src="/hanabok-logo.jpg"
              alt="하나님나라복음 DNA NETWORK"
              className="h-11 w-auto object-contain select-none shrink-0"
            />
            <span className="h-6 w-px bg-slate-200 hidden sm:inline-block" aria-hidden="true" />
            <span className="text-base font-bold text-[#0D386E] truncate hidden sm:inline">
              하나복교적
            </span>

            <nav aria-label="화면 전환" className="flex items-center gap-1.5 ml-2">
              <button
                type="button"
                onClick={() => setView("workspace")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold transition-colors ${
                  view === "workspace"
                    ? "bg-[#EFF6FF] text-[#0D386E]"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Users className="w-4 h-4" aria-hidden="true" />
                교적관리
              </button>
              <button
                type="button"
                onClick={() => setView("mine")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold transition-colors ${
                  view === "mine"
                    ? "bg-[#EFF6FF] text-[#0D386E]"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <UserCheck className="w-4 h-4" aria-hidden="true" />
                내 교적
              </button>
              {role !== "MEMBER" && (
                <button
                  type="button"
                  onClick={() => setView("review")}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-sm font-semibold transition-colors ${
                    view === "review"
                      ? "bg-[#EFF6FF] text-[#0D386E]"
                      : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  연결심사
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="역할"
              value={role}
              onChange={(e) => handleRoleChange(e.target.value as DemoRole)}
              className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-sm font-medium text-slate-700"
            >
              {(Object.keys(DEMO_PROFILES) as DemoRole[]).map((r) => (
                <option key={r} value={r}>
                  {DEMO_PROFILES[r].label}
                </option>
              ))}
            </select>

            <select
              aria-label="서체"
              value={font}
              onChange={(e) => setFont(e.target.value as DemoFont)}
              className="px-3 py-1.5 rounded-md border border-slate-300 bg-white text-sm font-medium text-slate-700 hidden sm:inline-block"
            >
              {DEMO_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleSimulateConflict}
              title="동시 수정(409) 테스트"
              aria-label="동시 수정(409) 테스트"
              className="p-2 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-[#1A75D2] transition-colors"
            >
              <Zap className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleReset}
              title="초기화"
              aria-label="초기화"
              className="p-2 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-[#0D386E] transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main
        className={
          view === "workspace"
            ? "flex-1 w-full flex flex-col"
            : "flex-1 max-w-5xl w-full mx-auto px-5 py-6 space-y-4"
        }
      >
        {toast && (
          <div
            role="status"
            className="mx-4 mt-3 px-4 py-2.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#0D386E] text-sm flex items-center justify-between gap-2"
          >
            <span>{toast}</span>
            <button type="button" onClick={() => setToast("")} className="text-[#1A75D2] font-semibold">
              닫기
            </button>
          </div>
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

        {view === "mine" && (
          <MyMemberPanel
            api={suite.mine}
            host={profile.host}
            accountInfo={{ email: profile.email, roles: profile.roleLabels }}
            onMemberUpdated={() => setSyncTick((t) => t + 1)}
          />
        )}

        {view === "review" && role !== "MEMBER" && (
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
