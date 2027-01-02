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
const origin = "http://127.0.0.1:4198";
const button = (p, name) => p.getByRole("button", { name, exact: true });
async function enable(p) {
  await button(p, "교회 설정").click();
  for (const k of ["가정", "목장", "부서·조직"])
    await p.getByLabel(k + " 상태", { exact: true }).selectOption("enabled");
  await button(p, "변경 미리보기").click();
  await button(p, "설정 저장").click();
  await p.getByText("관계·소속 이력", { exact: true }).click();
}
async function uploadRelations(p, text, count) {
  await p
    .getByLabel("관계 파일", { exact: true })
    .setInputFiles({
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
  for (const width of [1280, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 844 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(5500);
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

    assert.deepEqual(errors, []);
    console.log("Chrome", width, "PASS");
    await context.close();
  }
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
