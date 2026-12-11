"""Prepare the 2026 CN labels from Statistics Denmark's two English workbooks.
Usage: python scripts/prepare_fr_cn_import.py official.xlsx explanatory.xlsx output.sql
Both workbooks are published at https://www.dst.dk/en/Indberet/oplysningssider/intrastat/udenrigsoekonomi
"""
import argparse
import json
import re
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[1]
REGULATIONS = ROOT / "src/features/regulations"


def labels(path):
    workbook = load_workbook(path, read_only=True, data_only=True)
    try:
        result = {}
        for _, raw_code, name, *_ in workbook.active.values:
            code = str(raw_code).replace(" ", "")
            if not re.fullmatch(r"[0-9]{8}", code):
                continue
            if code in result or not isinstance(name, str) or not name.strip():
                raise ValueError(f"Missing or duplicate label: {code}")
            result[code] = name.strip()
        return result
    finally:
        workbook.close()


def main():
    args = argparse.ArgumentParser(description=__doc__)
    for field in ("official", "explanatory", "sql"):
        args.add_argument(field, type=Path)
    inputs = args.parse_args()
    names, descriptions = labels(inputs.official), labels(inputs.explanatory)
    groups = re.findall(r'^  "(\d{4})": "([\d ]+)",', (REGULATIONS / "eu_cn_2026.ts").read_text(encoding="utf-8"), re.M)
    expected = {heading + suffix for heading, suffixes in groups for suffix in suffixes.split()}
    if not expected or names.keys() != expected or descriptions.keys() != expected:
        raise ValueError("Workbook code sets must both equal the reviewed 2026 CN edition")
    catalog = {}
    statements = []
    for heading, suffixes in groups:
        rows = []
        for suffix in sorted(suffixes.split()):
            code = heading + suffix
            rows.append({"code": code, "description": names[code], "detail": descriptions[code]})
        catalog[heading] = rows
        payload = json.dumps(rows, ensure_ascii=False)
        if "$cn$" in payload:
            raise ValueError("SQL delimiter collision")
        statements.append(f"('fr','cn_2026_en_{heading}',$cn${payload}$cn$::jsonb)")
    dest = REGULATIONS / "data/fr_cn_2026_en.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(catalog, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    inputs.sql.write_text("INSERT INTO public.regulation_reference_data (country_code, reference_key, payload) VALUES\n"
                          + ",\n".join(statements) + "\nON CONFLICT (country_code, reference_key) DO UPDATE SET payload = excluded.payload;\n",
                          encoding="utf-8", newline="\n")
    print(f"{len(names)} codes in {len(groups)} headings")


if __name__ == "__main__":
    main()
