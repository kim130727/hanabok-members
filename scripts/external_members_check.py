"""Read-only preflight for a member or history sheet. Requires openpyxl 3.1."""
import argparse
from collections import Counter

from openpyxl import load_workbook


FIELDS = {
    "ID": ("ID", "성도ID", "교인ID"),
    "이름": ("이름", "성명", "성도명"),
    "교적번호": ("교적번호", "교인번호"),
    "휴대폰": ("휴대폰", "휴대전화", "핸드폰"),
    "생년월일": ("생년월일",),
    "직분": ("직분",),
    "상태": ("교적상태", "교인상태", "성도상태"),
    "구역": ("구역", "목장"),
    "부서": ("부서",),
    "신앙세대주": ("신앙세대주",),
    "관계": ("세대주와의관계", "신앙세대주와의관계"),
}
HISTORY = {
    "성도ID": ("성도ID", "교인ID"),
    "기록ID": ("기록ID", "이력ID"),
    "일자": ("일자", "날짜", "출석일", "심방일", "상담일", "수료일"),
    "모임": ("모임", "예배명", "모임명"),
    "출석상태": ("출석상태", "출결"),
    "작성자": ("작성자", "작성자ID"),
    "담당자": ("담당자", "담당자ID"),
    "공개범위": ("공개범위", "열람권한"),
    "과정명": ("과정명", "교육명", "양육과정"),
    "수료상태": ("수료상태", "이수상태"),
}


def clean(value):
    return "" if value is None else str(value).strip()


def inspect_sheet(sheet, header, history=False):
    fields = HISTORY if history else FIELDS
    aliases = {alias.casefold(): key for key, names in fields.items() for alias in names}
    rows = sheet.iter_rows(min_row=header)
    columns = {}
    unknown = []
    for index, cell in enumerate(next(rows, ())):
        label = "".join(clean(cell.value).split()).casefold()
        field = aliases.get(label)
        if field in columns:
            raise ValueError("중복 열")
        if field:
            columns[field] = index
        elif label:
            unknown.append(index + 1)
    if not columns or (not history and "이름" not in columns):
        raise ValueError("필수 열 없음")

    counts = Counter()
    ids = Counter()
    for row in rows:
        if not any(clean(cell.value) for cell in row):
            continue
        counts["자료행"] += 1
        for key, index in columns.items():
            cell = row[index]
            value = clean(cell.value)
            if cell.data_type in ("f", "e"):
                counts[key + " 수식·오류"] += 1
            elif not value:
                counts[key + " 빈칸"] += 1
            elif key in ("ID", "기록ID"):
                ids[value] += 1
                if cell.data_type != "s":
                    counts["ID 비문자형"] += 1
    if "ID" in columns or "기록ID" in columns:
        counts["중복 ID에 속한 행"] = sum(n for n in ids.values() if n > 1)
    return list(columns), unknown, dict(counts)


def main():
    parser = argparse.ArgumentParser(description="타프로그램에서 내보낸 XLSX 한 시트의 열과 건수만 점검합니다.")
    parser.add_argument("--history", action="store_true", help="이력용 열 이름을 사용합니다.")
    parser.add_argument("file")
    parser.add_argument("--sheet", type=int, default=1, help="시트 순번 (1부터)")
    parser.add_argument("--header", type=int, default=1, help="제목 행 번호 (1부터)")
    args = parser.parse_args()
    if min(args.sheet, args.header) < 1:
        parser.error("시트와 행 번호는 1 이상이어야 합니다.")
    try:
        book = load_workbook(args.file, read_only=True, data_only=False, keep_links=False)
        try:
            fields, unknown, counts = inspect_sheet(book.worksheets[args.sheet - 1], args.header, args.history)
        finally:
            book.close()
    except Exception:
        parser.exit(2, "점검 실패. 파일 형식, 시트·제목 행, 필수 열 및 중복 열을 확인하세요.\n")
    print("인식한 항목", ", ".join(fields))
    print("미인식 열 번호", unknown)
    if ("성도ID" if args.history else "ID") not in fields:
        print("원본 ID 열 없음. 재이관 및 관계 연결 기준을 먼저 확인하세요.")
    print("자료행", counts.get("자료행", 0))
    for key, count in counts.items():
        if key != "자료행":
            print(key, count)


if __name__ == "__main__":
    main()
