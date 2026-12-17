"""只使用虚构测试数据。执行方式为 python -m unittest discover -s tests。"""
import csv
import json
import subprocess
import sys
import unittest
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape


SKILLS = Path(__file__).resolve().parents[1] / "skills"


def fixture(path, pairs):
    # 生成单工作表测试夹具，单号和金额为文本。
    rows = []
    for index, (key, value) in enumerate([("订单", "金额"), *pairs], 1):
        cells = "".join(f'<c r="{col}{index}" t="inlineStr"><is><t>{escape(v)}</t></is></c>'
                        for col, v in [("A", key), ("B", value)])
        rows.append(f'<row r="{index}">{cells}</row>')
    with zipfile.ZipFile(path, "w") as f:
        f.writestr("xl/workbook.xml", '<workbook><sheets><sheet name="样例" r:id="rId1"/></sheets></workbook>')
        f.writestr("xl/_rels/workbook.xml.rels", '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
        f.writestr("xl/worksheets/sheet1.xml", '<worksheet><sheetData>'+''.join(rows)+'</sheetData></worksheet>')


class OfficeTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.folder = Path(directory.name)

    def source(self, name, data, enc="utf-8"):
        (self.folder / name).write_text(data, encoding=enc)

    def call(self, skill, script, *args, success=True):
        executor = ["node"] if script.endswith(".cjs") else [sys.executable, "-X", "utf8"]
        result = subprocess.run([*executor, str(SKILLS / skill / "scripts" / script), *args],
                                cwd=self.folder, capture_output=True, encoding="utf-8")
        self.assertEqual(result.returncode == 0, success, result.stderr)
        return result.stdout

    def csv(self):
        with (self.folder / "result.csv").open(encoding="utf-8-sig", newline="") as f:
            return list(csv.reader(f))

    def merge(self, *args, success=True):
        self.call("csv-batch-merge", "merge.py", "a.csv", "b.csv", "--out", "result.csv", *args, success=success)

    def test_merge(self):
        self.source("a.csv", '编号,备注\n001,"两行\n备注"\n002,正常\n')
        self.source("b.csv", '备注,编号\n"甲,乙",003\n')
        self.merge()
        self.assertEqual(self.csv()[2:], [["002", "正常", "a.csv", "4"], ["003", "甲,乙", "b.csv", "2"]])
        self.merge(success=False)
        self.assertEqual(len(self.csv()), 4)

    def test_schema(self):
        self.source("a.csv", "编码,归属\n01,甲\n", "gb18030")
        for data in ["编码,金额\n01,0", "编码,编码\n01,0", "编码,归属\n01"]:
            self.source("b.csv", data, "gb18030")
            self.merge("--encoding", "gb18030", success=False)
            self.assertFalse((self.folder / "result.csv").exists())
        self.source("b.csv", "归属,编码\n乙,02", "gb18030")
        self.merge("--encoding", "gb18030")
        self.assertEqual(self.csv()[-1][:2], ["02", "乙"])

    def variance(self, success=True):
        return self.call("monthly-variance", "variance.py", "a.csv", "b.csv", "--group", "部门",
                         "--amount", "金额", "--out", "result.csv", success=success)

    def test_offsets(self):
        self.source("a.csv", '部门,金额\n甲,"1,000.10"\n甲,-0.10\n乙,130\n')
        self.source("b.csv", "部门,金额\n甲,1030\n丙,100\n")
        summary = self.variance()
        self.assertIn("'净变动': '0.00'", summary)
        self.assertIn("'增加合计': '130.00'", summary)
        self.assertEqual(self.csv()[1], ["乙", "本期未出现", "130.00", "0.00", "-130.00"])
        self.assertEqual(self.csv()[2][1], "本期新增")

    def test_invalid_amount(self):
        self.source("a.csv", "部门,金额\n甲,10")
        for value in ["", "0.123", "NaN", "1.1.1", "=2+1"]:
            self.source("b.csv", "部门,金额\n甲,"+value)
            self.variance(success=False)
        self.assertFalse((self.folder / "result.csv").exists())

    def test_audit(self):
        sample = ['{"x":[0],"s":"private-demo"}', '{"x":[false]}', '{"x":[]}', '{}',
                  '{"x":null}', '{"x":[null]}', '{"x":[" "]}', '{"x":NaN}', '{"x":1,"x":2}', '']
        self.source("rows.jsonl", "\n".join(sample * 100)+"\n")
        self.call("jsonl-field-audit", "audit.py", "rows.jsonl", "x.0", "s", "--out", "report.json")
        raw = (self.folder / "report.json").read_text(encoding="utf-8")
        self.assertNotIn("private-demo", raw)
        report = json.loads(raw)
        self.assertEqual((report["lines"], report["invalid"]), (1000, 300))
        self.assertEqual(report["fields"]["x.0"]["index_out_of_range"], 100)
        self.assertEqual(report["fields"]["x.0"]["type:bool"], 100)
        self.assertEqual(sum(report["fields"]["x.0"].values()), 700)
        self.assertEqual(len(report["invalid_examples"]), 5)

    def test_reconcile(self):
        fixture(self.folder / "a.xlsx", [("001", "0.30"), ("002", "5.00")])
        fixture(self.folder / "b.xlsx", [("001", "0.1"), ("001", "0.2"), ("003", "3.00")])
        args = ["excel-settlement-check", "check.cjs", "run", "a.xlsx", "b.xlsx", "1", "2", "1", "2", "diff.xlsx"]
        info = json.loads(self.call(*args))
        self.assertEqual((info["orders"], info["issues"], info["delta"]), (3, 3, "-2.00"))
        self.assertEqual(info["stats"]["多行待核"], 1)
        self.call(*args, success=False)
        self.assertEqual(json.loads(self.call(*args[:2], "inspect", "diff.xlsx"))["records"], 3)

