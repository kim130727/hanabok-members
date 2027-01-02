import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook


class CheckSheet(unittest.TestCase):
    def run_check(self, rows, *args):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "test.xlsx"
            book = Workbook()
            for row in rows:
                book.active.append(row)
            book.save(path)
            original = path.read_bytes()
            script = Path(__file__).resolve().parents[1] / "scripts" / "external_members_check.py"
            result = subprocess.run([sys.executable, "-X", "utf8", script, path, *args],
                                    capture_output=True, encoding="utf8")
            self.assertEqual(path.read_bytes(), original)
            self.assertNotIn("PRIVATE", result.stdout + result.stderr)
            return result

    def test_members(self):
        result = self.run_check([["제목"], ["성도 ID", "이름"], ["001", "PRIVATE"],
                                 ["001", None], ["1", "=1+1"]], "--header", "2")
        self.assertEqual(result.returncode, 0)
        for label in ["중복 ID에 속한 행 2", "이름 빈칸 1", "이름 수식·오류 1"]:
            self.assertIn(label, result.stdout)

    def test_history(self):
        result = self.run_check([["성도ID", "기록ID", "PRIVATE"], ["01", "1", "PRIVATE"],
                                 ["01", "2", "PRIVATE"]], "--history")
        self.assertEqual(result.returncode, 0)
        self.assertIn("중복 ID에 속한 행 0", result.stdout)
        self.assertIn("[3]", result.stdout)

    def test_ambiguous(self):
        result = self.run_check([["이름", "성명"], ["PRIVATE", "PRIVATE"]])
        self.assertEqual(result.returncode, 2)


if __name__ == "__main__":
    unittest.main()
