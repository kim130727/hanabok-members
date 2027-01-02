import type { Cell } from "exceljs";
import { csvRows } from "../../src/importBatch";
import { targets, type Options, type Target } from "../../src/migration";

type Value = { raw?: string; text: string; numeric?: boolean; issue?: string };
export type Line = {
  line: number;
  cells: Value[];
  hidden?: boolean;
  merged?: boolean;
};
const norm = (s: string) => s.toLowerCase().replace(/\s/g, "");
const aliases: Partial<Record<Target, string[]>> = {
  source: ["id", "교인ID", "원본ID", "성도번호"],
  name: ["성명", "성도명", "교인명"],
  member_no: ["교인번호", "번호", "회원번호"],
  phone: ["휴대폰", "휴대전화", "핸드폰", "전화번호"],
  status: ["교적상태", "교인상태", "성도상태"],
  family: ["세대ID", "신앙세대주", "신앙세대주ID"],
  organization: ["구역", "목장", "소속ID"],
  departmentKey: ["부서"],
  relation: ["세대주와의관계", "신앙세대주와의관계"],
  history: ["이력ID"],
  date: ["날짜", "출석일", "심방일", "상담일", "수료일"],
  meeting: ["예배명", "모임명"],
  attendance: ["출결"],
  author: ["작성자ID"],
  assignee: ["담당자ID"],
  visibility: ["열람권한"],
  course: ["교육명", "양육과정"],
  completion: ["이수상태"],
};
function recommend(header: string): Target {
  return (
    (Object.keys(targets) as Target[]).find(
      (k) =>
        !["unknown", "skip"].includes(k) &&
        [k, targets[k], ...(aliases[k] ?? [])].some(
          (s) => norm(s) === norm(header),
        ),
    ) ?? "unknown"
  );
}
function cell(c: Cell): Value {
  const v = c.value;
  if (c.isMerged && c.master !== c) return { text: "" };
  if (v === null || v === undefined) return { text: "" };
  if (v instanceof Date) return { text: v.toISOString().slice(0, 10) };
  if (typeof v === "object") {
    if ("formula" in v || "sharedFormula" in v)
      return { text: "", issue: "수식" };
    if ("error" in v) return { text: "", issue: "오류" };
    if ("richText" in v) {
      const raw = v.richText.map((x) => x.text).join("");
      return { text: raw.trim(), raw };
    }
    if ("text" in v) return { text: v.text.trim(), raw: v.text };
    return { text: "", issue: "형식 오류" };
  }
  return {
    raw: String(v),
    text: String(v).trim(),
    numeric: typeof v === "number",
  };
}
export async function readSource(file: File, o: Options) {
  if (
    !file.size ||
    file.size > 12 * 1024 * 1024 ||
    ![o.sheet, o.header, o.start].every(
      (x) => Number.isSafeInteger(x) && x >= 1,
    ) ||
    o.start <= o.header
  )
    throw Error("파일 크기와 시트·제목·시작 행을 확인하세요.");
  const buf = await file.arrayBuffer();
  let sheets: string[],
    lines: Line[] = [];
  if (/\.xlsx$/i.test(file.name)) {
    const { default: Excel } = await import("exceljs");
    const wb = new Excel.Workbook();
    try {
      await wb.xlsx.load(buf);
    } catch {
      throw Error("손상되었거나 잠긴 XLSX입니다.");
    }
    sheets = wb.worksheets.map((w) => w.name);
    const ws = wb.worksheets[o.sheet - 1];
    if (
      !ws ||
      ws.rowCount > 50000 ||
      ws.columnCount > 128 ||
      ws.columnCount * ws.rowCount > 1000000
    )
      throw Error("시트 또는 자료 크기를 확인하세요.");
    const width = ws.columnCount;
    const last = ws.rowCount;
    for (let i = o.header; i <= last; i++) {
      const row = ws.getRow(i);
      const cells = Array.from({ length: width }, (_, k) => row.getCell(k + 1));
      lines.push({
        line: i,
        cells: cells.map(cell),
        hidden: !!row.hidden,
        merged: cells.some((c) => c.isMerged),
      });
    }
  } else if (/\.csv$/i.test(file.name)) {
    sheets = ["CSV"];
    let text: string;
    try {
      text = new TextDecoder(o.encoding === "euc-kr" ? "euc-kr" : "utf-8", {
        fatal: true,
      }).decode(buf);
    } catch {
      if (o.encoding && o.encoding !== "auto") throw Error("CSV 인코딩 오류");
      text = new TextDecoder("euc-kr", { fatal: true }).decode(buf);
    }
    if (text.includes("\0")) throw Error("CSV 형식 오류");
    lines = csvRows(text, true, true).map((r) => ({
      line: r.number,
      cells: r.cells.map((text) =>
        text.trimStart().startsWith("=")
          ? { text: "", issue: "수식" }
          : { text: text.trim(), raw: text },
      ),
    }));
  } else throw Error("CSV 또는 XLSX만 지원합니다.");
  const title = lines.find((x) => x.line === o.header);
  if (
    sheets.length > 1 &&
    sheets[o.sheet - 1] &&
    (!title ||
      !title.cells.some((c) => c.text) ||
      title.cells.some((c) => c.issue))
  ) {
    return {
      sheets,
      sheet: sheets[o.sheet - 1],
      headers: [],
      suggested: [],
      lines: [],
    };
  }
  if (
    !sheets[o.sheet - 1] ||
    !title ||
    !title.cells.some((c) => c.text) ||
    title.cells.some((c) => c.issue) ||
    title.cells.length > 128
  )
    throw Error("제목 행 또는 시트가 올바르지 않습니다.");
  const headers = title.cells.map((c) => c.text);
  return {
    sheets,
    sheet: sheets[o.sheet - 1],
    headers,
    suggested: headers.map(recommend),
    lines: lines.filter((x) => x.line >= o.start),
  };
}
