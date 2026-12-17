"""比较两个期间的 CSV，按维度汇总后解释净额和增减抵消。"""
import argparse
import csv
import re
from pathlib import Path


def cents(text):
    raw = text.strip()
    if not re.fullmatch(r"-?(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]{1,2})?", raw):
        raise ValueError("金额精度或格式异常")
    whole, _, fraction = raw.lstrip("-").replace(",", "").partition(".")
    value = int(whole) * 100 + int(fraction.ljust(2, "0"))
    return -value if raw.startswith("-") else value


def money(value):
    return ("-" if value < 0 else "") + f"{abs(value)//100}.{abs(value)%100:02d}"


def totals(path, group, amount):
    result = {}
    with Path(path).open(encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f, strict=True)
        fields = reader.fieldnames or []
        if group == amount or any(fields.count(k) != 1 for k in (group, amount)):
            raise ValueError(f"{path} 分组列和金额列必须存在且唯一")
        for row in reader:
            key = (row[group] or "").strip()
            if not key or None in row or None in row.values():
                raise ValueError(f"{path} 第 {reader.line_num} 行分组或字段数异常")
            try:
                result[key] = result.get(key, 0) + cents(row[amount])
            except ValueError as exc:
                raise ValueError(f"{path} 第 {reader.line_num} 行金额异常") from exc
    if not result:
        raise ValueError("空表可能意味着导出失败，请核对")
    return result


def compare(before, after):
    lines = []
    for name in sorted(before.keys() | after.keys()):
        a, b = before.get(name, 0), after.get(name, 0)
        state = "本期新增" if name not in before else "本期未出现" if name not in after else "持续"
        lines.append((name, state, a, b, b-a))
    return sorted(lines, key=lambda r: -abs(r[4]))


def report(old, new, group, amount, out):
    rows = compare(totals(old, group, amount), totals(new, group, amount))
    sums = [sum(row[i] for row in rows) for i in (2, 3, 4)]
    plus = sum(max(0, row[4]) for row in rows)
    minus = sum(min(0, row[4]) for row in rows)
    if plus + minus != sums[1] - sums[0]:
        raise ArithmeticError("总额未对平")
    with Path(out).open("x", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["分组", "出现情况", "上期", "本期", "变动"])
        for key, state, a, b, diff in rows:
            writer.writerow([key, state, money(a), money(b), money(diff)])
    return dict(zip(["上期", "本期", "净变动", "增加合计", "减少合计"], map(money, sums+[plus, minus])))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old")
    parser.add_argument("new")
    for key in ("group", "amount", "out"):
        parser.add_argument("--"+key, required=True)
    try:
        print(report(**vars(parser.parse_args())))
    except (ValueError, OSError, csv.Error) as exc:
        parser.error(str(exc))
