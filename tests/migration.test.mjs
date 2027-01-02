import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "vite";
import Excel from "exceljs";
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
const { createChurchDemo } = await server.ssrLoadModule(
  "/demo/adapters/church.ts",
);
const { confirmReceipt } = await server.ssrLoadModule("/src/migration.ts");
test.after(() => server.close());
const q = { churchId: "A", version: 1, feature: "directory" };
const options = {
  system: "test",
  header: 1,
  start: 2,
  sheet: 1,
  history: false,
};
const csv = (body = "001,가상하나\n002,가상둘", header = "성도ID,이름") =>
  new File(["\uFEFF" + header + "\n" + body], "source.csv");
async function book(make) {
  const b = new Excel.Workbook();
  make(b.addWorksheet("목록"), b);
  return new File([await b.xlsx.writeBuffer()], "book.xlsx");
}
const many = (n) =>
  book((w) => {
    w.addRow(["성도ID", "이름", "교적번호"]);
    for (let i = 1; i <= n; i++)
      w.addRow([String(i).padStart(6, "0"), "합성" + i, "M" + i]);
  });
const storage = () => {
  const items = new Map();
  return {
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    items,
  };
};
function setup(mem = storage()) {
  const h = createChurchDemo(mem);
  h.install("A");
  h.install("B");
  const a = h.login("A", "admin"),
    m = a.migration;
  const scan = (f = csv(), o = {}) => m.scan(q, f, { ...options, ...o });
  const apply = (
    s,
    lines = s.rows.filter((r) => r.kind === "create").map((r) => r.line),
  ) => m.approve(q, s.id, lines);
  return { h, a, m, scan, apply, mem };
}
test("01 legacy UTF8 BOM review is separate and applies two", async () => {
  const { a } = setup();
  const x = await a.review(q, csv(undefined, "교적번호,성명"));
  assert.equal((await a.list(q)).length, 2);
  assert.equal((await a.apply(q, x.id)).created, 2);
});
test("02 XLSX 100 original rows, 100 links, immutable bytes", async () => {
  const { a, scan, apply } = setup(),
    file = await many(100),
    original = await file.arrayBuffer();
  const x = await scan(file);
  assert.equal(x.stats.자료행, 100);
  assert.equal((await apply(x)).links.length, 100);
  assert.equal((await a.list(q)).length, 102);
  assert.deepEqual(await file.arrayBuffer(), original);
});
test("03 multiple sheets header and start plus date and key preservation", async () => {
  const { scan, apply, mem } = setup();
  const x = await scan(
    await book((w, b) => {
      w.addRow(["목차"]);
      const s = b.addWorksheet("교적");
      s.addRows([
        ["제목"],
        ["이름", "성도 ID", "등록일", "가정 ID", "조직 ID", "기록 ID"],
        ["건너뜀"],
        ["가상", "001", new Date("2025-01-02"), "F1", "G1", "H1"],
      ]);
    }),
    { sheet: 2, header: 2, start: 4 },
  );
  assert.equal(x.sheet, "교적");
  assert.equal(x.rows[0].line, 4);
  assert.equal(x.rows[0].issues.length, 3);
  await apply(x);
  const p = JSON.parse([...mem.items.values()][0]).people.at(-1);
  assert.deepEqual(p.origin.keys, {
    registered: "2025-01-02",
    family: "F1",
    organization: "G1",
    history: "H1",
  });
});
test("04 string leading zero retained, numeric id warning", async () => {
  const { scan, apply } = setup();
  const x = await scan(
    await book((w) =>
      w.addRows([
        ["성도ID", "이름"],
        ["001", "가상"],
        [1, "숫자"],
      ]),
    ),
  );
  assert.equal(x.summary.hold, 1);
  assert.equal(x.stats["숫자 ID"], 1);
  await apply(x);
  assert.equal((await scan(csv("001,가상"))).summary.same, 1);
});
test("05 manual mapping, missing value and column, duplicate mapping and saved church scope", async () => {
  const { scan, m, h } = setup(),
    file = csv("01,\n02,가상", "성도ID,별칭");
  const x = await scan(file);
  assert.deepEqual(x.unknown, [2]);
  assert.ok(x.warnings.length >= 2);
  assert.ok((await scan(file, { mapping: ["name", "name"] })).warnings.length);
  const y = await scan(file, { mapping: ["source", "name"] });
  assert.equal(y.stats["필수값 누락"], 1);
  await m.remember(q, y.id);
  assert.ok((await scan(file)).reused);
  assert.equal(
    (
      await h
        .login("B", "admin")
        .migration.scan({ ...q, churchId: "B" }, file, options)
    ).reused,
    false,
  );
});
const tricky = () =>
  book((w) => {
    w.addRows([
      ["성도ID", "이름", "직분", "미분류"],
      ["01", "합성1", "X"],
      ["02", "합성2", { formula: "2+2", result: 4 }],
      ["03", "합성3", { error: "#REF!" }],
      ["04", "숨김"],
      ["", "소계"],
      [],
      ["05", "병합"],
      ["06", "중복1"],
      ["06", "중복2"],
    ]);
    w.getRow(5).hidden = true;
    w.mergeCells("B8:C8");
  });
test("06 formula/error/hidden/subtotal/blank/merge tracked by source location", async () => {
  const x = await setup().scan(await tricky(), {
    mapping: ["source", "name", "position", "skip"],
  });
  for (const key of ["수식", "오류", "숨김", "소계", "빈 행", "병합"])
    assert.equal(x.stats[key], 1, key);
  assert.equal(x.rows.find((r) => r.line === 3).issues[0].column, 3);
  assert.equal(x.stats.자료행, 8);
  assert.equal(x.summary.exclude, 2);
  assert.equal(x.summary.hold, 5);
});
test("07 preflight is read-only and cannot be promoted by mutating client copy", async () => {
  const { mem, scan, a, apply } = setup();
  const x = await scan(csv("01,"));
  assert.equal(mem.items.size, 0);
  x.rows[0].kind = "create";
  await assert.rejects(apply(x));
  assert.equal((await a.list(q)).length, 2);
});
test("08 replay has zero new and unchanged keys", async () => {
  const { scan, apply } = setup();
  await apply(await scan());
  const x = await scan();
  assert.equal(x.summary.same, 2);
  await assert.rejects(apply(x));
  assert.equal(x.summary.create, 0);
});
test("09 shuffled input remains identical", async () => {
  const { scan, apply } = setup();
  await apply(await scan());
  assert.equal((await scan(csv("002,가상둘\n001,가상하나"))).summary.same, 2);
});
test("10 namesakes in file and existing directory are held", async () => {
  const { scan } = setup();
  assert.equal(
    (await scan(csv("01,동명\n02,동명\n03,A-합성1"))).summary.hold,
    3,
  );
});
test("11 shared phone is never auto-merged, disabled mapping blocked", async () => {
  const { a, scan, m } = setup();
  const f = csv("01,가상,000-000\n02,합성,000000", "성도ID,이름,휴대폰");
  assert.ok((await scan(f)).warnings.length);
  const s = (await a.load()).management.config;
  s.fields.phone = "optional";
  await a.save(s);
  const x = await m.scan({ ...q, version: 2 }, f, options);
  assert.equal(x.stats["중복 후보"], 2);
  assert.equal(x.summary.create, 0);
});
test("12 five-way reconciliation, selective changes and non-erasing blanks", async () => {
  const { a, scan, apply } = setup();
  await apply(await scan(csv("01,하나,직분\n02,둘,담당", "성도ID,이름,직분")));
  const x = await scan(
    csv("01,하나,\n02,수정,\n03,신규,\n,누락,\n,소계,", "성도ID,이름,직분"),
  );
  assert.deepEqual(x.summary, {
    create: 1,
    change: 1,
    same: 1,
    hold: 1,
    exclude: 1,
  });
  assert.equal(x.stats["원본 ID 누락"], 2);
  assert.equal(x.rows[1].diff.length, 1);
  await apply(x, [3]);
  const people = await a.list(q);
  assert.equal(people.length, 4);
  assert.equal(people.at(-1).values.position, "담당");
});
test("13 settings changed after scan requires recheck", async () => {
  const { a, m, scan, apply } = setup();
  const x = await scan();
  await a.save((await a.load()).management.config);
  await assert.rejects(apply(x));
  await assert.rejects(m.approve({ ...q, version: 2 }, x.id, [2]));
});
test("14 unauthorized roles, foreign tenant and forged query denied", async () => {
  const { h, scan, m } = setup(),
    x = await scan();
  for (const role of ["clerk", "leader", "member", "pastor", "none"])
    await assert.rejects(h.login("A", role).migration.scan(q, csv(), options));
  await assert.rejects(m.approve({ ...q, churchId: "B" }, x.id, [2]));
  await assert.rejects(
    h.login("B", "admin").migration.approve({ ...q, churchId: "B" }, x.id, [2]),
  );
});
test("15 no false success for ambiguous receipts", async () => {
  const { scan, apply } = setup(),
    x = await scan(),
    r = await apply(x);
  for (const bad of [
    null,
    {},
    { ...r, links: [] },
    { ...r, id: "" },
    { ...r, created: 1 },
    { ...r, state: "cancelled" },
    { ...r, links: [r.links[0], r.links[0]] },
  ])
    assert.throws(() => confirmReceipt(bad, x, [2, 3]));
});
test("16 persistent directory, source mapping and audit survive host restart", async () => {
  const { mem, scan, apply } = setup();
  await apply(await scan());
  const next = setup(mem);
  assert.equal((await next.a.list(q)).length, 4);
  assert.equal((await next.scan()).summary.same, 2);
  assert.equal((await next.m.log(q)).length, 1);
});
test("17 simultaneous sessions, stale storage and duplicate submit", async () => {
  const { m, mem, scan, apply } = setup(),
    other = setup(mem),
    x = await scan(),
    y = await other.scan();
  const results = await Promise.allSettled([
    apply(x),
    m.approve(q, x.id, [2, 3]),
    other.apply(y),
  ]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  assert.equal((await setup(mem).a.list(q)).length, 4);
});
test("18 atomic failure, unapproved cancellation, mixed rollback and later edits", async () => {
  const { a, scan, apply, mem, m } = setup();
  const x = await scan();
  await m.cancel(q, x.id);
  await assert.rejects(apply(x));
  await apply(await scan());
  const y = await scan(csv("001,수정\n003,추가"));
  const original = mem.setItem;
  mem.setItem = () => {
    throw Error("quota");
  };
  await assert.rejects(apply(y, [2, 3]));
  assert.equal((await a.list(q)).length, 4);
  mem.setItem = original;
  await apply(y, [2, 3]);
  await a.write(q, { name: "별도" });
  await m.cancel(q, y.id);
  const all = await a.list(q);
  assert.equal(all.length, 5);
  assert.equal(all[2].values.name, "가상하나");
  assert.equal(all.at(-1).values.name, "별도");
  await assert.rejects(m.cancel(q, y.id));
});

test(
  "19 openpyxl tool: same synthetic XLSX and history identifiers",
  { skip: !process.env.H05B_PY },
  async () => {
    const f = await tricky();
    const x = await setup().scan(f);
    const history = await book((w) =>
      w.addRows([
        ["성도ID", "기록ID", "일자"],
        ["001", "r1"],
        ["001", "r2"],
        ["001", "r2"],
      ]),
    );
    const y = await setup().scan(history, { history: true });
    for (const [file, result, isHistory] of [
      [f, x, false],
      [history, y, true],
    ]) {
      const py = spawnSync(
        "python",
        [
          "-I",
          "-B",
          "-c",
          `import sys,io,json,runpy
sys.path.insert(0,sys.argv[1])
tool=runpy.run_path("scripts/external_members_check.py")
b=tool["load_workbook"](io.BytesIO(sys.stdin.buffer.read()),read_only=True,data_only=False,keep_links=False)
print(json.dumps(tool["inspect_sheet"](b.worksheets[0],1,sys.argv[2]=="true")))
b.close()`,
          process.env.H05B_PY,
          String(isHistory),
        ],
        { input: Buffer.from(await file.arrayBuffer()) },
      );
      assert.equal(py.status, 0);
      const [fields, unknown, stats] = JSON.parse(py.stdout.toString());
      assert.deepEqual(
        fields,
        isHistory ? ["성도ID", "기록ID", "일자"] : ["ID", "이름", "직분"],
      );
      assert.deepEqual(unknown, result.unknown);
      assert.equal(stats.자료행, result.stats.자료행);
      assert.equal(stats["중복 ID에 속한 행"], result.stats["중복 ID 행"]);
      for (const [suffix, actual] of [
        [" 빈칸", result.stats.빈칸],
        [" 수식·오류", (result.stats.수식 ?? 0) + (result.stats.오류 ?? 0)],
      ]) {
        assert.equal(
          Object.entries(stats)
            .filter(([k]) => k.endsWith(suffix))
            .reduce((n, [, v]) => n + v, 0),
          actual,
        );
      }
      console.log(
        "tool",
        isHistory,
        stats.자료행,
        result.stats.빈칸,
        result.stats["중복 ID 행"],
      );
    }
    assert.equal(y.summary.hold, 3);
  },
);
test("20 XLSX 1000 timed parse, atomic commit, reload, repeat", async () => {
  const { mem, scan, apply } = setup(),
    file = await many(1000);
  const start = performance.now(),
    heap = process.memoryUsage().heapUsed;
  const x = await scan(file),
    t1 = performance.now();
  const r = await apply(x),
    t2 = performance.now();
  const next = setup(mem),
    all = await next.a.list(q),
    t3 = performance.now();
  const repeat = await next.scan(file),
    t4 = performance.now();
  assert.equal(x.stats.자료행, 1000);
  assert.equal(r.created, 1000);
  assert.equal(all.length, 1002);
  assert.equal(repeat.summary.same, 1000);
  assert.equal(repeat.summary.create, 0);
  console.log(
    "timings_ms",
    ...[t1 - start, t2 - t1, t3 - t2, t4 - t3].map(Math.round),
    "heap_delta_MiB",
    Math.round((process.memoryUsage().heapUsed - heap) / 1048576),
    "process_maxrss_MiB",
    Math.round(process.resourceUsage().maxRSS / 1024),
  );
});
test("CP949, damaged input and unsupported format", async () => {
  const { scan } = setup();
  const raw = new File(
    [
      Uint8Array.from([
        73, 68, 44, 0xc0, 0xcc, 0xb8, 0xa7, 10, 49, 44, 0xb0, 0xa1,
      ]),
    ],
    "kr.csv",
  );
  assert.equal((await scan(raw)).summary.create, 1);
  for (const name of ["broken.xlsx", "unsupported.xls"])
    await assert.rejects(scan(new File(["x"], name)));
});
test("later edit protects original batch, tenant reset is isolated", async () => {
  const { scan, apply, m, a, h } = setup(),
    b = h.login("B", "admin");
  const x = await scan();
  await apply(x);
  await a.write({ ...q, id: 3 }, { name: "후속" }, 1);
  await assert.rejects(m.cancel(q, x.id));
  const qb = { ...q, churchId: "B" };
  await b.write(qb, { name: "유지" });
  await m.reset(q);
  assert.equal((await a.list({ ...q, version: 2 })).length, 2);
  assert.equal((await b.list(qb)).length, 3);
});
test("repair only held row numbers, existing valid entries not touched", async () => {
  const { scan, apply } = setup(),
    x = await scan(csv("01,\n02,가상둘"));
  await apply(x);
  const y = await scan(csv("01,교정\n02,수정"), { only: [2] });
  assert.equal(y.summary.exclude, 1);
  assert.equal((await apply(y)).created, 1);
});
test("empty first sheet, audit mapping and later independent batch rollback", async () => {
  const { scan, apply, m, a, mem } = setup();
  const f = await book((_, b) =>
    b.addWorksheet("둘째").addRows([
      ["ID", "이름"],
      ["x", "첫째"],
    ]),
  );
  const intro = await scan(f);
  assert.equal(intro.sheets.length, 2);
  assert.ok(intro.warnings.length);
  const x = await scan(f, { sheet: 2 }),
    receipt = await apply(x);
  assert.throws(() => confirmReceipt({ ...receipt, ok: false }, x, [2]));
  assert.throws(() =>
    confirmReceipt({ ...receipt, status: "UNSUPPORTED" }, x, [2]),
  );
  await apply(await scan(csv("y,별도")));
  assert.deepEqual(await setup(mem).m.links(q, x.id), receipt.links);
  await m.cancel(q, x.id);
  await assert.rejects(m.links(q, x.id));
  await assert.rejects(m.cancel(q, x.id));
  assert.equal((await a.list(q)).at(-1).values.name, "별도");
});
test("an editor revoked before approval cannot bypass change permission", async () => {
  const { a, m, scan, apply } = setup();
  await apply(await scan());
  const s = (await a.load()).management.config;
  s.grants.admin.edit = false;
  await a.save(s);
  const q2 = { ...q, version: 2 },
    x = await m.scan(q2, csv("001,변경"), options);
  await assert.rejects(m.approve(q2, x.id, [2]));
  assert.equal((await a.list(q2))[2].values.name, "가상하나");
});
