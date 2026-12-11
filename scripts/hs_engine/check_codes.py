#!/usr/bin/env python3
"""HS 코드표가 바뀌었을 때(예: 2027-01-01 HS 2027 개정) 엔진 규칙과 사례가 새 표와 맞는지 점검한다 (Claude, 12/8).

엔진 규칙(hs_engine.py · hs_dict.py · hs_engine_cli.py)에는 호 · 소호 · 10자리 앞자리가 직접 적혀 있다.
코드표가 바뀌면 그 앞자리로 시작하는 코드가 없어질 수 있고, 그러면 엔진이 조용히 다른 후보를 낸다.
이 점검은 아무것도 고치지 않는다. 없어진 앞자리와 옛 코드가 된 사례를 알려 줄 뿐이다.

쓰는 법 (저장소 루트에서):
  python scripts/hs_engine/check_codes.py                 # 로컬 DB에서 지금 쓰는 판 (HS_REFRESH_DATABASE_URL 필요)
  python scripts/hs_engine/check_codes.py 새코드표.json    # [{"c": "코드", "k": "품명"}...] 파일로 미리 점검
끝날 때: 문제가 없으면 0, 하나라도 있으면 1을 돌려준다.
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
RULE_FILES = ["hs_engine.py", "hs_dict.py", "hs_engine_cli.py"]
# 따옴표 안이 숫자뿐인 4~10자리 = 규칙에 적힌 호 · 소호 · 10자리 앞자리 (2자리 류는 개정으로 없어지지 않아 보지 않는다)
LITERAL = re.compile(r"""["'](\d{4,10})["']""")


def load_codes(path):
    with open(path, encoding="utf-8") as f:
        return sorted({str(x["c"]) for x in json.load(f) if len(str(x["c"])) == 10})


def rule_prefixes():
    found = {}
    for name in RULE_FILES:
        with open(os.path.join(HERE, name), encoding="utf-8") as f:
            for no, line in enumerate(f, 1):
                if line.lstrip().startswith("#"):
                    continue
                if "endswith(" in line:  # 코드 끝자리 비교(예: "9000")는 앞자리 규칙이 아니다
                    continue
                for lit in LITERAL.findall(line.split(" #")[0]):
                    found.setdefault(lit, []).append(f"{name}:{no}")
    return found


def main():
    if len(sys.argv) > 1:
        version, path = "파일", sys.argv[1]
    else:
        sys.path.insert(0, HERE)
        import hs_engine_cli
        version, path = hs_engine_cli.codes_file()
    codes = load_codes(path)
    has = lambda prefix: any(c.startswith(prefix) for c in codes)
    missing = {p: where for p, where in sorted(rule_prefixes().items()) if not has(p)}
    try:
        with open(os.path.join(HERE, "clip_cases.json"), encoding="utf-8") as f:
            cases = json.load(f)
    except OSError:
        cases = []
    known = set(codes)
    old_cases = [c for c in cases if c["hsk10"] not in known]
    print(f"코드표: {version} · 10자리 {len(codes)}개")
    print(f"규칙에 적힌 앞자리 {len(rule_prefixes())}개 중 새 표에 없는 것: {len(missing)}개")
    for p, where in missing.items():
        print(f"  {p}  ← {', '.join(where[:3])}{' …' if len(where) > 3 else ''}")
    print(f"관세청 사례 {len(cases)}건 중 새 표에 없는 코드로 결정된 것: {len(old_cases)}건 (근거 표에 '옛 코드'로만 보임)")
    for c in old_cases[:20]:
        print(f"  {c['hsk10']}  {c['name'][:40]}")
    if len(old_cases) > 20:
        print(f"  … 외 {len(old_cases) - 20}건")
    if missing:
        print("\n할 일: 위 앞자리를 쓰는 규칙을 새 표의 코드로 고친 뒤 다시 돌려 주세요. 확정해 둔 물품은 화면 목록에 '재검토 필요'로 뜹니다.")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
