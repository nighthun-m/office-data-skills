"""定位 JSONL 中的字段缺失、空值、类型漂移和解析错误。报告不回显原始值。"""
import argparse
import json
from collections import Counter
from pathlib import Path


def lookup(obj, path):
    for part in path:
        if isinstance(obj, dict):
            if part not in obj:
                return "missing"
            obj = obj[part]
        elif isinstance(obj, list) and part.isascii() and part.isdigit():
            if len(part) > 10 or int(part) >= len(obj):
                return "index_out_of_range"
            obj = obj[int(part)]
        else:
            return "parent_type_error"
    if obj is None:
        return "null"
    if isinstance(obj, str) and not obj.strip():
        return "blank"
    return "type:" + type(obj).__name__


def reject(value):
    raise ValueError("非法数字")


def unique(pairs):
    data = dict(pairs)
    if len(data) != len(pairs):
        raise ValueError("重复键")
    return data


def audit(file, fields):
    if len(set(fields)) != len(fields) or not fields or any("" in k.split(".") for k in fields):
        raise ValueError("字段路径不能为空或重复")
    paths = {k: k.split(".") for k in fields}
    stats = {k: Counter() for k in fields}
    samples = {k: {} for k in fields}
    lines = bad = 0
    errors = []
    for lines, line in enumerate(file, start=1):
        try:
            event = json.loads(line, parse_constant=reject, object_pairs_hook=unique)
        except (ValueError, RecursionError):
            bad += 1
            if len(errors) < 5:
                errors.append(lines)
            continue
        for key, path in paths.items():
            status = lookup(event, path)
            stats[key][status] += 1
            refs = samples[key].setdefault(status, [])
            if len(refs) < 5:
                refs.append(lines)
    return {"lines": lines, "invalid": bad, "invalid_examples": errors,
            "fields": stats, "example_lines": samples}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("input")
    p.add_argument("fields", nargs="+")
    p.add_argument("--out", required=True)
    a = p.parse_args()
    try:
        with Path(a.input).open(encoding="utf-8-sig") as f:
            result = audit(f, a.fields)
        with Path(a.out).open("x", encoding="utf-8") as f:
            json.dump(result, f, indent=2, ensure_ascii=False)
        print("总行数", result["lines"], "解析异常", result["invalid"])
    except (ValueError, OSError) as exc:
        p.error(str(exc))
