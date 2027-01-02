import { useEffect, useState } from "react";
import type {
  RecoveryPort,
  Progress,
  RestoreReview,
  Totals,
} from "../recovery";
import type { Query } from "../configuration";
const labels: Record<keyof Totals, string> = {
  people: "명부",
  imported: "원본 연결",
  family: "가족",
  households: "세대",
  org: "조직",
  seats: "소속",
  attendance: "출석",
  education: "양육",
  accounts: "본인 연결",
  donors: "기부자 참조",
  fields: "추가 값",
};
export default function RecoveryPanel({
  api,
  q,
}: {
  api: RecoveryPort;
  q: Query;
}) {
  const [progress, set] = useState<Progress>(),
    [msg, note] = useState(""),
    [review, show] = useState<RestoreReview>(),
    [busy, lock] = useState(false);
  const [choice, pick] = useState("");
  const { version, churchId } = q;
  useEffect(() => {
    let live = true;
    api
      .inspect(q)
      .then((x) => {
        if (live) set(x);
      })
      .catch(() => {
        if (live) note("자료 점검 실패");
      });
    return () => {
      live = false;
    };
  }, [api, version, churchId]);
  async function run(fn: () => Promise<void>) {
    lock(true);
    note("");
    try {
      await fn();
      set(await api.inspect(q));
    } catch {
      show(undefined);
      note(
        "처리 보류 · 무결성, 현재 권한, 저장 공간과 최신 버전을 확인한 뒤 재검사하세요.",
      );
    } finally {
      lock(false);
    }
  }
  const c = progress?.counts;
  return (
    <fieldset className="hm-card" disabled={busy}>
      <h3>통합 이관 및 복구</h3>
      <p>
        합성 자료 전용 · 원본을 수정한 뒤 각 업무에서 다시 검사하세요.
        미리보기만으로 자료를 반영하지 않습니다.
      </p>
      {progress && c && (
        <>
          <ol>
            {[
              "교회 설정과 기준 코드 · 설정 v" + version,
              "명부 · 원본 연결 " +
                c.imported +
                "명 · 추가 값 " +
                c.fields +
                "건",
              "세대 " + c.households + "개 · 구성원 " + c.family + "명",
              "조직 " + c.org + "개 · 소속 " + c.seats + "건",
              "출석 " + c.attendance + "건 · 교육·양육 " + c.education + "건",
              "심방·상담 · 배정된 교역자 화면에서 별도 검증",
              "계정 " + c.accounts + "건 · 기부자 참조 " + c.donors + "건",
              "저장 자료 v" +
                progress.revision +
                " · " +
                (progress.errors.length
                  ? "오류 확인 필요"
                  : "내부 참조 검사 통과") +
                " · 원본 대조는 별도 확인",
            ].map((x, i) => (
              <li key={x}>
                {x}
                <small>
                  {" "}
                  ·{" "}
                  {
                    [
                      "설정에서 변경·버전 복원",
                      c.imported
                        ? "반영됨 · 명부 배치 이력에서 취소 검토"
                        : "원본 명부 대기",
                      c.family
                        ? "연결됨 · 관계 배치에서 검토"
                        : "세대 자료 대기",
                      c.seats
                        ? "연결됨 · 관계 배치에서 검토"
                        : "소속 자료 대기",
                      c.attendance && c.education
                        ? "반영됨 · 유형별 미정정 배치만 취소 가능"
                        : "누락 유형 재검사",
                      "권한별 처리",
                      "연결 해제·정정 가능",
                      progress.errors.length ? "전환 보류" : "인수 승인 대기",
                    ][i]
                  }
                </small>
              </li>
            ))}
          </ol>
          <p>
            명부·관계·이력은 해당 업무에서 검사와 승인을 진행하세요. 반영 전에는
            검사를 취소하고, 반영 후에는 후속 연결이 없는 배치만 취소할 수
            있습니다. 계정은 연결 해제·정정을 사용하세요.
          </p>
          {progress.errors.map((x) => (
            <p role="alert" key={x}>
              {x}
            </p>
          ))}
          {progress.last && (
            <p>
              복구 기록 · {progress.last.at} ·{" "}
              {progress.last.protected ? "후속 변경 보호" : "동일 버전 복구"}
            </p>
          )}
          <div className="hm-line">
            <button
              onClick={() =>
                run(async () => {
                  show(undefined);
                  note("재검사 완료");
                })
              }
            >
              전체 재검사
            </button>
            <button
              disabled={!!progress.errors.length}
              onClick={() =>
                run(async () => {
                  const copy = await api.backup(q);
                  pick(copy.id);
                  show(undefined);
                  note("합성 백업 저장 완료");
                })
              }
            >
              교회 백업
            </button>
          </div>
          <label>
            복구 기준
            <select
              style={{ maxWidth: "100%" }}
              value={choice}
              onChange={(e) => {
                pick(e.target.value);
                show(undefined);
              }}
            >
              <option value="">백업 선택</option>
              {progress.checkpoints.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.kind === "before" ? "복구 직전" : "백업"} · v{x.revision} ·{" "}
                  {x.at}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!choice}
            onClick={() => run(async () => show(await api.preview(q, choice)))}
          >
            복구 미리보기
          </button>
          {review && (
            <section>
              <h4>현재 → 백업</h4>
              {(Object.keys(labels) as (keyof Totals)[]).map((k) => (
                <span key={k} className="hm-badge">
                  {labels[k]} {review.now[k]} → {review.then[k]}
                </span>
              ))}
              <p>
                {review.protected
                  ? "후속 변경이 있는 자료와 현재 권한은 보호합니다. 변경이 없는 영역과 교회 표시명·용어만 복원합니다."
                  : "같은 버전의 손상 자료를 복원합니다. 현재 권한을 재확인합니다."}{" "}
                복구 전 사본을 따로 보관합니다.
              </p>
              <div className="hm-line">
                <button
                  onClick={() =>
                    run(async () => {
                      await api.cancel(q, review.token);
                      show(undefined);
                      note("복구 취소");
                    })
                  }
                >
                  복구 취소
                </button>
                <button
                  className="hm-btn-primary"
                  onClick={() =>
                    run(async () => {
                      const result = await api.restore(q, review.token);
                      if (!result?.before || result.version !== version + 1)
                        throw Error();
                    })
                  }
                >
                  검사본 복구 승인
                </button>
              </div>
            </section>
          )}
        </>
      )}
      <p role="status">{msg}</p>
    </fieldset>
  );
}
