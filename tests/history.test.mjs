import test from "node:test";
import assert from "node:assert/strict";
import Excel from "exceljs";
import { createServer } from "vite";
import { baseline, histories } from "./history-fixtures.mjs";
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const { createChurchDemo } = await vite.ssrLoadModule(
  "/demo/adapters/church.ts",
);
const { correctHistory } = await vite.ssrLoadModule("/src/history.ts");
test.after(() => vite.close());
const options = { system: "@local" };
const query = (feature, version = 1) => ({ churchId: "B", feature, version });
const directory = query("directory"),
  att = query("attendance"),
  edu = query("education"),
  visit = query("visit"),
  counsel = query("counsel");
const file = (s) => new File([s], "test.csv");
const base = { record: "R1", date: "2025-03-02", member: "1", staff: "P1" };
const event = {
  ...base,
  meeting: "주일",
  session: "1",
  time: "09:00",
  status: "PRESENT",
};
const course = {
  ...base,
  course: "C",
  name: "기초",
  cohort: "1",
  end: "2025-12-31",
  status: "REGISTERED",
};
const secret = {
  ...base,
  title: "SYN_TAG",
  body: "SYN_BODY",
  visibility: "ASSIGNED_ONLY",
};
const trip = {
  ...secret,
  visitType: "방문",
  participants: "P2|L1",
  follow: "2025-04-02",
};
function setup() {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) };
  function boot() {
    const h = createChurchDemo(storage);
    h.install("A");
    h.install("B");
    return h;
  }
  const h = boot(),
    admin = h.login("B", "admin"),
    p = h.login("B", "pastor"),
    other = h.login("B", "pastor", undefined, "P2");
  return {
    map,
    storage,
    h,
    boot,
    admin,
    p,
    other,
    a: admin.history,
    u: p.history,
    v: other.history,
  };
}
async function add(api, q, rows, opts = options) {
  const b = await api.review(q, rows, opts);
  assert.deepEqual(b.errors.slice(0, 2), []);
  assert.ok(b.added);
  return api.apply(q, b.token);
}
const list = (api, q, f = {}) => api.list(q, f);
const one = async (api, q) => (await list(api, q)).rows[0];
const empty = async (api, q) => assert.equal((await list(api, q)).total, 0);
test("01 two sessions on one date and multiple meetings", async () => {
  const { a } = setup();
  await add(a, att, [
    event,
    { ...event, record: "r2", session: "2" },
    { ...event, record: "r3", meeting: "저녁" },
  ]);
  assert.equal((await list(a, att)).total, 3);
});
test("02 duplicate same session or ID held", async () => {
  const { a } = setup();
  for (const duplicate of [
    { ...event, record: "copy" },
    { ...event, session: "2" },
  ]) {
    const b = await a.review(att, [event, duplicate], options);
    assert.ok(b.errors.length);
    await assert.rejects(a.apply(att, b.token));
  }
  await empty(a, att);
});
test("03 repeated member, different dates in reverse date order", async () => {
  const { a } = setup();
  await add(a, att, [event, { ...event, date: "2026-01-01", record: "2" }]);
  assert.equal((await one(a, att)).record, "2");
});
test("04 absence is not a missing entry", async () => {
  const { a } = setup();
  await add(a, att, [{ ...event, status: "결석" }]);
  const x = await list(a, att, {
    start: base.date,
    end: base.date,
    meeting: "주일",
    session: "1",
  });
  assert.equal(x.unmarked, 1);
  assert.equal(x.rate.recorded, 1);
  assert.equal(x.rows[0].status, "ABSENT");
  assert.ok(
    (await a.review(att, [{ ...event, status: "" }], options)).errors.length,
  );
});
test("05 correction requires a reason and retains history, stale edit fails", async () => {
  const { a } = setup();
  await add(a, att, [event]);
  const row = await one(a, att);
  await assert.rejects(correctHistory(a, att, row, "LATE", ""));
  await correctHistory(a, att, row, "LATE", "정정");
  await assert.rejects(correctHistory(a, att, row, "ABSENT", "오래된 자료"));
  const after = await one(a, att);
  assert.equal(after.changes[0].previous, "PRESENT");
  assert.equal(after.status, "LATE");
});
test("06 use past and moving-day unit, linked organization cannot roll back", async () => {
  const { admin, a } = setup();
  const b = await admin.relations.preview(
    directory,
    [
      ...["A", "B"].map((org) => ({
        kind: "org",
        ref: org,
        org,
        category: "목장",
        name: org,
        from: "2024-01-01",
      })),
      {
        kind: "seat",
        ref: "a",
        org: "A",
        role: "목원",
        member: "1",
        from: "2024-01-01",
        until: base.date,
      },
      {
        kind: "seat",
        ref: "b",
        org: "B",
        role: "목원",
        member: "1",
        from: base.date,
      },
    ],
    options,
  );
  await admin.relations.apply(directory, b.token);
  await add(a, att, [
    { ...event, org: "A", date: "2025-03-01" },
    { ...event, record: "2", org: "B" },
  ]);
  assert.equal(Object.keys((await list(a, att)).units).length, 2);
  assert.ok(
    (
      await a.review(
        att,
        [{ ...event, record: "3", session: "3", org: "A" }],
        options,
      )
    ).errors.length,
  );
  await assert.rejects(admin.relations.undo(directory, b.token));
});
test("07 yearly and monthly attendance totals and person scope", async () => {
  const { a } = setup();
  await add(a, att, [
    event,
    {
      ...event,
      record: "2",
      date: "2024-10-06",
      member: "2",
      status: "EXCUSED",
    },
  ]);
  const result = await list(
    a,
    { ...att, person: 1 },
    { start: "2025-01-01", end: "2025-12-31" },
  );
  assert.deepEqual(result.counts, { '["2025-03","주일","1","PRESENT"]': 1 });
});
test("08 household visit, staff, participants and follow up", async () => {
  const { admin, p, u } = setup();
  const s = (await admin.load()).management.config;
  s.modules.family = "enabled";
  await admin.save(s);
  const q = query("directory", 2),
    v = query("visit", 2);
  const b = await admin.relations.preview(
    q,
    [
      {
        kind: "family",
        from: "2024-01-01",
        ref: "H",
        home: "H",
        member: "1",
        head: "1",
        relation: "세대주",
      },
    ],
    options,
  );
  await admin.relations.apply(q, b.token);
  await add(u, v, [{ ...trip, home: "H" }]);
  const x = await one(p.history, v);
  assert.ok(x.household);
  assert.equal(x.follow, trip.follow);
  assert.equal(x.participants, trip.participants);
});
test("09 same organization and listed participants are not grants", async () => {
  const { h, u, v } = setup();
  await add(u, visit, [trip]);
  await empty(v, visit);
  await empty(h.login("B", "leader").history, visit);
});
test("10 administrator and other roles cannot read or import counseling", async () => {
  const { a, u, h } = setup();
  await add(u, counsel, [secret]);
  for (const api of [
    a,
    ...["member", "none", "clerk", "leader"].map(
      (role) => h.login("B", role).history,
    ),
  ]) {
    await assert.rejects(list(api, counsel));
    await assert.rejects(api.review(counsel, [secret], options));
  }
});
test("11 transfer immediately invalidates former access, role removal and archive", async () => {
  const { admin, u, v } = setup();
  await add(u, counsel, [secret]);
  const row = await one(u, counsel);
  let changes = 0;
  const stop = u.subscribe(() => changes++);
  await correctHistory(u, counsel, row, "P2", "담당 변경");
  stop();
  assert.equal(changes, 1);
  await empty(u, counsel);
  assert.equal((await one(v, counsel)).changes[0].previous, "P1");
  await assert.rejects(correctHistory(u, counsel, row, "P1", "중복"));
  let s = (await admin.load()).management.config;
  s.modules.counsel = "archive";
  await admin.save(s);
  await assert.rejects(list(v, counsel));
  await assert.rejects(list(v, query("counsel", 2)));
  const q = { ...query("counsel", 2), archive: true };
  assert.equal((await list(v, q)).total, 1);
  await empty(u, q);
  await assert.rejects(v.review(q, [secret], options));
  s = (await admin.load()).management.config;
  s.modules.counsel = "off";
  await admin.save(s);
  await assert.rejects(list(v, { ...q, version: 3 }));
});
test("12 other principal cannot infer title, count, search or aggregates", async () => {
  const { u, v } = setup();
  for (const scope of ["PASTOR_ONLY", "ASSIGNED_ONLY", "MINISTRY_STAFF"]) {
    await add(u, counsel, [{ ...secret, record: scope, visibility: scope }]);
  }
  for (const search of ["", "SYN_TAG", "SYN_BODY"]) {
    const x = await list(v, counsel, { search });
    assert.equal(x.total, 0);
    assert.equal(x.batches.length, 0);
    assert.deepEqual(x.counts, {});
    assert.ok(!JSON.stringify(x).includes("SYN_"));
  }
});
test("13 no protected values in general API, exports, preview, closed session or cache", async () => {
  const { p, u, admin } = setup();
  const x = await u.review(counsel, [secret], options);
  await u.apply(counsel, x.token);
  const data = [
    x,
    await admin.exportRows(directory),
    await p.list(directory),
    await p.load(),
    await admin.load(),
  ];
  assert.ok(!JSON.stringify(data).includes("SYN_"));
  await assert.rejects(admin.exportRows(counsel));
  p.close();
  await assert.rejects(list(u, counsel));
});
test("14 unsupported visibility retained only in sealed storage", async () => {
  const { u, v, boot } = setup();
  assert.equal(
    (await add(u, counsel, [{ ...secret, visibility: "UNKNOWN" }])).sealed,
    1,
  );
  await empty(u, counsel);
  await empty(v, counsel);
  await empty(boot().login("B", "pastor").history, counsel);
});
test("15 courses, cohorts, parallel enrollment and filters", async () => {
  const { a } = setup();
  await add(a, edu, [course, { ...course, course: "B", record: "E2" }]);
  assert.equal((await list(a, edu, { cohort: "1", course: "B" })).total, 1);
});
test("16 retaking versus duplicate cohort", async () => {
  const { a } = setup();
  await add(a, edu, [
    course,
    {
      ...course,
      record: "2",
      cohort: "2",
      name: "개편",
      date: "2026-02-01",
      end: "2026-06-01",
    },
  ]);
  const x = await a.review(edu, [{ ...course, record: "3" }], options);
  assert.ok(x.errors.length);
  assert.equal((await list(a, edu, { cohort: "1" })).rows[0].name, "기초");
});
test("17 enrollment progression and preserved completion history", async () => {
  const { a, boot } = setup();
  await add(a, edu, [course]);
  for (const value of ["IN_PROGRESS", "COMPLETED"])
    await correctHistory(a, edu, await one(a, edu), value, "상태 변경");
  const x = await one(boot().login("B", "admin").history, edu);
  assert.equal(x.status, "COMPLETED");
  assert.equal(x.changes.length, 2);
});
test("18 unavailable or ambiguous edit does not succeed", async () => {
  const row = { changes: [], id: "x" };
  for (const api of [
    {},
    { amend: async () => ({}) },
    { amend: async () => ({ id: "wrong", version: 1 }) },
  ])
    await assert.rejects(correctHistory(api, edu, row, "DONE", "수료"));
});
test("19 invalid staff, member, date, org and status hold with original lines", async () => {
  const { a } = setup();
  const b = await a.review(
    att,
    [
      { ...event, staff: "?" },
      { ...event, member: "?" },
      { ...event, date: "2025-02-30" },
      { ...event, org: "X" },
      { ...event, status: "?" },
    ],
    options,
  );
  assert.deepEqual(
    b.errors.map((x) => x.line),
    [1, 2, 3, 4, 5],
  );
  await empty(a, att);
  await add(a, att, [event]);
});
test("20 actual XLSX alternate sheet and reversed CSV replay", async () => {
  const { a } = setup(),
    wb = new Excel.Workbook();
  wb.addWorksheet("안내").addRow(["자료"]);
  const rows = [
    ["기록ID", "성도ID", "일자", "담당자ID", "모임", "회차", "상태"],
    ["X", "1", base.date, "P1", "M", "1", "출석"],
    ["Y", "1", base.date, "P1", "M", "2", "결석"],
  ];
  wb.addWorksheet("출석").addRows([["표"], ...rows]);
  const source = new File([await wb.xlsx.writeBuffer()], "attendance.xlsx"),
    opts = { ...options, sheet: 2, header: 2 };
  const b = await a.review(att, source, opts);
  await empty(a, att);
  assert.equal((await a.apply(att, b.token)).added, 2);
  assert.equal((await a.review(att, source, opts)).same, 2);
  const replay = await a.review(
    att,
    file([rows[0], rows[2], rows[1]].join("\n")),
    options,
  );
  assert.equal(replay.same, 2);
  assert.equal(replay.added, 0);
});
test("21 source type namespaces and restricted batches do not mix", async () => {
  const { a, u } = setup();
  await add(a, att, [event]);
  await add(a, edu, [course]);
  await add(u, counsel, [secret]);
  await add(u, visit, [trip]);
  assert.ok((await u.review(visit, [secret], options)).errors.length);
  const b = await u.review(counsel, [{ ...secret, record: "next" }], options);
  await assert.rejects(u.apply(visit, b.token));
});
test("22 delayed response after church or staff switch rejected", async () => {
  const { h, u } = setup();
  await add(u, counsel, [secret]);
  let finish;
  const p = h.login(
    "B",
    "pastor",
    () => new Promise((done) => (finish = done)),
  );
  const pending = list(p.history, counsel);
  p.close();
  const other = h.login("A", "admin");
  finish();
  await assert.rejects(pending);
  await assert.rejects(list(other.history, counsel));
  await assert.rejects(list(u, { ...counsel, churchId: "A" }));
});
test("23 independent reopen restores protected rows with same guards", async () => {
  const { u, boot } = setup();
  await add(u, counsel, [secret]);
  const h = boot();
  assert.ok(
    (await one(h.login("B", "pastor").history, counsel)).body === secret.body,
  );
  await empty(h.login("B", "pastor", undefined, "P2").history, counsel);
});
test("24 undo protects later edits, independent data and quota failures", async () => {
  const { a, storage, boot } = setup();
  const x = await add(a, att, [event]);
  await correctHistory(a, att, await one(a, att), "ABSENT", "변경");
  const y = await add(a, att, [{ ...event, record: "2", session: "2" }]);
  await assert.rejects(a.undo(att, x.id));
  await a.undo(att, y.id);
  await assert.rejects(a.undo(att, y.id));
  const write = storage.setItem;
  storage.setItem = () => {
    throw Error("quota");
  };
  await assert.rejects(add(a, edu, [course]));
  storage.setItem = write;
  await empty(a, edu);
  const again = boot().login("B", "admin").history;
  await empty(again, edu);
  assert.equal((await list(again, att)).total, 1);
  assert.equal((await one(again, att)).status, "ABSENT");
});
test("25 bulk join and independent year, session, course and assignee reconciliation", async () => {
  const start = performance.now(),
    heap = process.memoryUsage().heapUsed;
  const { admin, h, boot, map } = setup();
  const s = (await admin.load()).management.config;
  s.modules.family = "enabled";
  s.modules.department = "enabled";
  await admin.save(s);
  const input = baseline(),
    q = query("directory", 2),
    o = { system: "sample", sheet: 1, header: 1, start: 2, history: false };
  const m = await admin.migration.scan(q, file(input.directory), o);
  assert.equal(
    (
      await admin.migration.approve(
        q,
        m.id,
        m.rows.map((x) => x.line),
      )
    ).created,
    1000,
  );
  for (const text of input.relations) {
    const b = await admin.relations.preview(q, file(text), o);
    assert.equal(b.issues.length, 0);
    await admin.relations.apply(q, b.token);
  }
  const snap = await admin.relations.view(q, { date: "2026-01-01" });
  assert.equal(snap.items.filter((x) => x.organization).length, 1700);
  const next = (await admin.load()).management.config;
  next.grants.pastor.organization = snap.units.find((x) => x.source === "A").id;
  await admin.save(next);
  const sources = histories(),
    ready = performance.now();
  const api = (who) =>
    who === "admin"
      ? admin.history
      : h.login("B", "pastor", undefined, who).history;
  const counts = [];
  for (const [type, who, text] of sources) {
    const x = await add(api(who), query(type, 3), file(text), o);
    counts.push(x.added);
  }
  assert.deepEqual(counts, [10000, 1000, 150, 150, 100, 100]);
  const saved = performance.now(),
    fresh = boot();
  for (const [type, who, text] of sources) {
    const expected = {},
      q = query(type, 3),
      lines = text.split("\n").slice(1);
    for (const line of lines) {
      const [, , , date, staff, a, b, c, d] = line.split(",");
      const key = JSON.stringify(
        type === "attendance"
          ? [date.slice(0, 7), a, b, c]
          : type === "education"
            ? [date.slice(0, 4), a, c, d]
            : [date.slice(0, 4), staff],
      );
      expected[key] = (expected[key] ?? 0) + 1;
    }
    const port =
      who === "admin"
        ? fresh.login("B", "admin").history
        : fresh.login("B", "pastor", undefined, who).history;
    const x = await list(port, q);
    assert.equal(x.total, lines.length);
    assert.deepEqual(x.counts, expected);
    assert.equal(x.rows.length, 20);
    if (who !== "admin")
      for (let page = 0; page < Math.ceil(lines.length / 20); page++)
        for (const row of (await list(port, q, { page })).rows)
          assert.ok(row.body === "SYN" + row.record);
  }
  const checked = performance.now();
  for (const [kind, actor, text] of sources) {
    const replay = await api(actor).review(query(kind, 3), file(text), o);
    assert.equal(replay.added, 0);
    assert.equal(replay.same, text.split("\n").length - 1);
  }
  console.log(
    "timings_h05d",
    ...[
      ready - start,
      saved - ready,
      checked - saved,
      performance.now() - checked,
    ].map(Math.round),
    "heap_delta_MiB",
    Math.round((process.memoryUsage().heapUsed - heap) / 1048576),
    "process_maxrss_MiB",
    Math.round(process.resourceUsage().maxRSS / 1024),
    "stored_chars",
    map.get("hm-synthetic-v2-B").length,
  );
});
test("26 settings change and replayed concurrent submission cannot duplicate a batch", async () => {
  const { a, admin } = setup();
  const x = await a.review(att, [event], options);
  const submitted = await Promise.allSettled([
    a.apply(att, x.token),
    a.apply(att, x.token),
  ]);
  assert.equal(submitted.filter((r) => r.status === "fulfilled").length, 1);
  const y = await a.review(edu, [course], options);
  const s = (await admin.load()).management.config;
  s.grants.admin.create = false;
  await admin.save(s);
  await assert.rejects(a.apply(edu, y.token));
  await assert.rejects(a.review(query("education", 2), [course], options));
  await empty(a, query("education", 2));
});
test("27 a pending response is reauthorized after handover; no private batch identifiers", async () => {
  const { h, u } = setup();
  await add(u, counsel, [secret]);
  let finish;
  const old = h.login(
    "B",
    "pastor",
    () => new Promise((done) => (finish = done)),
  );
  const delayed = list(old.history, counsel);
  await correctHistory(u, counsel, await one(u, counsel), "P2", "변경");
  finish();
  const x = await delayed;
  assert.equal(x.total, 0);
  assert.deepEqual(x.batches, []);
});
test("28 two XLSX history sheets, held employee corrected, no writes on failed validation", async () => {
  const { u } = setup();
  const wb = new Excel.Workbook();
  for (const staff of ["missing", "P1"])
    wb.addWorksheet(staff).addRows([
      ["기록ID", "성도ID", "담당자ID", "일자", "공개범위", "제목", "본문"],
      ["K", "1", staff, new Date("2025-02-03"), "PASTOR_ONLY", "TAG", "TOKEN"],
    ]);
  const input = new File([await wb.xlsx.writeBuffer()], "secure.xlsx");
  const r = await u.review(counsel, input, options);
  assert.equal(r.errors.length, 1);
  await assert.rejects(u.apply(counsel, r.token));
  await empty(u, counsel);
  await add(u, counsel, input, { ...options, sheet: 2 });
  assert.ok((await one(u, counsel)).body === "TOKEN");
});

test("29 storage sync preserves the observer role and isolates church notifications", async () => {
  const { boot, u } = setup();
  await add(u, counsel, [secret]);
  const observer = boot(),
    session = observer.login("B", "pastor");
  let events = 0;
  session.history.subscribe(() => events++);
  await correctHistory(u, counsel, await one(u, counsel), "P2", "담당 변경");
  observer.sync("hm-synthetic-v2-A");
  assert.equal(events, 0);
  observer.sync("hm-synthetic-v2-B");
  assert.equal(events, 1);
  await empty(session.history, counsel);
  assert.ok(!(await session.load()).management);
});
