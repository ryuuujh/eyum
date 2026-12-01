"""부속물품 HS 규칙 엔진 실행기 (Claude, 12/1).
stdin: {"name": "...", "material": "...", "use": "...", "numbers": "..."}
stdout 마지막 줄: {"ok": true, "result": {...}} 또는 {"ok": false, "error": "..."}
코드표는 로컬 DB의 지금 쓰는 판(hs_data_versions.is_active)에서 한 번 꺼내 .cache/에 둔다 (판이 바뀌면 새로 꺼냄).
유료 AI는 부르지 않는다."""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache")


def codes_file():
    import psycopg
    url = os.environ.get("HS_REFRESH_DATABASE_URL")
    if not url:
        raise RuntimeError("HS_REFRESH_DATABASE_URL is not set")
    with psycopg.connect(url) as conn:
        row = conn.execute("select id from public.hs_data_versions where is_active").fetchone()
        if not row:
            raise RuntimeError("No active HS data version")
        version = str(row[0])
        path = os.path.join(CACHE, f"hsk_{version}.json")
        if not os.path.exists(path):
            rows = conn.execute("select code, name_ko, name_en from public.hsk_codes where version_id = %s", (version,)).fetchall()
            os.makedirs(CACHE, exist_ok=True)
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump([{"c": c, "k": k, "e": e} for c, k, e in rows], f, ensure_ascii=False)
            os.replace(tmp, path)
    return version, path


def main():
    req = json.loads(sys.stdin.read() or "{}")
    inp = {k: str(req.get(k) or "").strip() for k in ("name", "material", "use", "numbers")}
    inp = {k: v for k, v in inp.items() if v}
    if not inp.get("name"):
        return {"candidates": [], "question": None, "held": False}
    version, path = codes_file()
    os.environ["HS_ENGINE_CODES"] = path
    sys.path.insert(0, HERE)
    import hs_engine
    d = hs_engine.decide(inp)
    out = []
    for i, code in enumerate(d.get("candidates", [])[:3]):
        labels = hs_engine.path_labels(code)
        # '기타'만 이어지는 줄은 위 단계 품명을 같이 보여 준다 (예: 볼펜 > 기타)
        named = [l for l in labels[1:] if l and l != "기타"] or labels[:1]
        short = [l[:40] + ("…" if len(l) > 40 else "") for l in named]
        if labels and labels[-1] == "기타" and short: short.append("기타")
        out.append({"hsk10": code, "hs6": code[:6], "rank": i + 1, "label": " > ".join(short[-2:])})
    return {"candidates": out, "primary": d.get("primary"), "held": bool(d.get("held")),
            "question": d.get("question"), "version_id": version}


if __name__ == "__main__":
    try:
        print(json.dumps({"ok": True, "result": main()}, ensure_ascii=False))
    except Exception as e:  # 화면은 엔진이 실패해도 코드표 검색 결과로 계속 보여 준다
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}, ensure_ascii=False))
