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
const { checkedBatch, checkedApply } = await vite.ssrLoadModule(
  "/src/importBatch.ts",
);
await vite.close();
function setup(storage) {
  const h = createChurchDemo(storage);
  h.install("A");
  h.install("B");
  return h;
}
const query = (churchId = "B", feature = "directory", version = 1) => ({
  churchId,
  feature,
  version,
});
const draft = async (p) => (await p.load()).management.config;
const csv = (s = "성명,교적번호\n시험하나,X01\n시험둘,X02") =>
  new File([s], "demo.csv");

test("01 directory only, no group selectors or values", async () => {
  const a = setup().login("A", "admin");
  const x = await a.load();
  assert.deepEqual(x.menus, ["directory"]);
  assert.equal(x.fields.group, "hidden");
  assert.equal((await a.list(query("A")))[0].values.group, undefined);
});
test("02 B uses enabled services intersected with principal permissions", async () => {
  const h = setup();
  assert.deepEqual((await h.login("B", "pastor").load()).menus, [
    "directory",
    "group",
    "attendance",
    "visit",
    "counsel",
    "education",
  ]);
  assert.equal(
    (await h.login("B", "admin").load()).menus.includes("counsel"),
    false,
  );
});
test("03 login boundary, self and assignment scope", async () => {
  const h = setup(),
    b = h.login("B", "leader");
  assert.equal((await b.list(query())).length, 1);
  await assert.rejects(b.list({ ...query(), id: 2 }));
  b.close();
  await assert.rejects(b.load());
  const a = h.login("A", "member");
  assert.deepEqual(
    (await a.list(query("A"))).map((x) => x.id),
    [2],
  );
  await assert.rejects(a.list({ ...query("A"), id: 1 }));
  await assert.rejects(a.list(query()));
  await assert.rejects(a.write(query(), { name: "X" }));
});
test("04 disabled menu not in allowlist, no direct list/search/export/write", async () => {
  const a = setup().login("A", "admin");
  assert.deepEqual((await a.load()).grant.allowed, ["directory"]);
  for (const f of [
    "group",
    "attendance",
    "counsel",
    "education",
    "department",
    "family",
    "visit",
  ]) {
    const q = { ...query("A", f), search: "A" };
    await assert.rejects(a.list(q));
    await assert.rejects(a.exportRows(q));
    await assert.rejects(a.write(q, { name: "x" }));
  }
});
test("05 direct access and role escalation denied", async () => {
  const h = setup(),
    a = h.login("B", "admin"),
    s = await draft(a);
  for (const role of ["leader", "member", "none", "clerk", "pastor"]) {
    const u = h.login("B", role);
    await assert.rejects(u.exportRows(query()));
    await assert.rejects(u.save(s));
    await assert.rejects(u.restore(1, 1));
    await assert.rejects(u.review(query(), csv()));
    if (role !== "clerk") await assert.rejects(u.write(query(), { name: "x" }));
    if (role !== "pastor") await assert.rejects(u.list(query("B", "counsel")));
  }
  await assert.rejects(h.login("B", "none").list(query()));
  s.grants.admin.allowed.push("counsel");
  await assert.rejects(a.save(s));
});
test("06 required, hidden and read-only, no search or export leakage, protected contacts", async () => {
  const h = setup(),
    a = h.login("B", "admin"),
    s = await draft(a);
  assert.equal("phone" in (await a.list(query()))[1].values, false);
  s.fields.position = "required";
  s.fields.email = "hidden";
  s.fields.member_no = "readonly";
  s.grants.clerk.hidden = ["phone"];
  await a.save(s);
  const q = query("B", "directory", 2),
    c = h.login("B", "clerk");
  assert.equal((await c.list({ ...q, search: "0000001" })).length, 0);
  assert.equal("phone" in (await c.list(q))[0].values, false);
  assert.equal(JSON.stringify(await a.exportRows(q)).includes("@"), false);
  await assert.rejects(c.write(q, { name: "x" }), /필수/);
  await assert.rejects(
    c.write(q, { name: "x", position: "x", member_no: "X" }),
  );
  await assert.rejects(c.write({ ...q, id: 1 }, { phone: "123" }, 1));
  await c.write(q, { name: "x", position: "x" });
});
test("07 rename preserves memberships, group ids and attendance", async () => {
  const a = setup().login("B", "admin"),
    s = await draft(a);
  const snapshot = (v) =>
    Promise.all(
      ["directory", "group", "attendance"].map((f) => a.list(query("B", f, v))),
    );
  const before = await snapshot(1);
  s.term = "구역";
  await a.save(s);
  assert.equal((await a.load()).term, "구역");
  assert.deepEqual(await snapshot(2), before);
});
test("08 other church unchanged, term survives login and reload", async () => {
  const map = new Map(),
    storage = { setItem: (k, v) => map.set(k, v), getItem: (k) => map.get(k) };
  const h = setup(storage),
    b = h.login("B", "admin");
  await b.save({ ...(await draft(b)), term: "구역" });
  assert.equal((await setup(storage).login("B", "pastor").load()).term, "구역");
  assert.equal((await h.login("A", "admin").load()).term, "목장");
});
async function archive() {
  const h = setup(),
    a = h.login("B", "admin"),
    p = h.login("B", "pastor"),
    s = await draft(a);
  const before = await p.list(query("B", "counsel"));
  s.modules.counsel = "archive";
  await a.save(s);
  return { h, a, p, before, q: query("B", "counsel", 2) };
}
test("09 archived records are absent from ordinary requests", async () => {
  const { h, p, q } = await archive();
  for (const u of [p, h.login("B", "member"), h.login("B", "admin")]) {
    assert.ok(!(await u.load()).menus.includes("counsel"));
    await assert.rejects(u.list(q));
    await assert.rejects(u.list({ ...q, search: "상담" }));
    await assert.rejects(u.exportRows(q));
    await assert.rejects(u.write(q, { name: "x" }));
    if (u !== p) await assert.rejects(u.list({ ...q, archive: true }));
  }
});
test("10 archive preserves explicitly assigned records, reactivation is lossless", async () => {
  const { a, p, before, q } = await archive();
  assert.equal(before.length, 1);
  assert.deepEqual(await p.list({ ...q, archive: true }), before);
  await assert.rejects(p.write({ ...q, archive: true }, { name: "bad" }));
  await a.restore(1, 2);
  assert.deepEqual(await p.list({ ...q, version: 3 }), before);
});

test("11 storage failure is atomic", async () => {
  const a = setup({
      getItem: () => null,
      setItem() {
        throw Error("storage");
      },
    }).login("B", "admin"),
    old = await a.load();
  await assert.rejects(
    a.save({ ...old.management.config, title: "x" }),
    /storage/,
  );
  assert.deepEqual(await a.load(), old);
});
test("12 restore adds a version without rolling back members", async () => {
  const a = setup().login("B", "admin");
  await a.save({ ...(await draft(a)), term: "구역" });
  await a.write(query("B", "directory", 2), { name: "new" });
  const x = await a.restore(1, 2);
  assert.equal(x.term, "목장");
  assert.equal(x.management.history[2].restoredFrom, 1);
  assert.equal((await a.list(query("B", "directory", 3))).length, 3);
});
test("13 duplicate install cannot overwrite data", async () => {
  const h = setup(),
    a = h.login("A", "admin");
  await a.write(query("A"), { name: "new" });
  assert.equal(h.install("A"), false);
  assert.equal((await a.list(query("A"))).length, 3);
});
test("14 interrupted installation fails closed then retries", () => {
  const h = setup();
  assert.throws(() => h.install("C", true));
  assert.equal(h.state("C"), "interrupted");
  assert.throws(() => h.login("C", "clerk"));
  assert.ok(h.install("C"));
  assert.equal(h.state("C"), "ready");
});
test("15 restore only one database, invalidate old requests", async () => {
  const h = setup(),
    a = h.login("A", "admin"),
    b = h.login("B", "admin"),
    restore = h.backup("A");
  await a.write(query("A"), { name: "x" });
  await b.write(query(), { name: "y" });
  const before = [await b.load(), await b.list(query())];
  restore();
  await assert.rejects(a.list(query("A")), /409/);
  assert.equal((await a.list(query("A", "directory", 2))).length, 2);
  assert.deepEqual([await b.load(), await b.list(query())], before);
});
test("16 delayed previous result cannot cross logout", async () => {
  let finish;
  const h = setup(),
    b = h.login("B", "admin", () => new Promise((r) => (finish = r)));
  const request = b.list(query());
  b.close();
  const a = h.login("A", "admin");
  finish();
  await assert.rejects(request);
  assert.equal(
    (await a.list(query("A"))).some((x) => x.values.name.startsWith("B")),
    false,
  );
});
test("17 H02 two-row import and replay with independent churches", async () => {
  const h = setup(),
    a = h.login("B", "admin");
  const q = query(),
    batch = await a.review(q, csv());
  assert.equal((await a.apply(q, batch.id)).created, 2);
  await assert.rejects(a.apply(q, batch.id));
  const again = await a.review(q, csv());
  assert.equal((await a.apply(q, again.id)).created, 0);
  assert.equal((await a.list(q)).length, 4);
  assert.equal((await h.login("A", "admin").list(query("A"))).length, 2);
});
test("18 review does not write; empty or invalid results and missing required columns fail", async () => {
  const a = setup().login("B", "admin"),
    q = query();
  await a.review(q, csv());
  assert.equal((await a.list(q)).length, 2);
  assert.throws(() => checkedBatch({}));
  assert.throws(() => checkedApply({ created: 0, skipped: 0 }));
  await assert.rejects(a.review(q, csv("이름,연락처\n합성,000")));
  const s = await draft(a);
  s.fields.position = "required";
  await a.save(s);
  await assert.rejects(a.review({ ...q, version: 2 }, csv()), /필수/);
});
test("optimistic concurrency preserves both drafts and rejects stale writes", async () => {
  const h = setup(),
    a = h.login("B", "admin"),
    b = h.login("B", "admin");
  const s = await draft(a),
    t = await draft(b);
  s.term = "구역";
  t.term = "셀";
  let notices = 0;
  const stop = b.subscribe(() => notices++);
  const res = await Promise.allSettled([a.save(s), b.save(t)]);
  assert.equal(res[1].status, "rejected");
  assert.equal(t.term, "셀");
  assert.equal(notices, 1);
  stop();
  const q = { ...query(), id: 1, version: 2 };
  await b.write(q, { name: "new" }, 1);
  await assert.rejects(a.write(q, { name: "old" }, 1), /409/);
  assert.equal((await a.list(q))[0].values.name, "new");
});
test("impact preview is read-only and disabled grants revoke stale CSV", async () => {
  const a = setup().login("B", "admin"),
    s = await draft(a);
  const batch = await a.review(query(), csv());
  await a.write(query(), { name: "new" });
  s.modules.group = "off";
  s.fields.position = "required";
  s.grants.admin.create = false;
  const { missing, affected } = await a.preview(s);
  assert.equal(missing.position, 1);
  assert.equal(affected.group, 2);
  assert.equal((await a.load()).version, 1);
  await a.save(s);
  await assert.rejects(a.apply(query(), batch.id));
  await assert.rejects(a.apply({ ...query(), version: 2 }, batch.id));
});
test("organization assignment and hidden group are enforced across direct endpoints", async () => {
  const h = setup(),
    a = h.login("B", "admin"),
    l = h.login("B", "leader"),
    s = await draft(a);
  s.grants.leader.organization = "D2";
  s.grants.leader.hidden.push("group");
  await a.save(s);
  const q = query("B", "directory", 2);
  assert.deepEqual(
    (await l.list(q)).map((p) => p.id),
    [2],
  );
  assert.equal((await l.list({ ...q, search: "G2" })).length, 0);
  await assert.rejects(l.list({ ...q, feature: "group" }));
  await assert.rejects(l.write({ ...q, id: 2 }, { name: "blocked" }, 1));
});
test("card only respects selected member, permission and settings version", async () => {
  const a = setup().login("B", "admin"),
    s = await draft(a);
  const batch = await a.review(query(), csv());
  s.modules.family = "enabled";
  s.cardOnly = ["family"];
  const x = await a.save(s);
  assert.equal(x.menus.includes("family"), false);
  assert.deepEqual(x.cards, ["family"]);
  assert.equal(
    (await a.list({ ...query("B", "family", 2), person: 1 })).length,
    1,
  );
  await assert.rejects(a.apply(query("B", "directory", 2), batch.id), /409/);
});
test("assigned pastor may edit details but cannot reassign or read unrelated counselling", async () => {
  const p = setup().login("B", "pastor");
  const q = { ...query(), id: 1 };
  await p.write(q, { position: "갱신" }, 1);
  assert.equal((await p.list(q))[0].values.position, "갱신");
  await assert.rejects(p.write(q, { group: "G2" }, 2));
  assert.equal(
    (await p.list({ ...query("B", "counsel"), person: 2 })).length,
    0,
  );
  await assert.rejects(p.write(query("B", "counsel"), { name: "x" }));
});
