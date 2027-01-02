import type { Calendar } from "../../src/history";
import {
  historyColumns,
  historyTypes,
  type HistoryType,
  type HistoryInput,
  type HistoryPage,
  type HistoryPort,
  type HistoryReview,
  type HistoryFilter,
  type Revision,
} from "../../src/history";
import type { Grant, Query, Role } from "../../src/configuration";
import type {
  AttendanceStatus,
  PastoralVisibility,
} from "../../src/contracts/workspace";
import type { Ledger } from "./migration";
import { historicalLinks, scopeIndex, type Graph } from "./relations";
import { readSource } from "./source";

type Row = HistoryInput & {
  person: number;
  unit?: string;
  household?: string;
  sealed?: boolean;
  changes?: Revision[];
};
type Batch = {
  id: string;
  by: string;
  at: string;
  system: string;
  kind: HistoryType;
  rows: Row[];
  cancelled?: string;
};
export type Journal = Batch[];
type DB = Ledger & {
  calendars?: (Calendar & { at: string; by: string })[];
  church: string;
  graph?: Graph;
  journal?: Journal;
};
type Gate = (q: Query) => Grant;
const fields = Object.keys(historyColumns) as (keyof HistoryInput)[];
const stored = [
  ...fields,
  "person",
  "unit",
  "household",
  "sealed",
  "changes",
] as const;
// Only the demo host persists synthetic rows. Avoid storing repeated property names per record.
export function packJournal(journal: Journal) {
  return journal.map((b) => {
    const keys = stored.filter((k) => b.rows.some((r) => r[k] !== undefined));
    return { ...b, keys, rows: b.rows.map((r) => keys.map((k) => r[k])) };
  });
}
export function unpackJournal(packed: ReturnType<typeof packJournal>): Journal {
  return packed.map(({ keys, rows, ...b }) => ({
    ...b,
    rows: rows.map((values) => {
      const row: Record<string, unknown> = {};
      for (let i = 0; i < keys.length; i++)
        if (values[i] != null && stored.includes(keys[i]))
          row[keys[i]] = values[i];
      return row as Row;
    }),
  }));
}
const current = (db: DB) => db.journal?.filter((b) => !b.cancelled) ?? [];
export function protectLinks(db: DB) {
  if (!db.journal?.length && !db.calendars?.length) return;
  const links = historicalLinks(db);
  check(
    db.calendars
      ?.at(-1)
      ?.slots.every((x) => links.unitAt(x.system, x.org, x.date)) ?? true,
    "연결된 개최 회차 확인",
  );
  for (const b of current(db))
    for (const r of b.rows) {
      const bound = links.resolve(b.system, r.person, r.date!, r.org, r.home);
      check(
        links.member(b.system, r.member!)?.id === r.person &&
          bound.unit === r.unit &&
          bound.household === r.household,
        "연결된 이력을 먼저 확인하세요.",
      );
    }
}
const attendance: Record<AttendanceStatus, string> = {
  PRESENT: "출석",
  ABSENT: "결석",
  LATE: "지각",
  EXCUSED: "사유결석",
};
const education = {
  REGISTERED: "등록",
  IN_PROGRESS: "진행",
  CANCELLED: "취소",
  DONE: "완료",
  COMPLETED: "수료",
};
const care = (kind: HistoryType) => kind === "visit" || kind === "counsel";
const visibility: PastoralVisibility[] = [
  "PASTOR_ONLY",
  "ASSIGNED_ONLY",
  "MINISTRY_STAFF",
];
const staff = ["P1", "P2", "L1"];
function status(kind: HistoryType, value = "") {
  const dict = kind === "attendance" ? attendance : education;
  return Object.entries(dict).find(([k, t]) => k === value || t === value)?.[0];
}
const day = (d?: string) =>
  !!d &&
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;
function check(x: unknown, message = "이력 처리 권한이 없습니다."): asserts x {
  if (!x) throw Error(message);
}
function kindOf(q: Query) {
  check(Object.hasOwn(historyTypes, q.feature) && q.id === undefined);
  return q.feature as HistoryType;
}
const normalize = (s: string) => s.replace(/\s/g, "").toLowerCase();
const alias = new Map<string, keyof HistoryInput>([
  ["교인id", "member"],
  ["이력id", "record"],
  ["담당자", "staff"],
  ["출석일", "date"],
  ["심방일", "date"],
  ["상담일", "date"],
  ["시작일", "date"],
  ["수료일", "end"],
  ["출석상태", "status"],
  ["출결", "status"],
  ["수료상태", "status"],
  ["모임명", "meeting"],
  ["예배명", "meeting"],
  ["모임id", "meeting"],
  ["회차id", "session"],
  ["과정", "course"],
  ["열람권한", "visibility"],
]);
for (const k of fields) {
  alias.set(normalize(k), k);
  alias.set(normalize(historyColumns[k]), k);
}
const extras: Record<HistoryType, string[]> = {
  attendance: ["meeting", "session", "status"],
  education: ["course", "cohort", "name", "end", "status"],
  visit: [
    "home",
    "visitType",
    "participants",
    "visibility",
    "follow",
    "title",
    "body",
  ],
  counsel: ["visibility", "title", "body"],
};
const common = ["church", "date", "time", "record", "org", "staff", "member"];
const same = (a: Row, b: Row) => fields.every((k) => a[k] === b[k]);
const natural = (kind: HistoryType, r: Row) =>
  JSON.stringify(
    kind === "attendance"
      ? [r.person, r.date, r.meeting, r.session]
      : [r.person, r.course, r.cohort],
  );
const keyOf = (kind: HistoryType, r: Row) =>
  JSON.stringify(
    kind === "attendance"
      ? [r.date!.slice(0, 7), r.meeting, r.session, r.status]
      : kind === "education"
        ? [r.date!.slice(0, 4), r.course, r.cohort, r.status]
        : [r.date!.slice(0, 4), r.staff],
  );
function validStaff(kind: HistoryType, who: string, scope?: string) {
  return (
    (staff.includes(who) || (kind === "education" && who === "education")) &&
    (!(kind === "counsel" || scope === "PASTOR_ONLY") || who.startsWith("P"))
  );
}
function parse(
  input: HistoryInput,
  db: DB,
  kind: HistoryType,
  system: string,
  links: ReturnType<typeof historicalLinks>,
) {
  const r: Row = { person: 0 };
  for (const k of fields) {
    const v = input[k];
    if (!v) continue;
    check(
      typeof v === "string" &&
        v.length <= (k === "body" ? 2000 : 120) &&
        (common.includes(k) || extras[kind].includes(k)),
      "열 형식 또는 배치 유형 오류",
    );
    if (v.trim()) r[k] = k === "body" ? v : v.trim();
  }
  check(!r.church || r.church === db.church, "교회 불일치");
  check(r.member && r.record && day(r.date), "성도·기록 ID 또는 날짜 오류");
  if (r.time)
    check(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(r.time), "시각 오류");
  const person = links.member(system, r.member);
  check(person, "미연결 교인");
  r.person = person.id;
  check(r.staff && validStaff(kind, r.staff, r.visibility), "미연결 담당자");
  const bound = links.resolve(system, r.person, r.date!, r.org, r.home);
  check(!r.org || bound.unit, "발생일 조직 미연결");
  check(!r.home || bound.household, "발생일 세대 미연결");
  if (bound.unit) r.unit = bound.unit;
  if (bound.household) r.household = bound.household;
  if (care(kind)) {
    check(r.body && r.visibility, "본문 또는 공개 범위 누락");
    if (!visibility.includes(r.visibility as PastoralVisibility))
      r.sealed = true;
    if (kind === "visit") {
      check(r.visitType, "심방 유형 누락");
      if (r.follow) check(day(r.follow) && r.follow >= r.date!, "후속일 오류");
      if (r.participants)
        check(
          r.participants.split("|").every((id) => staff.includes(id)),
          "미연결 참여자",
        );
    }
  } else {
    r.status = status(kind, r.status);
    check(r.status, "상태 누락 또는 오류");
    if (kind === "attendance") check(r.meeting && r.session, "모임·회차 누락");
    else {
      check(r.course && r.name && r.cohort, "과정·기수 누락");
      if (r.end) check(day(r.end) && r.end >= r.date!, "종료일 오류");
    }
  }
  return r;
}
function permissions(
  db: DB,
  grant: Grant,
  role: Role,
  actor: string,
  kind: HistoryType,
) {
  const scoped = scopeIndex(db, grant);
  const members = new Set(
    db.people
      .filter(
        (p) =>
          grant.scope === "all" ||
          (grant.scope === "assigned" &&
            (scoped
              ? scoped.has(p.id)
              : !!grant.organization &&
                [p.values.group, p.values.department].includes(
                  grant.organization,
                ))),
      )
      .map((p) => p.id),
  );
  const canWrite =
    grant.edit &&
    (care(kind)
      ? role === "pastor"
      : role === "admin" ||
        role === "clerk" ||
        role === "pastor" ||
        (role === "education" && kind === "education"));
  const visible = (r: Row) =>
    members.has(r.person) &&
    !r.sealed &&
    (!care(kind) ||
      (r.staff === actor &&
        visibility.includes(r.visibility as PastoralVisibility) &&
        (role === "pastor" ||
          (kind === "visit" &&
            role === "leader" &&
            r.visibility !== "PASTOR_ONLY"))));
  const canImport =
    canWrite &&
    (care(kind)
      ? role === "pastor"
      : grant.create || (role === "education" && kind === "education"));
  return { visible, members, canWrite, canImport };
}
function matches(r: Row, f: HistoryFilter) {
  return (
    (!f.start || r.date! >= f.start) &&
    (!f.end || r.date! <= f.end) &&
    (!f.org || f.org === r.org || f.org === r.unit) &&
    (!f.status || r.status === f.status) &&
    (!f.meeting || f.meeting === r.meeting) &&
    (!f.session || r.session === f.session) &&
    (!f.course || r.course === f.course) &&
    (!f.cohort || r.cohort === f.cohort) &&
    (!f.search ||
      [r.title, r.body, r.staff, r.meeting, r.course, r.name, r.member].some(
        (x) => x?.includes(f.search!),
      ))
  );
}
function query(
  db: DB,
  q: Query,
  f: HistoryFilter,
  grant: Grant,
  role: Role,
  actor: string,
) {
  const kind = kindOf(q);
  const { visible, members, canWrite, canImport } = permissions(
    db,
    grant,
    role,
    actor,
    kind,
  );
  const page: HistoryPage = {
    total: 0,
    rows: [],
    counts: {},
    units: {},
    rate: { present: 0, recorded: 0 },
    batches: [],
    compareAllowed:
      kind === "attendance" &&
      !q.archive &&
      q.person === undefined &&
      grant.scope === "all" &&
      ["admin", "clerk"].includes(role),
    canWrite: !q.archive && canWrite,
    canImport: !q.archive && canImport,
  };
  const data: { batch: Batch; r: Row; index: number }[] = [];
  const marked = new Set<number>();
  for (const batch of current(db)) {
    if (batch.kind !== kind) continue;
    if (
      page.canImport &&
      q.person === undefined &&
      batch.by === actor &&
      batch.rows.every(visible)
    )
      page.batches.push(batch.id);
    batch.rows.forEach((r, index) => {
      if (!visible(r) || (q.person !== undefined && q.person !== r.person))
        return;
      if (!matches(r, f)) return;
      data.push({ batch, r, index });
      const k = keyOf(kind, r);
      page.counts[k] = (page.counts[k] ?? 0) + 1;
      if (kind === "attendance") {
        marked.add(r.person);
        const unit = r.unit ?? "미지정";
        const stat = (page.units[unit] ??= { present: 0, recorded: 0 });
        for (const target of [stat, page.rate]) {
          target.recorded++;
          if (r.status === "PRESENT") target.present++;
        }
      }
    });
  }
  if (
    kind === "attendance" &&
    f.start &&
    f.start === f.end &&
    f.meeting &&
    f.session &&
    !f.search &&
    !f.status
  ) {
    let roster = members;
    if (f.org) {
      const links = historicalLinks(db);
      roster = new Set<number>();
      const origins = new Set(
        data.map(({ batch, r }) => JSON.stringify([batch.system, r.org])),
      );
      for (const pair of origins) {
        const [system, org] = JSON.parse(pair);
        for (const id of links.roster(system, org, f.start))
          if (members.has(id)) roster.add(id);
      }
    }
    if (!f.org || roster.size)
      page.unmarked = [...roster].filter(
        (n) => (q.person === undefined || q.person === n) && !marked.has(n),
      ).length;
  }
  data.sort((a, b) =>
    ((b.r.date ?? "") + (b.r.time ?? "")).localeCompare(
      (a.r.date ?? "") + (a.r.time ?? ""),
    ),
  );
  const start = Math.max(0, Math.floor(f.page ?? 0)) * 20;
  page.total = data.length;
  page.rows = data.slice(start, start + 20).map(({ batch, r, index }) => ({
    ...r,
    id: batch.id + "/" + index,
    batch: batch.id,
    system: batch.system,
    changes: r.changes ?? [],
  }));
  return structuredClone(page);
}
export function historyPort<T extends DB>(
  read: () => T,
  save: (db: T) => void,
  gate: Gate,
  actor: string,
  role: Role,
  delay: () => Promise<void>,
  subscribe: HistoryPort["subscribe"],
  invalidate: (actors: string[]) => void,
): HistoryPort {
  let stage: { batch: Batch; revision: number; version: number } | undefined;
  const access = (q: Query) => {
    const kind = kindOf(q),
      grant = gate(q);
    return permissions(read(), grant, role, actor, kind);
  };
  function writing(q: Query, edit = false) {
    const a = access(q);
    check(
      !q.archive && q.person === undefined && (edit ? a.canWrite : a.canImport),
    );
    return a;
  }
  function calendar(q: Query) {
    check(
      q.feature === "attendance" &&
        !q.archive &&
        q.person === undefined &&
        gate(q).scope === "all" &&
        ["admin", "clerk"].includes(role),
    );
    const current = read().calendars?.at(-1);
    return {
      revision: current?.revision ?? 0,
      slots: structuredClone(current?.slots ?? []),
    };
  }
  const api: HistoryPort = {
    subscribe,
    async calendar(q) {
      return calendar(q);
    },
    async publish(q, input) {
      q = { ...q };
      input = structuredClone(input);
      const db = read();
      check(
        calendar(q).revision === input.revision && gate(q).edit,
        "409 회차 원장 재조회 필요",
      );
      await api.compare!(q, input.slots);
      check(
        read() === db &&
          calendar(q).revision === input.revision &&
          gate(q).edit,
        "409 회차 원장 재조회 필요",
      );
      const value = {
        slots: input.slots,
        revision: input.revision + 1,
        by: actor,
        at: new Date().toISOString(),
      };
      save({ ...db, calendars: [...(db.calendars ?? []), value] });
      invalidate(["admin", "clerk"]);
      return calendar(q);
    },
    async compare(q, slots) {
      check(
        q.feature === "attendance" &&
          !q.archive &&
          q.person === undefined &&
          gate(q).scope === "all" &&
          ["admin", "clerk"].includes(role),
      );
      check(Array.isArray(slots) && slots.length > 0 && slots.length <= 1000);
      const db = read(),
        links = historicalLinks(db);
      const marks = new Map<string, { system: string; row: Row }>(),
        seen = new Set<string>();
      for (const batch of current(db)) {
        if (batch.kind !== "attendance") continue;
        for (const r of batch.rows) {
          marks.set(JSON.stringify([r.date, r.meeting, r.session, r.person]), {
            system: batch.system,
            row: r,
          });
        }
      }
      const totals = {
        held: 0,
        cancelled: 0,
        eligible: 0,
        PRESENT: 0,
        LATE: 0,
        ABSENT: 0,
        EXCUSED: 0,
        missing: 0,
      };
      for (const slot of slots) {
        const { system, date, org, meeting, session, cancelled } = slot;
        check(
          day(date) &&
            [system, org, meeting, session].every(
              (x) => typeof x === "string" && x.trim(),
            ) &&
            typeof cancelled === "boolean",
          "회차 입력 확인",
        );
        check(links.unitAt(system, org, date), "해당 일자에 없는 조직");
        const key = JSON.stringify([system, org, date, meeting, session]);
        check(!seen.has(key), "중복 회차");
        seen.add(key);
        if (cancelled) {
          totals.cancelled++;
          continue;
        }
        totals.held++;
        const roster = links.roster(system, org, date);
        for (const person of roster) {
          const mark = JSON.stringify([date, meeting, session, person]);
          check(!seen.has(mark), "중복 대상자");
          seen.add(mark);
          totals.eligible++;
          const hit = marks.get(mark);
          const value =
            hit &&
            hit.system === system &&
            (!hit.row.org || hit.row.org === org)
              ? hit.row.status
              : undefined;
          if (
            value === "PRESENT" ||
            value === "ABSENT" ||
            value === "EXCUSED" ||
            value === "LATE"
          )
            totals[value]++;
          else totals.missing++;
        }
      }
      const { eligible, PRESENT, LATE, EXCUSED, missing } = totals;
      const ratio = (n: number, d: number) => (d ? n / d : null);
      return {
        ...totals,
        recordedRate: ratio(PRESENT, eligible - missing),
        heldRate: ratio(PRESENT + LATE, eligible),
        adjustedRate: ratio(PRESENT + LATE, eligible - EXCUSED),
      };
    },
    async list(q, f) {
      q = { ...q };
      f = { ...f };
      kindOf(q);
      gate(q);
      await delay();
      const grant = gate(q);
      return query(read(), q, f, grant, role, actor);
    },
    async review(q, input, opts) {
      stage = undefined;
      q = { ...q };
      const kind = kindOf(q);
      writing(q);
      const { system, sheet = 1, header = 1, start = header + 1 } = opts;
      check(
        /^[\p{L}\d_.-]{1,48}$/u.test(system) || system === "@local",
        "원본 시스템 오류",
      );
      const result: HistoryReview = {
        token: crypto.randomUUID(),
        added: 0,
        same: 0,
        sealed: 0,
        total: 0,
        sheets: [],
        errors: [],
      };
      let rows: { line: number; input: HistoryInput }[];
      if (Array.isArray(input))
        rows = input.map((input, i) => ({ line: i + 1, input }));
      else {
        const source = await readSource(input, {
          system,
          sheet,
          header,
          start,
          history: true,
        });
        result.sheets = source.sheets;
        const keys = source.headers.map((x) => alias.get(normalize(x)));
        if (
          !keys.length ||
          keys.includes(undefined) ||
          new Set(keys).size !== keys.length
        ) {
          result.errors.push({
            line: header,
            message: "제목 행·미인식·중복 열 확인",
          });
          return result;
        }
        rows = source.lines
          .filter((x) => x.cells.some((c) => c.text || c.issue))
          .map((x) => {
            if (
              x.hidden ||
              x.merged ||
              x.cells.length !== keys.length ||
              x.cells.some(
                (c, i) =>
                  c.issue ||
                  (c.numeric &&
                    ["member", "record", "org", "home", "staff"].includes(
                      keys[i]!,
                    )),
              )
            )
              result.errors.push({
                line: x.line,
                message: "숨김·병합·수식·오류·숫자 ID 확인",
              });
            return {
              line: x.line,
              input: Object.fromEntries(
                keys.map((k, i) => [k!, x.cells[i]?.text ?? ""]),
              ),
            };
          });
      }
      const a = writing(q),
        db = read(),
        links = historicalLinks(db);
      const batch: Batch = {
        kind,
        system,
        id: result.token,
        at: new Date().toISOString(),
        by: actor,
        rows: [],
      };
      const registered = new Map<string, Row>(),
        unique = new Set<string>(),
        seen = new Set<string>();
      for (const b of current(db)) {
        if (b.kind !== kind) continue;
        for (const r of b.rows) {
          if (b.system === system) registered.set(r.record!, r);
          if (!care(kind)) unique.add(natural(kind, r));
        }
      }
      result.total = rows.length;
      for (const { line, input } of rows) {
        try {
          const row = parse(input, db, kind, system, links);
          if (role === "education")
            check(row.staff === actor && row.status === "REGISTERED");
          check(
            a.members.has(row.person) && (!care(kind) || row.staff === actor),
          );
          check(!seen.has(row.record!), "파일 내 기록 ID 중복");
          seen.add(row.record!);
          const old = registered.get(row.record!);
          if (old) {
            check(a.visible(old) || (old.sealed && old.staff === actor));
            check(same(old, row), "기존 기록과 불일치 · 정정 절차 필요");
            result.same++;
            continue;
          }
          if (kind === "attendance" && db.calendars?.length) {
            const slot = db.calendars
              .at(-1)!
              .slots.find(
                (x) =>
                  x.system === system &&
                  x.date === row.date &&
                  x.org === row.org &&
                  x.meeting === row.meeting &&
                  x.session === row.session,
              );
            check(slot && !slot.cancelled, "모임 회차 미개최 또는 취소");
          }
          if (!care(kind)) {
            const k = natural(kind, row);
            check(!unique.has(k), "회차 또는 기수 중복");
            unique.add(k);
          }
          if (row.sealed) result.sealed++;
          batch.rows.push(row);
        } catch (e) {
          result.errors.push({
            line,
            message:
              e instanceof Error &&
              /^(교회|성도|시각|미연결|발생일|본문|심방|후속|상태|모임|과정|종료일|파일 내|기존 기록|회차|열 형식)/.test(
                e.message,
              )
                ? e.message
                : "연결 또는 권한 확인",
          });
        }
      }
      if (!result.errors.length && batch.rows.length) {
        result.added = batch.rows.length;
        stage = { batch, version: q.version, revision: db.revision };
      }
      return result;
    },
    async apply(q, token) {
      writing(q);
      const s = stage,
        db = read();
      check(
        s &&
          s.batch.kind === q.feature &&
          s.batch.id === token &&
          s.version === q.version &&
          s.revision === db.revision,
        "409 이력 재검사 필요",
      );
      const eligible = writing(q).members;
      check(s.batch.rows.every((r) => eligible.has(r.person)));
      save({ ...db, journal: [...(db.journal ?? []), s.batch] });
      stage = undefined;
      return {
        id: token,
        added: s.batch.rows.length,
        sealed: s.batch.rows.filter((x) => x.sealed).length,
      };
    },
    async amend(q, id, version, value, reason) {
      const a = writing(q, true),
        kind = kindOf(q);
      const [bid, num] = id.split("/");
      const db = structuredClone(read()),
        batch = current(db).find((x) => x.id === bid && x.kind === kind),
        row = batch?.rows[Number(num)];
      check(row && id === bid + "/" + Number(num) && a.visible(row));
      check((row.changes?.length ?? 0) === version, "409 이력 재조회 필요");
      check(
        typeof reason === "string" && reason.trim() && reason.length <= 200,
        "정정 사유 확인",
      );
      const previous = care(kind) ? row.staff : row.status;
      const next = care(kind) ? value : status(kind, value);
      check(previous && next && previous !== next, "정정 값 확인");
      if (care(kind)) {
        check(validStaff(kind, next, row.visibility));
        row.staff = next;
      } else row.status = next;
      (row.changes ??= []).push({
        by: actor,
        at: new Date().toISOString(),
        reason: reason.trim(),
        previous,
        next,
      });
      save(db);
      invalidate([actor, ...(care(kind) ? [next] : [])]);
      return { id, version: version + 1 };
    },
    async undo(q, id) {
      const a = writing(q),
        db = structuredClone(read());
      const batch = current(db).find(
        (x) => x.id === id && x.kind === q.feature,
      );
      check(batch && batch.by === actor && batch.rows.every(a.visible));
      check(
        batch.rows.every((r) => !r.changes?.length),
        "후속 변경이 있어 취소할 수 없습니다.",
      );
      batch.cancelled = new Date().toISOString();
      save(db);
      invalidate([actor]);
    },
  };
  return api;
}

export function checkHistory(
  db: DB,
  links: ReturnType<typeof historicalLinks>,
) {
  const records = new Set<string>(),
    keys = new Set<string>();
  try {
    for (const b of current(db))
      for (const r of b.rows) {
        const id = JSON.stringify([b.kind, b.system, r.record]);
        if (
          records.has(id) ||
          !r.record ||
          !day(r.date) ||
          !r.staff ||
          !validStaff(b.kind, r.staff, r.visibility) ||
          (r.church && r.church !== db.church)
        )
          return false;
        records.add(id);
        const bound = links.resolve(b.system, r.person, r.date!, r.org, r.home);
        if (
          !r.member ||
          links.member(b.system, r.member)?.id !== r.person ||
          bound.unit !== r.unit ||
          bound.household !== r.household ||
          (r.org && !bound.unit) ||
          (r.home && !bound.household)
        )
          return false;
        if (care(b.kind)) {
          if (
            !r.body ||
            !r.visibility ||
            (!r.sealed &&
              !visibility.includes(r.visibility as PastoralVisibility))
          )
            return false;
          continue;
        }
        const k = b.kind + natural(b.kind, r);
        if (keys.has(k) || !status(b.kind, r.status)) return false;
        keys.add(k);
        if (
          b.kind === "education"
            ? !r.course ||
              !r.name ||
              !r.cohort ||
              (r.end && (!day(r.end) || r.end < r.date!))
            : !r.meeting || !r.session
        )
          return false;
      }
    return true;
  } catch {
    return false;
  }
}
