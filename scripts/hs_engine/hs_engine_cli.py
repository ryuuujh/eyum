"""부속물품 HS 규칙 엔진 실행기 (Claude, 12/1).
stdin: {"name": "...", "material": "...", "use": "...", "numbers": "..."}
stdout 마지막 줄: {"ok": true, "result": {...}} 또는 {"ok": false, "error": "..."}
코드표는 로컬 DB의 지금 쓰는 판(hs_data_versions.is_active)에서 한 번 꺼내 .cache/에 둔다 (판이 바뀌면 새로 꺼냄).
유료 AI는 부르지 않는다."""
import json, math, os, re, sys, unicodedata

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


# 엔진이 재질을 물을 때 화면에 보여 줄 "이 물품에 흔한 재질" (엔진 재질 사전이 알아듣는 낱말만)
BAG = ["면", "폴리에스테르", "부직포", "천연가죽", "합성피혁", "PVC"]
DRINK = ["플라스틱", "스테인리스", "유리", "도자기", "실리콘"]
MATERIAL_CHOICES = {
    "headwear": ["부직포", "면", "폴리에스테르", "플라스틱"], "ice_pack": ["냉매제", "플라스틱"], "cushioning": ["PE", "플라스틱"],
    "bag": BAG, "pouch": BAG, "shopping_bag": ["종이", "면", "부직포", "폴리에스테르", "PVC"],
    "tumbler": DRINK, "vacuum": ["스테인리스", "플라스틱"], "tableware": DRINK + ["목재"], "kitchen": DRINK + ["목재"],
    "bottle_pack": ["플라스틱", "유리", "알루미늄"],
    "keyring": ["아크릴", "플라스틱", "실리콘", "철강", "아연합금", "알루미늄", "가죽"],
    "print": ["종이", "플라스틱"], "label": ["종이", "플라스틱", "직물"], "postcard": ["종이"], "calendar": ["종이"],
    "box": ["종이", "골판지", "플라스틱", "아크릴", "목재"], "pack": ["종이", "플라스틱", "알루미늄", "유리"],
    "closure": ["플라스틱", "알루미늄", "유리", "실리콘"], "tray": ["펄프", "종이", "플라스틱", "아크릴", "목재"],
    "apron": ["면", "폴리에스테르", "부직포", "PVC"], "textile": ["면", "폴리에스테르", "부직포"], "table_linen": ["면", "폴리에스테르", "PVC"],
    "banner": ["PVC", "폴리에스테르"], "furniture": ["아크릴", "플라스틱", "목재", "철강", "알루미늄"], "misc": ["아크릴", "플라스틱", "철강", "목재"], "pen": ["플라스틱", "금속"],
    "badge": ["금속", "플라스틱", "아크릴"], "magnet": ["플라스틱", "고무", "금속"], "socks": ["면", "폴리에스테르", "나일론"],
    "scrubber": ["폴리에스테르", "스테인리스", "플라스틱"], "poly_bag": ["PE", "PP", "플라스틱"], "tshirt": ["면", "폴리에스테르"], "knife": ["스테인리스", "플라스틱", "목재"],
    "stationery": ["종이", "플라스틱"], "paper_tw": ["종이", "플라스틱"], "envelope": ["종이", "플라스틱"], "tape": ["플라스틱", "종이"],
    "case": ["플라스틱", "면", "폴리에스테르", "가죽", "종이"], "tag": ["종이", "플라스틱", "직물", "가죽"], "frame": ["목재", "플라스틱", "금속"],
    "glove": ["면", "폴리에스테르", "고무", "플라스틱"], "hanger": ["플라스틱", "철강", "목재"], "toothpick": ["목재", "대나무", "플라스틱"],
    "ornament": ["플라스틱", "금속", "도자기", "유리", "목재"], "scarf": ["면", "폴리에스테르", "니트"], "blanket": ["면", "폴리에스테르"],
    "fan": ["종이", "플라스틱", "대나무"], "cutlery": ["목재", "대나무", "스테인리스", "플라스틱"],
}


# 관세청 품목분류 결정 사례 (개발 자료에서 모은 결정번호 · 물품 이름 · 코드, 2026 HSK에 있는 코드만).
# 화면 근거로 "같은 코드로 결정된 비슷한 물품"과 "같은 물품인데 다른 코드로 결정된 사례"를 보여 준다.
def load_cases():
    try:
        with open(os.path.join(HERE, "clip_cases.json"), encoding="utf-8") as f:
            return json.load(f)
    except OSError:
        return []


def item_words(d):
    """엔진이 알아본 물품 낱말과 그 비슷한 말 (예: 키링 → 키링, 열쇠고리)"""
    ws = []
    for n in (d.get("facts") or {}).get("nouns", [])[:1]:
        ws += [n[2]] + list(n[4] or [])
    return [w for w in dict.fromkeys(ws) if w and len(w) >= 2]


def _grams(name, mat=""):
    """이름 · 재질을 낱말과 두 글자 조각으로 나눈다 (비슷한 사례 찾기용)"""
    text = re.sub(r"[^\w가-힣]", " ", unicodedata.normalize("NFKC", f"{name} {mat or ''}").lower())
    g = {}
    for w in text.split():
        g["w:" + w] = g.get("w:" + w, 0) + 2
        for i in range(len(w) - 1):
            g["b:" + w[i:i + 2]] = g.get("b:" + w[i:i + 2], 0) + 1
    return g


SIMILAR_MIN = 0.4  # 처음 보는 29건(12/7)으로 고른 값: 이보다 낮으면 엉뚱한 후보만 늘어난다


def similar_case(cases, inp, taken, active):
    """12/7 채채: 규칙에 없는 물품도 잡도록, 적은 이름 · 재질과 글자가 가장 닮은 관세청 사례의 코드를 후보 하나로 더한다.
    이미 후보에 있는 코드 · 지금 코드표에 없는 코드는 건너뛴다. 유료 AI를 쓰지 않는 글자 비교(TF-IDF)다."""
    if not cases:
        return None
    docs = [_grams(c["name"], c.get("material")) for c in cases]
    df = {}
    for d in docs:
        for k in d:
            df[k] = df.get(k, 0) + 1
    n = len(cases)
    def vec(g):
        v = {k: x * math.log((n + 1) / (df.get(k, 0) + 0.5)) for k, x in g.items()}
        size = math.sqrt(sum(x * x for x in v.values())) or 1
        return {k: x / size for k, x in v.items()}
    q = vec(_grams(inp.get("name", ""), inp.get("material")))
    sims = sorted(((sum(x * dv.get(k, 0) for k, x in q.items()), c) for dv, c in ((vec(d), c) for d, c in zip(docs, cases))),
                  key=lambda x: -x[0])[:5]
    for score, c in sims:
        if score >= SIMILAR_MIN and c["hsk10"] not in taken and c["hsk10"] in active:
            same = [case_view(x) for s2, x in sims if x["hsk10"] == c["hsk10"] and s2 >= SIMILAR_MIN]
            return {"hsk10": c["hsk10"], "examples": same[:2], "score": round(score, 2)}
    return None


def case_view(c):
    return {"rrdc": c["rrdc"], "name": c["name"], "hsk10": c["hsk10"], "date": c.get("date", "")}


def similar_cases(cases, words, code, mat):
    """같은 10자리로 결정된 사례 중 물품 낱말 · 재질이 겹치는 것 먼저 (최대 2개)"""
    same = [c for c in cases if c["hsk10"] == code]
    def score(c):
        return (2 * any(w in c["name"] for w in words)) + (1 if mat and mat in (c["name"] + c.get("material", "")) else 0)
    same = [c for c in sorted(sorted(same, key=lambda c: c.get("date", ""), reverse=True), key=lambda c: -score(c)) if score(c) >= 2]
    return [case_view(c) for c in same[:2]]


def heading_name(hs_engine, code):
    labels = hs_engine.path_labels(code)
    h = labels[0] if labels else ""
    for sep in ("(", "와 제", "과 제"):  # "플라스틱으로 만든 그 밖의 제품과 제3901호부터…" → 앞부분만
        if sep in h[4:]:
            h = h[:h.index(sep, 4)]
    return h[:24] + ("…" if len(h) > 24 else "")


def shared_why(hs_engine, d, primary, spread, alternatives, item_cases, noun):
    """후보 전체에 공통인 판단 순서 (화면 위쪽 '엔진이 이렇게 골랐어요'에 한 번만 보여 줌)"""
    lines = []
    mats = [m[1] for m in (d.get("facts") or {}).get("mats", [])]
    if noun:
        lines.append(f"물품 종류: {noun}")
    if spread:
        lines.append("재질 모름: 흔한 재질별로 한 줄씩 표시, 재질을 고르면 하나로 좁혀짐")
    elif mats and primary:
        lines.append(f"재질: {mats[0]} (제{primary[:2]}류 {primary[:4]}호 {heading_name(hs_engine, primary)})")
        others = [f"{a['material']} {a['hs4']}" for a in alternatives if a["hs4"] != primary[:4]]
        if others:
            lines.append("재질이 다르면: " + " · ".join(others[:4]))
    if primary and item_cases:
        top = item_cases[0]
        if top["hsk10"][:4] != primary[:4] and top["count"] >= 2:
            lines.append(f"주의: 관세청 결정 사례는 {top['hsk10'][:4]}호가 가장 많음({top['count']}건), 아래 사례와 비교 필요")
    return lines


def note_of(code):
    return "이 호에 따로 적힌 품목명이 없어 '기타'" if code.endswith("9000") else None


def material_alternatives(hs_engine, inp, kind):
    """같은 이름에 재질만 바꿔 다시 돌려, 재질에 따라 호가 어떻게 바뀌는지 보여 준다"""
    out, seen = [], set()
    for m in MATERIAL_CHOICES.get(kind, [])[:7]:
        try:
            r = hs_engine.decide({**inp, "material": m})
        except Exception:
            continue
        p = r.get("primary") or (r.get("candidates") or [None])[0]
        if p and p[:4] not in seen:
            seen.add(p[:4])
            out.append({"material": m, "hs4": p[:4], "hsk10": p})
    return out


# 품목마다 코드를 가르는 질문 하나와 버튼 (12/1). 버튼 = 엔진 입력에 더할 값
KIND_QUESTIONS = {
    "headwear": ("모자 재질이 무엇인가요?", [
        ("부직포 (일회용 위생모)", {"material": "부직포"}), ("면 천", {"material": "면"}),
        ("폴리에스테르 천", {"material": "폴리에스테르"}), ("비닐·플라스틱", {"material": "폴리에틸렌"}),
        ("니트·뜨개(편물) 모자", {"name": "편물", "material": "폴리에스테르"}),
    ]),
    "ice_pack": ("안에 무엇이 들었나요?", [
        ("젤·냉매제", {"material": "냉매제"}), ("물만 (비닐 팩에 얼림)", {"material": "폴리에틸렌"}),
    ]),
    "cushioning": ("어떤 완충재인가요?", [
        ("롤·시트로 된 에어캡(뽁뽁이)", {"material": "폴리에틸렌"}),
        ("공기를 넣은 주머니형 에어 쿠션", {"material": "폴리에틸렌", "name": "주머니형"}),
        ("제품 모양에 맞춰 성형한 스티로폼·발포 패드", {"replace_name": "성형 완충 패드", "material": "폴리에틸렌"}),
    ]),
    "keyring": ("키링의 주된 부분과 재질을 확인해 주세요.", [
        ("열쇠를 거는 철강 고리가 주된 부분", {"material": "철강"}),
        ("아크릴 캐릭터가 주된 부분", {"material": "아크릴"}),
        ("아연합금 장식", {"material": "아연합금"}),
        ("플라스틱 네임택", {"name": "네임택", "material": "플라스틱"}),
        ("파우치·동전지갑형 (천)", {"name": "파우치", "material": "폴리에스테르"}),
        ("파우치·동전지갑형 (비닐·합성피혁·타포린)", {"name": "파우치", "material": "폴리우레탄"}),
        ("가죽 키링", {"material": "가죽"}),
        ("볼체인(구슬 줄)에 금속 장식만 단 것", {"name": "볼체인", "material": "철강"}),
        ("고리까지 전부 플라스틱·아크릴", {"material": "플라스틱"}),
    ]),
    "포스터": ("어디에 쓰는 포스터인가요?", [
        ("제품·매장 홍보, 광고", {"use": "광고 · 홍보"}),
        ("그림·사진 장식", {"use": "장식"}),
    ]),
    "print": ("어디에 쓰는 인쇄물인가요?", [
        ("제품·매장 홍보, 광고", {"use": "광고 · 홍보"}),
        ("제품 사용·안내 설명", {"use": "사용 설명"}),
        ("그림·사진 장식", {"use": "장식"}),
    ]),
    "banner": ("현수막 재질이 무엇인가요?", [
        ("PVC 코팅 원단(타포린)", {"material": "PVC 코팅 직물"}),
        ("천(폴리에스테르 등)", {"material": "폴리에스테르"}),
        ("종이", {"material": "종이"}),
    ]),
    "label": ("어떤 스티커인가요?", [
        ("그림·문구가 인쇄된 종이 스티커", {"material": "종이", "name": "그림 인쇄"}),
        ("제품 라벨(종이, 상품 정보 인쇄)", {"material": "종이", "name": "인쇄 라벨"}),
        ("물에 적셔 옮겨 붙이는 판박이(전사) 스티커", {"material": "종이", "name": "판박이"}),
        ("투명·필름(플라스틱) 스티커", {"material": "PET"}),
        ("천 스티커(패치)", {"material": "폴리에스테르", "name": "그림 인쇄"}),
    ]),
    "bag": ("가방 겉감이 무엇인가요?", [
        ("면·캔버스", {"material": "면"}), ("폴리에스테르·나일론 천", {"material": "폴리에스테르"}),
        ("부직포 · 오래 쓰는 가방", {"material": "부직포", "name": "다회용"}),
        ("부직포 · 상품 포장·홍보용", {"material": "부직포", "use": "상품 포장 운반용"}),
        ("PVC·비닐", {"material": "PVC"}),
    ]),
    "tumbler": ("어떤 텀블러인가요?", [
        ("스테인리스 진공(보온·보냉)", {"material": "스테인리스", "name": "진공"}),
        ("스테인리스 · 진공 아님(보온 안 됨)", {"replace_name": "스테인리스 컵", "material": "스테인리스"}),
        ("플라스틱", {"material": "플라스틱"}), ("유리", {"material": "유리"}), ("도자기", {"material": "자기"}),
    ]),
    "tableware": ("무엇으로 만들었나요?", [
        ("자기(백자 등)", {"material": "자기"}), ("도기·사기", {"material": "도기"}), ("유리", {"material": "유리"}),
        ("플라스틱", {"material": "플라스틱"}), ("스테인리스", {"material": "스테인리스"}),
        ("찻잔·커피 세트로 묶인 것", {"name": "세트"}),
    ]),
    "fan": ("부채 재질이 무엇인가요?", [("종이", {"material": "종이"}), ("플라스틱", {"material": "폴리프로필렌"}), ("천", {"material": "직물"})]),
    "box": ("어떤 상자인가요?", [
        ("골판지 상자", {"material": "골판지"}), ("접이식 판지 상자", {"material": "판지", "name": "접이식"}),
        ("그 밖의 종이 상자(뚜껑형 등)", {"material": "판지"}), ("플라스틱 상자", {"material": "플라스틱"}),
    ]),
    "pack": ("포장 용기 재질이 무엇인가요?", [
        ("플라스틱", {"material": "폴리프로필렌"}), ("종이", {"material": "종이"}), ("알루미늄", {"material": "알루미늄"}), ("유리", {"material": "유리"}),
        # 12/7: 관세청은 식탁·주방에서 다시 쓰는 그릇이면 포장 용기(3923)가 아니라 식탁용품(3924.10 · 6911 …)으로 봐요
        ("포장용이 아니라 식탁·주방에서 다시 쓰는 그릇", {"replace_name": "식기용 그릇"}),
    ]),
    "closure": ("뚜껑 재질이 무엇인가요?", [("플라스틱", {"material": "폴리프로필렌"}), ("유리", {"material": "유리"}), ("알루미늄", {"material": "알루미늄"})]),
    "toothpick": ("이쑤시개 재질이 무엇인가요?", [("나무", {"material": "목재"}), ("플라스틱", {"material": "플라스틱"})]),
    "clip": ("어디에 쓰는 집게인가요?", [
        ("머리 집게(헤어)", {"name": "헤어", "material": "플라스틱"}), ("조리·바비큐 집게", {"name": "조리용", "material": "스테인리스"}),
        ("메모·서류 집게", {"name": "메모", "material": "스테인리스"}),
    ]),
    "apron": ("앞치마 재질이 무엇인가요?", [("면", {"material": "면"}), ("폴리에스테르", {"material": "합성섬유"}), ("방수(PVC 코팅)", {"material": "PVC 코팅 직물"}),
                                         ("니트·메쉬처럼 짠(편물) 천", {"name": "편물"})]),
    "table_linen": ("무엇으로 만들었나요?", [("면·천", {"material": "면"}), ("PVC 비닐", {"material": "PVC"}), ("종이", {"material": "종이"}),
                                         ("실리콘·플라스틱 테이블 매트", {"replace_name": "테이블 매트", "material": "플라스틱"})]),
    "furniture": ("어떤 진열대인가요?", [
        ("바닥에 세우는 금속 진열대", {"material": "철강"}), ("바닥에 세우는 나무 진열대", {"material": "목재"}),
        ("바닥에 세우는 플라스틱·아크릴 진열대", {"material": "아크릴"}), ("탁상·벽걸이 작은 진열 소품 (아크릴·플라스틱)", {"name": "소형", "material": "아크릴"}),
        ("탁상용 작은 나무 진열 소품", {"name": "소형 탁상", "material": "목재"}),
    ]),
    "shopping_bag": ("쇼핑백 크기를 알려 주세요 (가로×세로×폭, cm)", []),
}


LANG = [("국문(한국어)", {"name": "국문"}), ("외국어", {"name": "외국어"})]
# 12/8 채채: 질문에 답을 모를 때 아무 답이나 고르지 않게 하는 버튼. 고르면 1위를 정하지 않고 보류 · 관세사 확인으로 보낸다
UNKNOWN = "모르겠음"


NO_QUESTION = {"카탈로그", "볼펜"}  # 이름만으로 코드가 정해지는 품목


# 12/1 재질이 플라스틱으로 정해진 뒤에 갈리는 용도 질문 (관세율표 기준: 포장용 3923 / 식기 3924, 점착 시트 3919 / 그 밖의 플라스틱 제품 3926)
PLASTIC_WORDS = ("플라스틱", "PP", "폴리프로필렌", "PE", "폴리에틸렌", "PET", "PS", "폴리스티렌", "PVC", "아크릴", "실리콘")
USE_QUESTIONS = {
    "cup": ("어디에 쓰는 컵인가요?", [
        ("테이크아웃·포장용 (음료를 담아 내줌)", {"use": "음료 테이크아웃 포장용", "class": "포장용"}),
        ("식기용 (매장·집에서 씀)", {"use": "식탁용품", "class": "식기용"}),
    ]),
    "label": ("어떻게 붙는 스티커인가요?", [
        ("뒷면 전체가 붙는 스티커", {"use": "표시용 점착 라벨", "class": "표시용"}),
        ("가장자리만 붙는 봉인용", {"name": "가장자리만 접착 봉인용", "class": "봉인용"}),
    ]),
}

# 12/2 PR #12 리뷰 3: 용도를 직접 적었을 때와 질문에서 골랐을 때를 같은 '용도 묶음'으로 본다.
# 화면(hs_reasons.ts use_class)과 DB(accessory_use_class)도 같은 규칙을 쓴다.
USE_CLASSES = [("식기용", r"식기|식탁|매장|다시\s*쓰|머그"), ("포장용", r"포장|운반|테이크아웃|담아"),
               ("봉인용", r"봉인|가장자리"), ("표시용", r"표시|점착")]


def use_class(text):
    import re
    t = (text or "").strip()
    if not t:
        return None
    return next((c for c, rx in USE_CLASSES if re.search(rx, t)), t)


def use_question_key(noun, kind, inp):
    mat = inp.get("material") or ""
    if not any(w in mat for w in PLASTIC_WORDS):
        return None
    if kind == "tableware" and "컵" in (noun or "") and "종이" not in inp.get("name", ""):
        return "cup"
    if kind == "label":
        return "label"
    return None


# 관세청 결정 사례를 아직 모으지 못해 관세율표 일반 기준으로만 고르는 품목 (관세사 확인 권장)
BROKER_KINDS = {
    "ice_pack": "아이스팩은 내용물(젤·냉매제·물)에 따라 결정이 갈리고 관세청 사례가 없음",
    "cushioning": "완충재는 관세청 사례가 없어 관세율표 일반 기준으로만 고름",
    "headwear": "위생모·모자는 관세청 사례가 없어 관세율표 일반 기준으로만 고름",
}


# 12/8 채채: AI 의견이 직원이 적은 재질과 다른 재질의 코드(예: 가죽 키링 → 철강 7326)를 고르면 화면에 표시하지 않는다.
# 재질로 정해지는 류 · 호만 적는다 (가방 4202 · 가구 94 · 모자 65 · 인쇄물 49처럼 재질과 상관없는 곳은 막지 않음)
MATERIAL_PREFIXES = {
    "plastic": ["39"], "plastic_sheet": ["39"], "rubber": ["40"], "leather": ["4205"],
    "wood": ["44"], "bamboo": ["44"], "paper": ["48"], "paperboard": ["48"], "corrugated": ["48"], "pulp": ["48"],
    "ceramic": ["69"], "porcelain": ["69"], "glass": ["70"],
    "steel": ["73"], "copper": ["74"], "aluminium": ["76"], "zinc": ["79"], "metal": ["73", "74", "76", "79"],
}
TEXTILE_GROUPS = {"textile", "cotton", "knit", "synthetic"}


def other_material_prefixes(group):
    """적은 재질 그룹과 다른 재질의 류 · 호 앞자리. 재질을 모르면 빈 목록 (아무것도 막지 않음)"""
    own = MATERIAL_PREFIXES.get(group)
    if own is None and group not in TEXTILE_GROUPS:
        return []
    every = sorted({p for ps in MATERIAL_PREFIXES.values() for p in ps})
    return [p for p in every if p not in (own or [])]


def question_for(noun, kind):
    if noun in NO_QUESTION:
        return None
    return KIND_QUESTIONS.get(noun) or KIND_QUESTIONS.get(kind)


def kind_question_settled(q, material):
    """12/14 채채: 옵션에서 재질(예: 천연가죽)을 이미 골랐는데 '가방 겉감' 질문이 또 나옴.
    재질을 적었으면, 그 재질에 맞는 선택지가 없거나(질문이 더 알려 줄 게 없음) 하나뿐이면 질문을 건너뛴다.
    같은 재질 안에서 갈리는 선택지가 둘 이상(예: 부직포 다회용·포장용, 스테인리스 진공·아님)이면 그대로 묻는다."""
    if not material or not q:
        return False
    mats = [o.get("material") or "" for _, o in q[1]]
    if not all(mats):  # 재질이 아닌 것을 묻는 선택지가 있으면(용도·종류) 그대로 묻는다
        return False
    same = [m for m in mats if m in material or material in m]
    return len(same) <= 1


def apply_answer(inp, noun, kind, answer):
    if answer in dict(LANG):
        out = dict(inp); out["name"] = f"{out['name']} {dict(LANG)[answer]['name']}"; return out
    q = question_for(noun, kind)
    out = dict(inp)
    opt = next((o for l, o in (q[1] if q else []) if l == answer), None)
    if opt is None:
        opt = next((o for uq in USE_QUESTIONS.values() for l, o in uq[1] if l == answer), None)
    if opt is None:  # 버튼이 아니라 직접 입력: 크기 질문이면 numbers, 아니면 이름 뒤에 붙인다
        if kind == "shopping_bag" or any(ch.isdigit() for ch in answer):
            out["numbers"] = answer if any(u in answer for u in ("cm", "mm", "ml", "L", "g")) else answer + "cm"
        else:
            out["name"] = f"{out['name']} {answer}"
        return out
    if opt.get("replace_name"):  # 물품 종류 자체가 바뀌는 답 (예: 포장 용기 → 식기용 그릇)
        out["name"] = opt["replace_name"]
    elif opt.get("name"):
        out["name"] = f"{opt['name']} {out['name']}"
    for k in ("material", "use", "numbers"):
        if opt.get(k):
            out[k] = opt[k]
    return out


def pick_candidates(d, material_unknown):
    """재질을 모를 때는 같은 재질 후보 3개 대신, 재질이 다른 호(예: 플라스틱 3926 · 철강 7326 · 아연 7907)에서 하나씩 보여 준다."""
    codes = d.get("candidates", [])
    heads = d.get("heads") or []
    if material_unknown and len(heads) > 1:
        scores = d.get("scores", {})
        best = {}
        for c, sc in sorted(scores.items(), key=lambda x: -x[1]):
            if c[:4] in heads and c[:4] not in best:
                best[c[:4]] = c
        spread = list(best.values())[:3]
        if len(spread) >= 2:
            return spread
    return codes[:3]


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
    # 화면의 넓은 묶음 '금속'은 엔진이 모르는 말이라 대표 금속으로 바꾼다 (텀블러·물병은 스테인리스)
    keyring_name = any(word in inp["name"] for word in ("키링", "열쇠고리"))
    if inp.get("material") == "금속" and not keyring_name:
        drink = any(w in inp["name"] for w in ("텀블러", "물병", "보틀", "보온", "컵", "머그"))
        inp["material"] = "스테인리스" if drink else "철강"
    # 품목마다 결정 질문 하나 (12/1 채채): 화면에서 고른 답(answers)을 차례로 엔진 입력에 더한다
    # 물품 종류 · 질문은 용도 없이 이름 · 재질로 정한다 (용도 '포장'을 직접 적으면 컵이 포장 용기로 바뀌어
    # 질문에서 고른 경로와 질문 · 후보가 달라지던 것, PR #12 리뷰 3번). 용도는 아래에서 같은 방식으로 더한다
    d0 = hs_engine.decide({k: v for k, v in inp.items() if k != "use"})
    noun, kind = d0.get("nouns0"), d0.get("kind")
    answers = [str(a).strip() for a in (req.get("answers") or []) if str(a).strip()]
    # '모르겠음'은 엔진 입력에 더하지 않는다. 마지막 답이 '모르겠음'이면 같은 질문을 필수로 다시 내고 확정을 막는다
    said_unknown = bool(answers) and answers[-1] == UNKNOWN
    answers = [a for a in answers if a != UNKNOWN]
    # 용도를 직접 적었으면(예: 식기용) 용도 질문의 같은 묶음 버튼을 고른 것과 똑같이 처리한다 (PR #12 리뷰 3)
    steps = list(answers)
    uk0 = use_question_key(noun, kind, inp)
    if uk0 and inp.get("use") and not any(a in [l for l, _ in USE_QUESTIONS[uk0][1]] for a in answers):
        same = next((l for l, o in USE_QUESTIONS[uk0][1] if o.get("class") == use_class(inp["use"])), None)
        if same:
            steps = [same] + steps
    for a in steps:
        inp = apply_answer(inp, noun, kind, a)
    d = hs_engine.decide(inp) if (steps or inp.get("use")) else d0
    kq = question_for(noun, kind)
    given_material = str(req.get("material") or "").strip()
    keyring_answered = kind == "keyring" and kq and any(
        answer in {label for label, _ in kq[1]} for answer in answers
    )
    original_name = str(req.get("name") or "")
    keyring_mixed = kind == "keyring" and any(word in original_name for word in ("고리", "금속", "철강", "철제", "스테인리스")) and any(
        word in original_name for word in ("아크릴", "캐릭터", "피규어")
    )
    keyring_check = kind == "keyring" and not keyring_answered and (
        keyring_mixed or inp.get("material") == "금속"
    )
    if keyring_check:
        d = dict(d, held=True, primary=None, question="키링의 주된 부분과 재질")
    uk = use_question_key(noun, kind, inp)
    uq = USE_QUESTIONS.get(uk) if uk else None
    chosen = next((o for a in steps for l, o in (uq[1] if uq else []) if l == a), None)
    use_answered = chosen is not None
    if keyring_check and kq:
        ask = {"text": kq[0], "options": [label for label, _ in kq[1]], "free": False, "required": True}
    elif uq and not use_answered:
        ask = {"text": uq[0], "options": [l for l, _ in uq[1]], "free": True, "required": bool(d.get("held"))}
    elif d.get("held") and "언어" in (d.get("question") or ""):
        ask = {"text": "인쇄 언어가 무엇인가요?", "options": [l for l, _ in LANG], "free": False, "required": True}
    elif kq and not steps and not uq and not kind_question_settled(kq, given_material):
        ask = {"text": kq[0], "options": [l for l, _ in kq[1]], "free": True, "required": bool(d.get("held"))}
    elif d.get("held"):
        mats = MATERIAL_CHOICES.get(kind) if "재질" in (d.get("question") or "") else None
        ask = {"text": f"더 알면 정확해지는 것: {d.get('question')}", "options": mats or [], "free": True, "required": True}
    else:
        ask = None
    out = []
    unknown = bool(d.get("held")) and "재질" in (d.get("question") or "")
    # PR #12 리뷰 4: 지금 코드표에 없는(비활성) 코드는 고를 수 있는 후보에서 뺀다 (저장 단계에서 거절되므로)
    picked = [c for c in pick_candidates(d, unknown) if c in hs_engine.HSK]
    alts = material_alternatives(hs_engine, inp, d.get("kind"))
    cases = load_cases()
    words = item_words(d)
    # 같은 물품인데 다른 코드로 결정된 사례 (사람이 "우리 것은 어느 쪽인지" 판단하는 데 가장 도움 됨)
    by_code = {}
    for c in cases:
        if words and any(w in c["name"] for w in words):
            by_code.setdefault(c["hsk10"], []).append(case_view(c))
    def short_label(code):
        labels = hs_engine.path_labels(code)
        named = [l for l in labels[1:] if l and l != "기타"] or labels[:1]
        tail = named[-1][:30] if named and named[-1] != labels[0] else "기타"
        return (heading_name(hs_engine, code) + " > " + tail) if labels else code
    item_cases = [{"hsk10": k, "count": len(v), "examples": v[:2], "label": short_label(k), "active": k in hs_engine.HSK}
                  for k, v in sorted(by_code.items(), key=lambda x: -len(x[1]))][:4]
    # 12/7 채채: 답에 따라 1위 코드가 실제로 바뀌는 질문이면, 1위를 미리 골라 두지 않고 질문부터 답하게 한다
    # (화면은 required면 후보를 미리 선택하지 않는다). 이미 적은 재질과 어긋나는 답(다른 재질 버튼)은 세지 않는다
    asked = kq if (ask and kq and ask["text"] == kq[0]) else uq if (ask and uq and ask["text"] == uq[0]) else None
    if asked and not ask["required"]:
        mine = hs_engine.find_materials(inp.get("material") or "")
        firsts = set()
        for label, opt in asked[1]:
            theirs = hs_engine.find_materials(opt.get("material") or "")
            if mine and theirs and theirs[0][2] != mine[0][2]:
                continue
            top = hs_engine.decide(apply_answer(inp, noun, kind, label)).get("candidates") or []
            firsts.add(top[0] if top else None)
        if len(firsts) >= 2:
            ask["required"] = True
    if ask and ask.get("options"):
        if said_unknown and ask["required"]:
            ask["unknown"] = True
        elif said_unknown:
            ask = None  # 답이 달라도 1위가 같은 질문이면 '모르겠음'으로 그냥 넘어간다
        else:
            ask["options"] = ask["options"] + [UNKNOWN]
    similar = similar_case(cases, inp, set(picked), hs_engine.HSK)
    if similar:
        similar["label"] = short_label(similar["hsk10"])
    spread = len({c[:4] for c in picked}) > 1 and unknown
    for i, code in enumerate(picked):
        labels = hs_engine.path_labels(code)
        # '기타'만 이어지는 줄은 위 단계 품명을 같이 보여 준다 (예: 볼펜 > 기타)
        named = [l for l in labels[1:] if l and l != "기타"] or labels[:1]
        short = [l[:40] + ("…" if len(l) > 40 else "") for l in named]
        if labels and labels[-1] == "기타" and short: short.append("기타")
        label = " > ".join(short[-2:])
        if spread and labels:  # 재질이 다른 호끼리 비교할 때는 호 품명(재질이 들어 있음)을 앞에 붙인다
            label = labels[0][:30] + ("…" if len(labels[0]) > 30 else "") + " > " + (short[-1] if short else "")
        out.append({"hsk10": code, "hs6": code[:6], "rank": i + 1, "label": label,
                    "note": note_of(code),
                    "cases": similar_cases(cases, words, code, (inp.get("material") or ""))})
    # 12/1 채채: 자료가 갈리거나 관세청 사례가 없는 품목은 확정 전에 관세사 확인을 권한다 (확정을 막지는 않음)
    broker = None
    # 재질을 알 때만: 같은 물품 · 같은 재질 그룹인데 관세청이 다른 호로 결정한 사례가 각각 2건 이상이면 '갈림'
    split_heads = []
    my_mat = hs_engine.find_materials(inp.get("material") or "")
    if my_mat and words:
        grp = my_mat[0][2]
        heads = {}
        for c in cases:
            cm = hs_engine.find_materials(c.get("material") or "")
            if any(w in c["name"] for w in words) and cm and cm[0][2] == grp:
                heads[c["hsk10"][:4]] = heads.get(c["hsk10"][:4], 0) + 1
        split_heads = sorted(h for h, n in heads.items() if n >= 2)
    if d.get("kind") in BROKER_KINDS:
        broker = {"reason": BROKER_KINDS[d.get("kind")]}
    if said_unknown and ask:
        broker = {"reason": "질문에 '모르겠음'으로 답함. 이 답에 따라 코드가 달라질 수 있음."}
    elif broker is None and len(split_heads) >= 2:
        broker = {"reason": f"같은 물품이 관세청에서 {', '.join(h[:2] + '.' + h[2:] for h in split_heads)}호로 나뉘어 결정된 적이 있음."}
    return {"candidates": out, "primary": d.get("primary"), "held": bool(d.get("held")),
            "question": d.get("question"), "version_id": version,
            "material_choices": MATERIAL_CHOICES.get(d.get("kind")), "item_cases": item_cases,
            "why": ["고리와 장식의 재질이 다를 수 있어 주된 부분을 먼저 확인"] if keyring_check
                else shared_why(hs_engine, d, picked[0] if picked else None, spread, alts, item_cases, next(iter(words), None)),
            "item_word": next(iter(words), None), "ask": ask, "answers": answers, "broker": broker,
            # 이름 · 재질이 가장 닮은 관세청 사례의 코드 (엔진 후보에 없을 때만, 화면이 후보 하나로 더한다)
            "similar_case": similar,
            # 적은 재질(답 반영)과 다른 재질의 류 · 호 앞자리 (AI 의견이 이쪽 코드를 고르면 화면이 표시하지 않음)
            "other_material_prefixes": other_material_prefixes(my_mat[0][2]) if my_mat else [],
            # 답을 반영한 뒤의 재질 (화면이 혜윰 확정 목록 줄의 재질과 비교할 때 씀)
            "material_used": inp.get("material") or None,
            # 답을 반영한 뒤의 용도 (혜윰 확정 목록 줄의 용도와 비교 · 옵션에 저장)
            "use_used": (chosen or {}).get("class") or use_class(inp.get("use"))}


if __name__ == "__main__":
    try:
        print(json.dumps({"ok": True, "result": main()}, ensure_ascii=False))
    except Exception as e:  # 화면은 엔진이 실패해도 코드표 검색 결과로 계속 보여 준다
        print(json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"}, ensure_ascii=False))
