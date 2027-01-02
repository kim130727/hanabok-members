import { useEffect, useRef, useState } from "react";
import {
  features,
  roles,
  type Access,
  type Role,
  type Feature,
} from "../configuration";
import type {
  IdentityPort,
  IdentityView,
  IdentityCommand,
  Extra,
  Statement,
} from "../identity";

const blank: Extra = {
  key: "",
  title: "",
  mode: "optional",
  type: "text",
  options: [],
  readers: ["admin"],
  writers: ["admin"],
};
const states = {
  requested: "확인 대기",
  linked: "연결 완료",
  unlinked: "미연결",
  rejected: "반려",
};
const tasks: Feature[] = [
  "directory",
  "group",
  "department",
  "attendance",
  "education",
];
export default function IdentityPanel({
  api,
  a,
}: {
  api: IdentityPort;
  a: Access;
}) {
  const q = {
    churchId: a.churchId,
    feature: "directory" as const,
    version: a.version,
  };
  const [v, set] = useState<IdentityView>(),
    [reason, note] = useState(""),
    [member, choose] = useState(""),
    [donor, refId] = useState(""),
    [year, pick] = useState("2025"),
    [result, show] = useState<Statement>(),
    [msg, report] = useState(""),
    [busy, lock] = useState(false);
  const [target, select] = useState("N1"),
    [org, unit] = useState("G1"),
    [from, start] = useState(""),
    [until, end] = useState(""),
    [rights, allow] = useState<Feature[]>(["directory"]),
    [download, permit] = useState(false);
  const [field, edit] = useState<Extra>(blank),
    [key, fieldKey] = useState(""),
    [value, fill] = useState(""),
    [matches, found] = useState<{ member: number; value: string }[]>([]);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    let live = true;
    api
      .view(q)
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {
        if (live) report("접근 확인 필요");
      });
    return () => {
      mounted.current = false;
      live = false;
    };
  }, [api, a]);
  async function run(fn: () => Promise<void>) {
    lock(true);
    report("");
    show(undefined);
    found([]);
    try {
      await fn();
    } catch {
      report("처리되지 않았습니다. 권한·입력·최신 상태를 확인하세요.");
    } finally {
      lock(false);
    }
  }
  const send = (c: IdentityCommand) =>
    run(async () => {
      const x = await api.change(q, c, reason);
      if (x?.version !== a.version + 1) throw Error();
      note("");
    });
  if (!v) return <p>{msg || "접근 확인 중…"}</p>;
  const f = v.fields.find((x) => x.key === key);
  const list = async (action: "search" | "count" | "export") =>
    run(async () => {
      const x = await api.values(q, key, action, value);
      report("일치 " + x.count + "건");
      if (action === "export") {
        if (!mounted.current) return;
        const latest = await api.view(q);
        if (!mounted.current || !latest.download) return;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(
          new Blob([JSON.stringify(x.rows)], { type: "application/json" }),
        );
        link.download = "field.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      } else found(x.rows);
    });
  const toggle = <T extends string>(arr: T[], item: T) =>
    arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item];
  return (
    <fieldset className="hm-card" disabled={busy}>
      <h3>계정 연결 및 담당 권한</h3>
      {!v.verified ? (
        <p>호스트 인증 필요</p>
      ) : (
        <>
          {(v.manage || v.finance || v.self || !!v.editable.length) && (
            <div className="hm-grid">
              <label>
                처리 근거
                <input value={reason} onChange={(e) => note(e.target.value)} />
              </label>
              {(v.review || !!v.editable.length) && (
                <label>
                  확인한 교인 ID
                  <input
                    inputMode="numeric"
                    value={member}
                    onChange={(e) => choose(e.target.value)}
                  />
                </label>
              )}
              {v.finance && (
                <label>
                  ERP 기부자 참조
                  <input
                    value={donor}
                    onChange={(e) => refId(e.target.value)}
                  />
                </label>
              )}
            </div>
          )}
          {v.self && (
            <>
              <p>
                {v.self.account} · {states[v.self.state]}
              </p>
              {["unlinked", "rejected"].includes(v.self.state) && (
                <button
                  disabled={!reason.trim()}
                  onClick={() => send({ action: "request" })}
                >
                  본인 연결 신청
                </button>
              )}
              {v.self.donor && (
                <div className="hm-line">
                  <label>
                    귀속연도
                    <input
                      type="number"
                      value={year}
                      onChange={(e) => {
                        pick(e.target.value);
                        show(undefined);
                      }}
                    />
                  </label>
                  <button
                    onClick={() =>
                      run(async () => show(await api.statement(q, +year)))
                    }
                  >
                    본인 헌금 조회
                  </button>
                  {result && (
                    <p>
                      {result.year}년 · {result.total.toLocaleString("ko-KR")}원
                      · 신청{" "}
                      {
                        { applied: "접수", withdrawn: "취소", none: "없음" }[
                          result.application
                        ]
                      }{" "}
                      · 영수증{" "}
                      {
                        {
                          issued: "발급 완료",
                          pending: "처리 중",
                          none: "없음",
                        }[result.receipt]
                      }
                    </p>
                  )}
                  {result?.application === "applied" && (
                    <button
                      onClick={() =>
                        run(async () =>
                          show(await api.statement(q, +year, true)),
                        )
                      }
                    >
                      신청 취소
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {v.queue.map(({ account, state, member: id, donor: d }) => (
            <div className="hm-line" key={account}>
              <strong>
                {account} · {states[state]} {id && "#" + id} {d}
              </strong>
              {v.review && state === "requested" && (
                <>
                  <button
                    onClick={() =>
                      send({ action: "approve", account, member: +member })
                    }
                  >
                    연결 승인
                  </button>
                  <button onClick={() => send({ action: "reject", account })}>
                    반려
                  </button>
                </>
              )}
              {v.review && state === "linked" && (
                <>
                  <button
                    onClick={() =>
                      send({ action: "correct", account, member: +member })
                    }
                  >
                    연결 정정
                  </button>
                  <button onClick={() => send({ action: "unlink", account })}>
                    연결 해제
                  </button>
                </>
              )}
              {v.finance && (
                <>
                  <button
                    onClick={() => send({ action: "bind", account, donor })}
                  >
                    기부자 확인 연결
                  </button>
                  {d && (
                    <button onClick={() => send({ action: "detach", account })}>
                      참조 해제
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
          {v.manage && (
            <details>
              <summary>기간별 담당 및 위임</summary>
              <div className="hm-grid">
                <label>
                  수임 계정
                  <select
                    value={target}
                    onChange={(e) => {
                      select(e.target.value);
                      permit(false);
                    }}
                  >
                    {["N1", "N2", "education", "P1", "P2", "L1"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  담당 조직 ID
                  <input value={org} onChange={(e) => unit(e.target.value)} />
                </label>
                <label>
                  시작일 포함
                  <input
                    type="date"
                    value={from}
                    onChange={(e) => start(e.target.value)}
                  />
                </label>
                <label>
                  종료일 제외
                  <input
                    type="date"
                    value={until}
                    onChange={(e) => end(e.target.value)}
                  />
                </label>
              </div>
              <div className="hm-line">
                {tasks
                  .slice(1)
                  .filter((k) => a.grant.allowed.includes(k))
                  .map((k) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={rights.includes(k)}
                        onChange={() => allow(toggle(rights, k))}
                      />
                      {k === "group" ? a.term : features[k]}
                    </label>
                  ))}
                {["N1", "N2"].includes(target) && a.grant.export && (
                  <label>
                    <input
                      type="checkbox"
                      checked={download}
                      onChange={() => permit(!download)}
                    />
                    명부 내보내기 허용
                  </label>
                )}
                <button
                  onClick={() =>
                    send({
                      action: "assign",
                      assignment: {
                        target,
                        from,
                        until,
                        organization: org,
                        download,
                        tasks: rights,
                      },
                    })
                  }
                >
                  명부 및 선택 업무 승인
                </button>
              </div>
              {v.assignments.map((d) => (
                <div key={d.target}>
                  {d.target} · {d.organization} · {d.from} ~ {d.until} ·{" "}
                  {d.tasks.join(", ")}{" "}
                  <button
                    onClick={() => send({ action: "revoke", target: d.target })}
                  >
                    즉시 회수
                  </button>
                </div>
              ))}
            </details>
          )}
          {v.manage && (
            <details>
              <summary>추가 필드 관리</summary>
              <div className="hm-line">
                {v.fields.map((x) => (
                  <button key={x.key} onClick={() => edit(x)}>
                    {x.title}
                  </button>
                ))}
                <button onClick={() => edit(blank)}>새 항목</button>
              </div>
              <div className="hm-grid">
                <label>
                  필드 키
                  <input
                    value={field.key}
                    onChange={(e) => edit({ ...field, key: e.target.value })}
                  />
                </label>
                <label>
                  표시명
                  <input
                    value={field.title}
                    onChange={(e) => edit({ ...field, title: e.target.value })}
                  />
                </label>
                <label>
                  형식
                  <select
                    value={field.type}
                    onChange={(e) =>
                      edit({ ...field, type: e.target.value as Extra["type"] })
                    }
                  >
                    <option value="text">문자</option>
                    <option value="number">숫자</option>
                    <option value="choice">선택</option>
                    <option value="date">날짜</option>
                  </select>
                </label>
                {field.type === "choice" && (
                  <label>
                    선택지 (쉼표)
                    <input
                      value={field.options.join(",")}
                      onChange={(e) =>
                        edit({ ...field, options: e.target.value.split(",") })
                      }
                    />
                  </label>
                )}
                <label>
                  입력 규칙
                  <select
                    value={field.mode}
                    onChange={(e) =>
                      edit({ ...field, mode: e.target.value as Extra["mode"] })
                    }
                  >
                    <option value="required">필수</option>
                    <option value="optional">선택</option>
                    <option value="hidden">숨김·보존</option>
                    <option value="readonly">읽기 전용</option>
                  </select>
                </label>
              </div>
              {(
                [
                  "admin",
                  "clerk",
                  "pastor",
                  "leader",
                  "education",
                  "member",
                ] as Role[]
              ).map((r) => (
                <div key={r} className="hm-line">
                  {roles[r]}
                  {(["readers", "writers"] as const).map((k) =>
                    k === "writers" &&
                    !["admin", "clerk", "pastor"].includes(r) ? null : (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={field[k].includes(r)}
                          onChange={() =>
                            edit({ ...field, [k]: toggle(field[k], r) })
                          }
                        />
                        {k === "readers" ? "보기" : "편집"}
                      </label>
                    ),
                  )}
                </div>
              ))}
              <button onClick={() => send({ action: "define", field })}>
                필드 설정 저장
              </button>
            </details>
          )}
          {v.fields.some(
            (x) =>
              (x.mode !== "hidden" && x.readers.length === 0) ||
              v.editable.includes(x.key) ||
              (x.readers.includes("admin") && x.mode !== "hidden"),
          ) && (
            <details>
              <summary>추가 필드 조회·입력</summary>
              <div className="hm-line">
                <select
                  aria-label="추가 필드"
                  value={key}
                  onChange={(e) => {
                    fieldKey(e.target.value);
                    fill("");
                    found([]);
                  }}
                >
                  <option value="">항목 선택</option>
                  {v.fields
                    .filter(
                      (x) =>
                        x.mode !== "hidden" &&
                        (!v.manage || x.readers.includes("admin")),
                    )
                    .map((x) => (
                      <option key={x.key} value={x.key}>
                        {x.title}
                      </option>
                    ))}
                </select>
                {f && (
                  <>
                    <ExtraInput field={f} value={value} change={fill} />
                    <button onClick={() => list("search")}>값 검색</button>
                    {v.editable.includes(key) && (
                      <button
                        onClick={() =>
                          send({ action: "fill", key, member: +member, value })
                        }
                      >
                        값 저장
                      </button>
                    )}
                    {v.aggregate && (
                      <button onClick={() => list("count")}>건수 조회</button>
                    )}
                    {v.download && (
                      <button onClick={() => list("export")}>
                        필드 내려받기
                      </button>
                    )}
                  </>
                )}
              </div>
              {matches.slice(0, 50).map((x) => (
                <p key={x.member}>
                  #{x.member} · {x.value}
                </p>
              ))}
            </details>
          )}
          {v.audit.length > 0 && (
            <details>
              <summary>처리 이력</summary>
              {v.audit
                .slice(-50)
                .reverse()
                .map((e, i) => (
                  <p key={i}>
                    {e.at} · {e.by} · {e.subject} · {e.action} · {e.reason}
                  </p>
                ))}
            </details>
          )}
        </>
      )}
      <p role="status">{msg}</p>
    </fieldset>
  );
}
export function ExtraInput({
  field: f,
  value,
  change,
}: {
  field: Extra;
  value: string;
  change: (s: string) => void;
}) {
  return (
    <label>
      {f.title}
      {f.mode === "required" && " *"}
      {f.type === "choice" ? (
        <select value={value} onChange={(e) => change(e.target.value)}>
          <option value="">선택</option>
          {f.options.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      ) : (
        <input
          type={f.type}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
      )}
    </label>
  );
}
