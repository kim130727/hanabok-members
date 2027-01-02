import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function loadTsModule(relativeUrl, extraReplacements = []) {
  let source = await readFile(new URL(relativeUrl, import.meta.url), "utf8");
  for (const [pattern, replacement] of extraReplacements) {
    source = source.replace(pattern, replacement);
  }
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));
}

const errorsModSource = await readFile(new URL("../src/contracts/errors.ts", import.meta.url), "utf8");
const errorsJs = ts.transpileModule(errorsModSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const errorsDataUrl = "data:text/javascript;base64," + Buffer.from(errorsJs).toString("base64");

const importSource = await readFile(new URL("../src/importBatch.ts", import.meta.url), "utf8");
const importJs = ts.transpileModule(importSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const importUrl = "data:text/javascript;base64," + Buffer.from(importJs).toString("base64");

const demoMod = await loadTsModule("../demo/adapters/demo.ts", [
  ['from "../../src/importBatch"', `from "${importUrl}"`],
  [/from "\.\.\/\.\.\/src\/contracts\/errors"/g, `from "${errorsDataUrl}"`],
]);
const firebaseMod = await loadTsModule("../demo/adapters/firebase.ts", [
  [/from "\.\.\/\.\.\/src\/contracts\/errors"/g, `from "${errorsDataUrl}"`],
]);
const hostAdapterMod = await loadTsModule("../src/adapters/hostAdapter.ts", [
  ['from "../importBatch"', `from "${importUrl}"`],
  [/from "\.\.\/contracts\/errors"/g, `from "${errorsDataUrl}"`],
]);

const { createMembersDemo, createHanabokMembersDemoSuite } = demoMod;
const {
  createDefaultHostApiRequest,
  createHostMembersPort,
  createHostLinkReviewPort,
  createHostMembersWorkspacePort,
} = hostAdapterMod;

test("v1 contract: createMembersDemo shares one record after approval and rejects stale edits", async () => {
  const { mine, review, inspectAsManager } = createMembersDemo();
  assert.deepEqual(await mine.readMine(), { state: "UNLINKED" });
  await mine.requestLink();
  await assert.rejects(mine.requestLink(), /CONFLICT/);
  assert.deepEqual(await mine.readMine(), { state: "PENDING" });
  await assert.rejects(mine.changeMyAddress("X", ""), /FORBIDDEN/);
  const [request] = await review.pending();
  const member = inspectAsManager();
  assert.notEqual(request.user_id, member.id);
  await review.decide(request.request_id, { approve: true, member_id: member.id });
  assert.deepEqual(await mine.readMine(), { state: "LINKED", member });
  const saved = await mine.changeMyAddress("예시마을 2", member.updated_at);
  assert.equal(saved.address, "예시마을 2");
  assert.deepEqual(inspectAsManager(), saved);
  await assert.rejects(mine.changeMyAddress("X", member.updated_at), /CONFLICT/);
});

test("v1 contract: rejected requests expose no personal data and cannot approve a later request", async () => {
  const { mine, review } = createMembersDemo();
  await mine.requestLink();
  const [old] = await review.pending();
  await review.decide(old.request_id, { approve: false });
  assert.deepEqual(await mine.readMine(), { state: "REJECTED" });
  await mine.requestLink();
  await assert.rejects(review.decide(old.request_id, { approve: true, member_id: 42 }), /CONFLICT/);
});

test("demo suite: member address edit syncs with manager workspace and enforces 409 conflict", async () => {
  const suite = createHanabokMembersDemoSuite();
  const pastorApi = suite.workspaceForRole("PASTOR");
  const memberApi = suite.workspaceForRole("MEMBER");

  // Before link, MEMBER sees 0 members
  assert.equal((await memberApi.listMembers()).members.length, 0);

  // Request link & approve
  await suite.mine.requestLink();
  const [req] = await suite.review.pending();
  assert.equal(req.user_id, 7);
  await suite.review.decide(req.request_id, { approve: true, member_id: 42 });

  // After link, MEMBER sees only own record #42 and cannot view family child #43
  const ownList = await memberApi.listMembers();
  assert.deepEqual(ownList.members.map((m) => m.id), [42]);
  await assert.rejects(memberApi.getMemberDetail(43), /권한/);

  // Member updates address -> visible in pastor detail view
  const mineBefore = await suite.mine.readMine();
  assert.equal(mineBefore.state, "LINKED");
  const updated = await suite.mine.changeMyAddress("새주소 101호", mineBefore.member.updated_at);
  const pastorDetail = await pastorApi.getMemberDetail(42);
  assert.equal(pastorDetail.address, "새주소 101호");

  // Manager modifies address concurrently -> member's stale timestamp triggers CONFLICT
  await pastorApi.updateMember(42, { address: "담당자 수정 주소" });
  await assert.rejects(suite.mine.changeMyAddress("충돌 시도", updated.updated_at), /CONFLICT/);
});

test("demo suite: minor masking, pastoral visibility isolation, CSV import, and newcomer transition", async () => {
  const suite = createHanabokMembersDemoSuite();
  const pastorApi = suite.workspaceForRole("PASTOR");
  const ministerApi = suite.workspaceForRole("MINISTER");
  const memberApi = suite.workspaceForRole("MEMBER");

  // Minor phone/email masking
  const minor = await pastorApi.getMemberDetail(43);
  assert.equal(minor.is_minor, true);
  assert.equal(minor.phone, "");
  assert.equal(minor.email, "");

  // Pastoral care isolation: PASTOR sees PASTOR_ONLY, MINISTER does not, MEMBER gets 403
  const pastorCares = await pastorApi.listPastoralCare();
  const ministerCares = await ministerApi.listPastoralCare();
  assert.ok(pastorCares.some((c) => c.visibility === "PASTOR_ONLY"));
  assert.ok(ministerCares.every((c) => c.visibility !== "PASTOR_ONLY"));
  await assert.rejects(memberApi.listPastoralCare(), /권한/);

  // CSV staging, duplicate detection, error row, and apply (PASTOR only)
  const csv = [
    "교적번호,성명,연락처,직분,상태",
    "M2026-0042,가상 교인,010-0000-0042,집사,재적",
    "M2026-9901,신규예시성도,010-0000-9901,성도,새가족",
    "M2026-9902,,010-0000-9902,성도,재적",
  ].join("\n");
  const file = new File([csv], "sample.csv", { type: "text/csv" });
  await assert.rejects(ministerApi.stageImport(file), /권한/);
  const batch = await pastorApi.stageImport(file);
  assert.deepEqual(batch.summary, {
    total_rows: 3,
    valid_rows: 1,
    duplicate_rows: 1,
    error_rows: 1,
  });
  const applied = await pastorApi.applyImport(batch.id);
  assert.deepEqual(applied, { created: 1, skipped: 2 });

  // Newcomer stage REGISTERED automatically transitions NEWCOMER -> ACTIVE
  await pastorApi.updateNewcomerTrack(44, { stage: "REGISTERED", notes: "4주 수료" });
  const updatedNewcomer = await pastorApi.getMemberDetail(44);
  assert.equal(updatedNewcomer.status, "ACTIVE");
});

test("host adapter: routes, CSRF header, and HTTP status error mapping", async () => {
  const calls = [];
  const fakeFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", headers: init.headers || {}, body: init.body });
    if (url === "/api/v1/members/me/" && init.method === "PATCH") {
      return new Response(JSON.stringify({ detail: "CONFLICT" }), {
        status: 409,
        headers: { "content-type": "application/json" },
      });
    }
    if (url === "/api/v1/members/me/") {
      return new Response(JSON.stringify({ state: "UNLINKED" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url === "/api/v1/members/link-requests/" && init.method === "POST") {
      return new Response(JSON.stringify({ state: "PENDING" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }
    if (url === "/api/v1/members/link-requests/") {
      return new Response(
        JSON.stringify({ requests: [{ request_id: 5, user_id: 7, display_name: "가상 신청자" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url === "/api/v1/members/pastoral-care/") {
      return new Response(JSON.stringify({ detail: "목양 열람 권한 없음" }), {
        status: 403,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ detail: "Not found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
  };

  const req = createDefaultHostApiRequest({ fetchImpl: fakeFetch, getCsrfToken: () => "csrf-test-token" });
  const membersPort = createHostMembersPort(req);
  const reviewPort = createHostLinkReviewPort(req);
  const wsPort = createHostMembersWorkspacePort(req, { fetchImpl: fakeFetch, getCsrfToken: () => "csrf-test-token" });

  assert.deepEqual(await membersPort.readMine(), { state: "UNLINKED" });
  await membersPort.requestLink();
  assert.equal(calls[1].headers["X-CSRFToken"], "csrf-test-token");
  await assert.rejects(membersPort.changeMyAddress("주소", "2026-01-01T00:00:00Z"), (err) => err.code === "CONFLICT");

  const pending = await reviewPort.pending();
  assert.equal(pending[0].request_id, 5);

  await assert.rejects(wsPort.listPastoralCare(), (err) => err.code === "FORBIDDEN");
});

test("firebase adapter scaffold: env parsing and v1 contract (link, minor masking, 409 conflict)", async () => {
  const {
    readFirebaseConfigFromEnv,
    createFirebaseMembersPort,
    createFirebaseLinkReviewPort,
    createFirebaseMembersWorkspacePort,
  } = firebaseMod;

  assert.equal(readFirebaseConfigFromEnv({ VITE_DEMO_BACKEND: "memory" }), null);
  assert.equal(readFirebaseConfigFromEnv({ VITE_DEMO_BACKEND: "firebase" }), null);
  const cfg = readFirebaseConfigFromEnv({
    VITE_DEMO_BACKEND: "firebase",
    VITE_FIREBASE_API_KEY: "test-key",
    VITE_FIREBASE_AUTH_DOMAIN: "demo.firebaseapp.com",
    VITE_FIREBASE_PROJECT_ID: "demo-project",
    VITE_FIREBASE_APP_ID: "1:123:web:abc",
    VITE_FIREBASE_CHURCH_ID: "3",
  });
  assert.equal(cfg?.churchId, 3);

  // In-memory FirestoreDriver mock to verify contract parity without Firebase SDK
  const store = new Map();
  const counters = new Map();
  const driver = {
    async getDoc(col, id) {
      const val = store.get(`${col}/${id}`);
      return val ? structuredClone(val) : null;
    },
    async listDocs(col) {
      const prefix = `${col}/`;
      const out = [];
      for (const [key, val] of store.entries()) {
        if (key.startsWith(prefix)) {
          out.push({ ...structuredClone(val), _docId: key.slice(prefix.length) });
        }
      }
      return out;
    },
    async setDoc(col, id, data) {
      store.set(`${col}/${id}`, structuredClone(data));
    },
    async nextNumericId(name) {
      const next = (counters.get(name) || 0) + 1;
      counters.set(name, next);
      return next;
    },
  };

  const pastorWs = createFirebaseMembersWorkspacePort({
    churchId: 1,
    userId: 1,
    displayName: "김목사",
    role: "PASTOR",
    driver,
  });
  const created = await pastorWs.createMember({
    name: "홍예시",
    address: "초기주소 1",
    phone: "010-0000-1111",
    is_minor: false,
  });
  const minor = await pastorWs.createMember({
    name: "아동예시",
    phone: "010-0000-2222",
    email: "child@example.invalid",
    is_minor: true,
  });
  assert.equal(minor.phone, "");
  assert.equal(minor.email, "");

  const mine = createFirebaseMembersPort({
    churchId: 1,
    userId: 7,
    displayName: "신청자",
    role: "MEMBER",
    driver,
  });
  const review = createFirebaseLinkReviewPort({ churchId: 1, role: "PASTOR", driver });

  assert.deepEqual(await mine.readMine(), { state: "UNLINKED" });
  await mine.requestLink();
  const [req] = await review.pending();
  await review.decide(req.request_id, { approve: true, member_id: created.id });

  const linked = await mine.readMine();
  assert.equal(linked.state, "LINKED");
  const saved = await mine.changeMyAddress("변경주소 2", linked.member.updated_at);
  assert.equal(saved.address, "변경주소 2");
  await assert.rejects(
    mine.changeMyAddress("오래된 수정", linked.member.updated_at),
    (err) => err.code === "CONFLICT",
  );
});

test("abundant life (풍성한 삶): follower/leader tracker and role isolation", async () => {
  const suite = createHanabokMembersDemoSuite();
  const pastor = suite.workspaceForRole("PASTOR");
  const member = suite.workspaceForRole("MEMBER");

  await assert.rejects(member.listAbundantLife(), (err) => err.code === "FORBIDDEN");

  const list = await pastor.listAbundantLife();
  assert.ok(list.length >= 3);
  const target = list.find((r) => r.member_id === 42);
  assert.equal(target.follower_invite, "COMPLETED");
  assert.equal(target.follower_foundation, "DONE");

  const updated = await pastor.upsertAbundantLife(42, {
    follower_foundation: "COMPLETED",
    leader_certified: "COMPLETED",
    leader_statuses: ["[이]풍삶초 수료", "[이]풍삶기 1회"],
    completion_dates: "[따]초('24 6/30), 첫/기('25 11/16) [이]초('26)",
  });
  assert.equal(updated.follower_foundation, "COMPLETED");
  assert.equal(updated.leader_certified, "COMPLETED");
  assert.deepEqual(updated.leader_statuses, ["[이]풍삶초 수료", "[이]풍삶기 1회"]);
});

test("org tree: root/child create, rename, multi-cell assignment, delete, and role isolation", async () => {
  const suite = createHanabokMembersDemoSuite();
  const pastor = suite.workspaceForRole("PASTOR");
  const member = suite.workspaceForRole("MEMBER");

  await assert.rejects(member.createOrgNode({ parent_id: null, name: "테스트" }), (err) => err.code === "FORBIDDEN");

  const root = await pastor.createOrgNode({ parent_id: null, name: "청년부" });
  const renamedRoot = await pastor.renameOrgNode(root.id, "청년 목장");
  assert.equal(renamedRoot.name, "청년 목장");

  const c1 = await pastor.createOrgNode({ parent_id: root.id, name: "1목장" });
  const c2 = await pastor.createOrgNode({ parent_id: root.id, name: "2목장" });
  const renamedC1 = await pastor.renameOrgNode(c1.id, "기쁨 1목장");
  assert.equal(renamedC1.name, "기쁨 1목장");

  const assigned = await pastor.assignMembersToOrgNode(c1.id, [42, 44], "add");
  assert.deepEqual(assigned.member_ids, [42, 44]);

  const removed = await pastor.assignMembersToOrgNode(c1.id, [44], "remove");
  assert.deepEqual(removed.member_ids, [42]);

  await pastor.deleteOrgNode(root.id);
  const after = await pastor.listOrgTree();
  assert.equal(after.some((n) => n.id === root.id || n.id === c1.id || n.id === c2.id), false);
});

test("H02: preflight has no writes, mixed rows retain numbers, replays do not duplicate", async () => {
  const suite = createHanabokMembersDemoSuite();
  const api = suite.workspaceForRole("PASTOR");
  const count = async () => (await api.listMembers()).pagination.total;
  const initial = await count();
  const file = new File(['\uFEFF교적번호,이름\r\nA,"합성,가"\r\nB,합성나\r\n\nB,중복\nC,\n'], "test.csv");
  const batch = await api.stageImport(file);
  assert.equal(await count(), initial);
  assert.deepEqual(batch.summary, {total_rows:4,valid_rows:2,duplicate_rows:1,error_rows:1});
  assert.equal(batch.rows[3].row_number, 6);
  assert.ok(batch.rows[3].errors.length);
  assert.equal(batch.rows[0].name, "합성,가");
  const other = await api.stageImport(file);
  await assert.rejects(suite.workspaceForRole("MINISTER").applyImport(batch.id), /권한/);
  assert.deepEqual(await api.applyImport(batch.id), {created:2,skipped:2});
  await assert.rejects(api.applyImport(batch.id));
  assert.deepEqual(await api.applyImport(other.id), {created:0,skipped:4});
  assert.equal((await api.stageImport(file)).summary.valid_rows, 0);
  assert.equal(await count(), initial + 2);
  for (const csv of ["", "name\n", "name,성명\na,b", "name\n\"bad"]) {
    await assert.rejects(api.stageImport(new File([csv],"x.csv")));
  }
  await assert.rejects(api.stageImport(new File([""],"x.xlsx")), /CSV/);
});

test("H02: reject empty or inconsistent host responses", async () => {
  const file = new File(["name\na\nb"], "test.csv");
  const summary = {total_rows:2,valid_rows:2,error_rows:0,duplicate_rows:0};
  const host = (batch, result) => createHostMembersWorkspacePort(async () => result, {
    fetchImpl: async () => Response.json({batch}), getCsrfToken: () => "",
  });
  for (const batch of [{}, {id:1,summary:{...summary,total_rows:0,valid_rows:0}},
    {id:0,summary}, {id:1,summary:{...summary,error_rows:1}}, {id:1,summary,status:"FAILED"}]) {
    await assert.rejects(host(batch).stageImport(file));
  }
  for (const result of [{}, {created:0,skipped:0}, {created:-1,skipped:2}, {created:1,skipped:0,ok:false}]) {
    await assert.rejects(host({},result).applyImport(1));
  }
  const valid = host({id:1,summary,status:"STAGED"}, {created:2,skipped:0});
  assert.equal((await valid.stageImport(file)).summary.valid_rows,2);
  assert.equal((await valid.applyImport(1)).created,2);
});
