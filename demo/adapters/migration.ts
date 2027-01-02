import { supports, type IdentityData } from "./identity";
import type { Data, Field, Query, Rule } from "../../src/configuration";
import {
  targets,
  confirmReceipt,
  type Options,
  type Target,
  type Finding,
  type Scan,
  type MigrationPort,
  type EventSummary,
} from "../../src/migration";
import { statuses } from "../../src/importBatch";
import { readSource } from "./source";

type Source = {
  system: string;
  source: string;
  sheet: string;
  line: number;
  batch: string;
  keys: Partial<Record<Target, string>>;
};
export type Person = {
  id: number;
  revision: number;
  adult: boolean;
  values: Data;
  status?: string;
  origin?: Source;
};
type Change = {
  source?: string;
  extras?: { key: string; before?: string; after: string }[];
  line: number;
  before?: Person;
  memberId: number;
  revision: number;
};
type Journal = { event: EventSummary; changes: Change[] };
export type Ledger = {
  identity: IdentityData;
  people: Person[];
  revision: number;
  nextId: number;
  log: Journal[];
  maps: Record<string, Target[]>;
};
type Proposal = {
  extra: Record<string, string>;
  values: Data;
  origin: Source;
  old?: Person;
  status?: string;
};
type Guard = (q: Query, edit?: boolean) => Record<Field, Rule>;
const writable: Field[] = ["name", "member_no", "position", "phone", "email"];
const ids: Target[] = [
  "source",
  "member_no",
  "family",
  "organization",
  "departmentKey",
  "history",
  "phone",
];
const normalize = (s: string) => s.trim().toLowerCase();
const digits = (s: string) => s.replace(/\D/g, "");
function ensure(
  condition: unknown,
  message = "배치가 변경되었습니다. 다시 검사하세요.",
): asserts condition {
  if (!condition) throw Error(message);
}
function counts(values: string[]) {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}
function analyze(
  file: Awaited<ReturnType<typeof readSource>>,
  o: Options,
  db: Ledger,
  rules: Record<Field, Rule>,
) {
  const { headers, sheets, sheet, lines } = file;
  const key = JSON.stringify([o.system, o.history, headers]);

  const extraFields = new Map(
    db.identity.fields
      .filter(
        (f) =>
          !o.history &&
          ["optional", "required"].includes(f.mode) &&
          f.writers.includes("admin") &&
          f.readers.includes("admin"),
      )
      .map((f) => ["extra:" + f.key, f]),
  );
  const custom = Object.fromEntries(
    Array.from(extraFields, ([k, f]) => [
      k,
      "추가 · " + f.title + (f.mode === "required" ? " *" : ""),
    ]),
  );
  const labels: Record<string, string> = { ...targets, ...custom };
  const allowed = (t: Target) => Object.hasOwn(labels, t);
  const saved = db.maps[key]?.every(allowed) ? db.maps[key] : undefined;
  const mapping =
    o.mapping ??
    saved ??
    file.suggested.map((t, i) => {
      if (t !== "unknown") return t;
      const candidates = Array.from(extraFields).filter(([, f]) =>
        [f.key, f.title].some((x) => normalize(x) === normalize(headers[i])),
      );
      return candidates.length === 1 ? (candidates[0][0] as Target) : t;
    });
  ensure(
    mapping.length === headers.length && mapping.every(allowed),
    "열 매핑을 확인하세요.",
  );
  const warnings: string[] = [],
    unknown: number[] = [];
  const required: Target[] = o.history
    ? ["source", "history"]
    : [
        "source",
        ...(Object.keys(rules).filter(
          (k) => rules[k as Field] === "required",
        ) as Target[]),
      ];
  if (!o.history)
    for (const f of db.identity.fields)
      if (f.mode === "required") required.push(`extra:${f.key}`);
  if (!headers.length) warnings.push("제목 행이나 다른 시트를 선택하세요.");
  for (const k of required)
    if (!mapping.includes(k))
      warnings.push("필수 열 누락 · " + (labels[k] ?? "추가 필드"));
  for (const [i, k] of mapping.entries()) {
    if (k === "unknown") {
      unknown.push(i + 1);
      warnings.push(i + 1 + "열 미인식 · 매핑하거나 제외하세요.");
    }
    if (k === "skip" || k === "unknown") continue;
    if (mapping.indexOf(k) !== i) warnings.push(i + 1 + "열 중복 매핑");
    if (
      writable.includes(k as Field) &&
      !["required", "optional"].includes(rules[k as Field])
    )
      warnings.push(i + 1 + "열 허용되지 않은 항목");
  }
  const plan = new Map<number, Proposal>();
  const scan: Scan = {
    id: crypto.randomUUID(),
    sheets,
    sheet,
    headers,
    custom,
    mapping,
    warnings,
    unknown,
    rows: [],
    summary: { create: 0, change: 0, same: 0, hold: 0, exclude: 0 },
    stats: {},
    reused: !!saved && !o.mapping,
  };
  const stats = scan.stats;
  function add(k: string) {
    stats[k] = (stats[k] ?? 0) + 1;
  }
  const text = (r: (typeof lines)[number], k: Target) =>
    r.cells[mapping.indexOf(k)]?.text ?? "";
  const raw = lines.filter((r) => r.cells.some((c) => c.text || c.issue));
  stats["자료행"] = raw.length;
  stats["빈 행"] = lines.length - raw.length;
  const primary = o.history ? "history" : "source";
  const idCounts = counts(raw.map((r) => text(r, primary)));
  const names = counts(raw.map((r) => normalize(text(r, "name")))),
    phones = counts(raw.map((r) => digits(text(r, "phone")))),
    numbers = counts(raw.map((r) => normalize(text(r, "member_no"))));
  const bySource = new Map(
    db.people
      .filter((p) => p.origin?.system === o.system)
      .map((p) => [p.origin!.source, p]),
  );
  const index = (
    field: "name" | "phone" | "member_no",
    fn: (s: string) => string,
  ) => counts(db.people.map((p) => fn(p.values[field] ?? "")));
  const registered = index("name", normalize),
    contacts = index("phone", digits),
    codes = index("member_no", normalize);
  const existingExtras = new Map(
    db.identity.values.map((x) => [x.member + ":" + x.key, x.value]),
  );
  const only = o.only ? new Set(o.only) : undefined;
  for (const r of raw) {
    const line = r.line,
      issues: Finding["issues"] = [],
      diff: string[] = [];
    let blocked = warnings.length > 0;
    function note(reason: string, k: Target | number, stop = true) {
      const column = typeof k === "number" ? k : mapping.indexOf(k) + 1;
      issues.push({ column, reason });
      if (stop) blocked = true;
    }
    if (r.cells.length !== headers.length)
      note("열 수 불일치", r.cells.length + 1);
    const extra: Record<string, string> = {};
    const values: Data = {},
      links: Source["keys"] = {};
    for (const [i, c] of r.cells.entries()) {
      const k = mapping[i];
      if (c.issue) {
        add(c.issue);
        note(c.issue, i + 1, k !== "skip");
        continue;
      }
      if (!k || k === "skip" || k === "unknown") continue;
      const v = c.text;
      if (!v) {
        add("빈칸");
        if (required.includes(k)) {
          add(k === "source" ? "원본 ID 누락" : "필수값 누락");
          note("필수값 누락", i + 1);
        }
        continue;
      }
      const field = extraFields.get(k);
      if (field) {
        if ((c.raw ?? v).length > 100 || !supports(field, v))
          note("추가 필드 형식 또는 선택지 오류", i + 1);
        else {
          extra[field.key] = v;
          links[k] = c.raw ?? v;
        }
        continue;
      }
      if (c.numeric && ids.includes(k)) {
        add("숫자 ID");
        note("숫자형 · 앞자리 0 손실 위험", i + 1);
      }
      if (v.length > 100) note("길이 초과", i + 1);
      if (["registered", "birth", "date"].includes(k)) {
        const date = new Date(v);
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
          isNaN(+date) ||
          date.toISOString().slice(0, 10) !== v
        )
          note("날짜 오류", i + 1);
      }
      if (k === "phone" && (!digits(v) || !/^[+\d ()-]+$/.test(v)))
        note("연락처 형식 오류", i + 1);
      if (writable.includes(k as Field)) values[k as Field] = v;
      else if (k !== "status" && k !== "source") links[k] = v;
      if (["family", "organization", "departmentKey", "history"].includes(k)) {
        add(targets[k] + " 미연결");
        note("후속 연결 대기", i + 1, false);
      }
    }
    const statusText = text(r, "status"),
      status = statuses.get(statusText) ?? statusText.toUpperCase();
    if (status && ![...statuses.values()].includes(status))
      note("상태 오류", "status");
    const source = text(r, "source"),
      old = bySource.get(source);
    const duplicate = (idCounts.get(text(r, primary)) ?? 0) > 1;
    if (duplicate) {
      add("중복 ID 행");
      note("원본 ID 중복", primary);
    }
    const subtotal = r.cells.some((c) =>
      /^(소계|합계|총계|총합계)$/.test(c.text),
    );
    if (r.hidden) {
      add("숨김");
      note("숨김 행", 1, false);
    }
    if (subtotal) {
      add("소계");
      note("소계 행", 1, false);
    }
    if (r.merged) {
      add("병합");
      note("병합 셀", 1);
    }
    if (!o.history) {
      const match = (
        k: "name" | "phone" | "member_no",
        fn: (s: string) => string,
        local: Map<string, number>,
        existing: Map<string, number>,
      ) => {
        const v = fn(values[k] ?? "");
        if (
          v &&
          (!old || fn(old.values[k] ?? "") !== v) &&
          ((local.get(v) ?? 0) > 1 || existing.has(v))
        ) {
          note(targets[k] + " 중복 후보", k);
          return true;
        }
        return false;
      };
      if (
        [
          match("name", normalize, names, registered),
          match("phone", digits, phones, contacts),
          match("member_no", normalize, numbers, codes),
        ].some(Boolean) ||
        duplicate
      )
        add("중복 후보");
    }
    if (o.history) note("이력 연결 전용", "history");
    const origin: Source = {
      system: o.system,
      source,
      line,
      sheet,
      batch: scan.id,
      keys: { ...old?.origin?.keys, ...links },
    };
    if (old && !blocked) {
      for (const [k, v] of Object.entries(values) as [Field, string][]) {
        if (v !== old.values[k]) {
          if (["phone", "email"].includes(k))
            diff.push(targets[k as Target] + " · 보호값 변경");
          else
            diff.push(
              targets[k as Target] + " · " + (old.values[k] || "—") + " → " + v,
            );
        }
      }
      if (status && old.status !== status)
        diff.push("상태 · " + (old.status || "—") + " → " + status);
      for (const [k, v] of Object.entries(links))
        if (k.startsWith("extra:")) {
          if (
            existingExtras.get(old.id + ":" + k.slice(6)) !==
              extra[k.slice(6)] ||
            old.origin?.keys[k as Target] !== v
          )
            diff.push(labels[k] + " 변경");
        } else if (old.origin?.keys[k as Target] !== v)
          diff.push(targets[k as Target] + " 변경");
    }
    const kind =
      r.hidden || subtotal || (only && !only.has(line))
        ? "exclude"
        : blocked
          ? "hold"
          : !old
            ? "create"
            : diff.length
              ? "change"
              : "same";
    if (kind === "create" || kind === "change")
      plan.set(line, {
        extra,
        old,
        values,
        origin,
        status: status || old?.status,
      });
    scan.rows.push({ line, kind, issues, diff });
    scan.summary[kind]++;
  }
  return { scan, key, plan };
}

export function migration<T extends Ledger>(
  read: () => T,
  commit: (db: T) => void,
  guard: Guard,
  by: string,
  reset: () => void,
): MigrationPort {
  type Stage = ReturnType<typeof analyze> & {
    version: number;
    revision: number;
    system: string;
  };
  let pending: Stage | undefined;
  const event = (s: Stage, state: EventSummary["state"]): EventSummary => ({
    id: s.scan.id,
    state,
    system: s.system,
    sheet: s.scan.sheet,
    version: s.version,
    at: new Date().toISOString(),
    by,
    created: 0,
    updated: 0,
    failed: 0,
    held: s.scan.summary.hold,
    skipped: s.scan.rows.length - s.scan.summary.hold,
  });
  const stage = (q: Query, id: string) => {
    guard(q);
    ensure(
      pending &&
        pending.scan.id === id &&
        pending.version === q.version &&
        pending.revision === read().revision,
    );
    return pending;
  };
  return {
    async scan(q, file, o) {
      q = { ...q };
      o = structuredClone(o);
      guard(q);
      o.system = o.system.trim();
      ensure(
        /^[\p{L}\d._-]{1,48}$/u.test(o.system),
        "원본 시스템 코드를 확인하세요.",
      );
      pending = undefined;
      const parsed = await readSource(file, o);
      const rules = guard(q);
      const db = read();
      pending = {
        ...analyze(parsed, o, db, rules),
        version: q.version,
        system: o.system,
        revision: db.revision,
      };
      return structuredClone(pending.scan);
    },
    async remember(q, id) {
      const s = stage(q, id);
      ensure(!s.scan.warnings.length, "매핑을 확인하세요.");
      const db = structuredClone(read());
      db.maps[s.key] = s.scan.mapping;
      commit(db);
      s.revision = read().revision;
    },
    async approve(q, id, lines) {
      const s = stage(q, id);
      ensure(
        Array.isArray(lines) &&
          lines.length &&
          new Set(lines).size === lines.length,
        "승인할 행을 확인하세요.",
      );
      const db = structuredClone(read()),
        changes: Change[] = [];
      const indexed = new Map(
        db.identity.values.map((v) => [v.member + ":" + v.key, v]),
      );
      const summary = event(s, "applied");
      for (const line of lines) {
        const row = s.plan.get(line);
        ensure(row, "반영 불가 행입니다.");
        const { values, origin, status, old } = row;
        let p: Person;
        if (old) {
          guard(q, true);
          const index = db.people.findIndex((x) => x.id === old.id);
          ensure(db.people[index]?.revision === old.revision);
          p = {
            ...old,
            values: { ...old.values, ...values },
            revision: old.revision + 1,
            origin,
            status,
          };
          db.people[index] = p;
          summary.updated++;
        } else {
          p = {
            id: db.nextId++,
            values,
            adult: false,
            revision: 1,
            origin,
            status: status ?? "ACTIVE",
          };
          db.people.push(p);
          summary.created++;
        }
        summary.skipped--;
        const extras = Object.entries(row.extra).map(([key, after]) => {
          const item = indexed.get(p.id + ":" + key),
            before = item?.value;
          if (item) item.value = after;
          else db.identity.values.push({ member: p.id, key, value: after });
          return { key, before, after };
        });
        changes.push({
          source: origin.source,
          extras: extras.length ? extras : undefined,
          memberId: p.id,
          line,
          revision: p.revision,
          before: old,
        });
      }
      const receipt = confirmReceipt(
        {
          ...summary,
          links: changes.map(({ line, memberId }) => ({ line, memberId })),
        },
        s.scan,
        lines,
      );
      db.log.push({ event: summary, changes });
      commit(db);
      pending = undefined;
      return receipt;
    },
    async cancel(q, id) {
      guard(q);
      const db = structuredClone(read());
      const entry = [...db.log].reverse().find((x) => x.event.id === id);
      if (!entry) {
        const s = stage(q, id),
          cancelled = event(s, "cancelled");
        db.log.push({ event: cancelled, changes: [] });
        commit(db);
        pending = undefined;
        return structuredClone(cancelled);
      }
      guard(q, true);
      ensure(entry.event.state === "applied", "취소할 수 없는 배치입니다.");
      const undo = new Map(entry.changes.map((c) => [c.memberId, c]));
      for (const c of undo.values()) {
        const p = db.people.find((x) => x.id === c.memberId);
        ensure(
          p?.revision === c.revision && p.origin?.batch === id,
          "후속 변경이 있어 취소할 수 없습니다.",
        );
      }
      for (const c of undo.values())
        for (const x of c.extras ?? []) {
          const v = db.identity.values.find(
            (v) => v.member === c.memberId && v.key === x.key,
          );
          ensure(v && v.value === x.after, "후속 추가 필드 변경 확인");
          if (x.before !== undefined) v.value = x.before;
          else db.identity.values.splice(db.identity.values.indexOf(v), 1);
        }
      db.people = db.people.flatMap((p) => {
        const c = undo.get(p.id);
        if (!c) return [p];
        return c.before ? [{ ...c.before, revision: p.revision + 1 }] : [];
      });
      const reverted = {
        ...entry.event,
        state: "reverted" as const,
        by,
        at: new Date().toISOString(),
      };
      db.log.push({ event: reverted, changes: [] });
      commit(db);
      return structuredClone(reverted);
    },
    async links(q, id) {
      guard(q);
      const entry = [...read().log].reverse().find((x) => x.event.id === id);
      ensure(entry?.event.state === "applied", "반영된 배치가 아닙니다.");
      return entry.changes.map(({ line, memberId }) => ({ line, memberId }));
    },
    async log(q) {
      guard(q);
      const latest = new Map<string, EventSummary>();
      for (const { event } of read().log) latest.set(event.id, event);
      return structuredClone([...latest.values()]);
    },
    async reset(q) {
      guard(q, true);
      reset();
      pending = undefined;
    },
  };
}
