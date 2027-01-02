import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const { createChurchDemo } = await vite.ssrLoadModule(
  "/demo/adapters/church.ts",
);
const { syntheticERP } = await vite.ssrLoadModule("/demo/adapters/erpSelf.ts");
test.after(() => vite.close());
const setup = (bridge) => {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k), setItem: (k, v) => map.set(k, v) };
  let day = "2025-02-01";
  const boot = () => {
    const h = createChurchDemo(storage, () => day, bridge);
    h.install("A");
    h.install("B");
    return h;
  };
  const h = boot(),
    admin = h.login("B", "admin"),
    user = (id = "U1", church = "B", delay) =>
      h.login(church, "member", delay, "P1", id),
    u = user(),
    finance = h.login("B", "finance");
  return { h, admin, user, u, finance, boot, date: (d) => (day = d), map };
};
const q = async (p, feature = "directory") => ({
  churchId: p.churchId,
  version: (await p.load()).version,
  feature,
});
const change = async (p, action, body = {}) =>
  p.identity.change(await q(p), { action, ...body }, "합성 확인");
const view = async (p) => p.identity.view(await q(p));
const rows = async (p) => p.list(await q(p));
const statement = async (p, y = 2025, cancel = false) =>
  p.identity.statement(await q(p), y, cancel);
const account = "U1",
  approval = { account, member: 1 };
async function link({ u, admin }) {
  await change(u, "request");
  await change(admin, "approve", approval);
}
async function bind(s) {
  await link(s);
  await change(s.finance, "bind", { account, donor: "D1" });
}
const assignment = {
  target: "N1",
  organization: "G1",
  tasks: ["directory", "attendance"],
  download: true,
  from: "2025-02-01",
  until: "2025-03-01",
};
const grant = (p, overrides = {}) =>
  change(p, "assign", { assignment: { ...assignment, ...overrides } });
const revoke = (p) => change(p, "revoke", { target: "N1" });
const field = {
  key: "groupcode",
  title: "합성 코드",
  mode: "optional",
  type: "choice",
  options: ["a", "b"],
  readers: ["admin", "clerk"],
  writers: ["admin"],
};
const define = (p, overrides = {}) =>
  change(p, "define", { field: { ...field, ...overrides } });
const fill = (p, value) =>
  change(p, "fill", { key: field.key, member: 1, value });
const values = async (p, action = "search") =>
  p.identity.values(await q(p), field.key, action);
const rejects = assert.rejects;
test("01 reject, request again, independent human approval", async () => {
  const { u, admin } = setup();
  await change(u, "request");
  await rejects(change(u, "approve", approval));
  await change(admin, "reject", { account });
  assert.equal((await view(u)).self.state, "rejected");
  await link({ u, admin });
  assert.deepEqual(
    (await rows(u)).map((x) => x.id),
    [1],
  );
});
test("02 no proof or unlinked", async () => {
  const { user, u } = setup(),
    p = user("unverified");
  await rejects(change(p, "request"));
  await rejects(rows(p));
  await rejects(statement(u));
  await rejects(rows(u));
});
test("03 namesakes do not link", async () => {
  const { u, admin } = setup();
  await admin.write(await q(admin), { name: "B-합성1" });
  await change(u, "request");
  assert.equal((await view(u)).self.member, undefined);
  await rejects(rows(u));
});
test("04 shared family contact is not proof", async () => {
  const { u, admin } = setup();
  const config = (await admin.load()).management.config;
  config.fields.phone = "optional";
  await admin.save(config);
  await admin.write(await q(admin), { name: "가족", phone: "0000001" });
  await change(u, "request", { name: "가족", phone: "0000001" });
  assert.equal((await view(u)).self.state, "requested");
  await rejects(rows(u));
});
test("05 stale concurrent decision and second account conflict", async () => {
  const s = setup(),
    v = s.user("U2");
  await change(s.u, "request");
  await change(v, "request");
  const result = await Promise.allSettled([
    change(s.admin, "approve", approval),
    change(s.admin, "approve", { ...approval, account: "U2" }),
  ]);
  assert.equal(result.filter((r) => r.status === "fulfilled").length, 1);
  await rejects(change(s.admin, "approve", { account: "U2", member: 1 }));
});
test("06 church-bound accounts and same numeric IDs", async () => {
  const s = setup();
  await bind(s);
  const a = s.user(account, "A");
  await rejects(
    s.admin.identity.change(
      { ...(await q(s.admin)), churchId: "A" },
      { action: "unlink", account },
      "x",
    ),
  );
  await rejects(rows(a));
  await rejects(statement(a));
  await link({ admin: s.h.login("A", "admin"), u: a });
  assert.equal((await rows(a))[0].values.name, "A-합성1");
  await rejects(statement(a));
});
test("07 unlink revokes open session and pending response", async () => {
  const s = setup();
  await bind(s);
  let resume;
  const slow = s.user(account, "B", () => new Promise((r) => (resume = r)));
  const pending = slow.identity.statement(await q(slow), 2025);
  await change(s.admin, "unlink", { account });
  resume();
  await rejects(pending);
  await rejects(statement(s.u));
  await rejects(rows(s.u));
});
test("08 correction clears binding and retains previous references", async () => {
  const s = setup();
  await bind(s);
  await change(s.admin, "unlink", { account: "U0" });
  await change(s.admin, "correct", { account, member: 2 });
  const e = (await view(s.admin)).audit.at(-1);
  assert.equal(e.before.member, 1);
  assert.equal(e.before.donor, "D1");
  assert.equal(e.after.member, 2);
  await rejects(statement(s.u));
  assert.equal((await rows(s.u))[0].id, 2);
});
test("09 explicit individual donor and audited reassignment", async () => {
  const s = setup();
  await bind(s);
  assert.equal((await view(s.u)).self.donor, "D1");
  await rejects(rows(s.finance));
  await change(s.finance, "bind", { account, donor: "D1B" });
  await change(s.finance, "detach", { account });
  assert.equal((await view(s.finance)).audit.at(-1).before.donor, "D1B");
  await rejects(statement(s.u));
});
test("10 no family query, payer or caller-selected subject", async () => {
  const s = setup();
  await bind(s);
  for (const donor of ["D2", "payer"])
    await rejects(change(s.finance, "bind", { account, donor }));
  for (const arg of [{ id: 2 }, { person: 2 }, { churchId: "A" }])
    await rejects(s.u.identity.statement({ ...(await q(s.u)), ...arg }, 2025));
  await rejects(statement(s.user("U0")));
});
test("11 pending donor cannot be used", async () => {
  const s = setup();
  await link(s);
  await rejects(change(s.finance, "bind", { account, donor: "PENDING" }));
  await rejects(statement(s.u));
});
test("12 visitor, corporation, group and non-finance binding refused", async () => {
  const s = setup();
  await link(s);
  for (const donor of ["visitor", "corporation", "group"])
    await rejects(change(s.finance, "bind", { account, donor }));
  await rejects(change(s.admin, "bind", { account, donor: "D1" }));
});
test("13 annual statement and withdrawal preserve original", async () => {
  const s = setup();
  await bind(s);
  assert.equal((await statement(s.u, 2024)).receipt, "issued");
  const r = await statement(s.u);
  assert.equal(r.receipt, "pending");
  assert.equal(r.application, "applied");
  await statement(s.u, 2025, true);
  assert.deepEqual(await statement(s.u), { ...r, application: "withdrawn" });
  await rejects(statement(s.u, 2025, true));
  assert.equal((await statement(s.u, 2024)).total, 100000);
  assert.doesNotMatch([...s.map.values()].join(""), /300000|100000/);
});
test("14 reject empty, unsupported and mismatched ERP envelopes", async () => {
  for (const patch of [
    null,
    {},
    { status: "unsupported" },
    { churchId: "A" },
    { memberId: 2 },
    { donor: "D2" },
    { year: 2023 },
    { total: -1 },
    { receipt: "?" },
  ]) {
    const s = setup(async (x) =>
      !patch || !Object.keys(patch).length
        ? patch
        : { ...(await syntheticERP(x)), ...patch },
    );
    await bind(s);
    await rejects(statement(s.u));
  }
});
test("15 dated leader assignment boundaries", async () => {
  const s = setup(),
    leader = s.h.login("B", "leader");
  await grant(s.admin, { target: "L1", download: false });
  s.date("2025-01-31");
  await rejects(rows(leader));
  s.date("2025-02-01");
  assert.equal((await rows(leader)).length, 1);
  s.date("2025-03-01");
  await rejects(rows(leader));
});
test("16 delegation expires for list, download, history and in-flight search", async () => {
  const s = setup();
  await grant(s.admin);
  let done;
  const p = s.h.login("B", "none", () => new Promise((r) => (done = r))),
    query = await q(p);
  const result = await p.exportRows(query);
  assert.equal(result.length, 1);
  assert.deepEqual(Object.keys(result[0].values), ["name"]);
  const pending = p.list({ ...query, search: "합성" });
  s.date("2025-03-01");
  done();
  await rejects(pending);
  await rejects(p.exportRows(query));
  await rejects(p.history.list(await q(p, "attendance"), {}));
});
test("17 grant bounded by issuer and target", async () => {
  const s = setup();
  await rejects(grant(s.h.login("B", "clerk")));
  await rejects(grant(s.admin, { until: assignment.from }));
  const config = (await s.admin.load()).management.config;
  config.grants.admin.export = false;
  await s.admin.save(config);
  await rejects(grant(s.admin));
});
test("18 storage event and direct reads revoke across tabs", async () => {
  const s = setup();
  await grant(s.admin);
  const h = s.boot(),
    p = h.login("B", "none");
  let notices = 0;
  p.subscribe(() => notices++);
  const query = await q(p);
  assert.equal((await p.list(query)).length, 1);
  await revoke(s.admin);
  h.sync("hm-synthetic-v2-B");
  assert.equal(notices, 1);
  await rejects(p.list({ ...query, id: 1 }));
  await rejects(p.exportRows(query));
  await rejects(rows(p));
});
test("19 reassignment rejects old organization and stale requests", async () => {
  const s = setup(),
    p = s.h.login("B", "none");
  await grant(s.admin);
  const query = await q(p);
  await grant(s.admin, { organization: "D2" });
  await rejects(p.list(query));
  assert.deepEqual(
    (await rows(p)).map((x) => x.id),
    [2],
  );
  await rejects(p.list({ ...(await q(p)), id: 1 }));
});
test("20 no onward or restricted counseling grant", async () => {
  const s = setup();
  await rejects(grant(s.admin, { tasks: ["directory", "counsel"] }));
  await grant(s.admin);
  const p = s.h.login("B", "none");
  await rejects(grant(p));
  await rejects(p.history.list(await q(p, "counsel"), {}));
});

const options = { system: "@local" };
const course = {
  member: "1",
  date: "2025-02-01",
  staff: "education",
  record: "R",
  name: "기초",
  course: "E",
  cohort: "1",
  status: "REGISTERED",
};
async function enroll(p) {
  const edu = await q(p, "education"),
    a = p.history,
    b = await a.review(edu, [course], options);
  assert.deepEqual(b.errors, []);
  await a.apply(edu, b.token);
  return { a, edu, x: (await a.list(edu, {})).rows[0] };
}
test("21 educator registration, completion, correction, cancellation and conflict", async () => {
  const p = setup().h.login("B", "education"),
    { a, edu, x } = await enroll(p);
  await a.amend(edu, x.id, 0, "COMPLETED", "확인");
  await rejects(a.amend(edu, x.id, 0, "DONE", "이전"));
  await a.amend(edu, x.id, 1, "IN_PROGRESS", "정정");
  await a.amend(edu, x.id, 2, "CANCELLED", "취소");
  const after = await a.list(edu, { course: "E", cohort: "1" });
  assert.deepEqual(
    after.rows[0].changes.map((e) => e.next),
    ["COMPLETED", "IN_PROGRESS", "CANCELLED"],
  );
  await rejects(p.write({ ...(await q(p)), id: 1 }, { name: "권한" }, 1));
});
test("22 unauthorized education edit and duplicate cohort", async () => {
  const s = setup(),
    p = s.h.login("B", "education"),
    { a, edu, x } = await enroll(p);
  await rejects(
    s.h.login("B", "leader").history.amend(edu, x.id, 0, "COMPLETED", "불가"),
  );
  const b = await a.review(edu, [course], options);
  assert.equal(b.same, 1);
  await rejects(a.apply(edu, b.token));
  for (const item of [
    { ...course, member: "2" },
    { ...course, record: "R2" },
  ])
    assert.ok((await a.review(edu, [item], options)).errors.length);
});
test("23 additional fields retain values across rename, readonly and archive", async () => {
  const s = setup(),
    a = s.admin,
    c = s.h.login("B", "clerk");
  await define(a);
  await rejects(fill(c, "a"));
  await rejects(fill(a, "invalid"));
  await fill(a, "b");
  await define(a, { title: "다른 이름", mode: "readonly" });
  await rejects(fill(a, "a"));
  assert.equal((await values(c)).count, 1);
  await define(a, { mode: "hidden" });
  await rejects(values(a));
  await define(a);
  assert.equal((await values(a)).rows[0].value, "b");
  assert.equal((await view(s.h.login("A", "admin"))).fields.length, 0);
});
test("24 hidden fields and care counts protected across search, stats and export", async () => {
  const s = setup();
  await define(s.admin);
  await fill(s.admin, "a");
  const pastor = s.h.login("B", "pastor");
  const counsel = await q(pastor, "counsel"),
    b = await pastor.history.review(
      counsel,
      [
        {
          record: "S",
          member: "1",
          date: "2025-02-01",
          staff: "P1",
          visibility: "PASTOR_ONLY",
          body: "SYN_RESTRICTED",
        },
      ],
      options,
    );
  await pastor.history.apply(counsel, b.token);
  for (const p of [s.h.login("B", "leader"), s.u, s.finance]) {
    for (const action of ["search", "count", "export"])
      await rejects(values(p, action));
    await rejects(p.history.list(counsel, {}));
    assert.deepEqual((await view(p)).fields, []);
  }
  await rejects(s.admin.history.list(counsel, {}));
  assert.doesNotMatch(
    JSON.stringify(await rows(s.admin)),
    /SYN_RESTRICTED|groupcode/,
  );
});
const slot = {
  system: "@local",
  org: "A",
  meeting: "M",
  session: "1",
  date: "2025-02-01",
  cancelled: false,
};
async function roster() {
  const { admin: a } = setup(),
    d = await q(a),
    t = await q(a, "attendance");
  const b = await a.relations.preview(
    d,
    [
      ...["A", "B"].map((org) => ({
        kind: "org",
        org,
        ref: org,
        category: "목장",
        name: org,
        from: "2024-01-01",
      })),
      ...[
        ["A", "1", "2024-01-01", "2025-02-02"],
        ["B", "1", "2025-02-02"],
        ["A", "2", "2025-02-02"],
      ].map(([org, member, from, until]) => ({
        kind: "seat",
        ref: org + member,
        org,
        member,
        role: "목원",
        from,
        until,
      })),
    ],
    options,
  );
  await a.relations.apply(d, b.token);
  const record = async (rows) => {
    const r = await a.history.review(
      t,
      rows.map((x, i) => ({
        meeting: "M",
        session: "1",
        record: String(i),
        date: slot.date,
        org: "A",
        member: "1",
        staff: "P1",
        ...x,
      })),
      options,
    );
    assert.deepEqual(r.errors, []);
    await a.history.apply(t, r.token);
  };
  return { record, compare: (slots) => a.history.compare(t, slots) };
}
test("25 as-of move, new seat, previous and current rosters", async () => {
  const { record, compare } = await roster(),
    date = "2025-02-02";
  await record([
    { status: "PRESENT" },
    { date, member: "2", status: "ABSENT" },
    { date, org: "B", status: "LATE" },
  ]);
  const before = await compare([slot]),
    after = await compare([{ ...slot, date }]),
    moved = await compare([{ ...slot, date, org: "B" }]);
  assert.equal(before.eligible, 1);
  assert.equal(before.PRESENT, 1);
  assert.equal(after.eligible, 1);
  assert.equal(after.ABSENT, 1);
  assert.equal(moved.LATE, 1);
});
test("26 held sessions, cancellation, missing and distinct denominators", async () => {
  const { record, compare } = await roster();
  await record(
    ["PRESENT", "ABSENT", "EXCUSED", "LATE"].map((status, i) => ({
      session: String(i + 1),
      status,
    })),
  );
  const slots = Array.from({ length: 6 }, (_, i) => ({
    ...slot,
    session: String(i + 1),
    cancelled: i === 5,
  }));
  assert.deepEqual(await compare(slots), {
    held: 5,
    cancelled: 1,
    eligible: 5,
    missing: 1,
    PRESENT: 1,
    LATE: 1,
    EXCUSED: 1,
    ABSENT: 1,
    recordedRate: 1 / 4,
    heldRate: 2 / 5,
    adjustedRate: 2 / 4,
  });
  await rejects(compare([slot, slot]));
  assert.equal((await compare([slots[5]])).heldRate, null);
});
test("27 closed church session discards delayed ERP response", async () => {
  let resume;
  const s = setup(async (x) => {
    await new Promise((r) => (resume = r));
    return syntheticERP(x);
  });
  await bind(s);
  const pending = s.u.identity.statement(await q(s.u), 2025);
  await new Promise((r) => setImmediate(r));
  s.u.close();
  const other = s.user(account, "A");
  resume();
  await rejects(pending);
  await rejects(statement(other));
});
test("28 restart preserves link and revoked state", async () => {
  const s = setup();
  await bind(s);
  await grant(s.admin);
  await revoke(s.admin);
  const h = s.boot();
  assert.equal(
    (await statement(h.login("B", "member", undefined, "P1", "U1"))).total,
    300000,
  );
  await rejects(rows(h.login("B", "none")));
});
test("29 required date and changed mapping fail closed", async () => {
  const { admin: a } = setup(),
    d = await q(a);
  const b = await a.review(d, new File(["교적번호,성명\nX01,합성"], "x.csv"));
  await define(a, { type: "date", options: [], mode: "required" });
  await rejects(a.apply(d, b.id));
  await rejects(a.write(await q(a), { name: "합성" }));
  await rejects(fill(a, "2025-02-29"));
  await fill(a, "2024-02-29");
  await a.write(await q(a), { name: "합성" }, undefined, {
    groupcode: "2024-03-01",
  });
  assert.equal((await values(a, "count")).count, 2);
});

test("30 unassigned principals do not share delegated scope", async () => {
  const s = setup();
  await grant(s.admin);
  assert.throws(() => s.h.login("B", "none", undefined, "P1", "unknown"));
  await rejects(rows(s.h.login("B", "none", undefined, "P1", "N2")));
  assert.equal((await rows(s.h.login("B", "none"))).length, 1);
});
