import { recoveryPort, inventory } from "./recovery";
import { memoryVault, type Vault } from "./vault";
import {
  supports,
  initial,
  provider,
  effective,
  identityPort,
  type IdentityData,
} from "./identity";
import { syntheticERP, type Bridge } from "./erpSelf";
import {
  historyPort,
  packJournal,
  unpackJournal,
  protectLinks,
  type Journal,
} from "./history";
import { localDate } from "../../src/relations";
import {
  membersAt,
  relations,
  scopeIndex,
  hasRelation,
  type Graph,
} from "./relations";
import { migration, type Person, type Ledger } from "./migration";
import {
  features,
  fields,
  roles,
  type Feature,
  type Field,
  type Role,
  type Settings,
  type Grant,
  type Query,
  type ChurchPort,
  type Data,
  type Access,
  type Row,
  type Stamp,
} from "../../src/configuration";
import { reviewCsv, checkedApply, checkedBatch } from "../../src/importBatch";

const modules = Object.keys(features) as Feature[];
const keys = Object.keys(fields) as Field[];
const roleKeys = Object.keys(roles) as Role[];
const clone = structuredClone;
function check(ok: unknown, message = "접근 권한이 없습니다."): asserts ok {
  if (!ok) throw new Error(message);
}
function current(ok: boolean) {
  check(
    ok,
    "409 설정이나 자료가 변경되었습니다. 초안을 확인하고 다시 조회하세요.",
  );
}

const standard = modules.filter((k) => k !== "counsel" && k !== "visit");
const limits: Record<Role, Grant> = {
  admin: {
    scope: "all",
    allowed: standard,
    create: true,
    edit: true,
    export: true,
    hidden: [],
  },
  clerk: {
    scope: "all",
    allowed: standard,
    create: true,
    edit: true,
    export: false,
    hidden: [],
  },
  pastor: {
    scope: "assigned",
    organization: "G1",
    allowed: modules,
    create: false,
    edit: true,
    export: false,
    hidden: [],
  },
  leader: {
    scope: "assigned",
    organization: "G1",
    allowed: ["directory", "group", "department", "attendance", "visit"],
    create: false,
    edit: false,
    export: false,
    hidden: ["phone", "email", "member_no"],
  },
  education: {
    scope: "assigned",
    organization: "G1",
    allowed: ["directory", "education", "group", "department"],
    create: false,
    edit: true,
    export: false,
    hidden: ["member_no", "phone", "email", "position"],
  },
  finance: {
    scope: "all",
    allowed: [],
    create: false,
    edit: false,
    export: false,
    hidden: keys.filter((k) => k !== "name"),
  },
  member: {
    scope: "self",
    allowed: ["directory"],
    create: false,
    edit: false,
    export: false,
    hidden: ["member_no"],
  },
  none: {
    scope: "none",
    allowed: [],
    create: false,
    edit: false,
    export: false,
    hidden: keys,
  },
};
function defaults(churchId: string): Settings {
  const on = churchId === "B" ? "enabled" : "off";
  return {
    churchId,
    title: "교회 " + churchId,
    version: 1,
    term: "목장",
    leader: "목자",
    categories: ["정기", "새가족"],
    cardOnly: [],
    modules: {
      directory: "enabled",
      family: "off",
      department: "off",
      group: on,
      attendance: on,
      visit: on,
      counsel: on,
      education: on,
    },
    fields: {
      name: "required",
      position: "optional",
      member_no: "optional",
      group: "optional",
      department: "optional",
      phone: "detail",
      email: "detail",
    },
    grants: clone(limits),
  };
}
function validate(s: Settings, id: string) {
  const valid = (x: unknown) =>
    typeof x === "string" && x.trim().length > 0 && x.length <= 60;
  check(
    s.churchId === id &&
      [s.title, s.term, s.leader].every(valid) &&
      s.categories.length > 0 &&
      s.categories.every(valid),
    "기본 설정을 확인하세요.",
  );
  check(
    s.modules.directory === "enabled" &&
      modules.every((k) =>
        ["enabled", "off", "archive"].includes(s.modules[k]),
      ) &&
      s.cardOnly.every((k) => k !== "directory" && modules.includes(k)),
    "기능 설정 오류",
  );
  check(
    s.fields.name === "required" &&
      keys.every((k) =>
        ["required", "optional", "readonly", "detail", "hidden"].includes(
          s.fields[k],
        ),
      ),
    "필드 설정 오류",
  );
  for (const role of roleKeys) {
    const g = s.grants[role],
      max = limits[role];
    check(
      [
        max.scope,
        "none",
        ...(max.scope === "all" ? ["assigned"] : []),
      ].includes(g.scope) &&
        (g.scope !== "assigned" ||
          /^(G[12]|D[12]|U[1-9][0-9]*)$/.test(g.organization ?? "")) &&
        g.allowed.every((k) => max.allowed.includes(k)) &&
        max.hidden.every((k) => g.hidden.includes(k)) &&
        g.hidden.every((k) => keys.includes(k)) &&
        (!g.hidden.includes("name") || g.scope === "none") &&
        (["create", "edit", "export"] as const).every(
          (k) => typeof g[k] === "boolean" && (!g[k] || max[k]),
        ) &&
        (!g.create || g.scope === "all") &&
        (!g.export || g.scope === "all"),
      "역할의 허용 범위를 확인하세요.",
    );
  }
}
type Entry = {
  id: number;
  person: number;
  feature: Feature;
  summary: string;
  assigned: Role[];
};
type Version = Stamp & { config: Settings };
export type Database = Ledger & {
  stamps?: Record<string, string>;
  serial?: string;
  expected?: ReturnType<typeof inventory>;
  restores?: {
    at: string;
    source: string;
    before: string;
    protected: boolean;
  }[];
  identity: IdentityData;
  graph?: Graph;
  calendars?: (import("../../src/history").Calendar & {
    at: string;
    by: string;
  })[];
  journal?: Journal;
  history: Version[];
  entries: Entry[];
  church: string;
};
function seed(id: string, history: Version[]): Database {
  const values = (n: number) => ({
    name: id + "-합성" + n,
    member_no: id + "00" + n,
    phone: "000000" + n,
    email: "sample" + n + "@example.invalid",
    group: "G" + n,
    department: "D" + n,
    position: "합성 직분",
  });
  const people = [1, 2].map((n) => ({
    id: n,
    revision: 1,
    adult: n === 1,
    values: values(n),
  }));
  const entries: Entry[] = modules
    .filter((k) => k !== "directory" && k !== "group" && k !== "department")
    .flatMap((feature, i) =>
      people.map((p) => ({
        id: i * 10 + p.id,
        feature,
        person: p.id,
        summary: id + " " + features[feature] + " " + p.id,
        assigned:
          p.id === 2 || id !== "B"
            ? []
            : feature === "counsel"
              ? ["pastor"]
              : ["pastor", "leader"],
      })),
    );
  return {
    identity: initial(),
    church: id,
    history,
    people,
    entries,
    nextId: 3,
    revision: 0,
    log: [],
    maps: {},
  };
}
function policy(s: Settings, role: Role, grant: Grant) {
  const visible = (k: Feature) =>
    !(
      (k === "group" || k === "department") &&
      (s.fields[k] === "hidden" || grant.hidden.includes(k))
    );
  const allowed = grant.allowed.filter(
    (k) => grant.scope !== "none" && visible(k) && s.modules[k] === "enabled",
  );
  const rules = clone(s.fields);
  for (const k of keys)
    if (
      grant.hidden.includes(k) ||
      ((k === "group" || k === "department") && !allowed.includes(k))
    )
      rules[k] = "hidden";
  if (grant.scope === "assigned") {
    for (const k of ["group", "department"] as const)
      if (rules[k] !== "hidden") rules[k] = "readonly";
  }
  const archives = grant.allowed.filter(
    (k) =>
      grant.scope !== "none" &&
      visible(k) &&
      s.modules[k] === "archive" &&
      role === "pastor",
  );
  grant.allowed = allowed;
  return {
    grant,
    fields: rules,
    archives,
    menus: allowed.filter((k) => !s.cardOnly.includes(k)),
    cards: allowed.filter((k) => s.cardOnly.includes(k)),
  };
}

// Synthetic host only. Church and principal are bound at login, never selected by request data.
export function createChurchDemo(
  storage?: Pick<Storage, "getItem" | "setItem">,
  today: () => string = localDate,
  bridge: Bridge = syntheticERP,
  vault: Vault = memoryVault(),
) {
  const snapshots = new Map<string, string | null | undefined>();
  const stores = new Map<string, Database>(),
    started = new Set<string>(),
    listeners = new Map<string, Set<() => void>>();
  const notify = (id: string) => listeners.get(id)?.forEach((fn) => fn());
  const changes = new Map<string, Set<() => void>>();
  let sessionCounter = 0;
  const key = (id: string) => "hm-synthetic-v2-" + id;
  function install(id: string, interrupt = false) {
    check(/^[A-Z]$/.test(id));
    if (stores.has(id)) return false;
    started.add(id);
    const db = loadSynthetic(id);
    check(!interrupt, "설치 중단");
    stores.set(id, db);
    started.delete(id);
    return true;
  }
  function loadSynthetic(id: string) {
    const saved = storage?.getItem(key(id));
    // Only acknowledge an external snapshot after validating the current tenant and grants.
    const db: Database = saved
      ? JSON.parse(saved)
      : seed(id, [
          {
            version: 1,
            by: "setup",
            at: new Date().toISOString(),
            config: defaults(id),
          },
        ]);
    if (db.journal)
      db.journal = unpackJournal(
        db.journal as unknown as ReturnType<typeof packJournal>,
      );
    check(db.church === id && db.history.length);
    if (db.serial)
      check(
        db.identity && db.stamps && db.expected,
        "현재 권한 정보가 없어 접근 보류",
      );
    db.identity ??= initial();
    db.history.forEach((v) => {
      for (const k of ["education", "finance"] as const)
        v.config.grants[k] ??= clone(limits[k]);
      validate(v.config, id);
    });
    if (stores.has(id) && saved !== snapshots.get(id))
      check(
        db.revision > stores.get(id)!.revision,
        "409 외부 저장 버전 확인 필요",
      );
    snapshots.set(id, saved);
    return db;
  }
  const unavailable = new Set<string>();
  // Refresh only this church. Keep the local principal, and discard stale detail views.
  function sync(storageKey: string | null) {
    if (!storage) return;
    for (const [id, before] of stores) {
      if (storageKey !== null && storageKey !== key(id)) continue;
      let after: Database;
      try {
        if (
          !unavailable.has(id) &&
          storage.getItem(key(id)) === snapshots.get(id)
        )
          continue;
        after = loadSynthetic(id);
      } catch {
        if (!unavailable.has(id)) {
          unavailable.add(id);
          notify(id);
        }
        continue;
      }
      const resumed = unavailable.delete(id);
      stores.set(id, after);
      if (
        resumed ||
        after.history.at(-1)?.version !== before.history.at(-1)?.version ||
        JSON.stringify(after.calendars) !== JSON.stringify(before.calendars) ||
        JSON.stringify(after.graph) !== JSON.stringify(before.graph) ||
        JSON.stringify(after.people) !== JSON.stringify(before.people)
      ) {
        notify(id);
        continue;
      }
      // No record content is included in the invalidation signal.
      const relevant = (db: Database, actor: string) =>
        db.journal?.flatMap((batch) => {
          if (batch.cancelled) return [];
          return batch.rows.filter((row) =>
            batch.kind === "visit" || batch.kind === "counsel"
              ? !row.sealed && row.staff === actor
              : true,
          );
        }) ?? [];
      for (const actor of [
        "admin",
        "clerk",
        "P1",
        "P2",
        "L1",
        "education",
        "N1",
        "N2",
      ]) {
        const handlers = changes.get(id + ":" + actor);
        if (
          handlers?.size &&
          JSON.stringify(relevant(before, actor)) !==
            JSON.stringify(relevant(after, actor))
        ) {
          handlers.forEach((fn) => fn());
        }
      }
    }
  }
  function persist(id: string, db: Database, settings = true) {
    const before = stores.get(id)!;
    const raw = storage?.getItem(key(id));
    if (storage) current(raw === snapshots.get(id));
    const serial = crypto.randomUUID();
    // Domain stamps only certify immutable segments that have not been rewritten.
    const stamp = (name: string, same: boolean) =>
      (same && before.stamps?.[name]) || serial;
    const stamps = {
      people: stamp(
        "people",
        db.people === before.people &&
          db.log === before.log &&
          db.maps === before.maps,
      ),
      graph: stamp("graph", db.graph === before.graph),
      journal: stamp("journal", db.journal === before.journal),
      calendars: stamp("calendars", db.calendars === before.calendars),
      values: stamp(
        "values",
        db.identity.values === before.identity.values ||
          JSON.stringify(db.identity.values) ===
            JSON.stringify(before.identity.values),
      ),
    };
    const next = {
      ...db,
      stamps,
      expected: inventory(db),
      serial,
      revision: before.revision + 1,
    };
    storage?.setItem(
      key(id),
      JSON.stringify(
        db.journal ? { ...next, journal: packJournal(db.journal) } : next,
      ),
    );
    snapshots.set(id, storage?.getItem(key(id)));
    stores.set(id, next);
    if (settings) notify(id);
  }
  function backup(id: string) {
    const db = clone(stores.get(id));
    check(db);
    return () => {
      const live = stores.get(id)!;
      const version = live.history.at(-1)!.version + 1;
      check(
        !db.graph &&
          !live.graph &&
          !db.journal &&
          !live.journal &&
          !live.identity.audit.length &&
          !db.identity.audit.length &&
          !live.log.length &&
          !db.log.length,
        "통합 복구 미리보기를 사용하세요.",
      );
      const config = { ...clone(live.history.at(-1)!.config), version };
      persist(id, {
        ...clone(db),
        history: [
          ...live.history,
          {
            version,
            config,
            at: new Date().toISOString(),
            by: "recovery",
            restoredFrom: db.history.at(-1)!.version,
          },
        ],
      });
    };
  }
  function login(
    id: string,
    role: Role,
    delay: () => Promise<void> = async () => {},
    pastorId: "P1" | "P2" = "P1",
    fixture = role === "none" ? "N1" : "U0",
  ) {
    check(stores.has(id) && roleKeys.includes(role));
    check(pastorId === "P1" || pastorId === "P2");
    if (role === "none") check(fixture === "N1" || fixture === "N2");
    const user = provider(role, fixture);
    const actor =
      role === "pastor"
        ? pastorId
        : role === "leader"
          ? "L1"
          : role === "none"
            ? fixture
            : role;
    const historyListeners = () => changes.get(id + ":" + actor);
    const invalidate = (actors: string[]) =>
      actors.forEach((who) =>
        changes.get(id + ":" + who)?.forEach((fn) => fn()),
      );
    const sessionKey = id + "-" + role + "-" + ++sessionCounter;
    let active = true,
      serial = 0;
    const pending = new Map<
      number,
      { version: number; result: Awaited<ReturnType<typeof reviewCsv>> }
    >();
    const database = () => {
      check(active);
      if (
        storage &&
        (unavailable.has(id) || storage.getItem(key(id)) !== snapshots.get(id))
      )
        sync(key(id));
      check(!unavailable.has(id), "현재 권한 확인 필요");
      return stores.get(id)!;
    };
    const config = () => database().history.at(-1)!.config;
    const rights = () =>
      policy(
        config(),
        role,
        effective(config(), database().identity, role, actor, user, today()),
      );
    const manager = () => {
      check(role === "admin");
      return config();
    };
    const access = (): Access => {
      const { version, term, leader, categories, title } = config();
      return clone({
        churchId: id,
        version,
        title,
        term,
        leader,
        categories,
        ...rights(),
        requiredExtras: database().identity.fields.filter(
          (f) =>
            f.mode === "required" &&
            f.writers.includes(role) &&
            rights().grant.create,
        ),
        ...(role === "education"
          ? { grant: { ...rights().grant, edit: false } }
          : {}),
        ...(role === "admin"
          ? {
              management: {
                limits,
                config: config(),
                history: database().history.map(
                  ({ config: _, ...stamp }) => stamp,
                ),
              },
            }
          : {}),
      });
    };
    function authorize(
      q: Query,
      action: "read" | "create" | "edit" | "export" = "read",
    ) {
      check(q.churchId === id);
      current(q.version === config().version);
      const p = rights();
      check(
        q.archive
          ? action === "read" && p.archives.includes(q.feature)
          : p.grant.allowed.includes(q.feature),
      );
      if (action !== "read")
        check(
          p.grant[action] && q.feature === "directory" && role !== "education",
        );
      return p;
    }
    const inScope = (p: Person, g: Grant, scoped = scopeIndex(database(), g)) =>
      g.scope === "all" ||
      (g.scope === "self" &&
        database().identity.links.some(
          (l) =>
            l.account === user.account &&
            l.state === "linked" &&
            l.member === p.id,
        )) ||
      (g.scope === "assigned" &&
        !!g.organization &&
        (scoped
          ? scoped.has(p.id)
          : [p.values.group, p.values.department].includes(g.organization)));
    function query(q: Query, action: "read" | "export") {
      const { grant, fields: rules } = authorize(q, action);
      const db = database(),
        rows: Row[] = [];
      const scoped = scopeIndex(db, grant);
      for (const p of db.people) {
        if (
          !inScope(p, grant, scoped) ||
          (q.person !== undefined && p.id !== q.person)
        )
          continue;
        if (q.feature === "directory") {
          const values: Data = {};
          for (const k of keys)
            if (
              rules[k] !== "hidden" &&
              (p.adult || !["phone", "email"].includes(k)) &&
              p.values[k]
            )
              values[k] = p.values[k];
          rows.push({ id: p.id, revision: p.revision, values });
        } else {
          if (q.feature === "group" || q.feature === "department") {
            const code = p.values[q.feature];
            if (code)
              rows.push({
                id: p.id,
                revision: p.revision,
                values: { name: p.values.name, [q.feature]: code },
                summary: code,
              });
            continue;
          }
          for (const e of db.entries) {
            if (e.person !== p.id || e.feature !== q.feature) continue;
            if (
              ["counsel", "visit"].includes(e.feature) &&
              (!e.assigned.includes(role) || actor === "P2")
            )
              continue;
            rows.push({
              id: e.id,
              revision: 1,
              values: { name: p.values.name },
              summary: e.summary,
            });
          }
        }
      }
      if (
        db.graph?.nodes.length &&
        !q.archive &&
        ["group", "department", "family", "directory"].includes(q.feature)
      ) {
        const view = membersAt(
          db,
          { grant, fields: rules, admin: false },
          { date: localDate() },
          inScope,
        );
        const profiles = new Map(view.people.map((p) => [p.id, p]));
        if (q.feature === "directory") {
          for (const row of rows) {
            const p = profiles.get(row.id);
            if (p?.position) row.values.position = p.position;
          }
        } else {
          for (const item of view.items) {
            if (
              !item.active ||
              !item.member ||
              (q.person !== undefined && q.person !== item.member)
            )
              continue;
            const kind = item.home
              ? "family"
              : item.category === "목장"
                ? "group"
                : "department";
            if (kind !== q.feature) continue;
            const p = profiles.get(item.member);
            if (!p) continue;
            rows.push({
              id: 1000000 + item.id,
              revision: 1,
              values: { name: p.name },
              summary: [item.home ?? item.path, item.organization, item.role]
                .filter(Boolean)
                .join(" · "),
            });
          }
        }
      }
      if (q.id !== undefined) check(rows.some((r) => r.id === q.id));
      return rows.filter(
        (r) =>
          (q.id === undefined || r.id === q.id) &&
          [r.summary, ...Object.values(r.values)].some((x) =>
            x?.includes(q.search?.trim() ?? ""),
          ),
      );
    }
    function update(next: Settings, restoredFrom?: number) {
      const before = manager();
      for (const grant of Object.values(next.grants))
        if (grant.scope === "assigned" && grant.organization?.startsWith("U")) {
          check(
            database().graph?.nodes.some(
              (r) => r.kind === "org" && r.uid === grant.organization,
            ),
            "담당 조직 확인",
          );
        }
      current(before.version === next.version);
      validate(next, id);
      const version = before.version + 1;
      const event = {
        at: new Date().toISOString(),
        by: sessionKey,
        version,
        restoredFrom,
        config: clone({ ...next, version }),
      };
      const db = database();
      persist(id, { ...db, history: [...db.history, event] });
      return access();
    }

    function prepare(
      q: Query,
      input: Data,
      people: Person[],
      revision?: number,
      newId = database().nextId,
    ) {
      const creating = q.id === undefined;
      const { fields: rules, grant } = authorize(
        q,
        creating ? "create" : "edit",
      );
      const old = people.find((p) => p.id === q.id);
      if (!creating) {
        check(old && inScope(old, grant));
        current(old.revision === revision);
      }
      const values = { ...old?.values };
      for (const raw of Object.keys(input)) {
        const k = raw as Field;
        check(
          keys.includes(k) &&
            rules[k] !== "hidden" &&
            rules[k] !== "readonly" &&
            (!creating || rules[k] !== "detail"),
          "허용되지 않은 필드입니다.",
        );
        check(old?.adult || !old || !["phone", "email"].includes(k));
        const v = input[k];
        check(typeof v === "string" && v.length <= 100, "입력 형식 오류");
        values[k] = v.trim();
      }
      for (const k of keys)
        if (rules[k] === "required")
          check(values[k], "필수 항목 누락 · " + fields[k]);
      for (const k of ["group", "department"] as const)
        if (values[k])
          check(
            ["1", "2"].some(
              (n) => values[k] === (k === "group" ? "G" : "D") + n,
            ),
            "조직 ID를 확인하세요.",
          );
      check(
        !values.member_no ||
          !people.some(
            (p) => p.id !== q.id && p.values.member_no === values.member_no,
          ),
        "교인번호 중복",
      );
      if (grant.scope === "assigned")
        check(!("group" in input || "department" in input));
      const person: Person = {
        origin: old?.origin,
        status: old?.status,
        id: old?.id ?? newId,
        revision: (old?.revision ?? 0) + 1,
        values,
        adult: old?.adult ?? false,
      };
      if (old) people[people.indexOf(old)] = person;
      else people.push(person);
      return person.id;
    }
    const identities = () =>
      database().people.map((p) => ({
        id: p.id,
        name: p.values.name!,
        member_no: p.values.member_no ?? "",
        phone: p.values.phone,
      }));
    function importer(q: Query, custom = false) {
      check(role === "admin" && q.id === undefined);
      check(
        custom ||
          !database().identity.fields.some((f) => f.mode === "required"),
        "필수 추가 필드 매핑 재검사 필요",
      );
      return authorize(q, "create");
    }
    const port: ChurchPort & { close(): void } = {
      recovery: recoveryPort(
        (q) => {
          check(
            q.feature === "directory" &&
              !q.archive &&
              q.id === undefined &&
              q.person === undefined &&
              role === "admin",
          );
          const { grant } = authorize(q, "edit");
          check(grant.scope === "all" && grant.create);
          return database();
        },
        (db) => persist(id, db),
        vault,
      ),
      identity: identityPort({
        read: () => database().identity,
        settings: config,
        authorize: () => rights().grant,
        scope: (g) => {
          const db = database(),
            index = scopeIndex(db, g);
          return db.people.filter((p) => inScope(p, g, index));
        },
        role,
        actor,
        user,
        delay,
        bridge,
        organization: (code) =>
          /^[GD][12]$/.test(code) ||
          !!database().graph?.nodes.some(
            (r) => r.kind === "org" && r.uid === code,
          ),
        commit: (identity) => {
          const db = database(),
            version = config().version + 1;
          const change = {
            at: new Date().toISOString(),
            by: sessionKey,
            version,
            config: { ...config(), version },
          };
          persist(id, { ...db, identity, history: [...db.history, change] });
        },
      }),
      history: historyPort(
        database,
        (db) => persist(id, db, false),
        (q) => authorize(q).grant,
        actor,
        role,
        delay,
        (fn) => {
          const set = historyListeners() ?? new Set<() => void>();
          changes.set(id + ":" + actor, set);
          set.add(fn);
          return () => {
            set.delete(fn);
          };
        },
        invalidate,
      ),
      relations: relations(
        database,
        (db) => {
          protectLinks(db);
          persist(id, db, false);
          invalidate([
            "P1",
            "P2",
            "L1",
            "clerk",
            "admin",
            "education",
            "N1",
            "N2",
          ]);
        },
        (q, write) => {
          check(q.feature === "directory" && !q.archive && q.id === undefined);
          const a = authorize(q);
          check(
            a.grant.scope !== "self" &&
              a.grant.allowed.some((k) =>
                ["family", "group", "department"].includes(k),
              ),
          );
          const admin = role === "admin" && a.grant.scope === "all";
          if (write) {
            check(admin);
            authorize(q, "edit");
            authorize(q, "create");
          }
          return { ...a, admin };
        },
        inScope,
        sessionKey,
      ),
      migration: migration(
        database,
        (db) => {
          protectLinks(db);
          const retained = new Set(db.people.map((p) => p.id));
          for (const p of database().people)
            if (!retained.has(p.id))
              check(
                !hasRelation(db, p.id) &&
                  !db.identity.links.some((l) => l.member === p.id) &&
                  !db.identity.values.some((v) => v.member === p.id),
                "후속 관계가 있어 교인 배치를 취소할 수 없습니다.",
              );
          persist(id, db, false);
        },
        (q, edit) => {
          const p = importer(q, true);
          if (edit) authorize(q, "edit");
          return p.fields;
        },
        sessionKey,
        () => {
          const version = config().version + 1;
          const initial = { ...defaults(id), version };
          persist(
            id,
            seed(id, [
              {
                version,
                by: sessionKey,
                at: new Date().toISOString(),
                config: initial,
              },
            ]),
          );
        },
      ),
      sessionKey,
      churchId: id,
      close() {
        active = false;
        pending.clear();
      },
      subscribe(fn) {
        const set = listeners.get(id) ?? new Set();
        listeners.set(id, set);
        set.add(fn);
        const now = new Date();
        const midnight = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + 1,
        );
        const timer =
          typeof window === "undefined"
            ? undefined
            : window.setTimeout(fn, midnight.getTime() - now.getTime() + 10);
        return () => {
          if (timer !== undefined) window.clearTimeout(timer);
          set.delete(fn);
        };
      },
      async load() {
        return access();
      },
      async list(q) {
        q = { ...q };
        authorize(q);
        await delay();
        return query(q, "read");
      },
      async exportRows(q) {
        return query(q, "export");
      },
      async write(q, values, revision, extra = {}) {
        const db = clone(database());
        const result = prepare(q, values, db.people, revision);
        if (q.id === undefined) {
          for (const f of db.identity.fields.filter(
            (x) => x.mode === "required",
          )) {
            check(
              f.writers.includes(role) && supports(f, extra[f.key]),
              "필수 추가 필드 확인",
            );
            db.identity.values.push({
              member: result,
              key: f.key,
              value: extra[f.key].trim(),
            });
          }
          db.nextId++;
        }
        persist(id, db, !!values.group || !!values.department);
        return result;
      },
      async preview(next) {
        const before = manager();
        current(next.version === before.version);
        validate(next, id);
        const missing: Partial<Record<Field, number>> = {},
          affected: Partial<Record<Feature, number>> = {};
        const db = database();
        for (const k of keys)
          if (next.fields[k] === "required")
            missing[k] = db.people.filter((p) => !p.values[k]).length;
        for (const k of modules)
          if (next.modules[k] !== before.modules[k])
            affected[k] =
              k === "group" || k === "department"
                ? db.people.filter((p) => p.values[k]).length
                : db.entries.filter((e) => e.feature === k).length;
        return { missing, affected };
      },
      async save(next) {
        return update(next);
      },
      async restore(version, expected) {
        manager();
        const event = database().history.find((e) => e.version === version);
        check(event, "복원 버전 오류");
        return update({ ...event.config, version: expected }, version);
      },
      async review(q, file) {
        q = { ...q };
        const { fields: rules } = importer(q);
        const result = await reviewCsv(
          file,
          ++serial,
          identities(),
          (columns) => {
            for (const k of columns)
              check(
                keys.includes(k as Field) &&
                  ["required", "optional"].includes(rules[k as Field]),
                "허용되지 않은 이관 열",
              );
            for (const k of keys)
              if (rules[k] === "required")
                check(columns.includes(k), "필수 열 누락 · " + fields[k]);
          },
        );
        importer(q);
        const temp = clone(database().people);
        for (const v of result.pending(identities())) {
          const { status: _, ...values } = v;
          prepare(q, values, temp);
        }
        const batch = checkedBatch(result.batch);
        pending.set(batch.id, { version: q.version, result });
        return clone(batch);
      },
      async apply(q, batchId) {
        importer(q);
        const reviewed = pending.get(batchId);
        current(reviewed?.version === q.version);
        const result = reviewed?.result;
        check(
          result &&
            result.batch.status === "STAGED" &&
            result.batch.summary.error_rows === 0,
          "검사 결과를 확인하세요.",
        );
        const db = database(),
          temp = clone(db.people),
          rows = result.pending(identities());
        let nextId = db.nextId;
        for (const v of rows) {
          const { status: _, ...values } = v;
          prepare(q, values, temp, undefined, nextId++);
        }
        const outcome = checkedApply(
          {
            created: rows.length,
            skipped: result.batch.summary.total_rows - rows.length,
          },
          result.batch,
        );
        persist(id, { ...db, people: temp, nextId }, false);
        pending.delete(batchId);
        return outcome;
      },
    };
    return port;
  }
  return {
    install,
    sync,
    login,
    backup,
    state: (id: string) =>
      stores.has(id) ? "ready" : started.has(id) ? "interrupted" : "absent",
  };
}
