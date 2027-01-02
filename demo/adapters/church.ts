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
          ["G1", "G2", "D1", "D2"].includes(g.organization ?? "")) &&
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
type Person = {
  id: number;
  revision: number;
  adult: boolean;
  values: Data;
  status?: string;
};
type Entry = {
  id: number;
  person: number;
  feature: Feature;
  summary: string;
  assigned: Role[];
};
type Version = Stamp & { config: Settings };
type Database = { history: Version[]; people: Person[]; entries: Entry[] };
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
  return { history, people, entries };
}
function policy(s: Settings, role: Role) {
  const grant = clone(s.grants[role]);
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
) {
  const stores = new Map<string, Database>(),
    started = new Set<string>(),
    listeners = new Map<string, Set<() => void>>();
  const notify = (id: string) => listeners.get(id)?.forEach((fn) => fn());
  let sessionCounter = 0;
  const key = (id: string) => "hm-demo-settings-v1-" + id;
  function install(id: string, interrupt = false) {
    check(/^[A-Z]$/.test(id));
    if (stores.has(id)) return false;
    started.add(id);
    const saved = storage?.getItem(key(id));
    const history: Version[] = saved
      ? JSON.parse(saved)
      : [
          {
            version: 1,
            by: "setup",
            at: new Date().toISOString(),
            config: defaults(id),
          },
        ];
    check(history.length);
    history.forEach((v) => validate(v.config, id));
    const db = seed(id, history);
    check(!interrupt, "설치 중단");
    stores.set(id, db);
    started.delete(id);
    return true;
  }
  function persist(id: string, db: Database) {
    storage?.setItem(key(id), JSON.stringify(db.history));
    stores.set(id, db);
    notify(id);
  }
  function backup(id: string) {
    const db = clone(stores.get(id));
    check(db);
    return () => {
      const live = stores.get(id)!;
      const version = live.history.at(-1)!.version + 1;
      const config = { ...clone(db.history.at(-1)!.config), version };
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
  ) {
    check(stores.has(id) && roleKeys.includes(role));
    const sessionKey = id + "-" + role + "-" + ++sessionCounter;
    let active = true,
      serial = 0;
    const pending = new Map<
      number,
      { version: number; result: Awaited<ReturnType<typeof reviewCsv>> }
    >();
    const database = () => {
      check(active);
      return stores.get(id)!;
    };
    const config = () => database().history.at(-1)!.config;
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
        ...policy(config(), role),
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
      const p = policy(config(), role);
      check(
        q.archive
          ? action === "read" && p.archives.includes(q.feature)
          : p.grant.allowed.includes(q.feature),
      );
      if (action !== "read")
        check(p.grant[action] && q.feature === "directory");
      return p;
    }
    const inScope = (p: Person, g: Grant) =>
      g.scope === "all" ||
      (g.scope === "self" && p.id === 2) ||
      (g.scope === "assigned" &&
        !!g.organization &&
        [p.values.group, p.values.department].includes(g.organization));
    function query(q: Query, action: "read" | "export") {
      const { grant, fields: rules } = authorize(q, action);
      const db = database(),
        rows: Row[] = [];
      for (const p of db.people) {
        if (!inScope(p, grant) || (q.person !== undefined && p.id !== q.person))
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
              !e.assigned.includes(role)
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
        id: old?.id ?? people.length + 1,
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
    function importer(q: Query) {
      check(role === "admin" && q.id === undefined);
      return authorize(q, "create");
    }
    const port: ChurchPort & { close(): void } = {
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
        return () => {
          set.delete(fn);
        };
      },
      async load() {
        return access();
      },
      async list(q) {
        q = { ...q };
        const rows = query(q, "read");
        await delay();
        authorize(q);
        return rows;
      },
      async exportRows(q) {
        return query(q, "export");
      },
      async write(q, values, revision) {
        const db = database();
        return prepare(q, values, db.people, revision);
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
        for (const v of rows) {
          const { status: _, ...values } = v;
          prepare(q, values, temp);
        }
        const outcome = checkedApply(
          {
            created: rows.length,
            skipped: result.batch.summary.total_rows - rows.length,
          },
          result.batch,
        );
        db.people = temp;
        pending.delete(batchId);
        return outcome;
      },
    };
    return port;
  }
  return {
    install,
    login,
    backup,
    state: (id: string) =>
      stores.has(id) ? "ready" : started.has(id) ? "interrupted" : "absent",
  };
}
