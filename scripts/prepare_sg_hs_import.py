"""Prepare a private transaction for the team's Singapore HS catalogue.

python scripts/prepare_sg_hs_import.py --output <private-directory>/import.sql
Apply the generated file to the same private team database. It contains licensed descriptions.
"""
import argparse
from datetime import date
import hashlib
import json
from pathlib import Path
import re


def prepare(data):
    rows = data["rows"]
    if not rows or len(rows) != data["row_count"] or not re.fullmatch(r"[0-9a-f]{64}", data["sha256"]):
        raise ValueError("Invalid catalogue count or workbook checksum")
    date.fromisoformat(data["checked_on"])
    metadata = {key: data[key] for key in ("source_name", "source_url", "file_name", "checked_on", "sha256", "row_count")}
    if not all(isinstance(metadata[key], str) and metadata[key].strip() for key in ("source_name", "file_name")) or not metadata["source_url"].startswith("https://"):
        raise ValueError("Invalid source metadata")
    groups = {}
    seen = set()
    for row in rows:
        code = row["code"]
        if not re.fullmatch(r"[0-9]{8}", code) or code in seen or not isinstance(row["description"], str) or not row["description"].strip() or not isinstance(row["unit"], str):
            raise ValueError("Invalid or duplicate catalogue entry")
        seen.add(code)
        groups.setdefault(code[:6], []).append({key: row[key] for key in ("code", "description", "unit")})
    encode = lambda obj: json.dumps(obj, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    for entries in groups.values():
        entries.sort(key=lambda row: row["code"])
    # Include the content hash, so in-flight readers can complete against their original revision.
    version = hashlib.sha256(encode(groups).encode("utf-8")).hexdigest()
    metadata.update(version=version, prefixes={code: len(items) for code, items in groups.items()})
    records = [(f"hs:{version}:{prefix}", entries) for prefix, entries in sorted(groups.items())]
    records.append(("hs:metadata", metadata))
    def literal(value):
        return "'" + value.replace("'", "''") + "'"
    values = ",\n".join(f"('sg',{literal(key)},{literal(encode(obj))}::jsonb)" for key, obj in records)
    sql = ("begin;\nset local standard_conforming_strings = on;\n"
           "insert into public.regulation_reference_data(country_code,reference_key,payload) values\n"
           + values + "\non conflict (country_code, reference_key) do update set payload=excluded.payload;\ncommit;\n")
    return sql, len(rows), len(groups)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=Path(__file__).resolve().parents[1] / "private_data/sg_hs/sg_hs_codes.json")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    sql, count, prefixes = prepare(json.loads(args.input.read_text(encoding="utf-8")))
    with args.output.open("x", encoding="utf-8", newline="\n") as file:
        file.write(sql)
    print(f"Prepared {count} rows in {prefixes} prefix groups.")
