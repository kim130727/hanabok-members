import type {
  Checkpoint,
  RecoveryPort,
  Totals,
  Progress,
} from "../../src/recovery";
import type { Query } from "../../src/configuration";
import type { Database } from "./church";
import { historicalLinks, checkGraph, materialize } from "./relations";
import { checkHistory } from "./history";
import { supports } from "./identity";
import { confirmed } from "./erpSelf";
import type { Vault } from "./vault";

const last = (db: Database) => db.history.at(-1)!;
const check = (
  x: unknown,
  reason = "복구 자료 또는 현재 권한을 확인하세요.",
) => {
  if (!x) throw Error(reason);
};
const unique = <T>(xs: T[]) => new Set(xs).size === xs.length;
const key = (...v: unknown[]) => JSON.stringify(v);
export const inventory = (db: Database) => ({
  people: db.people.length,
  fields: db.identity.values.length,
  relations: db.graph?.nodes.length ?? 0,
  history: db.journal?.map((b) => [b.id, b.rows.length]) ?? [],
  log: db.log.length,
});
export function audit(db: Database) {
  const issues = new Set<string>();
  const assert = (ok: unknown, msg: string) => {
    if (!ok) issues.add(msg);
  };
  const fields = new Map(db.identity.fields.map((f) => [f.key, f]));
  const extra = new Set<string>();
  const people = new Set(db.people.map((p) => p.id));
  const batches = new Map(db.log.map((x) => [x.event.id, x]));
  const ids = new Map<string, Map<number, { line: number; source?: string }>>();
  for (const [id, x] of batches)
    if (x.event.state === "applied")
      ids.set(id, new Map(x.changes.map((c) => [c.memberId, c])));
  const source = db.people.filter((p) => p.origin);
  const count: Totals = {
    people: people.size,
    imported: source.length,
    households: 0,
    family: 0,
    org: 0,
    seats: 0,
    attendance: 0,
    education: 0,
    fields: db.identity.values.length,
    accounts: 0,
    donors: 0,
  };
  assert(
    !db.expected || key(db.expected) === key(inventory(db)),
    "저장 수량 또는 필수 배치 누락",
  );
  assert(
    db.history.length > 0 &&
      db.history.every(
        (h, i) =>
          h.config.churchId === db.church &&
          h.version === h.config.version &&
          (!i || db.history[i - 1].version < h.version),
      ),
    "교회 또는 설정 버전 오류",
  );
  assert(
    people.size === db.people.length &&
      db.people.every(
        (p) =>
          Number.isSafeInteger(p.id) &&
          p.id > 0 &&
          p.id < db.nextId &&
          p.revision > 0 &&
          p.values.name?.trim(),
      ),
    "교인 식별자 오류",
  );
  assert(
    unique(source.map((p) => key(p.origin!.system, p.origin!.source))) &&
      source.every((p) => {
        const o = p.origin!,
          event = batches.get(o.batch)?.event,
          row = ids.get(o.batch)?.get(p.id);
        return (
          !!o.source &&
          event?.system === o.system &&
          event.sheet === o.sheet &&
          row?.line === o.line &&
          (!row.source || row.source === o.source)
        );
      }),
    "원본 ID 또는 배치 연결 오류",
  );
  for (const x of db.log)
    if (x.event.state === "applied") {
      assert(
        x.changes.length === x.event.created + x.event.updated &&
          unique(x.changes.map((c) => c.line)) &&
          unique(x.changes.map((c) => c.memberId)),
        "명부 배치 대응 오류",
      );
    }
  for (const entry of db.calendars ?? []) {
    const slots = entry.slots;
    assert(
      slots.length &&
        unique(
          slots.map((x) => key(x.system, x.org, x.date, x.meeting, x.session)),
        ) &&
        slots.every(
          (x) => x.session && x.meeting && typeof x.cancelled === "boolean",
        ),
      "개최 원장 회차 오류",
    );
  }
  const links = historicalLinks(db);
  assert(
    (db.calendars?.at(-1)?.slots ?? []).every((x) =>
      links.unitAt(x.system, x.org, x.date),
    ),
    "개최 회차 조직 확인",
  );
  if (db.graph) {
    const rows = materialize(db.graph);
    assert(checkGraph(db), "세대·조직·기간 또는 관계 대상 오류");
    count.family = rows.filter((x) => x.kind === "family").length;
    count.households = new Set(
      rows.filter((x) => x.kind === "family").map((x) => x.uid),
    ).size;
    count.seats = rows.filter((x) => x.kind === "seat").length;
    count.org = rows.filter((x) => x.kind === "org").length;
  }
  const actual = new Set<string>();
  for (const b of db.journal ?? []) {
    if (b.cancelled) continue;
    if (b.kind === "attendance" || b.kind === "education")
      count[b.kind] += b.rows.length;
    for (const r of b.rows) actual.add(key(b.system, r.member, r.record));
  }
  assert(checkHistory(db, links), "이력 또는 회차 연결 점검 필요");
  const rel = new Set<string>();
  if (db.graph)
    for (const r of materialize(db.graph))
      if (r.person)
        rel.add(key(r.person, r.home ? "family" : "org", r.home || r.org));
  for (const p of source) {
    const o = p.origin!,
      keys = o.keys;
    if (keys.family)
      assert(rel.has(key(p.id, "family", keys.family)), "가정 연결 대기");
    for (const k of [keys.organization, keys.departmentKey])
      if (k) assert(rel.has(key(p.id, "org", k)), "소속 연결 대기");
    if (keys.history)
      assert(
        actual.has(key(o.system, o.source, keys.history)),
        "필수 이력 연결 대기",
      );
  }
  for (const v of db.identity.values) {
    const f = fields.get(v.key),
      k = key(v.member, v.key);
    assert(
      !extra.has(k) && people.has(v.member) && f && supports(f, v.value),
      "추가 필드 연결 또는 형식 오류",
    );
    extra.add(k);
  }
  for (const f of fields.values())
    if (f.mode === "required")
      assert(
        source.every((p) => extra.has(key(p.id, f.key))),
        "필수 추가 필드 누락",
      );
  const all = db.identity.links;
  const bound = all.filter((l) => l.state === "linked");
  count.accounts = bound.length;
  const donors = bound.filter((l) => l.donor);
  count.donors = donors.length;
  assert(
    unique(all.map((l) => l.account)) &&
      unique(bound.map((l) => l.member)) &&
      bound.every((l) => l.member && people.has(l.member)) &&
      all.every((l) => l.state === "linked" || (!l.member && !l.donor)),
    "계정 연결 오류",
  );
  assert(
    unique(donors.map((l) => l.donor)) &&
      donors.every((l) => confirmed(l.donor!, l.member!)),
    "기부자 참조 오류",
  );
  return { counts: count, errors: Array.from(issues) };
}

async function digest(raw: string) {
  const bytes = new TextEncoder().encode(raw);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
// Keep current authorization and subsequent work. An exact revision can replace damaged data.
// For later revisions, use only unchanged domains. Current authorization always wins.
function rebuild(live: Database, copy: Database) {
  check(
    copy.church === live.church &&
      copy.revision <= live.revision &&
      live.history.some(
        (h) => h.version === last(copy).version && h.at === last(copy).at,
      ),
  );
  const guarded =
    live.serial !== copy.serial || live.revision !== copy.revision;
  if (!guarded) {
    const trust = (db: Database) =>
      key(
        db.history,
        db.identity.links,
        db.identity.audit,
        db.identity.fields,
        db.identity.duties,
        db.identity.withdrawn,
      );
    check(trust(live) === trust(copy));
  }
  const data = structuredClone(guarded ? live : copy);
  if (guarded) {
    const same = (k: string) =>
      !!live.stamps?.[k] && live.stamps[k] === copy.stamps?.[k];
    if (same("people")) {
      data.people = copy.people;
      data.maps = copy.maps;
      data.log = copy.log;
    }
    if (same("graph")) data.graph = copy.graph;
    if (same("journal")) data.journal = copy.journal;
    if (same("calendars")) data.calendars = copy.calendars;
    if (same("values")) data.identity.values = copy.identity.values;
  }
  const version = last(live).version + 1;
  const { title, term, leader } = last(copy).config;
  const config = { ...last(live).config, title, term, leader, version };
  data.history = [
    ...live.history,
    {
      version,
      config,
      by: "recovery",
      restoredFrom: last(copy).version,
      at: new Date().toISOString(),
    },
  ];
  data.nextId = Math.max(live.nextId, copy.nextId);
  data.identity = { ...live.identity, values: data.identity.values };
  return { data, guarded };
}
export function recoveryPort(
  read: (q: Query) => Database,
  write: (db: Database) => void,
  vault: Vault,
): RecoveryPort {
  let pending:
    { id: string; token: string; revision: number; digest: string } | undefined;
  async function store(q: Query, db: Database, kind: Checkpoint["kind"]) {
    const meta = {
      church: db.church,
      revision: db.revision,
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      kind,
      version: last(db).version,
    };
    const payload = JSON.stringify(db);
    const checksum = await digest(payload);
    check(read(q) === db, "409 백업 재검사");
    await vault.add({ ...meta, payload, digest: checksum });
    return meta;
  }
  async function load(q: Query, id: string) {
    const db = read(q);
    const item = await vault.get(id);
    if (
      !item ||
      item.church !== db.church ||
      item.id !== id ||
      !item.payload ||
      item.digest !== (await digest(item.payload))
    )
      throw Error("백업 손상 또는 대상 불일치");
    const copy = JSON.parse(item.payload) as Database;
    check(
      copy.church === item.church &&
        copy.revision === item.revision &&
        last(copy).version === item.version &&
        read(q) === db,
    );
    const then = audit(copy);
    check(!then.errors.length, "불완전한 백업");
    const { data, guarded } = rebuild(db, copy);
    const verified = audit(data);
    check(!verified.errors.length, "현재 자료와 충돌 · 수동 검토 필요");
    return { db, item, then, data, guarded };
  }
  return {
    async inspect(q) {
      q = { ...q };
      const db = read(q),
        checkpoints = await vault.list(db.church);
      check(read(q) === db);
      return {
        ...audit(db),
        revision: db.revision,
        checkpoints: checkpoints.sort((a, b) => b.at.localeCompare(a.at)),
        last: structuredClone(db.restores?.at(-1)),
      } as Progress;
    },
    async backup(q) {
      q = { ...q };
      const db = read(q);
      check(!audit(db).errors.length, "무결성 확인 필요");
      return store(q, db, "backup");
    },
    async preview(q, id) {
      q = { ...q };
      pending = undefined;
      const { db, item, then, guarded } = await load(q, id);
      const token = crypto.randomUUID();
      pending = { id, token, revision: db.revision, digest: item.digest };
      const now = audit(db);
      return {
        token,
        now: now.counts,
        then: then.counts,
        protected: guarded,
        errors: now.errors,
      };
    },
    async cancel(q, token) {
      read(q);
      check(pending && pending.token === token);
      pending = undefined;
    },
    async restore(q, token) {
      q = { ...q };
      const p = pending;
      if (!p || token !== p.token || p.revision !== read(q).revision)
        throw Error("409 복구 미리보기 필요");
      pending = undefined;
      const { db, item, data, guarded } = await load(q, p.id);
      check(p.digest === item.digest);
      const before = await store(q, db, "before");
      check(read(q) === db, "409 복구 중 다른 작업 발생");
      data.restores = [
        ...(db.restores ?? []),
        {
          at: new Date().toISOString(),
          source: p.id,
          before: before.id,
          protected: guarded,
        },
      ];
      write(data);
      const version = last(data).version;
      check(!audit(read({ ...q, version })).errors.length);
      return { version, before: before.id };
    },
  };
}
