"""Gemini가 모은 관세청 결정 사례를 엔진 자료로 넣기 (Claude, 12/1).
사용:  python scripts/hs_engine/import_clip_cases.py <받은 파일.json 또는 .jsonl> <코드표 hsk.json> [--used used_rrdc.txt]
하는 일
  1) 검사: 결정번호 · 10자리 코드 · 2026 코드표에 있는지 · 23종 · 짧은 이름 길이 · 이미 쓴 결정번호와 겹침
  2) 결정번호로 나눠 70%는 개발용(clip_cases.json에 더해 화면 근거로 바로 씀), 30%는 시험용(sealed/에 따로 저장, 열어 보지 않음)
     나누는 기준은 결정번호의 md5라서 누가 언제 돌려도 같은 결과 (사람이 고르지 않음)
  3) 검사 결과만 출력한다 (시험용 내용은 출력하지 않음)"""
import hashlib, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
KINDS = ["카탈로그", "리플릿", "포스터", "현수막", "스티커", "에코백", "텀블러", "머그", "볼펜", "키링", "부채", "종이 쇼핑백", "선물상자",
         "빈 포장 용기", "펄프 트레이", "플라스틱 뚜껑", "이쑤시개", "나무젓가락", "냅킨", "집게", "앞치마", "테이블보", "진열대"]


def load(path):
    text = open(path, encoding="utf-8-sig").read().strip()
    return json.loads(text) if text.startswith("[") else [json.loads(l) for l in text.splitlines() if l.strip()]


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    rows, codes = load(sys.argv[1]), {x["c"] for x in json.load(open(sys.argv[2], encoding="utf-8")) if len(x["c"]) == 10}
    used = set()
    if "--used" in sys.argv:
        used = set(open(sys.argv[sys.argv.index("--used") + 1], encoding="utf-8").read().split())
    cases_path = os.path.join(HERE, "clip_cases.json")
    cases = json.load(open(cases_path, encoding="utf-8")) if os.path.exists(cases_path) else []
    used |= {c["rrdc"] for c in cases}
    good, bad, seen = [], [], set()
    for i, r in enumerate(rows, 1):
        rr = re.sub(r"\D", "", str(r.get("rrdc_no", "")))
        code = re.sub(r"\D", "", str(r.get("expected_hsk10", "")))
        why = []
        if not rr: why.append("결정번호 없음")
        if rr in seen: why.append("파일 안 중복")
        if rr in used: why.append("이미 쓴 결정번호")
        if len(code) != 10: why.append("코드가 10자리가 아님")
        elif code not in codes: why.append("2026 코드표에 없는 코드")
        if r.get("category") not in KINDS: why.append("23종 밖 품목")
        sn = str(r.get("short_name", "")).strip()
        if not (2 <= len(sn) <= 10) or re.search(r"[A-Za-z]{3,}|\d{3,}", sn): why.append("짧은 이름 규칙 위반")
        if not str(r.get("long_name", "")).strip(): why.append("긴 이름 없음")
        if why:
            bad.append((i, rr, why)); continue
        seen.add(rr); good.append({**r, "rrdc_no": rr, "expected_hsk10": code})
    dev = [r for r in good if int(hashlib.md5(r["rrdc_no"].encode()).hexdigest(), 16) % 10 >= 3]
    test = [r for r in good if r not in dev]
    for r in dev:
        cases.append({"rrdc": r["rrdc_no"], "name": r["long_name"].strip(), "material": str(r.get("material", "")).strip(),
                      "hsk10": r["expected_hsk10"], "date": str(r.get("decided_on", "")), "category": r["category"],
                      "short_name": r["short_name"].strip()})
    cases.sort(key=lambda c: c["hsk10"])
    json.dump(cases, open(cases_path, "w", encoding="utf-8"), ensure_ascii=False)
    os.makedirs(os.path.join(HERE, "sealed"), exist_ok=True)
    tp = os.path.join(HERE, "sealed", f"clip_test_{hashlib.md5(sys.argv[1].encode()).hexdigest()[:8]}.json")
    json.dump(test, open(tp, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"받은 {len(rows)}건 → 통과 {len(good)} (개발용 {len(dev)}건은 clip_cases.json에 추가, 시험용 {len(test)}건은 {os.path.relpath(tp, HERE)})")
    print(f"빠진 {len(bad)}건")
    for i, rr, why in bad[:50]:
        print(f"  {i}번째 ({rr or '번호 없음'}): {', '.join(why)}")


if __name__ == "__main__":
    main()
