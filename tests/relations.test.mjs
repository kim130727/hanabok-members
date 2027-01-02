import test from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { createServer } from "vite";
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const { createChurchDemo } = await server.ssrLoadModule(
  "/demo/adapters/church.ts",
);
test.after(() => server.close());
const opts = { system: "sample" };
const csv = (body) => new File([body], "test.csv");
const q = { churchId: "B", feature: "directory", version: 2 };
const day = "2025-01-01",
  future = "2026-01-01";
const person = (n) => "M" + String(n).padStart(4, "0");
const inputs = (kind, ref, extra) => ({ kind, ref, from: day, ...extra });
const family = (
  n,
  home = "H",
  h = 1,
  relation = n === h ? "세대주" : n === 2 ? "배우자" : "자녀",
  extra = {},
) =>
  inputs("family", "f" + n, {
    member: person(n),
    home,
    head: person(h),
    relation,
    ...extra,
  });
const org = (org = "A", name = "사랑", category = "목장", extra = {}) =>
  inputs("org", "o" + org, { org, name, category, ...extra });
const seat = (n, org = "A", role = "목원", extra = {}) =>
  inputs("seat", n + org + role, { org, member: person(n), role, ...extra });
const stop = (previous) =>
  inputs("stop", "stop" + previous, { previous, from: future });
const file = async (sheets) => {
  const b = new Excel.Workbook();
  for (const [i, data] of sheets.entries())
    b.addWorksheet("시트" + (i + 1)).addRows(data);
  return new File([await b.xlsx.writeBuffer()], "synthetic.xlsx");
};
async function setup(n = 4) {
  const mem = new Map(),
    storage = { getItem: (k) => mem.get(k), setItem: (k, v) => mem.set(k, v) };
  function boot() {
    const host = createChurchDemo(storage);
    host.install("A");
    host.install("B");
    return host;
  }
  const host = boot(),
    a = host.login("B", "admin");
  const s = (await a.load()).management.config;
  s.modules.family = "enabled";
  s.modules.department = "enabled";
  await a.save(s);
  const r = a.relations,
    m = a.migration;
  const names = Array.from({ length: n }, (_, i) => [
    person(i + 1),
    "합성" + (i + 1),
  ]);
  const source =
    n >= 1000
      ? await file([[["성도ID", "이름"], ...names]])
      : csv(["성도ID,이름", ...names.map((x) => x.join(","))].join("\n"));
  const scan = await m.scan(q, source, {
    ...opts,
    header: 1,
    start: 2,
    sheet: 1,
    history: false,
  });
  const receipt = await m.approve(
    q,
    scan.id,
    scan.rows.map((x) => x.line),
  );
  assert.equal(receipt.created, n);
  const preview = (input, extra = {}) =>
    r.preview(q, input, { ...opts, ...extra });
  const apply = async (input, extra) => {
    const x = await preview(input, extra);
    assert.deepEqual(x.issues.slice(0, 2), []);
    return r.apply(q, x.token);
  };
  const view = (date = day, filter = {}) => r.view(q, { date, ...filter });
  return { m, scan, boot, mem, storage, a, r, host, preview, apply, view };
}
test("01 four family members and one head", async () => {
  const { apply, view } = await setup();
  await apply([1, 2, 3, 4].map((i) => family(i)));
  const s = await view();
  assert.equal(s.households[0].count, 4);
  assert.deepEqual(
    s.items.map((x) => x.role),
    ["세대주", "배우자", "자녀", "자녀"],
  );
  assert.ok(s.items.every((x) => x.head === 3));
});
test("02 solo household and change of head", async () => {
  const { apply, view } = await setup();
  await apply([family(1), family(2), family(3, "solo", 3)]);
  await apply([
    family(1, "H", 2, "배우자", { previous: "f1", ref: "f1a", from: future }),
    family(2, "H", 2, "세대주", { previous: "f2", ref: "f2a", from: future }),
  ]);
  assert.equal((await view()).households[1].count, 1);
  assert.equal(
    (await view(future)).items.find((x) => x.active && x.member === 3).head,
    4,
  );
});
test("03 split and merge maintain past and future household counts", async () => {
  const { apply, view } = await setup();
  await apply([family(1), family(2)]);
  await apply([
    family(2, "split", 2, "세대주", {
      from: "2025-03-01",
      previous: "f2",
      ref: "new",
    }),
  ]);
  await apply([
    family(2, "H", 1, "배우자", { from: future, previous: "new", ref: "back" }),
  ]);
  assert.equal((await view()).households[0].count, 2);
  assert.equal((await view("2025-03-01")).households.length, 2);
  assert.equal((await view(future)).households[0].count, 2);
});
test("04 head resolution uses source IDs even with identical names", async () => {
  const { a, apply, preview, view } = await setup();
  await a.write({ ...q, id: 4 }, { name: "합성1" }, 1);
  assert.ok((await preview([{ ...family(3), head: "합성1" }])).issues.length);
  await apply([family(2, "H", 2), family(3, "H", 2)]);
  assert.equal((await view()).items[1].head, 4);
});
test("05 unresolved head blocks the batch and reconnects with corrected rows", async () => {
  const { preview, apply, view, r } = await setup();
  const b = await preview([family(1), family(3, "H", 99)]);
  assert.ok(b.issues.some((i) => i.reason.includes("세대주")));
  await assert.rejects(r.apply(q, b.token));
  assert.equal((await view()).items.length, 0);
  await apply([family(1), family(3)]);
  assert.equal((await view()).items.length, 2);
});
test("06 identical unit names have different paths and internal ids", async () => {
  const { apply, view } = await setup();
  await apply([
    org("P", "북부", "부서"),
    org("Q", "남부", "부서"),
    org("A", "사랑", "목장", { parent: "P" }),
    org("B", "사랑", "목장", { parent: "Q" }),
  ]);
  const x = (await view()).units.slice(2);
  assert.notEqual(x[0].id, x[1].id);
  assert.deepEqual(
    x.map((i) => i.name),
    ["북부 / 사랑", "남부 / 사랑"],
  );
});
const units = [
  org(),
  org("T", "찬양", "사역팀"),
  org("S", "주일학교", "부서"),
  org("F", "재정", "위원회"),
];
test("07 simultaneous group, team, teacher and committee roles", async () => {
  const { apply, view } = await setup();
  await apply([
    ...units,
    seat(1),
    seat(1, "T", "구성원"),
    seat(1, "S", "교사"),
    seat(1, "F", "위원"),
  ]);
  assert.deepEqual(
    (await view()).units.map((u) => u.count),
    [1, 1, 1, 1],
  );
});
test("08 overlapping duplicate rejected but second role retained", async () => {
  const { apply, preview, view } = await setup();
  await apply([org(), seat(1), seat(1, "A", "목자")]);
  const x = await preview([{ ...seat(1), ref: "again" }]);
  assert.ok(x.issues.length);
  assert.equal((await view()).units[0].count, 1);
});
test("09 moving day uses an exclusive end, historical queries retain reasons", async () => {
  const { apply, view } = await setup();
  await apply([org(), org("B", "새목장"), seat(1)]);
  await apply([
    seat(1, "B", "목원", {
      from: future,
      previous: seat(1).ref,
      reason: "이동",
    }),
  ]);
  assert.deepEqual(
    (await view("2025-12-31")).units.map((x) => x.count),
    [1, 0],
  );
  const s = await view(future);
  assert.deepEqual(
    s.units.map((x) => x.count),
    [0, 1],
  );
  assert.ok(s.items[1].at && s.items[1].by && s.items[1].reason);
});
test("10 reorganization, end and historical reproduction", async () => {
  const { apply, view } = await setup();
  await apply([org(), seat(1)]);
  await apply([
    org("A", "소망", "목장", { ref: "v2", previous: "oA", from: "2025-04-01" }),
  ]);
  await apply([stop("v2"), stop(seat(1).ref)]);
  const old = await view(),
    changed = await view("2025-04-01");
  assert.equal(changed.units[0].id, old.units[0].id);
  assert.equal(old.units[0].name, "사랑");
  assert.equal(changed.units[0].name, "소망");
  assert.equal((await view(future)).units.length, 0);
});
test("11 terminology is independent of temporal ids", async () => {
  const { apply, a, r, view } = await setup();
  await apply([org(), seat(1)]);
  const old = await view();
  const s = (await a.load()).management.config;
  s.term = "구역";
  await a.save(s);
  assert.deepEqual(
    (await r.view({ ...q, version: 3 }, { date: day })).items,
    old.items,
  );
});
test("12 inactive and active totals use reference day", async () => {
  const { apply, view } = await setup();
  await apply([
    org(),
    seat(1, "A", "목원", { until: future }),
    seat(2),
    seat(3),
  ]);
  assert.equal((await view()).units[0].count, 3);
  const x = await view(future);
  assert.equal(
    (await view(future, { organization: x.units[0].id })).people.length,
    2,
  );
});
test("13 cycles, conflicting heads and self-links held", async () => {
  const { preview } = await setup();
  for (const bad of [
    [
      org("A", "A", "목장", { parent: "B" }),
      org("B", "B", "목장", { parent: "A" }),
    ],
    [family(1, "H", 1, "부모")],
    [family(1), family(2, "H", 2)],
    [family(1, "H", 2), family(2)],
    [family(1), { ...family(1), ref: "f1b" }],
  ]) {
    assert.ok((await preview(bad)).issues.length);
  }
});
test("14 title, leader role or office do not promote system grants", async () => {
  const { apply, host, view, a } = await setup();
  const leader = host.login("B", "leader"),
    before = await leader.load();
  await apply([
    org(),
    seat(1, "A", "목자", { title: "담당자" }),
    inputs("profile", "post", {
      member: person(1),
      position: "목사",
      status: "재적",
    }),
  ]);
  assert.deepEqual(await leader.load(), before);
  assert.equal((await view(day, { position: "목사" })).people.length, 1);
  await assert.rejects(leader.save((await a.load()).management.config));
  await assert.rejects(leader.relations.preview(q, [org()], opts));
});
test("15 family membership does not grant self-service data access", async () => {
  const { apply, host } = await setup();
  await apply(
    [
      { ...family(1), member: "1", head: "1" },
      { ...family(2), member: "2", head: "1" },
    ],
    { system: "@local" },
  );
  const u = host.login("B", "member");
  await assert.rejects(u.relations.view(q, { date: day }));
  assert.equal((await u.list(q)).length, 1);
  await assert.rejects(u.list({ ...q, id: 1 }));
});
test("16 protected contacts absent from all relationship responses", async () => {
  const { a, view } = await setup();
  const s = await view();
  assert.equal(JSON.stringify(s).includes("@example.invalid"), false);
  const minor = (await a.list(q)).find((x) => x.id === 2);
  assert.ok(!("phone" in minor.values || "email" in minor.values));
  assert.ok(!("phone" in s.people[1] || "email" in s.people[1]));
});
test("17 cross-tenant query, payload and origin rejected", async () => {
  const { r, preview, host } = await setup();
  await assert.rejects(r.view({ ...q, churchId: "A" }, { date: day }));
  for (const input of [family(1), org(), seat(1)])
    assert.ok((await preview([{ ...input, church: "A" }])).issues.length);
  assert.ok((await preview([family(1)], { system: "foreign" })).issues.length);
  assert.equal(
    (await host.login("A", "admin").list({ ...q, churchId: "A", version: 1 }))
      .length,
    2,
  );
});
test("18 XLSX household and organization sheets join source roster", async () => {
  const { apply, view } = await setup();
  const f = await file([
    [
      ["유형", "기록ID", "교인ID", "세대ID", "세대주ID", "관계", "시작일"],
      ["세대", "1", person(1), "H", person(1), "세대주", day],
    ],
    [
      ["유형", "기록ID", "조직ID", "명칭", "분류", "시작일"],
      ["조직", "2", "U", "찬양", "사역팀", day],
    ],
    [
      ["유형", "기록ID", "성도ID", "조직ID", "역할", "시작일"],
      ["소속", "3", person(1), "U", "구성원", day],
    ],
  ]);
  for (const sheet of [1, 2, 3]) await apply(f, { sheet });
  const s = await view();
  assert.equal(s.items.length, 2);
  assert.equal(s.items[0].member, s.items[1].member);
});
test("19 imported CSV, reorder, duplicate ref and duplicate retry", async () => {
  const { apply, preview, r } = await setup();
  const lines = [1, 2].map(
    (n) => "소속," + n + "," + person(n) + ",A,목원," + day,
  );
  const list = (rows) =>
    csv("유형,기록ID,성도ID,조직ID,역할,시작일\n" + rows.join("\n"));
  await apply([org()]);
  const x = await apply(list(lines));
  await assert.rejects(r.apply(q, x.id));
  for (const rows of [lines, [...lines].reverse()]) {
    const s = await preview(list(rows));
    assert.equal(s.same, 2);
    assert.equal(s.added, 0);
  }
  assert.ok((await preview(list([lines[0], lines[0]]))).issues.length);
});
test("20 unknown person, code and organization repaired without partial writes", async () => {
  const { preview, apply, view } = await setup();
  const x = await preview([
    seat(98),
    seat(1, "Z", "미상"),
    { ...seat(2), member: "" },
  ]);
  assert.equal(x.added, 0);
  assert.ok(x.issues.length >= 3);
  await apply([
    inputs("code", "role", { org: "W", name: "찬양대원", category: "역할" }),
    org("Z"),
    seat(1, "Z", "W"),
  ]);
  assert.equal((await view()).items[0].role, "찬양대원");
});
test("21 reload independently creates same relationship snapshot", async () => {
  const { apply, view, boot } = await setup();
  await apply([family(1), org(), seat(1)]);
  assert.deepEqual(
    await boot().login("B", "admin").relations.view(q, { date: day }),
    await view(),
  );
});
test("22 rollback respects parent dependencies, subsequent edits and independent batches", async () => {
  const { m, scan, apply, view, r } = await setup();
  const o = await apply([org()]),
    t = await apply([seat(1)]),
    independent = await apply([family(1)]);
  await assert.rejects(r.undo(q, o.id));
  await assert.rejects(m.cancel(q, scan.id));
  await r.undo(q, t.id);
  await r.undo(q, o.id);
  assert.equal((await view()).items.length, 1);
  await r.undo(q, independent.id);
  await m.cancel(q, scan.id);
  assert.equal((await view()).people.length, 2);
});
test("23 assigned scope ends, old token fails after revocation", async () => {
  const { a, host, apply, view } = await setup();
  await apply([org(), seat(1), seat(2, "A", "목원", { until: future })]);
  const s = (await a.load()).management.config;
  s.grants.leader.organization = (await view()).units[0].id;
  await a.save(s);
  const user = host.login("B", "leader"),
    v3 = { ...q, version: 3 };
  assert.deepEqual(
    (await user.list(v3)).map((p) => p.id),
    [3],
  );
  assert.equal((await user.relations.view(v3, { date: day })).items.length, 1);
  const b = await a.relations.preview(v3, [stop(seat(1).ref)], opts);
  await a.relations.apply(v3, b.token);
  assert.equal((await user.list(v3)).length, 0);
  const settings = (await a.load()).management.config;
  settings.grants.leader.scope = "none";
  await a.save(settings);
  await assert.rejects(user.relations.view(v3, { date: day }));
  await assert.rejects(user.list({ ...q, version: 4 }));
});
test("24 1000 people, 200 households, 1700 assignments and 100 past, replay and intentional errors", async () => {
  const start = performance.now(),
    heap = process.memoryUsage().heapUsed;
  const { apply, view, preview } = await setup(1000);
  const t1 = performance.now();
  const families = [],
    seats = [];
  for (let n = 1; n <= 1000; n++) {
    const head = n - ((n - 1) % 5);
    families.push(
      family(
        n,
        "H" + head,
        head,
        n === head ? "세대주" : n === head + 1 ? "배우자" : "자녀",
      ),
    );
    seats.push(seat(n, n <= 500 ? "A" : "B"));
    if (n <= 400) seats.push(seat(n, "T", "구성원"));
    if (n <= 200) seats.push(seat(n, "S", "교사"));
    if (n <= 100) seats.push(seat(n, "F", "위원", { until: future }));
  }
  const head = [
    "유형",
    "기록ID",
    "성도ID",
    "세대ID",
    "세대주ID",
    "관계",
    "시작일",
  ];
  const data = await file([
    [
      head,
      ...families.map((x) => [
        "세대",
        x.ref,
        x.member,
        x.home,
        x.head,
        x.relation,
        x.from,
      ]),
    ],
    [
      ["유형", "기록ID", "성도ID", "조직ID", "역할", "시작일", "종료일"],
      ...seats.map((x) => [
        "소속",
        x.ref,
        x.member,
        x.org,
        x.role,
        x.from,
        x.until ?? "",
      ]),
    ],
  ]);
  const t2 = performance.now();
  await apply(data);
  await apply([...units, org("B", "소망")]);
  await apply(data, { sheet: 2 });
  const t3 = performance.now(),
    s = await view(future);
  assert.equal(s.people.filter((p) => p.system === "sample").length, 1000);
  assert.equal(s.households.length, 200);
  assert.equal(s.items.filter((x) => x.home).length, 1000);
  assert.deepEqual(
    s.units.map((x) => x.count),
    [500, 400, 200, 0, 500],
  );
  const assignments = s.items.filter((x) => x.organization);
  assert.equal(assignments.length, 1700);
  assert.equal(assignments.filter((x) => !x.active).length, 100);
  const people = new Map();
  for (const x of assignments)
    if (x.active) people.set(x.member, (people.get(x.member) ?? 0) + 1);
  assert.equal([...people.values()].filter((x) => x > 1).length, 400);
  assert.equal(s.unresolved.length, 0);
  const t4 = performance.now();
  const again = await preview(data, { sheet: 2 });
  assert.equal(again.same, 1700);
  assert.equal(again.added, 0);
  const t5 = performance.now();
  const errors = await preview([
    family(1100),
    seat(1, "missing"),
    seat(1100),
    { ...seat(2), ref: "duplicate" },
  ]);
  for (const line of [1, 2, 3, 4])
    assert.ok(errors.issues.some((x) => x.line === line));
  console.log(
    "timings_h05c",
    ...[t1 - start, t2 - t1, t3 - t2, t4 - t3, t5 - t4].map(Math.round),
    "heap_delta_MiB",
    Math.round((process.memoryUsage().heapUsed - heap) / 1048576),
    "process_maxrss_MiB",
    Math.round(process.resourceUsage().maxRSS / 1024),
  );
});
test("storage failure and concurrent changes cannot split graph", async () => {
  const { storage, preview, apply, r, view } = await setup();
  const x = await preview([family(1), family(2)]);
  const write = storage.setItem;
  storage.setItem = () => {
    throw Error("quota");
  };
  await assert.rejects(r.apply(q, x.token));
  storage.setItem = write;
  assert.equal((await view()).items.length, 0);
  const b = await apply([org()]);
  const a = await preview([seat(1)]);
  await r.undo(q, b.id);
  await assert.rejects(r.apply(q, a.token));
});
test("current directory, group, department and household tabs use authorized relations", async () => {
  const { a, apply, host } = await setup();
  await apply([
    org(),
    org("B", "교육", "부서"),
    family(1),
    seat(1),
    seat(1, "B", "교사"),
    inputs("profile", "P", { member: person(1), position: "장로" }),
  ]);
  assert.equal((await a.list({ ...q, id: 3 }))[0].values.position, "장로");
  for (const feature of ["group", "department", "family"]) {
    assert.equal((await a.list({ ...q, feature, person: 3 })).length, 1);
    await assert.rejects(
      host.login("B", "member").list({ ...q, feature, person: 3 }),
    );
  }
});
test("historical codes survive expiry, new use held and hidden module revoked", async () => {
  const { a, apply, view, preview, host } = await setup();
  await apply([
    org(),
    seat(1),
    inputs("code", "codeP", {
      category: "직분",
      org: "P",
      name: "협력교사",
      until: future,
    }),
    inputs("profile", "roleP", { member: person(1), position: "P" }),
  ]);
  assert.equal((await view(future, { position: "협력교사" })).people.length, 1);
  assert.ok(
    (
      await preview([
        inputs("profile", "late", {
          from: future,
          member: person(2),
          position: "P",
        }),
      ])
    ).issues.length,
  );
  const s = (await a.load()).management.config;
  s.grants.leader.organization = (await view()).units[0].id;
  s.modules.group = "off";
  await a.save(s);
  const u = host.login("B", "leader");
  assert.equal((await u.list({ ...q, version: 3 })).length, 0);
  await assert.rejects(
    a.relations.preview({ ...q, version: 3 }, [org()], opts),
  );
});
test("organization integration ends the branch but preserves prior membership", async () => {
  const { apply, view, preview } = await setup();
  await apply([org(), org("B", "통합"), seat(1)]);
  assert.ok((await preview([stop("oA")])).issues.length);
  await apply([
    stop("oA"),
    seat(1, "B", "목원", { previous: seat(1).ref, from: future }),
  ]);
  assert.equal((await view()).units.length, 2);
  assert.deepEqual(
    (await view(future)).units.map((x) => x.count),
    [1],
  );
});
