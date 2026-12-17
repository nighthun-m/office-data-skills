"""按列名对齐 CSV。写入前完整验证，原样保留业务字段。"""
import argparse
import csv
from pathlib import Path
from tempfile import TemporaryFile
from shutil import copyfileobj


def merge(files, dest, encoding="utf-8-sig"):
    files = [Path(p).resolve(strict=True) for p in files]
    if len(files) < 2 or len(set(files)) != len(files):
        raise ValueError("请传入至少两个不同的文件")
    if len({p.name.casefold() for p in files}) != len(files):
        raise ValueError("文件同名会导致来源不明，请先在副本中区分名称")
    columns = None
    total = 0
    with TemporaryFile(mode="w+", encoding="utf-8", newline="") as tmp:
        out = csv.writer(tmp)
        for path in files:
            with path.open(encoding=encoding, newline="") as f:
                rows = csv.reader(f, strict=True)
                names = [x.strip() for x in next(rows, [])]
                if not names or not all(names) or len(set(names)) != len(names):
                    raise ValueError(f"{path.name} 表头缺失或重复")
                if columns is None:
                    columns = names
                    if set(names) & {"_source", "_line"}:
                        raise ValueError("_source 和 _line 为保留列名")
                    out.writerow(columns + ["_source", "_line"])
                if set(columns) != set(names):
                    raise ValueError(f"{path.name} 列不一致，缺少 {set(columns)-set(names)}，多出 {set(names)-set(columns)}")
                order = [names.index(c) for c in columns]
                while True:
                    start = rows.line_num + 1
                    row = next(rows, None)
                    if row is None:
                        break
                    if not row:
                        continue
                    if len(row) != len(names):
                        raise ValueError(f"{path.name} 第 {start} 行列数错误")
                    out.writerow([row[i] for i in order] + [path.name, start])
                    total += 1
        tmp.seek(0)
        with Path(dest).open("x", encoding="utf-8-sig", newline="") as target:
            copyfileobj(tmp, target)
    return total


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", nargs="+")
    parser.add_argument("--out", required=True)
    parser.add_argument("--encoding", choices=["utf-8-sig", "gb18030"], default="utf-8-sig")
    args = parser.parse_args()
    try:
        print("已合并记录数", merge(args.files, args.out, args.encoding))
    except (ValueError, OSError, csv.Error) as exc:
        parser.error(str(exc))
