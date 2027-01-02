import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import Excel from "exceljs";
import { baseline, histories, roster } from "./history-fixtures.mjs";
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const { createChurchDemo } = await vite.ssrLoadModule(
  "/demo/adapters/church.ts",
);
const { memoryVault } = await vite.ssrLoadModule("/demo/adapters/vault.ts");
test.after(() => vite.close());
const file = (text) => new File([text], "synthetic.csv");
const key = (church) => "hm-synthetic-v2-" + church;
const q = async (p, feature = "directory") => ({
  churchId: p.churchId,
  feature,
  version: (await p.load()).version,
});
const opts = {
  system: "sample",
  sheet: 1,
  header: 1,
  start: 2,
  history: false,
};
const field = {
  key: "tag",
  title: "합성코드",
  type: "text",
  mode: "required",
  options: [],
  readers: ["admin"],
  writers: ["admin"],
};
const change = async (a, action, data = {}) =>
  a.identity.change(await q(a), { action, ...data }, "합성 대조");
const define = (a, opt = {}) =>
  change(a, "define", { field: { ...field, ...opt } });
const inspect = async (a) => a.recovery.inspect(await q(a));
const backup = async (a) => a.recovery.backup(await q(a));
const preview = async (a, x) => a.recovery.preview(await q(a), x.id);
async function recover(a, x) {
  const review = await preview(a, x);
  const result = await a.recovery.restore(await q(a), review.token);
  assert.ok(result.before);
  return review;
}
const scan = async (a, f = "성도ID,이름\nM1,합성등록", overrides = {}) =>
  a.migration.scan(await q(a), typeof f === "string" ? file(f) : f, {
    ...opts,
    ...overrides,
  });
const approve = async (a, x) =>
  a.migration.approve(
    await q(a),
    x.id,
    x.rows.map((r) => r.line),
  );
async function insert(a, text) {
  const x = await scan(a, text);
  return approve(a, x);
}
const link = async (s, id = 1) => {
  await change(s.u, "request");
  await change(s.a, "approve", { account: "U1", member: id });
  await change(s.finance, "bind", { account: "U1", donor: "D" + id });
};
const values = async (a, action = "search") =>
  a.identity.values(await q(a), "tag", action);
const list = async (a) => a.list(await q(a));
const reject = assert.rejects;
const login = (h, church = "B") => h.login(church, "admin");
function setup() {
  const map = new Map(),
    copies = new Map(),
    vault = memoryVault(copies);
  let fail = false,
    date = "2025-01-15";
  const store = {
    getItem: (k) => map.get(k),
    setItem: (k, v) => {
      if (fail) throw Error("quota");
      map.set(k, v);
    },
  };
  function boot() {
    const h = createChurchDemo(store, () => date, undefined, vault);
    h.install("A");
    h.install("B");
    return h;
  }
  const h = boot();
  return {
    h,
    map,
    copies,
    vault,
    boot,
    read: (c = "B") => JSON.parse(map.get(key(c))),
    fail: (v) => (fail = v),
    date: (v) => (date = v),
    a: login(h),
    other: login(h, "A"),
    u: h.login("B", "member", undefined, "P1", "U1"),
    finance: h.login("B", "finance"),
    staff: h.login("B", "pastor"),
    n: h.login("B", "none"),
  };
}
const grant = (s) =>
  change(s.a, "assign", {
    assignment: {
      target: "N1",
      organization: "G1",
      tasks: ["directory"],
      download: true,
      from: "2025-01-01",
      until: "2025-02-01",
    },
  });
async function add(p, feature, rows, system = "@local") {
  const d = await q(p, feature);
  const b = await p.history.review(d, rows, { system });
  assert.deepEqual(b.errors.slice(0, 1), []);
  return p.history.apply(d, b.token);
}
const base = { member: "1", staff: "P1", record: "r", date: "2025-01-02" };
const secret = { ...base, body: "SYN_NOTE", visibility: "PASTOR_ONLY" };
const event = { ...base, meeting: "M", session: "1", status: "PRESENT" };
const education = {
  ...base,
  course: "C",
  cohort: "1",
  name: "기초",
  status: "REGISTERED",
};
const readHistory = async (a, feature) =>
  a.history.list(await q(a, feature), {});
test("01 actual CSV and XLSX mapped, remembered, originals and rollback", async () => {
  const { a, read, other } = setup();
  await define(a);
  await define(a, { key: "score", title: "합성점수", type: "number" });
  const wb = new Excel.Workbook();
  wb.addWorksheet("명부").addRows([
    ["성도ID", "이름", "별도", "합성점수"],
    ["001", "시험", " 007 ", 0],
  ]);
  const f = new File([await wb.xlsx.writeBuffer()], "synthetic.xlsx");
  const manual = ["source", "name", "extra:tag", "extra:score"];
  const b = await scan(a, f, { mapping: manual });
  assert.equal(b.summary.create, 1);
  assert.equal((await list(a)).length, 2);
  await a.migration.remember(await q(a), b.id);
  const ready = await scan(a, f);
  assert.equal(ready.reused, true);
  const r = await approve(a, ready);
  assert.equal(read().people.at(-1).origin.keys["extra:tag"], " 007 ");
  assert.equal(read().people.at(-1).origin.keys["extra:score"], "0");
  assert.equal((await values(a)).rows[0].value, "007");
  assert.equal((await scan(other, f)).reused, false);
  const csv = "성도ID,이름,합성코드,合\n001,시험,009,2.50";
  const x = await scan(a, csv, { mapping: manual });
  assert.equal(x.summary.change, 1);
  await approve(a, x);
  await a.migration.cancel(await q(a), x.id);
  assert.equal((await values(a)).rows[0].value, "007");
  assert.equal(r.created, 1);
});
test("02 required and typed custom columns fail closed", async () => {
  for (const [type, v] of [
    ["date", "2025-02-29"],
    ["number", "1e3"],
    ["choice", "y"],
    ["text", ""],
  ]) {
    const { a } = setup();
    await define(a, { type, options: ["x"] });
    const x = await scan(a, "성도ID,이름,합성코드\n1,시험," + v);
    assert.equal(x.summary.hold, 1);
    await reject(approve(a, x));
    assert.equal((await scan(a)).summary.hold, 1);
  }
});
test("03 settings invalidate review and cancel before approval", async () => {
  const { a } = setup();
  const x = await scan(a);
  await define(a);
  await reject(approve(a, x));
  const b = await scan(a, "성도ID,이름,합성코드\nM,시험,A");
  await a.migration.cancel(await q(a), b.id);
  await reject(approve(a, b));
  assert.equal((await list(a)).length, 2);
});
test("04 hidden, readonly and permission boundaries preserve stored value", async () => {
  const { a, h } = setup();
  await define(a);
  const csv = "성도ID,이름,합성코드\nX,시험,A";
  await insert(a, csv);
  for (const mode of ["hidden", "readonly"]) {
    await define(a, { mode });
    await reject(scan(a, csv, { mapping: ["source", "name", "extra:tag"] }));
  }
  await define(a, { mode: "optional", readers: ["clerk"], writers: ["clerk"] });
  await reject(scan(a, csv, { mapping: ["source", "name", "extra:tag"] }));
  await reject(scan(h.login("B", "clerk"), csv));
  await define(a);
  assert.equal((await values(a)).rows[0].value, "A");
});
test("09 personal reference preserved, correction outranks old backup", async () => {
  const s = setup();
  await link(s);
  const x = await backup(s.a);
  await change(s.finance, "bind", { account: "U1", donor: "D1B" });
  await recover(s.a, x);
  assert.equal((await s.u.identity.view(await q(s.u))).self.donor, "D1B");
  assert.equal((await inspect(s.a)).counts.donors, 1);
});
test("11 dangling seat and interrupted relation save can be retried", async () => {
  const s = setup(),
    a = s.a,
    d = await q(a),
    seat = {
      kind: "seat",
      ref: "s",
      member: "1",
      org: "G",
      role: "목원",
      from: "2024-01-01",
    };
  const bad = await a.relations.preview(d, [seat], { system: "@local" });
  assert.ok(bad.issues.length);
  await reject(a.relations.apply(d, bad.token));
  const b = await a.relations.preview(
    d,
    [
      {
        kind: "org",
        ref: "o",
        org: "G",
        category: "목장",
        name: "부서",
        from: seat.from,
      },
      seat,
    ],
    { system: "@local" },
  );
  s.fail(true);
  await reject(a.relations.apply(d, b.token));
  s.fail(false);
  assert.equal((await inspect(a)).counts.seats, 0);
  await a.relations.apply(d, b.token);
  assert.equal((await inspect(a)).counts.seats, 1);
});
test("12 two churches concurrent independent writes and single church recovery", async () => {
  const s = setup();
  await Promise.all([insert(s.a), insert(s.other)]);
  const before = s.map.get(key("A"));
  await recover(s.a, await backup(s.a));
  assert.equal(s.map.get(key("A")), before);
  assert.equal((await inspect(s.other)).checkpoints.length, 0);
});
test("13 reject truncated copy, wrong tenant and unauthorized API", async () => {
  const s = setup(),
    x = await backup(s.a);
  await reject(preview(s.other, x));
  await reject(preview(s.staff, x));
  s.copies.get(x.id).payload = "{}";
  await reject(preview(s.a, x));
});
test("14 exact revision restores missing values and retains damaged state separately", async () => {
  const s = setup();
  await insert(s.a);
  const x = await backup(s.a);
  const db = s.read();
  db.people.pop();
  s.map.set(key("B"), JSON.stringify(db));
  const a = login(s.boot());
  assert.ok((await inspect(a)).errors.length);
  const r = await recover(a, x);
  assert.equal(r.protected, false);
  assert.equal((await list(a))[2].values.name, "합성등록");
  assert.equal((await inspect(a)).checkpoints.length, 2);
});
test("15 interrupted attendance, course and restricted batches are atomic", async () => {
  const s = setup();
  for (const [kind, row] of [
    ["attendance", event],
    ["education", education],
    ["visit", { ...secret, visitType: "방문" }],
    ["counsel", secret],
  ]) {
    const p = kind === "visit" || kind === "counsel" ? s.staff : s.a;
    const d = await q(p, kind),
      b = await p.history.review(d, [row], { system: "@local" });
    s.fail(true);
    await reject(p.history.apply(d, b.token));
    s.fail(false);
    assert.equal((await readHistory(p, kind)).total, 0);
    await p.history.apply(d, b.token);
    assert.equal((await readHistory(p, kind)).total, 1);
  }
});
test("16 quota failure leaves current DB, backup and prior input intact", async () => {
  const s = setup();
  await insert(s.a);
  const x = await backup(s.a),
    r = await preview(s.a, x),
    raw = s.map.get(key("B"));
  s.fail(true);
  await reject(s.a.recovery.restore(await q(s.a), r.token));
  assert.equal(s.map.get(key("B")), raw);
  s.fail(false);
  await recover(s.a, x);
  assert.equal((await inspect(s.a)).errors.length, 0);
});
test("17 later edit and independent registration survive old restore, undo refused", async () => {
  const s = setup(),
    a = s.a,
    b = await insert(a),
    x = await backup(a);
  await a.write({ ...(await q(a)), id: 3 }, { name: "수정" }, 1);
  await a.write(await q(a), { name: "후속" });
  assert.ok((await recover(a, x)).protected);
  assert.deepEqual(
    (await list(a)).slice(-2).map((x) => x.values.name),
    ["수정", "후속"],
  );
  await reject(a.migration.cancel(await q(a), b.id));
});
test("18 unlinked principal and account failure remain denied", async () => {
  const s = setup();
  await link(s);
  const x = await backup(s.a);
  s.fail(true);
  await reject(change(s.a, "unlink", { account: "U1" }));
  s.fail(false);
  await change(s.a, "unlink", { account: "U1" });
  await recover(s.a, x);
  await reject(list(s.u));
  await reject(s.u.identity.statement(await q(s.u), 2025));
});
test("19 revoke persists through recovery and old settings restore", async () => {
  const s = setup();
  await grant(s);
  const x = await backup(s.a);
  await change(s.a, "revoke", { target: "N1" });
  await recover(s.a, x);
  await s.a.restore(1, (await q(s.a)).version);
  await reject(list(s.n));
});
test("20 reassigned counseling cannot reappear to former staff", async () => {
  const s = setup();
  await add(s.staff, "counsel", [secret]);
  const x = await backup(s.a);
  const r = (await readHistory(s.staff, "counsel")).rows[0];
  await s.staff.history.amend(
    await q(s.staff, "counsel"),
    r.id,
    0,
    "P2",
    "이관",
  );
  await recover(s.a, x);
  assert.equal((await readHistory(s.staff, "counsel")).total, 0);
  assert.equal(
    (await readHistory(s.h.login("B", "pastor", undefined, "P2"), "counsel"))
      .rows[0].body,
    secret.body,
  );
});
test("21 expired duty and changed organization survive restoration", async () => {
  const s = setup();
  await grant(s);
  const x = await backup(s.a);
  s.date("2025-02-01");
  await recover(s.a, x);
  await reject(list(s.n));
  const c = (await s.a.load()).management.config;
  c.grants.leader.organization = "D2";
  await s.a.save(c);
  await recover(s.a, x);
  assert.deepEqual(
    (await list(s.h.login("B", "leader"))).map((x) => x.id),
    [2],
  );
});
test("22 stale editors and recovery-time mutation conflict", async () => {
  const s = setup(),
    a = s.a,
    b = login(s.boot()),
    d = { ...(await q(a)), id: 1 };
  const both = await Promise.allSettled([
    a.write(d, { name: "첫째" }, 1),
    b.write(d, { name: "둘째" }, 1),
  ]);
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  const x = await backup(a),
    r = await preview(a, x);
  await b.write(await q(b), { name: "후속" });
  await reject(a.recovery.restore(await q(a), r.token));
  assert.equal((await list(a)).at(-1).values.name, "후속");
});
test("23 competing approvals, interruption and retry", async () => {
  const s = setup(),
    a = s.a,
    b = login(s.boot()),
    x = await scan(a),
    y = await scan(b);
  s.fail(true);
  await reject(approve(a, x));
  s.fail(false);
  const both = await Promise.allSettled([approve(a, x), approve(b, y)]);
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await scan(login(s.boot()))).summary.same, 1);
});
test("24 two tabs revoke during deferred read and staged save", async () => {
  const s = setup();
  await grant(s);
  let release;
  const h = s.boot(),
    a = h.login("B", "none", () => new Promise((r) => (release = r))),
    d = await q(a),
    pending = a.list(d);
  const second = login(h),
    x = await scan(second);
  await change(s.a, "revoke", { target: "N1" });
  release();
  await reject(pending);
  await reject(approve(second, x));
  await reject(a.exportRows(d));
});
test("25 and 26 persisted sessions, cancel, move, end and ratio policies", async () => {
  const s = setup(),
    a = s.a,
    o = { system: "@local" },
    d = await q(a, "attendance");
  const b = await a.relations.preview(
    await q(a),
    [
      {
        kind: "org",
        org: "A",
        ref: "a",
        name: "A",
        category: "목장",
        from: "2024-01-01",
      },
      {
        kind: "seat",
        member: "1",
        ref: "s",
        role: "목원",
        org: "A",
        from: "2025-01-01",
        until: "2025-02-01",
      },
    ],
    o,
  );
  await a.relations.apply(await q(a), b.token);
  const slots = Array.from({ length: 6 }, (_, i) => ({
    system: "@local",
    date: event.date,
    session: String(i + 1),
    meeting: "M",
    org: "A",
    cancelled: i === 5,
  }));
  const api = a.history;
  await api.publish(d, { revision: 0, slots });
  await reject(api.publish(d, { revision: 0, slots }));
  await add(
    a,
    "attendance",
    ["PRESENT", "LATE", "EXCUSED", "ABSENT"].map((status, i) => ({
      ...event,
      org: "A",
      session: String(i + 1),
      record: "x" + i,
      status,
    })),
  );
  const fresh = login(s.boot()),
    calendar = await fresh.history.calendar(d),
    result = await fresh.history.compare(d, calendar.slots);
  assert.deepEqual(
    [result.recordedRate, result.heldRate, result.adjustedRate],
    [0.25, 0.4, 0.5],
  );
  assert.equal(result.missing, 1);
  assert.equal(result.cancelled, 1);
  const denied = await api.review(
    d,
    [{ ...event, record: "X", org: "A", session: "6" }],
    o,
  );
  assert.ok(denied.errors.length);
  await reject(api.publish(d, { revision: 1, slots: [...slots, slots[0]] }));
  const next = await api.publish(d, {
    revision: 1,
    slots: [...slots, { ...slots[0], date: "2025-02-01" }],
  });
  assert.equal((await api.compare(d, next.slots)).eligible, 5);
});
test("27 and 29 reload, search, export, hidden values and minors", async () => {
  const s = setup();
  await define(s.a, { mode: "optional" });
  await change(s.a, "fill", { member: 1, key: "tag", value: "SYN_ONLY" });
  const x = await backup(s.a);
  await define(s.a, { mode: "hidden" });
  await recover(s.a, x);
  const a = login(s.boot());
  for (const op of ["search", "export", "count"]) await reject(values(a, op));
  assert.equal((await list(a))[1].values.phone, undefined);
  assert.doesNotMatch(
    JSON.stringify(await a.exportRows(await q(a))),
    /SYN_ONLY/,
  );
});
test("05–08, 10, 28, 30 full reconciliation at eight checkpoints", async () => {
  const s = setup(),
    a = s.a,
    other = s.other,
    input = baseline(),
    sources = histories();
  const start = performance.now();
  await insert(other);
  const otherSnapshot = s.map.get(key("A"));
  const settings = (await a.load()).management.config;
  settings.modules.family = settings.modules.department = "enabled";
  await a.save(settings);
  await define(a);
  const directory = input.directory
    .split("\n")
    .map(
      (row, i) =>
        row + "," + (i ? "T" + String(i).padStart(4, "0") : "합성코드"),
    )
    .join("\n");
  const loaded = await insert(a, directory);
  assert.equal(loaded.created, 1000);
  const relationFiles = input.relations.map(file);
  for (const f of relationFiles) {
    const d = await q(a),
      b = await a.relations.preview(d, f, opts);
    assert.equal(b.issues.length, 0);
    await a.relations.apply(d, b.token);
  }
  const c = (await a.load()).management.config;
  c.grants.pastor.organization = (
    await a.relations.view(await q(a), { date: "2025-01-01" })
  ).units.find((x) => x.source === "A").id;
  await a.save(c);
  const staff = (h, who) =>
    who === "admin" ? login(h) : h.login("B", "pastor", undefined, who);
  for (const [kind, who, raw] of sources)
    await add(staff(s.h, who), kind, file(raw), "sample");
  await link(s, 3);
  const stamp = performance.now();
  const verify = async (h, stage) => {
    const a = login(h),
      raw = s.read(),
      state = await inspect(a);
    assert.deepEqual(state.errors, []);
    assert.deepEqual(state.counts, {
      people: 1002,
      imported: 1000,
      households: 200,
      family: 1000,
      org: 5,
      seats: 1700,
      attendance: 10000,
      education: 1000,
      fields: 1000,
      accounts: 2,
      donors: 1,
    });
    const mapped = new Map(
      raw.people.filter((p) => p.origin).map((p) => [p.origin.source, p]),
    );
    const vals = new Map(
      (await values(a)).rows.map((x) => [x.member, x.value]),
    );
    for (let n = 1; n <= 1000; n++) {
      const p = mapped.get(roster(n));
      assert.equal(p.id, n + 2);
      assert.equal(p.values.name, "합성" + n);
      assert.equal(vals.get(p.id), "T" + String(n).padStart(4, "0"));
    }
    const graph = new Map(raw.graph.nodes.map((x) => [x.ref, x]));
    for (const row of input.relations[0].split("\n").slice(1)) {
      const [, ref, member, home, head, relation, from] = row.split(","),
        x = graph.get(ref);
      assert.deepEqual(
        [x.person, x.home, x.leader, x.relation, x.from],
        [mapped.get(member).id, home, mapped.get(head).id, relation, from],
      );
    }
    for (const row of input.relations[2].split("\n").slice(1)) {
      const [, ref, member, org, role, from, until] = row.split(","),
        x = graph.get(ref);
      assert.deepEqual(
        [x.person, x.org, x.uid, x.role, x.from, x.until || ""],
        [
          mapped.get(member).id,
          org,
          graph.get("org" + org).uid,
          role,
          from,
          until || "",
        ],
      );
    }
    for (const [kind, who, text] of sources) {
      const p = staff(h, who),
        d = await q(p, kind);
      const source = text.split("\n").slice(1);
      const b = raw.journal.find((b) => b.kind === kind && b.by === who);
      assert.equal(b.rows.length, source.length);
      assert.equal((await readHistory(p, kind)).total, source.length);
      for (const [i, row] of b.rows.entries()) {
        const get = (k) => row[b.keys.indexOf(k)],
          [record, member, org, date, actor, ...rest] = source[i].split(",");
        assert.deepEqual(
          ["record", "person", "org", "date", "staff"].map(get),
          [record, mapped.get(member).id, org, date, actor],
        );
        const fields =
          kind === "attendance"
            ? ["meeting", "session", "status"]
            : kind === "education"
              ? ["course", "name", "cohort", "status"]
              : kind === "visit"
                ? ["visibility", "title", "body", "visitType"]
                : ["visibility", "title", "body"];
        assert.deepEqual(fields.map(get), rest);
      }
      if (who !== "admin") {
        await reject(a.history.list(d, {}));
        assert.equal(
          (await p.history.list(d, {})).rows.every((r) => r.staff === who),
          true,
        );
      }
    }
    const u = h.login("B", "member", undefined, "P1", "U1");
    assert.equal((await list(u))[0].id, 3);
    assert.equal((await u.identity.view(await q(u))).self.donor, "D3");
    assert.equal(
      (await u.identity.statement(await q(u), 2025)).receipt,
      "pending",
    );
    assert.equal(s.map.get(key("A")), otherSnapshot);
    assert.equal((await inspect(login(h, "A"))).counts.imported, 1);
    console.log("H05F", stage, "intact");
  };
  const replay = async (h) => {
    const a = login(h),
      d = await q(a),
      r = await scan(a, directory);
    assert.equal(r.summary.same, 1000);
    assert.equal(r.summary.create, 0);
    for (const [i, f] of relationFiles.entries()) {
      const b = await a.relations.preview(d, f, opts);
      assert.equal(b.same, [1000, 5, 1700][i]);
      assert.equal(b.added, 0);
      assert.deepEqual(b.issues.slice(0, 1), []);
    }
    for (const [kind, who, raw] of sources) {
      const p = staff(h, who),
        b = await p.history.review(await q(p, kind), file(raw), opts);
      assert.equal(b.same, raw.split("\n").length - 1);
      assert.equal(b.added, 0);
      assert.equal(b.errors.length, 0);
    }
    await reject(
      change(h.login("B", "member", undefined, "P1", "U1"), "request"),
    );
  };
  await verify(s.h, "first");
  const h = s.boot(),
    aa = login(h);
  await verify(h, "reloaded");
  await replay(h);
  await verify(h, "replayed");
  const x = await backup(aa);
  await verify(h, "backed-up");
  const fault = s.read();
  fault.journal.find((b) => b.kind === "attendance").rows.pop();
  fault.identity.values.pop();
  fault.graph.nodes.pop();
  fault.people.pop();
  s.map.set(key("B"), JSON.stringify(fault));
  const damaged = s.boot(),
    da = login(damaged);
  const before = await inspect(da);
  assert.ok(before.errors.length);
  assert.equal(before.counts.attendance, 9999);
  assert.equal(before.counts.seats, 1699);
  assert.equal(before.counts.imported, 999);
  assert.equal(before.counts.fields, 999);
  assert.equal(s.map.get(key("A")), otherSnapshot);
  const begin = performance.now();
  await recover(da, x);
  const end = performance.now();
  const fresh = s.boot();
  await verify(fresh, "recovered");
  await replay(fresh);
  await verify(fresh, "resumed");
  const current = login(fresh);
  await current.write(await q(current), { name: "새 합성 입력" }, undefined, {
    tag: "new",
  });
  assert.equal((await list(current)).length, 1003);
  assert.deepEqual((await inspect(current)).errors, []);
  console.log(
    "H05F bulk ms",
    Math.round(stamp - start),
    "restore ms",
    Math.round(end - begin),
    "RSS MiB",
    Math.round(process.resourceUsage().maxRSS / 1024),
  );
});

test("later revocation protects access while damaged unchanged roster is repaired", async () => {
  const s = setup();
  await insert(s.a);
  await grant(s);
  const x = await backup(s.a);
  await change(s.a, "revoke", { target: "N1" });
  const raw = s.read();
  raw.people.pop();
  s.map.set(key("B"), JSON.stringify(raw));
  const h = s.boot(),
    a = login(h);
  await recover(a, x);
  assert.equal((await list(a)).length, 3);
  await reject(list(h.login("B", "none")));
  const unknown = s.read();
  delete unknown.identity;
  s.map.set(key("B"), JSON.stringify(unknown));
  assert.throws(s.boot);
});
test("preview cancellation and missing mandatory history never complete", async () => {
  const s = setup();
  const x = await backup(s.a),
    b = await preview(s.a, x);
  await s.a.recovery.cancel(await q(s.a), b.token);
  await reject(s.a.recovery.restore(await q(s.a), b.token));
  await insert(s.a, "성도ID,이름,기록ID\nM1,합성,R1");
  assert.ok((await inspect(s.a)).errors.length);
  await reject(backup(s.a));
});
test("restore loses the race to a new input while preimage is being stored", async () => {
  const s = setup();
  await insert(s.a);
  const x = await backup(s.a),
    r = await preview(s.a, x);
  const store = s.vault.add;
  s.vault.add = async (copy) => {
    await store(copy);
    await s.a.write(await q(s.a), { name: "후속" });
  };
  await reject(s.a.recovery.restore(await q(s.a), r.token));
  assert.equal((await list(s.a)).at(-1).values.name, "후속");
});
test("no hidden old custom mapping and no cancellation after a subsequent edit", async () => {
  const s = setup(),
    a = s.a;
  await define(a);
  const csv = "성도ID,이름,별도\nX,시험,A";
  const x = await scan(a, csv, { mapping: ["source", "name", "extra:tag"] });
  await a.migration.remember(await q(a), x.id);
  const b = await approve(a, x);
  await change(a, "fill", { key: "tag", member: 3, value: "edited" });
  await reject(a.migration.cancel(await q(a), b.id));
  await define(a, { mode: "hidden" });
  const y = await scan(a, csv);
  assert.equal(y.reused, false);
  assert.ok(!JSON.stringify(y).includes("extra:tag"));
});

test("raw CSV whitespace and original row identifiers remain verifiable", async () => {
  const s = setup();
  await define(s.a);
  const csv = '성도ID,이름,합성코드\nX,합성," 0007 "';
  await insert(s.a, csv);
  const data = s.read();
  assert.equal(data.people.at(-1).origin.keys["extra:tag"], " 0007 ");
  assert.equal((await scan(s.a, csv)).summary.same, 1);
  data.people.at(-1).origin.source = "OTHER";
  s.map.set(key("B"), JSON.stringify(data));
  const a = login(s.boot());
  assert.ok((await inspect(a)).errors.length);
  await reject(backup(a));
});
test("tenant metadata with invalid date range and broken link fails inspection", async () => {
  const s = setup();
  const d = await q(s.a);
  const b = await s.a.relations.preview(
    d,
    [
      {
        kind: "org",
        org: "A",
        ref: "a",
        name: "A",
        category: "목장",
        from: "2024-01-01",
      },
      {
        kind: "seat",
        member: "1",
        ref: "s",
        role: "목원",
        org: "A",
        from: "2025-01-01",
      },
    ],
    { system: "@local" },
  );
  await s.a.relations.apply(d, b.token);
  const db = s.read();
  db.graph.nodes[1].until = "2024-12-01";
  db.graph.nodes[1].church = "A";
  db.graph.nodes[1].person = 2;
  s.map.set(key("B"), JSON.stringify(db));
  await reject(backup(login(s.boot())));
});
test("two users cannot approve or restore with changed settings and access", async () => {
  const s = setup(),
    a = s.a;
  await insert(a);
  const x = await backup(a),
    p = await preview(a, x);
  const second = login(s.boot()),
    c = (await second.load()).management.config;
  c.grants.admin.edit = false;
  await second.save(c);
  await reject(a.recovery.restore(await q(a), p.token));
  await reject(inspect(a));
});
test("expired membership and canceled schedule cannot grant participation", async () => {
  const s = setup(),
    a = s.a,
    d = await q(a, "attendance");
  const b = await a.relations.preview(
    await q(a),
    [
      {
        kind: "org",
        org: "X",
        ref: "o",
        name: "X",
        category: "목장",
        from: "2024-01-01",
      },
      {
        kind: "seat",
        org: "X",
        ref: "s",
        member: "1",
        role: "목원",
        from: "2025-02-01",
        until: "2025-02-28",
      },
    ],
    { system: "@local" },
  );
  await a.relations.apply(await q(a), b.token);
  const slot = {
    system: "@local",
    org: "X",
    meeting: "M",
    date: "2025-02-01",
    session: "1",
    cancelled: false,
  };
  await a.history.publish(d, { revision: 0, slots: [slot] });
  const moved = await a.history.publish(d, {
    revision: 1,
    slots: [
      { ...slot, cancelled: true },
      { ...slot, date: "2025-01-31" },
      { ...slot, date: "2025-02-27" },
      { ...slot, date: "2025-02-28" },
    ],
  });
  const x = await a.history.compare(d, moved.slots);
  assert.deepEqual([x.held, x.cancelled, x.eligible, x.missing], [3, 1, 1, 1]);
  await recover(a, await backup(a));
  assert.deepEqual(await a.history.calendar(await q(a, "attendance")), moved);
});

test("malformed external snapshot never falls back to cached permissions", async () => {
  const s = setup();
  await grant(s);
  const second = s.boot(),
    p = second.login("B", "none"),
    d = await q(p);
  assert.equal((await p.list(d)).length, 1);
  const prior = s.map.get(key("B"));
  const invalid = s.read();
  delete invalid.identity;
  s.map.set(key("B"), JSON.stringify(invalid));
  second.sync(key("B"));
  await reject(p.list(d));
  await reject(p.exportRows(d));
  await reject(p.load());
  s.map.set(key("B"), prior);
  assert.equal((await p.list(d)).length, 1);
  await change(s.a, "revoke", { target: "N1" });
  await reject(p.list(d));
  s.map.set(key("B"), prior);
  await reject(p.list(d));
  await reject(p.exportRows(d));
});
