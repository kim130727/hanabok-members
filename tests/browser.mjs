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
    const page = await browser.newPage({ viewport: { width, height: 844 } });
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
    assert.doesNotMatch(await page.locator("main").innerText(), /구역|G2|B-합성1/);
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
    assert.deepEqual(errors, []);
    console.log("Chrome", width, "PASS");
    await page.close();
  }
} finally {
  await browser?.close();
  server.httpServer.close();
}
