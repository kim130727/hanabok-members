import Excel from "exceljs";
// Run after build:demo with Playwright on NODE_PATH and Chrome installed.
// Only this loopback preview and its temporary browser contexts are used.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { preview } from "vite";
const { chromium } = createRequire(import.meta.url)("playwright");
const server = await preview({
  configFile: "vite.demo.config.ts",
  preview: { host: "127.0.0.1", port: 4198, strictPort: true },
});
import { baseline, histories } from "./history-fixtures.mjs";
const tabs = {
  attendance: "출석",
  education: "교육·양육",
  visit: "심방",
  counsel: "상담",
};
const pick8 = (p, label, v) =>
  p.getByLabel(label, { exact: true }).selectOption(v);
const submitSettings = async (p) => {
  await button(p, "변경 미리보기").click();
  await button(p, "설정 저장").click();
  await button(p, "교인 명부").waitFor();
};
async function assign8(p, org) {
  await button(p, "교회 설정").click();
  await pick8(p, "권한 설정 역할", "pastor");
  await p.getByLabel("담당 조직", { exact: true }).fill(org);
  await submitSettings(p);
}
async function open8(p, kind) {
  await button(p, tabs[kind]).click();
  await p.getByText(tabs[kind] + " 이력", { exact: true }).click();
}
async function send8(p, kind, text, count, system = "sample") {
  await open8(p, kind);
  await p.getByLabel("이력 원본 시스템").fill(system);
  await p.getByLabel("이력 파일").setInputFiles({
    name: "synthetic.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(text),
  });
  await button(p, "이력 사전 검사").click();
  await button(p, "이력 반영 승인").click();
  await p
    .getByText("이력 " + count + "건 저장 완료", { exact: true })
    .waitFor();
  await p.getByText("조회 결과 " + count + "건", { exact: true }).waitFor();
}
const header8 = "기록ID,성도ID,일자,담당자ID,";
const care8 = (member, extra = "") =>
  header8 +
  "공개범위,제목,본문" +
  (extra ? ",심방유형" : "") +
  "\nR," +
  member +
  ",2025-03-02,P1,ASSIGNED_ONLY,TAG0,SYN0" +
  extra;
async function work8(p) {
  await assign8(p, "U4");
  await send8(
    p,
    "attendance",
    header8 + "조직ID,모임,회차,상태\nR,0001,2025-03-02,P1,B,주일,1,결석",
    1,
  );
  await send8(
    p,
    "education",
    header8 + "과정코드,과정명,기수,상태\nR,0001,2025-03-02,P1,C,기초,1,진행",
    1,
  );
  await button(p, "교인 명부").click();
  await p.getByLabel("명부 검색", { exact: true }).fill("시연갑");
  await button(p, "시연갑").click();
  await p.getByText("관계·소속 이력", { exact: true }).click();
  await p.getByText(/세대주 시연갑 · 배우자/).waitFor();
  await p.getByText("교적카드 이력", { exact: true }).click();
  const correct = async (state) => {
    await button(p, "상태 정정").click();
    await pick8(p, "변경 값", state);
    await p.getByLabel("정정 사유").fill("합성 정정");
    await button(p, "정정 저장").click();
    await p.getByText(new RegExp("→ " + state)).waitFor();
  };
  await correct("PRESENT");
  await pick8(p, "이력 유형", "education");
  await correct("COMPLETED");
  await p.reload();
  await open8(p, "education");
  await p.getByText(/→ COMPLETED/).waitFor();
  await p.getByLabel("직접 입력", { exact: true }).check();
  for (const [k, v] of Object.entries({
    기록ID: "E2",
    성도ID: "0001",
    일자: "2026-01-04",
    과정코드: "C",
    과정명: "기초",
    기수: "2",
  })) {
    await p.getByLabel("입력 " + k, { exact: true }).fill(v);
  }
  await pick8(p, "입력 담당자ID", "P1");
  await pick8(p, "입력 상태", "REGISTERED");
  await button(p, "이력 사전 검사").click();
  await button(p, "이력 반영 승인").click();
  await p.getByText("조회 결과 2건", { exact: true }).waitFor();

  await pick8(p, "시연 역할", "pastor");
  await send8(p, "visit", care8("0001", ",방문"), 1);
  await p.getByText(/방문 SYN0/).waitFor();
  await send8(p, "counsel", care8("0001"), 1);
  const observer = await p.context().newPage();
  await observer.route("**/*", (r) =>
    r
      .request()
      .url()
      .startsWith(origin + "/")
      ? r.continue()
      : r.abort(),
  );
  observer.setDefaultTimeout(9000);
  await observer.goto(origin);
  await pick8(observer, "시연 역할", "pastor");
  await open8(observer, "counsel");
  await observer.getByText("SYN0", { exact: true }).waitFor();
  await button(p, "담당자 변경").click();
  await pick8(p, "변경 값", "P2");
  await p.getByLabel("정정 사유").fill("합성 이관");
  await button(p, "정정 저장").click();
  await p.getByText("조회 결과 0건", { exact: true }).waitFor();
  assert.equal(await p.getByText(/SYN0|TAG0/).count(), 0);
  await observer.getByText("조회 결과 0건", { exact: true }).waitFor();
  assert.equal(await observer.getByLabel("시연 역할").inputValue(), "pastor");
  assert.equal(await observer.getByText(/SYN0|TAG0/).count(), 0);
  await observer.close();
  await pick8(p, "합성 담당자", "P2");
  await open8(p, "counsel");
  await p.getByText("SYN0", { exact: true }).waitFor();
  await pick8(p, "시연 역할", "admin");
  await button(p, "교회 설정").click();
  await pick8(p, "상담 상태", "off");
  await submitSettings(p);
  await pick8(p, "시연 역할", "pastor");
  await button(p, "교인 명부").waitFor();
  assert.equal(await button(p, "상담").count(), 0);
  assert.equal(await p.getByText(/SYN0|TAG0/).count(), 0);
}
async function large8(browser) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 844 } });
  p.setDefaultTimeout(20000);
  await p.route("**/*", (r) =>
    r
      .request()
      .url()
      .startsWith(origin + "/")
      ? r.continue()
      : r.abort(),
  );
  await p.goto(origin);
  const input = baseline(),
    sources = histories();
  await p.getByText("CSV · XLSX 이관", { exact: true }).click();
  await p.getByLabel("합성 파일").setInputFiles({
    name: "list.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(input.directory),
  });
  await p.getByText(/반영 가능 1000건/).waitFor();
  await button(p, "신규만 전체 선택").click();
  await button(p, "선택 1000건 반영 승인").click();
  await p.getByText("1002건", { exact: true }).waitFor();
  await enable(p);
  for (const [i, text] of input.relations.entries())
    await uploadRelations(p, text, [1000, 5, 1700][i]);
  await assign8(p, "U1001");
  const metrics = () =>
    p.evaluate(() => [
      performance.timeOrigin + performance.now(),
      performance.memory?.usedJSHeapSize,
      localStorage.getItem("hm-synthetic-v2-A")?.length,
    ]);
  const before = await metrics();
  const heap = [before[1]];
  for (const [kind, who, text] of sources) {
    if (who !== "admin") {
      await pick8(p, "시연 역할", "pastor");
      await pick8(p, "합성 담당자", who);
    }
    await send8(p, kind, text, text.split("\n").length - 1);
    heap.push((await metrics())[1]);
    assert.equal(await p.locator("article").count(), 20);
  }
  const after = await metrics();
  await p.reload();
  await open8(p, "attendance");
  await p.getByText("조회 결과 10000건", { exact: true }).waitFor();
  const end = await metrics();
  const reads = [Math.round(end[0] - after[0])];
  for (let i = 0; i < 2; i++) {
    const t = await metrics();
    await p.reload();
    await open8(p, "attendance");
    await p.getByText("조회 결과 10000건", { exact: true }).waitFor();
    const result = await metrics();
    reads.push(Math.round(result[0] - t[0]));
    heap.push(result[1]);
  }
  console.log("Chrome 10k reads ms", reads);
  await sampleChrome(browser);
  console.log(
    "Chrome large timings",
    Math.round(after[0] - before[0]),
    Math.round(end[0] - after[0]),
    "sampled_heap_max_MiB",
    Math.round(Math.max(...heap, end[1], after[1]) / 1048576),
    "heap_delta_MiB",
    Math.round((after[1] - before[1]) / 1048576),
    "stored_chars",
    after[2],
  );
  await p.close();
}

const origin = "http://127.0.0.1:4198";
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function enable(p) {
  await button(p, "교회 설정").click();
  for (const k of [
    "가정",
    "목장",
    "부서·조직",
    "출석",
    "교육·양육",
    "심방",
    "상담",
  ])
    await p.getByLabel(k + " 상태", { exact: true }).selectOption("enabled");
  await button(p, "변경 미리보기").click();
  await button(p, "설정 저장").click();
  await p.getByText("관계·소속 이력", { exact: true }).click();
}
async function uploadRelations(p, text, count) {
  await p.getByLabel("관계 파일", { exact: true }).setInputFiles({
    name: "links.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(text),
  });
  await button(p, "관계 사전 검사").click();
  await button(p, "관계 반영 승인").click();
  await p
    .getByText("관계 " + count + "건 저장 완료", { exact: true })
    .waitFor();
}
const homeHeader = "유형,기록ID,성도ID,세대ID,세대주ID,관계,시작일\n";

async function accessFlow(p, initial, fit = async () => {}) {
  const role = (r) => pick8(p, "시연 역할", r);
  const panel = async (r) => {
    await role(r);
    if (r === "member") await pick8(p, "합성 인증 계정", "U1");
    await button(p, "계정·권한").click();
    await p.getByText("계정 연결 및 담당 권한").waitFor();
  };
  const reason = () => p.getByLabel("처리 근거").fill("합성 대조");
  if (initial) {
    await panel("member");
    await reason();
    await button(p, "본인 연결 신청").click();
    await p.getByText("U1 · 확인 대기").waitFor();
    await panel("admin");
    await reason();
    await p.getByLabel("확인한 교인 ID").fill("1");
    await button(p, "연결 승인").click();
    await p.getByText(/U1 · 연결 완료/).waitFor();
    await panel("finance");
    await reason();
    await p.getByLabel("ERP 기부자 참조").fill("D1");
    await p
      .locator("div.hm-line")
      .filter({ hasText: /U1 · 연결 완료/ })
      .getByRole("button", { name: "기부자 확인 연결" })
      .click();
    await p.getByText(/U1 · 연결 완료.*D1/).waitFor();
    await panel("admin");
    await reason();
    const duties = () =>
      p.getByText("기간별 담당 및 위임", { exact: true }).click();
    await duties();
    await p.getByLabel("시작일 포함").fill("2020-01-01");
    await p.getByLabel("종료일 제외").fill("2099-01-01");
    await p.getByLabel("명부 내보내기 허용").check();
    await fit();
    await button(p, "명부 및 선택 업무 승인").click();
    await p.locator("details").filter({ hasText: "즉시 회수" }).waitFor();
    await duties();
    const other = await p.context().newPage();
    try {
      other.setDefaultTimeout(8500);
      await other.route("**/*", (r) =>
        r
          .request()
          .url()
          .startsWith(origin + "/")
          ? r.continue()
          : r.abort(),
      );
      await other.goto(origin);
      await pick8(other, "시연 역할", "none");
      await other.getByLabel("명부 검색").fill("합성1");
      await button(other, "A-합성1").click();
      await button(other, "내보내기").waitFor();
      await reason();
      await button(p, "즉시 회수").click();
      await other.getByText("배정된 업무가 없습니다.").waitFor();
      assert.doesNotMatch(
        await other.locator("main").innerText(),
        /A-합성1|내보내기/,
      );
      assert.equal(await other.getByLabel("명부 검색").count(), 0);
    } finally {
      await other.close();
    }
  }
  await panel("member");
  await button(p, "본인 헌금 조회").click();
  await p.getByText(/300,000원.*신청 접수.*처리 중/).waitFor();
  await fit();
  await role("none");
  await p.getByText("배정된 업무가 없습니다.").waitFor();
  await role("admin");
  await button(p, "교인 등록").waitFor();
}
async function recoveryFlow(p, initial, fit = async () => {}) {
  const click = (name) => button(p, name).click();
  const summary = (name) => p.getByText(name, { exact: true }).click();
  const fill = (label, value) =>
    p.getByLabel(label, { exact: true }).fill(value);
  await summary("CSV · XLSX 이관");
  await button(p, "행 대응표").first().click();
  const mapped = await p
    .getByText(/^2행 → #[0-9]+$/)
    .first()
    .innerText();
  const memberId = mapped.split("#")[1];
  assert.ok(Number(memberId) > 0);
  if (initial) {
    await click("계정·권한");
    await summary("추가 필드 관리");
    await fill("처리 근거", "시연 추가");
    await fill("필드 키", "tag");
    await fill("표시명", "합성코드");
    await click("필드 설정 저장");
    await summary("추가 필드 조회·입력");
    await pick8(p, "추가 필드", "tag");
    await fill("처리 근거", "시연 값");
    await fill("확인한 교인 ID", memberId);
    await fill("합성코드", "SYN_T");
    await click("값 저장");
    await button(p, "값 저장").waitFor({ state: "hidden" });
    await p.getByText("추가 필드 조회·입력", { exact: true }).waitFor();
    await p
      .getByLabel("처리 근거")
      .evaluate((el) => el.value)
      .then((v) => assert.equal(v, ""));
    await click("이관·복구");
    await p.getByText(/내부 참조 검사 통과/).waitFor();
    await click("교회 백업");
    await p.getByText("합성 백업 저장 완료", { exact: true }).waitFor();
    await click("복구 미리보기");
    await button(p, "검사본 복구 승인").waitFor();
    await fit();
    await click("검사본 복구 승인");
  } else await click("이관·복구");
  await p.getByText(/복구 기록.*동일 버전 복구/).waitFor();
  await p.reload();
  await click("계정·권한");
  await summary("추가 필드 조회·입력");
  await pick8(p, "추가 필드", "tag");
  await click("값 검색");
  await p.getByText("#" + memberId + " · SYN_T", { exact: true }).waitFor();
  await fit();
  await pick8(p, "시연 역할", "none");
  await p.getByText("배정된 업무가 없습니다.").waitFor();
  assert.equal(await button(p, "이관·복구").count(), 0);
  await pick8(p, "시연 역할", "member");
  await pick8(p, "합성 인증 계정", "U1");
  await click("계정·권한");
  await click("본인 헌금 조회");
  await p.getByText(/300,000원.*처리 중/).waitFor();
  await pick8(p, "시연 역할", "admin");
  await button(p, "교인 등록").waitFor();
}
async function sampleChrome(browser) {
  if (process.platform !== "win32") return;
  const session = await browser.newBrowserCDPSession();
  try {
    const { processInfo } = await session.send("SystemInfo.getProcessInfo");
    const ids = processInfo
      .map((p) => p.id)
      .filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!ids.length) return;
    const { execFileSync } = await import("node:child_process");
    const bytes = Number(
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "(Get-Process -Id " +
            ids.join(",") +
            " -ErrorAction SilentlyContinue | Measure-Object -Property WorkingSet64 -Sum).Sum",
        ],
        { windowsHide: true, encoding: "utf8", timeout: 15000 },
      ).trim(),
    );
    if (Number.isFinite(bytes) && bytes > 0)
      console.log(
        "test Chrome working set sample MiB",
        Math.round(bytes / 1048576),
      );
  } catch {
    console.log("Chrome working set unavailable");
  } finally {
    await session.detach();
  }
}
async function compareStartup(browser) {
  const previous = await preview({
    configFile: false,
    build: { outDir: process.env.H05E_DIST },
    preview: { host: "127.0.0.1", port: 4199, strictPort: true },
  });
  try {
    for (const host of ["http://127.0.0.1:4199", origin]) {
      const samples = [];
      for (let i = 0; i < 3; i++) {
        const p = await browser.newPage({
          viewport: { width: 1280, height: 844 },
        });
        await p.route("**/*", (r) =>
          r
            .request()
            .url()
            .startsWith(host + "/")
            ? r.continue()
            : r.abort(),
        );
        await p.goto(host);
        await button(p, "A-합성1").waitFor();
        const first = await p.evaluate(() => performance.now());
        await pick8(p, "교회 선택", "B");
        await button(p, "B-합성1 목장 G1").waitFor();
        const second = await p.evaluate(() => performance.now());
        samples.push([Math.round(first), Math.round(second - first)]);
        await p.close();
      }
      console.log(
        host === origin ? "H05F" : "H05E",
        "first, switch ms",
        samples,
      );
    }
  } finally {
    await previous.close();
  }
}

let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: [
      "--disable-background-networking",
      "--disable-sync",
      "--no-first-run",
    ],
  });
  if (process.env.H05E_DIST) await compareStartup(browser);
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    await page.route("**/*", (r) =>
      r
        .request()
        .url()
        .startsWith(origin + "/")
        ? r.continue()
        : r.abort(),
    );
    await page.addInitScript(() => {
      window.queries = [];
      window.addEventListener("demo-query", (e) =>
        window.queries.push(e.detail),
      );
    });
    await page.goto(origin + "/?audit");
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const field = (name) => page.getByLabel(name, { exact: true });
    const choose = (name, value) => field(name).selectOption(value);
    const role = (r) => choose("시연 역할", r);
    const church = (c) => choose("교회 선택", c);
    const visible = (value) =>
      page.getByText(value, { exact: true }).first().waitFor();
    const count = async (name, n) =>
      assert.equal(await btn(name).count(), n, name);
    const fit = async () =>
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "horizontal overflow " + width,
      );
    const save = async () => {
      await btn("변경 미리보기").click();
      await btn("설정 저장").click();
    };
    await visible("A-합성1");
    await count("목장", 0);
    assert.deepEqual(await page.evaluate(() => [...new Set(window.queries)]), [
      "directory",
    ]);
    await fit();
    await church("B");
    await btn("목장").waitFor();
    await btn("교회 설정").click();
    await field("소그룹 명칭").fill("구역");
    await choose("직분 규칙", "required");
    await choose("상담 상태", "archive");
    await fit();
    await save();
    await btn("구역").waitFor();
    await page.reload();
    await visible("A-합성1");
    await church("B");
    await btn("구역").waitFor();
    await btn("재로그인").click();
    await btn("교인 등록").click();
    assert.equal(await field("직분").getAttribute("required"), "");
    await field("이름").fill("추가시연");
    await field("직분").fill("합성");
    await field("구역").fill("G1");
    await btn("명부 저장").click();
    await btn("추가시연 구역 G1").click();
    await visible("구역 · G1");
    assert.ok(
      (await field("명부 검색").getAttribute("placeholder")).includes("구역"),
    );
    await role("pastor");
    await btn("상담 보존 기록").click();
    await visible("1건");
    await count("교회 설정", 0);
    await role("member");
    await visible("B-합성2");
    assert.doesNotMatch(
      await page.locator("main").innerText(),
      /구역|G2|B-합성1/,
    );
    await count("교인 등록", 0);
    await count("내보내기", 0);
    await count("상담 보존 기록", 0);
    await role("none");
    await visible("배정된 업무가 없습니다.");
    await role("admin");
    await field("명부 검색").fill("B-합성1");
    await btn("B-합성1 구역 G1").click();
    await btn("수정").click();
    await field("이름").fill("임시시연");
    await church("A");
    await visible("A-합성1");
    assert.equal(await field("명부 검색").inputValue(), "");
    assert.equal(await field("이름").count(), 0);
    assert.doesNotMatch(
      await page.locator("main").innerText(),
      /B-합성|임시시연|구역|추가시연/,
    );
    await church("B");
    await btn("교회 설정").click();
    await choose("복원 버전", "1");
    await btn("설정 복원").click();
    await btn("목장").waitFor();
    await visible("추가시연 목장 G1");
    await fit();
    await role("pastor");
    await btn("상담").click();
    await visible("1건");
    await role("admin");
    await church("A");
    await visible("A-합성1");
    const book = new Excel.Workbook();
    book.addWorksheet("안내").addRow(["안내"]);
    const ws = book.addWorksheet("명부");
    ws.addRows([["목록"], ["성도ID", "별칭"]]);
    for (let i = 1; i <= 100; i++) ws.addRow(["00" + i, "검증" + i]);
    const upload = {
      name: "synthetic.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: await book.xlsx.writeBuffer(),
    };
    const newTab = async (p) => {
      await p.route("**/*", (r) =>
        r
          .request()
          .url()
          .startsWith(origin + "/")
          ? r.continue()
          : r.abort(),
      );
      await p.goto(origin);
      await p.getByText("102건", { exact: true }).waitFor({ timeout: 6500 });
      await p.close();
    };
    assert.ok(
      !(await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .some((e) => /exceljs/i.test(e.name)),
      )),
    );
    const openImport = () =>
      page.getByText("CSV · XLSX 이관", { exact: true }).click();
    await openImport();
    await field("합성 파일").setInputFiles(upload);
    await page.getByText("안내 · 열 매핑", { exact: false }).waitFor();
    await choose("시트 선택", "2");
    await field("제목 행").fill("2");
    await btn("사전 검사").click();
    await choose("2열 매핑", "name");
    await page.getByText(/반영 가능 100건/).waitFor();
    await btn("매핑 저장").click();
    await visible("교회 매핑 저장 완료");
    await btn("다음").click();
    await visible("13행 · 신규");
    await btn("신규만 전체 선택").click();
    await fit();
    await btn("선택 100건 반영 승인").click();
    await visible("102건");
    assert.equal(await page.locator(".hm-person").count(), 50);
    await page.reload();
    await visible("102건");
    await newTab(await page.context().newPage());
    await church("B");
    await visible("3건");
    await church("A");
    await visible("102건");
    await openImport();
    await field("합성 파일").setInputFiles(upload);
    await page.getByText("안내 · 열 매핑", { exact: false }).waitFor();
    await choose("시트 선택", "2");
    await field("제목 행").fill("2");
    await btn("사전 검사").click();
    await page.getByText(/기존 동일 100/).waitFor();
    await btn("검사 취소").click();
    page.once("dialog", (dialog) => dialog.accept());
    await btn("반영 취소").click();
    await visible("2건");
    await field("합성 파일").setInputFiles({
      name: "basic.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("성도ID,이름\n0001,시연갑\n0002,시연을"),
    });
    await field("제목 행").fill("1");
    await btn("사전 검사").click();
    await page.getByText(/반영 가능 2건/).waitFor();
    await btn("신규만 전체 선택").click();
    await btn("선택 2건 반영 승인").click();
    await visible("4건");
    await page.reload();
    await visible("4건");
    await fit();
    await enable(page);
    await uploadRelations(
      page,
      homeHeader +
        "세대,h1,0001,H,0001,세대주,2024-01-01\n세대,h2,0002,H,0001,배우자,2024-01-01",
      2,
    );
    await page.getByText(/세대주 시연갑 · 배우자/).waitFor();
    await uploadRelations(
      page,
      "유형,기록ID,조직ID,명칭,분류,시작일\n조직,a,A,사랑,목장,2024-01-01\n조직,b,B,소망,목장,2024-01-01\n조직,c,C,찬양,사역팀,2024-01-01",
      3,
    );
    await btn("직접 입력으로").click();
    const assign = async (ref, org, role, from, previous = "") => {
      for (const [label, value] of Object.entries({
        기록ID: ref,
        성도ID: "0001",
        조직ID: org,
        역할: role,
        시작일: from,
        이전기록ID: previous,
      }))
        await field("관계 " + label).fill(value);
      await btn("관계 사전 검사").click();
      await btn("관계 반영 승인").click();
      await visible("관계 1건 저장 완료");
    };
    await assign("s1", "A", "목원", "2024-01-01");
    await assign("s2", "C", "구성원", "2024-01-01");
    await assign("s3", "B", "목원", "2025-01-01", "s1");
    await btn("시연갑").click();
    await page.getByText(/교적카드 · 시연갑/).waitFor();
    await field("기준일").fill("2024-12-31");
    const currentText = async () =>
      page
        .locator("article p")
        .filter({ hasText: "기준일 소속" })
        .allTextContents();
    await page
      .locator("article p")
      .filter({ hasText: /기준일 소속.*사랑/ })
      .waitFor();
    assert.match((await currentText()).join(" "), /찬양/);
    await field("기준일").fill("2025-01-01");
    await page
      .locator("article p")
      .filter({ hasText: /기준일 소속.*소망/ })
      .waitFor();
    assert.doesNotMatch((await currentText()).join(" "), /사랑/);
    await fit();
    await page.reload();
    await page.getByText("관계·소속 이력", { exact: true }).click();
    await page
      .locator("article p")
      .filter({ hasText: /과거.*사랑/ })
      .waitFor();
    await page.getByText(/세대주 시연갑 · 배우자/).waitFor();
    await fit();

    await work8(page);
    await fit();
    await accessFlow(page, true, fit);
    await recoveryFlow(page, true, fit);
    assert.deepEqual(errors, []);
    console.log("Chrome", width, "PASS");
    await context.close();
  }
  if (process.env.H05D_LARGE) await large8(browser);
  await browser.close();
  browser = undefined;
  // A fresh, test-only profile can also verify a cold browser restart.
  if (process.env.H05B_PROFILE) {
    const profile = process.env.H05B_PROFILE;
    const { mkdirSync } = await import("node:fs");
    mkdirSync(profile);
    for (const initial of [true, false]) {
      const ctx = await chromium.launchPersistentContext(profile, {
        channel: "chrome",
        headless: true,
        args: [
          "--disable-background-networking",
          "--disable-sync",
          "--no-first-run",
        ],
      });
      try {
        const p = ctx.pages()[0];
        p.setDefaultTimeout(8000);
        await p.route("**/*", (r) =>
          r
            .request()
            .url()
            .startsWith(origin + "/")
            ? r.continue()
            : r.abort(),
        );
        await p.goto(origin);
        if (initial) {
          await p.getByText("CSV · XLSX 이관", { exact: true }).click();
          await p.getByLabel("합성 파일").setInputFiles({
            name: "cold.csv",
            mimeType: "text/csv",
            buffer: Buffer.from("성도ID,이름\n01,재접속"),
          });
          await p.getByText(/반영 가능 1건/).waitFor();
          await p.getByRole("button", { name: "신규만 전체 선택" }).click();
          await p.getByRole("button", { name: "선택 1건 반영 승인" }).click();
        }
        await p.getByText("3건", { exact: true }).waitFor();
        await p.getByRole("button", { name: "재접속", exact: true }).waitFor();
        if (initial) {
          await enable(p);
          await uploadRelations(
            p,
            homeHeader + "세대,h,01,H,01,세대주,2024-01-01",
            1,
          );
        } else {
          await p.getByText("관계·소속 이력", { exact: true }).click();
        }
        await p.getByText(/세대주 재접속 · 세대주/).waitFor();
        assert.equal(await p.locator("article p").count(), 1);

        if (initial) {
          await send8(
            p,
            "attendance",
            header8 + "모임,회차,상태\nR,01,2025-03-02,P1,주일,1,출석",
            1,
          );
          await pick8(p, "시연 역할", "pastor");
          await send8(p, "counsel", care8("1"), 1, "@local");
        } else {
          await open8(p, "attendance");
          await p.getByText("조회 결과 1건", { exact: true }).waitFor();
          await pick8(p, "시연 역할", "pastor");
          await open8(p, "counsel");
          await p.getByText("SYN0", { exact: true }).waitFor();
          await pick8(p, "합성 담당자", "P2");
          await open8(p, "counsel");
          await p.getByText("조회 결과 0건", { exact: true }).waitFor();
          await pick8(p, "시연 역할", "admin");
        }
        await accessFlow(p, initial);
        await recoveryFlow(p, initial);
        if (!initial) {
          await p.getByText("CSV · XLSX 이관", { exact: true }).click();
          await p.getByRole("button", { name: "행 대응표" }).click();
          await p.getByText("2행 → #3").waitFor();
          p.once("dialog", (dialog) => dialog.accept());
          await p
            .getByRole("button", { name: "이 교회 합성 자료 초기화" })
            .click();
          await p.getByText("2건", { exact: true }).waitFor();
        }
      } finally {
        await ctx.close();
      }
    }
    console.log("Chrome cold restart PASS");
  }
} finally {
  await browser?.close();
  server.httpServer.close();
}
