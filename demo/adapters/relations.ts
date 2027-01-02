import {
  columns,
  localDate,
  relationKinds,
  type Input,
  type Kind,
  type RelationPort,
  type Review,
  type Filter,
  type Snapshot,
} from "../../src/relations";
import type {
  Feature,
  Field,
  Grant,
  Query,
  Rule,
} from "../../src/configuration";
import type { Ledger, Person } from "./migration";
import { readSource } from "./source";
import { statuses } from "../../src/importBatch";

type Entry = Input & {
  id: number;
  kind: Kind;
  system: string;
  ref: string;
  from: string;
  uid: string;
  person?: number;
  leader?: number;
  batch: string;
  at: string;
  by: string;
  line: number;
  sheet: string;
};
type Batch = {
  id: string;
  at: string;
  by: string;
  count: number;
  features: Feature[];
  undo?: { at: string; by: string };
};
export type Graph = { nodes: Entry[]; batches: Batch[]; serial: number };
type DB = Ledger & { church: string; graph?: Graph };
type Access = { grant: Grant; fields: Record<Field, Rule>; admin: boolean };
const graph = (db: DB): Graph =>
  db.graph ?? { nodes: [], batches: [], serial: 0 };
const key = (system: string, code?: string) => JSON.stringify([system, code]);
const valid = (day: string) =>
  /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;
const live = (r: Entry, d: string) => r.from <= d && (!r.until || r.until > d);
const code = (r: Entry) => key(r.system, r.org);
const unit = (r: Entry): Feature =>
  r.category === "목장" ? "group" : "department";
const resolve = (p: Person) =>
  p.origin
    ? key(p.origin.system, p.origin.source)
    : key("@local", String(p.id));
const roles = [
  "목원",
  "구성원",
  "교사",
  "위원",
  "담당자",
  "목자",
  "팀장",
  "부서장",
  "위원장",
  "리더",
];
const positions = [
  "목사",
  "장로",
  "권사",
  "집사",
  "교사",
  "목자",
  "성도",
  "전도사",
];
const kinds = Object.keys(relationKinds) as Kind[];
const attrs = Object.keys(columns) as (keyof Input)[];
function requireValue(
  ok: unknown,
  msg = "관계 접근 권한이 없습니다.",
): asserts ok {
  if (!ok) throw Error(msg);
}
export function materialize(g: Graph) {
  const dead = new Set(g.batches.filter((x) => x.undo).map((x) => x.id));
  const visible = g.nodes.filter((r) => !dead.has(r.batch));
  const ends = new Map(
    visible
      .filter((r) => r.previous)
      .map((r) => [key(r.system, r.previous), r.from]),
  );
  return visible
    .filter((r) => r.kind !== "stop")
    .map((r) => {
      const until = ends.get(key(r.system, r.ref));
      return until ? { ...r, until } : r;
    });
}
function groupBy<T>(items: T[], fn: (x: T) => string) {
  const result = new Map<string, T[]>();
  for (const x of items) {
    const k = fn(x);
    if (!result.has(k)) result.set(k, []);
    result.get(k)!.push(x);
  }
  return result;
}
function pathOf(r: Entry, orgs: Map<string, Entry>) {
  const seen = new Set<string>(),
    parts: string[] = [];
  let current: Entry | undefined = r;
  while (current) {
    if (seen.has(code(current))) return "";
    seen.add(code(current));
    parts.unshift(current.name!);
    if (!current.parent) break;
    current = orgs.get(key(current.system, current.parent));
    if (!current) return "";
  }
  return parts.join(" / ");
}
// Validate every interval boundary, including changes made retroactively.
function validate(g: Graph, issue: (r: Entry, s: string) => void) {
  const rows = materialize(g);
  const byRef = new Map(rows.map((r) => [key(r.system, r.ref), r]));
  const ended = new Set<string>();
  const revoked = new Set(g.batches.filter((x) => x.undo).map((x) => x.id));
  for (const e of g.nodes)
    if (e.previous && !revoked.has(e.batch)) {
      const k = key(e.system, e.previous),
        prior = byRef.get(k);
      const raw = g.nodes.find((x) => x.id === prior?.id);
      if (
        !prior ||
        !raw ||
        ended.has(k) ||
        prior.from >= e.from ||
        (raw.until && raw.until < e.from) ||
        (e.kind !== "stop" &&
          (prior.kind !== e.kind ||
            prior.person !== e.person ||
            (e.kind === "org" && e.org !== prior.org)))
      )
        issue(e, "이전 기록 또는 종료일 오류");
      ended.add(k);
    }
  const days = new Set(
    rows.flatMap((r) => (r.until ? [r.from, r.until] : [r.from])),
  );
  for (const day of days) {
    const current = rows.filter((r) => live(r, day));
    const orgs = new Map<string, Entry>(),
      codes = new Map<string, Entry>();
    const unique = new Map<string, Entry>();
    for (const r of current) {
      let identity = "";
      if (r.kind === "org") {
        orgs.set(code(r), r);
        identity = "unit" + code(r);
      }
      if (r.kind === "code") {
        identity = key(r.system, r.category + ":" + r.org);
        codes.set(identity, r);
      }
      if (r.kind === "profile" || r.kind === "family")
        identity = r.kind + ":" + r.person;
      if (r.kind === "seat")
        identity = JSON.stringify([code(r), r.person, r.role]);
      if (identity && unique.has(identity)) {
        issue(r, "중복 또는 기간 중첩");
        issue(unique.get(identity)!, "중복 또는 기간 중첩");
      }
      if (identity) unique.set(identity, r);
    }
    for (const r of current) {
      if (r.kind === "org") {
        const path = pathOf(r, orgs);
        if (!path) issue(r, "미연결 상위 조직 또는 순환");
        if (
          day === r.from &&
          r.path &&
          path.replace(/\s/g, "") !== r.path.replace(/\s/g, "")
        )
          issue(r, "조직 경로 불일치");
      }
      if (r.kind === "seat" && !orgs.has(code(r)))
        issue(r, "미등록 또는 종료 조직");
      if (r.kind === "family") {
        const h = unique.get("family:" + r.leader);
        if (
          !h ||
          h.home !== r.home ||
          h.system !== r.system ||
          h.relation !== "세대주"
        )
          issue(r, "세대주 미연결 또는 순환");
      }
      if (day === r.from) {
        const mapped = (type: string, s?: string) =>
          codes.has(key(r.system, type + ":" + s));
        if (r.role && !roles.includes(r.role) && !mapped("역할", r.role))
          issue(r, "미등록 역할");
        if (
          r.position &&
          !positions.includes(r.position) &&
          !mapped("직분", r.position)
        )
          issue(r, "미등록 직분");
        if (
          r.status &&
          !statuses.has(r.status) &&
          ![...statuses.values()].includes(r.status) &&
          !mapped("상태", r.status)
        )
          issue(r, "미등록 상태");
      }
    }
    for (const members of groupBy(
      current.filter((x) => x.kind === "family"),
      (r) => key(r.system, r.home),
    ).values()) {
      if (
        members.filter((r) => r.relation === "세대주").length !== 1 ||
        members.filter((r) => r.relation === "배우자").length > 1
      )
        for (const r of members) issue(r, "세대주 또는 배우자 모순");
    }
  }
}
function classify(r: Entry) {
  if (!valid(r.from) || (r.until && (!valid(r.until) || r.from >= r.until)))
    return "기간 오류";
  if (r.kind === "family") {
    if (!r.home) return "세대 ID 누락";
    if (!r.leader) return "미등록 세대주";
    if (
      !["세대주", "배우자", "자녀", "부모", "보호자", "기타"].includes(
        r.relation ?? "",
      ) ||
      (r.person === r.leader) !== (r.relation === "세대주")
    )
      return "자기 관계 또는 관계 코드 오류";
  }
  if (
    r.kind === "org" &&
    (!r.org ||
      !r.name ||
      !["목장", "부서", "위원회", "사역팀"].includes(r.category ?? ""))
  )
    return "조직 기준정보 누락";
  if (
    r.kind === "code" &&
    (!r.org || !r.name || !["직분", "상태", "역할"].includes(r.category ?? ""))
  )
    return "기준코드 오류";
  if (r.kind === "profile" && !r.position && !r.status) return "직분·상태 누락";
  if (r.kind === "seat" && (!r.role || !r.org)) return "조직 또는 역할 누락";
  if (r.kind === "stop" && !r.previous) return "종료 대상 누락";
  return "";
}
function label(rows: Entry[], r: Entry, category: string, value?: string) {
  return (
    rows.find(
      (x) =>
        x.kind === "code" &&
        x.system === r.system &&
        x.category === category &&
        x.org === value &&
        live(x, r.from),
    )?.name ?? value
  );
}
export function scopeIndex(db: DB, g: Grant) {
  if (!g.organization?.startsWith("U")) return undefined;
  const today = localDate(),
    active = materialize(graph(db));
  if (
    !active.some(
      (r) =>
        r.kind === "org" &&
        r.uid === g.organization &&
        live(r, today) &&
        g.allowed.includes(unit(r)),
    )
  )
    return new Set<number>();
  return new Set(
    active
      .filter(
        (x) => x.uid === g.organization && x.kind === "seat" && live(x, today),
      )
      .map((x) => x.person),
  );
}
export function hasRelation(db: DB, id: number) {
  return materialize(graph(db)).some((r) => r.person === id || r.leader === id);
}
export function membersAt(
  db: DB,
  access: Access,
  filter: Filter,
  allowed: (p: Person, g: Grant) => boolean,
): Snapshot {
  const { grant, admin, fields } = access,
    day = filter.date;
  requireValue(valid(day), "기준일 오류");
  const g = graph(db);
  const all = materialize(g);
  const visible = (k: Feature) => grant.allowed.includes(k);
  const orgRows = all.filter((x) => x.kind === "org");
  const versions = groupBy(orgRows, code);
  const units = orgRows.filter(
    (x) =>
      live(x, day) &&
      visible(unit(x)) &&
      (grant.scope === "all" || grant.organization === x.uid),
  );
  const orgMap = new Map(units.map((x) => [code(x), x]));
  const fullPaths = new Map(
    orgRows.filter((x) => live(x, day)).map((x) => [code(x), x]),
  );
  const paths = (r: Entry, map: Map<string, Entry>) => {
    const safe = new Map(
      [...map].filter(
        ([, p]) =>
          visible(unit(p)) &&
          (grant.scope === "all" || p.uid === grant.organization),
      ),
    );
    return pathOf(r, safe) || r.name!;
  };
  const scoped = scopeIndex(db, grant);
  const people = db.people.filter((p) =>
    scoped ? scoped.has(p.id) : allowed(p, grant),
  );
  const ids = new Set(people.map((p) => p.id));
  const accessible = all.filter((r) => {
    if (!r.person || !ids.has(r.person)) return false;
    if (r.kind === "family") return visible("family") && ids.has(r.leader!);
    if (r.kind !== "seat") return false;
    const org = versions
      .get(code(r))
      ?.find((x) => live(x, live(r, day) ? day : r.from));
    return (
      !!org &&
      visible(unit(org)) &&
      (grant.scope === "all" || grant.organization === org.uid)
    );
  });
  const current = accessible.filter((r) => live(r, day));
  const byPerson = groupBy(current, (r) => String(r.person));
  const profiles = new Map(
    all
      .filter((r) => r.kind === "profile" && live(r, day))
      .map((r) => [r.person, r]),
  );
  const filtered = people
    .map((p) => {
      const profile = profiles.get(p.id);
      const position =
        fields.position === "hidden"
          ? undefined
          : profile?.position
            ? label(all, profile, "직분", profile.position)
            : p.values.position;
      return {
        id: p.id,
        name: p.values.name!,
        status: profile?.status
          ? label(
              all,
              profile,
              "상태",
              statuses.get(profile.status) ?? profile.status,
            )!
          : (p.status ?? "ACTIVE"),
        position,
        number: fields.member_no === "hidden" ? undefined : p.values.member_no,
        ...(admin
          ? {
              source: p.origin?.source ?? String(p.id),
              system: p.origin?.system ?? "@local",
            }
          : {}),
      };
    })
    .filter((p) => {
      const records = byPerson.get(String(p.id)) ?? [];
      return (
        (!filter.search || p.name.includes(filter.search)) &&
        (!filter.member || filter.member === p.id) &&
        (!filter.status || filter.status === p.status) &&
        (!filter.position || filter.position === p.position) &&
        (!filter.home ||
          records.some((r) => r.kind === "family" && r.uid === filter.home)) &&
        (!filter.organization ||
          records.some(
            (r) => r.kind === "seat" && r.uid === filter.organization,
          )) &&
        (!filter.unassigned || !records.some((r) => r.kind === "seat"))
      );
    });
  const matches = new Set(filtered.map((p) => p.id));
  const counts = groupBy(current, (r) => r.uid);
  const unresolved: Snapshot["unresolved"] = [];
  if (admin)
    for (const p of people) {
      const keys = p.origin?.keys;
      for (const k of ["family", "organization", "departmentKey"] as const) {
        const feature =
          k === "family"
            ? "family"
            : k === "organization"
              ? "group"
              : "department";
        if (
          visible(feature) &&
          keys?.[k] &&
          !accessible.some(
            (x) =>
              x.person === p.id &&
              (k === "family" ? x.home : x.org) === keys[k] &&
              x.system === p.origin?.system,
          )
        )
          unresolved.push({ member: p.id, kind: k });
      }
    }
  const items = accessible
    .filter((r) => matches.has(r.person!))
    .map((r) => {
      const active = live(r, day);
      const date = active ? day : r.from;
      const org =
        r.kind === "seat"
          ? versions.get(code(r))?.find((x) => live(x, date))
          : undefined;
      return {
        id: r.id,
        kind: r.kind,
        member: r.person,
        head: r.leader,
        home: r.kind === "family" ? r.uid : undefined,
        category: org?.category,
        organization: org?.uid,
        path: org
          ? paths(
              org,
              active
                ? fullPaths
                : new Map(
                    orgRows
                      .filter((x) => live(x, date))
                      .map((x) => [code(x), x]),
                  ),
            )
          : undefined,
        role: r.relation ?? label(all, r, "역할", r.role),
        title: r.title,
        from: r.from,
        until: r.until,
        active,
        ...(admin
          ? {
              ref: r.ref,
              system: r.system,
              source: r.member,
              sheet: r.sheet,
              line: r.line,
              reason: r.reason,
              by: r.by,
              at: r.at,
            }
          : {}),
      };
    });
  return {
    people: filtered,
    items,
    units: [...orgMap.values()].map((r) => ({
      id: r.uid,
      ...(admin ? { source: r.org, system: r.system, ref: r.ref } : {}),
      name: paths(r, fullPaths),
      category: r.category!,
      count: new Set(counts.get(r.uid)?.map((x) => x.person)).size,
    })),
    households: [...counts]
      .filter(([, rows]) => rows[0].kind === "family")
      .map(([id, rows]) => ({
        id,
        ...(admin ? { source: rows[0].home, system: rows[0].system } : {}),
        count: rows.length,
      })),
    unresolved,
    batches: admin
      ? g.batches
          .filter((b) => b.features.every(visible))
          .map((b) => ({
            id: b.id,
            at: b.at,
            count: b.count,
            reverted: !!b.undo,
          }))
      : [],
  };
}
const normalize = (s: string) => s.replace(/\s/g, "").toLowerCase();
const alias = new Map<string, keyof Input>([
  ["교인id", "member"],
  ["원본교인id", "member"],
  ["신앙세대주id", "head"],
  ["가정id", "home"],
  ["관계id", "ref"],
  ["조직코드", "org"],
  ["조직명", "name"],
  ["가족관계", "relation"],
  ["직책명", "title"],
]);
for (const a of attrs) {
  alias.set(normalize(columns[a]), a);
  alias.set(normalize(a), a);
}
const identity = (r: Input) => JSON.stringify(attrs.map((k) => r[k] || ""));
function featuresOf(r: Entry, rows: Entry[]): Feature[] {
  const target =
    r.kind === "stop"
      ? rows.find((x) => x.system === r.system && x.ref === r.previous)
      : r;
  if (!target) return ["directory"];
  if (target.kind === "family") return ["family"];
  if (target.kind === "org") return [unit(target)];
  if (target.kind === "seat")
    return rows
      .filter((x) => x.kind === "org" && code(x) === code(target))
      .map(unit);
  return ["directory"];
}
export function relations<T extends DB>(
  read: () => T,
  save: (db: T) => void,
  guard: (q: Query, write: boolean) => Access,
  allowed: (p: Person, g: Grant) => boolean,
  by: string,
): RelationPort {
  let stage:
    | { revision: number; version: number; next: Graph; batch: Batch }
    | undefined;
  return {
    async view(q, filter) {
      return membersAt(read(), guard(q, false), filter, allowed);
    },
    async preview(q, input, opts) {
      stage = undefined;
      q = { ...q };
      const { system, sheet = 1, header = 1, start = header + 1 } = opts;
      guard(q, true);
      requireValue(
        /^[\p{L}\d_.-]{1,48}$/u.test(system) ||
          (system === "@local" && Array.isArray(input)),
        "원본 시스템 확인",
      );
      const result: Review = {
        token: crypto.randomUUID(),
        total: 0,
        added: 0,
        same: 0,
        sheets: [],
        issues: [],
      };
      let entries: { line: number; row: Input }[],
        sheetName = "직접 입력";
      if (Array.isArray(input))
        entries = input.map((row, i) => ({ line: i + 1, row }));
      else {
        const source = await readSource(input, {
          system,
          sheet,
          header,
          start,
          history: false,
        });
        sheetName = source.sheet;
        result.sheets = source.sheets;
        const headers = source.headers.map((x) => alias.get(normalize(x)));
        if (
          !headers.length ||
          headers.includes(undefined) ||
          new Set(headers).size !== headers.length
        ) {
          result.issues.push({
            line: header,
            ref: "",
            reason: "제목 행 또는 중복·미등록 열 확인",
          });
          return result;
        }
        entries = source.lines
          .filter((x) => x.cells.some((c) => c.text || c.issue))
          .map((x) => {
            if (
              x.hidden ||
              x.merged ||
              x.cells.length !== headers.length ||
              x.cells.some(
                (c, i) =>
                  c.issue ||
                  (c.numeric &&
                    [
                      "ref",
                      "org",
                      "member",
                      "head",
                      "home",
                      "number",
                      "parent",
                      "previous",
                    ].includes(headers[i]!)),
              )
            )
              result.issues.push({
                line: x.line,
                ref: "",
                reason: "숨김·병합·수식·오류·숫자 ID 또는 열 수 확인",
              });
            return {
              line: x.line,
              row: Object.fromEntries(
                headers.map((h, i) => [h!, x.cells[i]?.text ?? ""]),
              ),
            };
          });
      }
      const access = guard(q, true),
        db = read(),
        g = structuredClone(graph(db));
      const members = new Map(db.people.map((p) => [resolve(p), p]));
      const existing = new Map(
        g.nodes
          .filter((r) => !g.batches.some((b) => b.id === r.batch && b.undo))
          .map((r) => [key(r.system, r.ref), r]),
      );
      const seen = new Set<string>(),
        at = new Date().toISOString(),
        added: Entry[] = [];
      const issue = (r: Pick<Entry, "line" | "ref">, reason: string) => {
        if (
          !result.issues.some(
            (x) => x.ref === r.ref && x.reason === reason && x.line === r.line,
          )
        )
          result.issues.push({ line: r.line, ref: r.ref, reason });
      };
      result.total = entries.length;
      for (const { line, row } of entries) {
        const clean: Input = {};
        for (const k of attrs)
          if (row[k]) {
            requireValue(
              typeof row[k] === "string" && row[k]!.length <= 140,
              "항목 형식 오류",
            );
            clean[k] = row[k]!.trim();
          }
        const ref = clean.ref ?? "",
          rk = key(system, ref);
        const kind = kinds.find(
          (k) => k === clean.kind || relationKinds[k] === clean.kind,
        );
        if (
          !kind ||
          !ref ||
          seen.has(ref) ||
          (clean.church && clean.church !== db.church)
        ) {
          issue({ line, ref }, "유형·기록 ID 중복 또는 교회 오류");
          continue;
        }
        seen.add(ref);
        clean.kind = kind;
        if (kind === "family")
          requireValue(access.grant.allowed.includes("family"));
        if (kind === "org")
          requireValue(
            access.grant.allowed.includes(
              clean.category === "목장" ? "group" : "department",
            ),
          );
        if (kind === "code" && clean.category === "직분")
          requireValue(access.fields.position !== "hidden");
        const old = existing.get(rk);
        if (old) {
          requireValue(
            featuresOf(old, g.nodes).every((x) =>
              access.grant.allowed.includes(x),
            ),
          );
          if (identity(old) === identity(clean)) result.same++;
          else issue({ line, ref }, "기존 기록과 불일치 · 새 이력 ID 필요");
          continue;
        }
        const person = members.get(key(system, clean.member));
        if (
          ["seat", "family", "profile"].includes(kind) &&
          (!person ||
            !clean.member ||
            (clean.number && clean.number !== person.values.member_no))
        ) {
          issue({ line, ref }, "성도 ID 누락·미등록 또는 교적번호 불일치");
          continue;
        }
        if (clean.number) requireValue(access.fields.member_no !== "hidden");
        if (clean.position)
          requireValue(
            ["optional", "required", "detail"].includes(access.fields.position),
          );
        const r: Entry = {
          ...clean,
          ref,
          from: clean.from ?? "",
          kind,
          system,
          person: person?.id,
          leader: members.get(key(system, clean.head))?.id,
          uid: "",
          id: ++g.serial,
          at,
          line,
          by,
          sheet: sheetName,
          batch: result.token,
        };
        const error = classify(r);
        if (error) {
          issue(r, error);
          continue;
        }
        added.push(r);
      }
      const units = new Map<string, string>(),
        homes = new Map<string, string>();
      for (const r of [...g.nodes, ...added]) {
        const map =
          r.kind === "org" ? units : r.kind === "family" ? homes : null;
        if (!map) continue;
        const id = key(r.system, r.kind === "org" ? r.org : r.home);
        if (!map.has(id))
          map.set(id, r.uid || (r.kind === "org" ? "U" : "F") + r.id);
        r.uid = map.get(id)!;
      }
      for (const r of added)
        if (r.kind === "seat") r.uid = units.get(code(r)) ?? "";
      g.nodes.push(...added);
      const features = [
        ...new Set(added.flatMap((x) => featuresOf(x, g.nodes))),
      ];
      requireValue(features.every((k) => access.grant.allowed.includes(k)));
      const batch = { id: result.token, count: added.length, at, by, features };
      g.batches.push(batch);
      validate(g, issue);
      if (!result.issues.length && added.length) {
        stage = { revision: db.revision, version: q.version, next: g, batch };
        result.added = added.length;
      }
      return result;
    },
    async apply(q, token) {
      const a = guard(q, true),
        db = read();
      const s = stage;
      requireValue(
        s &&
          s.version === q.version &&
          s.revision === db.revision &&
          s.batch.id === token &&
          s.batch.features.every((k) => a.grant.allowed.includes(k)),
        "409 관계 재검사 필요",
      );
      save({ ...db, graph: s.next });
      stage = undefined;
      return { id: token, added: s.batch.count };
    },
    async undo(q, id) {
      const a = guard(q, true),
        db = read(),
        g = structuredClone(graph(db));
      const batch = g.batches.find((b) => b.id === id);
      requireValue(
        batch &&
          !batch.undo &&
          batch.features.every((k) => a.grant.allowed.includes(k)),
      );
      batch.undo = { at: new Date().toISOString(), by };
      validate(g, () => {
        throw Error("후속 연결을 먼저 확인하세요.");
      });
      save({ ...db, graph: g });
    },
  };
}

// Reuse the same half-open intervals and stable organization/household IDs as the card.
export function historicalLinks(db: DB) {
  const rows = materialize(graph(db));
  const units = groupBy(
    rows.filter((r) => r.kind === "org"),
    code,
  );
  const people = groupBy(
    rows.filter((r) => r.kind === "seat" || r.kind === "family"),
    (r) => String(r.person),
  );
  return {
    resolveMember: new Map(db.people.map((p) => [resolve(p), p])),
    member(system: string, source: string) {
      return this.resolveMember.get(key(system, source));
    },
    resolve(
      system: string,
      id: number,
      day: string,
      org?: string,
      home?: string,
    ) {
      const links = people.get(String(id)) ?? [];
      const unit = org
        ? units.get(key(system, org))?.find((x) => live(x, day))
        : undefined;
      return {
        unit:
          unit &&
          links.some(
            (r) => r.kind === "seat" && r.uid === unit.uid && live(r, day),
          )
            ? unit.uid
            : undefined,
        household: home
          ? links.find(
              (r) =>
                r.kind === "family" &&
                r.system === system &&
                r.home === home &&
                live(r, day),
            )?.uid
          : undefined,
      };
    },
    unitAt(system: string, org: string, day: string) {
      return units.get(key(system, org))?.some((x) => live(x, day)) ?? false;
    },
    roster(system: string, org: string, day: string) {
      const unit = units.get(key(system, org))?.find((x) => live(x, day));
      return new Set(
        unit
          ? rows
              .filter(
                (x) => x.kind === "seat" && x.uid === unit.uid && live(x, day),
              )
              .map((x) => x.person!)
          : [],
      );
    },
  };
}

export function checkGraph(db: DB) {
  if (!db.graph) return true;
  const g = db.graph,
    links = historicalLinks(db);
  const batches = new Map(g.batches.map((b) => [b.id, 0]));
  const seen = new Set<string>();
  for (const r of g.nodes) {
    if (!batches.has(r.batch)) return false;
    batches.set(r.batch, batches.get(r.batch)! + 1);
  }
  if (g.batches.some((b) => b.count !== batches.get(b.id))) return false;
  for (const r of materialize(g)) {
    const id = key(r.system, r.ref);
    if (
      seen.has(id) ||
      classify(r) ||
      (r.church && r.church !== db.church) ||
      (r.member && links.member(r.system, r.member)?.id !== r.person) ||
      (r.head && links.member(r.system, r.head)?.id !== r.leader)
    )
      return false;
    if (
      r.kind === "seat" &&
      (!r.person ||
        !r.uid ||
        links.resolve(r.system, r.person, r.from, r.org).unit !== r.uid)
    )
      return false;
    seen.add(id);
  }
  let ok = true;
  validate(g, () => {
    ok = false;
  });
  return ok;
}
