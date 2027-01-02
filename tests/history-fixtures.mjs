// Reproduce H-05C's two groups, 200 families and 1,700 concurrent/historical assignments.
export const roster = (n) => "M" + String(n).padStart(4, "0");
export const csv = (header, rows) =>
  [header, ...rows.map((x) => x.join(","))].join("\n");
export function baseline() {
  const names = [],
    homes = [],
    seats = [];
  for (let n = 1; n <= 1000; n++) {
    const source = roster(n),
      head = n - ((n - 1) % 5);
    names.push([source, "합성" + n]);
    homes.push([
      "세대",
      "h" + n,
      source,
      "H" + head,
      roster(head),
      head === n ? "세대주" : n === head + 1 ? "배우자" : "자녀",
      "2024-01-01",
    ]);
    const seat = (org, role, end = "") =>
      seats.push(["소속", org + n, source, org, role, "2024-01-01", end]);
    seat(n <= 500 ? "A" : "B", "목원");
    if (n <= 400) seat("T", "구성원");
    if (n <= 200) seat("S", "교사");
    if (n <= 100) seat("F", "위원", "2026-01-01");
  }
  return {
    directory: csv("성도ID,이름", names),
    relations: [
      csv("유형,기록ID,성도ID,세대ID,세대주ID,관계,시작일", homes),
      csv(
        "유형,기록ID,조직ID,명칭,분류,시작일",
        ["A", "B", "T", "S", "F"].map((o, i) => [
          "조직",
          "org" + o,
          o,
          "단위" + o,
          ["목장", "목장", "사역팀", "부서", "위원회"][i],
          "2024-01-01",
        ]),
      ),
      csv("유형,기록ID,성도ID,조직ID,역할,시작일,종료일", seats),
    ],
  };
}
export function histories() {
  const days = [
    "2024-02-04",
    "2024-03-03",
    "2025-01-05",
    "2025-01-12",
    "2026-01-04",
  ];
  const records = [];
  for (let n = 1; n <= 1000; n++)
    for (const [i, date] of days.entries())
      for (const session of ["1", "2"]) {
        const state = ["PRESENT", "ABSENT", "LATE", "EXCUSED"][(n + i) % 4];
        records.push([
          "A" + records.length,
          roster(n),
          n <= 500 ? "A" : "B",
          date,
          n % 2 ? "P1" : "P2",
          i % 2 ? "모임" : "주일",
          session,
          state,
        ]);
      }
  const common = "기록ID,성도ID,조직ID,일자,담당자ID,";
  const study = Array.from({ length: 1000 }, (_, i) => [
    "E" + i,
    roster(i + 1),
    i < 500 ? "A" : "B",
    i % 2 ? "2025-03-01" : "2024-03-01",
    i % 2 ? "P1" : "P2",
    "C" + (i % 2),
    "과정" + (i % 2),
    String(1 + (i % 3)),
    i % 4 ? "COMPLETED" : "IN_PROGRESS",
  ]);
  const care = (kind, n, staff) =>
    csv(
      common + "공개범위,제목,본문" + (kind === "visit" ? ",심방유형" : ""),
      Array.from({ length: n }, (_, i) => {
        const id = kind + staff + i;
        return [
          id,
          roster(i + 1),
          "A",
          i % 2 ? "2025-04-02" : "2024-04-02",
          staff,
          ["ASSIGNED_ONLY", "PASTOR_ONLY", "MINISTRY_STAFF"][i % 3],
          "TAG" + id,
          "SYN" + id,
          ...(kind === "visit" ? ["방문"] : []),
        ];
      }),
    );
  return [
    ["attendance", "admin", csv(common + "모임,회차,상태", records)],
    ["education", "admin", csv(common + "과정코드,과정명,기수,상태", study)],
    ...["visit", "counsel"].flatMap((k) =>
      ["P1", "P2"].map((p) => [k, p, care(k, k === "visit" ? 150 : 100, p)]),
    ),
  ];
}
