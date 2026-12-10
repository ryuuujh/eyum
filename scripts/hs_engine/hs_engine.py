"""부속물품 HS 찾기 규칙 엔진 (Claude, 12/1 정확도 실험판 lib_v11_final에서 옮김): 경로 B(사전) / C(종류×재질→호) / 2단계(호 안 10자리) / 3단계(추천·보류)."""
import json, re, unicodedata, os
from hs_dict import NOUNS, MATERIALS, headings_for, all_headings, PLASTICS, TEXTILES
from hs_dict import CLASSIFICATION_QUESTIONS

D=os.path.join(os.path.dirname(__file__),"..","data")
# 코드표: hs_engine_cli.py가 로컬 DB(지금 쓰는 판)에서 꺼내 둔 파일을 HS_ENGINE_CODES로 알려 준다
_CODES=os.environ.get("HS_ENGINE_CODES") or f"{D}/hsk.json"
HSK={x["c"]:(x["k"] or x["e"] or "") for x in json.load(open(_CODES,encoding="utf-8"))}
LEAVES=sorted(c for c in HSK if len(c)==10)
def norm(s): return re.sub(r"[^\w]","",unicodedata.normalize("NFKC",s or "").lower())
def path_labels(code):
    return [HSK[code[:n]] for n in (4,5,6,7,8,9,10) if code[:n] in HSK and (n==10 or code[:n]!=code)]
PATH={c:[norm(l) for l in path_labels(c)] for c in LEAVES}
PATHTXT={c:"|".join(v) for c,v in PATH.items()}
RAW={c:[unicodedata.normalize("NFKC",l) for l in path_labels(c)] for c in LEAVES}

MAT_WORDS=["가죽","콤퍼지션레더","페이턴트레더","플라스틱","폴리염화비닐","폴리우레탄","방직용섬유","면","합성섬유","재생섬유","견",
 "양모","종이","판지","골판지","철강선","제지용펄프","목재","목제","대나무","유리","자기","도자","철강","스테인리스강","알루미늄","구리","귀금속","고무","편물","부직포"]

def find_nouns(text):
    """이름에서 사전 낱말 찾기. 뒤에 나올수록(한국어 중심어) 우선."""
    t=unicodedata.normalize("NFKC",text or "")
    hits=[]
    for w,(kind,terms) in NOUNS.items():
        for m in re.finditer(re.escape(w),t):
            # 한 글자 낱말이나 다른 낱말 일부(예: '볼'펜)는 낱말 경계일 때만
            if len(w)==1:  # 한 글자 낱말은 낱말 끝일 때만 (예: 빨대'컵', 스텐 '랙'; '볼'펜은 아님)
                nxt=t[m.end():m.end()+1]
                if nxt and re.match(r"[가-힣A-Za-z]",nxt): continue
            hits.append((m.end(),len(w),w,kind,terms))
    # 더 긴 낱말에 포함된 짧은 낱말은 버림
    hits=[h for h in hits if not any(o is not h and o[1]>h[1] and o[0]>=h[0] and o[0]-o[1]<=h[0]-h[1] for o in hits)]
    return sorted(hits,key=lambda h:(h[0],h[1]),reverse=True)

def find_materials(text):
    t=unicodedata.normalize("NFKC",text or "")
    out=[]
    for w,g,terms in MATERIALS:
        pat=re.escape(w) if re.search(r"[가-힣]",w) else r"(?<![A-Za-z])"+re.escape(w)+r"(?![A-Za-z])"
        if len(w)==1 and w in ("면","마"):  # 한 글자: 앞뒤가 다른 글자면 낱말이 아님(예: 표'면', 당'면')
            pat=r"(?:^|[^가-힣])"+w+r"(?:$|[^가-힣]|[·,/ ]|제|\()"
        m=re.search(pat,t)
        if m: out.append((m.start(),w,g,terms))
    out.sort()
    return out

VACUUM=re.compile(r"(?<!비)진공(?!\s*(?:이\s*)?(?:아님|아닌))|이중\s*벽")  # 보온·보냉만으로는 진공 용기(9617)가 아님 (발포 보온 용기 등)
COATED=re.compile(r"(PVC|폴리염화비닐|PU|폴리우레탄|실리콘|고무|비닐)\s*(코팅|적층|라미네이트)|(코팅|적층|라미네이트)\s*(직물|원단|천)")
TEXWORD=re.compile(r"직물|원단|천|폴리에스테르|폴리에스터|나일론|면|코튼|캔버스")
KNIT=re.compile(r"편물|니트|메리야스|저지")
def facts(inp, long=False):
    name=inp.get("name",""); mat=inp.get("material") or ""; use=(inp.get("use") or "").strip(); form=inp.get("form") or "" if long else ""
    nouns=find_nouns(name) or find_nouns(use) or (find_nouns(form) if long else [])
    SPEC={"PVC","폴리염화비닐","PU","폴리우레탄","페이턴트","골판지","스테인리스","대나무","부직포","펠트"}
    spec=[m for m in find_materials(name+" "+use) if m[1] in SPEC]
    mats=spec+[m for m in (find_materials(mat) or find_materials(name) or (find_materials(form) if long else [])) if m not in spec]
    nm=name+" "+mat
    paper_main=bool(mats) and mats[0][2] in ("paper","paperboard","corrugated","pulp")
    if COATED.search(nm) and TEXWORD.search(nm) and not paper_main:  # 플라스틱 코팅·적층 직물 (제5903호). 종이 물건의 코팅 직물 끈 등은 제외
        pl=[t for m in mats if m[2] in PLASTICS for t in m[3]]
        mats=[(0,"코팅 직물","coated_textile",["제5903호"]+pl)]+[m for m in mats if m[2] not in PLASTICS]
    elif KNIT.search(name):
        mats=[(0,"편물","knit",["편물"])]+mats
    text=" ".join([name,use,inp.get("numbers") or "",form,mat])
    return dict(nouns=nouns,mats=mats,vacuum=bool(VACUUM.search(name+" "+use+" "+form)),text=text,material_given=bool(mat),
                explicit_use=use, inferred_use="advertising" if AD.search(name) else None,
                dims=parse_dims(name+" "+(inp.get("numbers") or "")))

# 라벨에 이 조건이 있으면 입력에서 확인돼야 하는 낱말 (확인되면 +4, 아니면 -5)
COND=[(r"접는",r"접[는이어힌]|폴딩|조립"),(r"인쇄한것",r"(?<![무비])인쇄(?!\s*되지\s*않|\s*(?:가\s*)?안\s*된|\s*(?:가\s*)?없)"),(r"롤모양",r"롤(?![업러케링빵])"),
 (r"^연질",r"연질|소프트|유연|현수막|배너|직물|원단"),(r"경질",r"경질|하드|딱딱"),(r"튜브형",r"튜브"),
 (r"귀금속으로도금",r"금도금|은도금|귀금속"),(r"액체",r"액체|음료|우유|주스"),(r"^부분품",r"부품|부분품|부속품"),
 (r"세트",r"세트"),(r"몰드",r"몰드|성형|프레스"),(r"^서류상자",r"서류|문서|사무|파일"),(r"^셀룰러",r"발포|폼|기포|셀룰러|스펀지"),(r"가소제",r"연질|가소제"),(r"단매",r"단매|낱장|한\s*장|접지|리플[릿렛]|전단")]
UNIT={"센티미터":("len",1),"밀리미터":("len",.1),"미터":("len",100),"리터":("vol",1),"킬로그램":("mass",1),"그램":("mass",.001)}
def parse_dims(t):
    t=unicodedata.normalize("NFKC",t or ""); out={"len":[],"vol":[],"mass":[]}
    conv={"mm":("len",.1),"cm":("len",1),"m":("len",100),"ml":("vol",.001),"l":("vol",1),"kg":("mass",1),"g":("mass",.001)}
    for m in re.finditer(r"((?:\d+(?:\.\d+)?\s*[x×*X]\s*)*\d+(?:\.\d+)?)\s*(mm|cm|ml|kg|m|l|g)(?![A-Za-z])",t,re.I):
        k,f=conv[m.group(2).lower()]
        out[k]+= [float(x)*f for x in re.split(r"\s*[x×*X]\s*",m.group(1))]
    return out
def size_cond(raw):
    m=re.search(r"(\d+(?:\.\d+)?)\s*(센티미터|밀리미터|미터|리터|킬로그램|그램)\s*(이상|이하|미만|초과)",raw)
    if not m: return None
    k,f=UNIT[m.group(2)]; return k,float(m.group(1))*f,m.group(3)

def leaf_score(code, terms, mat_terms, ftext, sec_terms=(), dims=None):
    """2단계: 호 안에서 경로 이름과 입력 사실 맞추기."""
    s=0; labels=PATH[code][1:]; raws=RAW[code][1:]  # 호 이름 제외
    have=set(norm(t) for t in mat_terms)
    male=bool(re.search(r"남성|남자|남아|소년",ftext))
    matched=[]; pend=[]
    for i,(lab,raw) in enumerate(zip(labels,raws)):
        hit=False
        for t in terms:
            if norm(t) and norm(t) in lab: s+=6; hit=True
        for t in sec_terms:
            if norm(t) and norm(t) in lab: s+=3; hit=True
        # 입력에 없는 더 긴 재질 낱말(골판지·귀금속·철강선 등)은 지운 뒤 재질을 맞춤
        labm=lab
        for w in sorted(MAT_WORDS,key=len,reverse=True):
            if w in labm and w not in have and not any(w in h for h in have):
                if not re.search(re.escape(w)+r".{0,12}(제외|외의)",labm): s-=3
                labm=labm.replace(w,"#"*len(w))
        resid=lab.startswith("그밖의")
        for m in have:
            if m and m in labm:
                neg=re.search(re.escape(m)+r".{0,12}(제외|외의)",labm)
                if neg: s-=6
                elif resid: s+=0.5      # '그 밖의 플라스틱으로 만든 것' 같은 나머지 줄은 재질 일치로 치지 않음
                elif not re.search(r"만든것(으로한정한다|은제외한다|을포함한다)?$|의것$|^[^ㆍ]{0,25}(로|으로)만든것",labm): s+=1  # 물건 이름 줄 속 재질 낱말(예: 종이로 만든 쟁반ㆍ컵, 구멍을 뚫은 종이)은 약하게만
                else: s+=4; hit=True
        lim=re.search(r"(\w+?)(로|으로)만든것으로한정",labm)
        if lim and not any(h in lim.group(1) for h in have): s-=4
        for lre,ire in COND:
            if re.search(lre,lab):
                if re.search(ire,ftext): s+=4; hit=True
                else: s-=5
        sc=size_cond(raw)
        if sc and dims is not None:
            vals=dims[sc[0]]
            if vals:
                big=min(vals) if re.search(r"밑면|너비|폭이",raw) else max(vals)   # 밑면 너비는 가장 짧은 변 기준(긴 변은 길이·높이)
                low=min(vals)
                # 12/2 PR #12 리뷰: 경계값을 정확히 구분 (이상 ≥, 초과 >, 이하 ≤, 미만 <)
                ok={"이상":big>=sc[1],"초과":big>sc[1],"이하":low<=sc[1],"미만":low<sc[1]}[sc[2]]
                s+= 4 if ok else -8
                hit=hit or ok
        if re.search(r"남성용|남자용",lab) and not male: s-=3   # 류 주 9: 남녀 구분 안 되면 여성용
        if re.search(r"여성용|여자용",lab) and not male: s+=1; hit=True
        if "국문판" in lab:
            if re.search(r"국문|한글|한국어",ftext): s+=6; hit=True
            elif re.search(r"영문|영어|외국어|중국어|일본어|베트남어|다국어",ftext): s-=6
        if lab in ("기타","그밖의것") or lab.startswith("기타") or resid: s+=0.5; hit=None  # 나머지 줄: 감점도 확인도 아님
        matched.append(hit)
        for kw in re.findall(r"[가-힣]{2,}",ftext):
            if len(kw)>=3 and kw in lab: s+=1
    # 입력으로 확인되지 않은 특정 조건 줄은 감점 (아래 줄에서 확인되면 그 윗줄도 확인된 것으로 봄)
    for i,h in enumerate(matched):
        if h is None or h: continue
        # 재질로 나뉜 묶음 줄(…로 만든 것)은 아래 줄에서 재질이 확인되면 확인된 것으로 봄
        if re.search(r"로만든것",labels[i]) and any(matched[i+1:]): continue
        s-=2
    return s

AD=re.compile(r"광고|홍보|판촉|선전|마케팅|프로모션|카탈로그|전단|(제품|상품)\s*소개|소개용")
LEAFLET={"리플릿","리플렛","팸플릿","설명서","안내서","책자","브로슈어","소책자"}
FOOD=re.compile(r"조리|음식|주방|고기|식사|요리|빵|반찬|급식|식품|바비큐|캠핑")
OFFICE=re.compile(r"메모|서류|사무|영수증|종이|문서|사진")
BAG_CASE=re.compile(r"여행\s*가방|슈트\s*케이스|서류\s*가방|학생\s*가방|트렁크|화장품\s*케이스")
SPECIAL_POUCH=re.compile(r"핸드백|지갑|동전|코인|카드|포켓|키링|열쇠고리|안경")
GENERAL_STORAGE=re.compile(r"수납|정리|다용도|멀티|세면|여행")

def search(inp, use_c=True, long=False, top=30):
    f=facts(inp,long)
    name=inp.get("name",""); use=f["explicit_use"]; nu=name+" "+use
    nouns=f["nouns"]
    # 물건 이름이 '…부품'이면 부품이 붙는 본체 낱말을 우선
    if re.search(r"부품|부분품",name) and len(nouns)>1:
        body=[n for n in nouns if n[3] not in ("closure","misc","case")]
        if body: nouns=[body[0]]+[n for n in nouns if n is not body[0]]
    # 키링·고리라도 지갑·파우치처럼 물건을 담는 것이면 담는 물건이 본질
    if nouns and nouns[0][3]=="keyring":
        cont=[n for n in nouns if n[3] in ("bag","pouch")]
        if cont: nouns=[cont[0]]+[n for n in nouns if n is not cont[0]]
    # 12/8 '플라스틱 병 용기'처럼 '용기'가 뒤에 붙어도 앞의 병이 물건 이름
    if nouns and nouns[0][2]=="용기":
        bottle=[n for n in nouns[1:] if n[3]=="bottle_pack"]
        if bottle: nouns=[bottle[0]]+[n for n in nouns if n is not bottle[0]]
    kind=nouns[0][3] if nouns else None
    terms=[t for n in nouns[:1] for t in n[4]]
    sec=[t for n in nouns[1:] if n[3]!=kind and n[3] in ("tag","label","bag","pouch") for t in n[4]]  # 꾸밈말로 붙은 태그·지갑류만 보조 낱말로
    group=f["mats"][0][2] if f["mats"] else None
    # 12/8 모자 · 목도리 · 담요 · 장갑 · 티셔츠의 '아크릴'은 플라스틱 판이 아니라 아크릴 섬유
    if kind in ("headwear","scarf","blanket","glove","tshirt","socks") and f["mats"] and f["mats"][0][1]=="아크릴":
        f["mats"]=[(f["mats"][0][0],"아크릴","synthetic",["합성섬유","인조섬유","방직용 섬유"])]+f["mats"][1:]; group="synthetic"
    pouch = kind in ("bag", "pouch") and "파우치" in name
    bag_case = BAG_CASE.search(nu) if pouch else None
    general_pouch = pouch and not bag_case and not SPECIAL_POUCH.search(nu) and GENERAL_STORAGE.search(nu)
    if bag_case:
        kind="bag"; terms=[norm(bag_case.group())]
    if general_pouch:
        kind="bag"; terms=[]
    if kind=="pouch" and re.search(r"동전|코인",nu): terms=["포켓이나 핸드백에 넣어"]
    # 집게: 음식·조리용이 아니면 식탁·주방용(8215·3924)이 아님
    if kind=="shopping_bag" and group in PLASTICS|{"coated_textile"} and re.search(r"보냉|보온|단열|쿨러",nu): kind="bag"; terms=["단열가방"]
    if kind=="cutlery" and nouns[0][2]=="집게" and not FOOD.search(nu):
        kind="clip_office" if OFFICE.search(nu) else "clip"; terms=["클립"]
    # 바닥에 두는 가구가 아니라 작은 진열 소품·벽 부착 소품이면 가구(9403) 아님
    small_furniture=kind=="furniture" and bool(re.search(r"탁상|소형|미니",nu))
    if kind=="furniture" and re.search(r"소형|미니|탁상|자석|타공판",nu): kind="misc"; terms=[]
    # 플라스틱 원단·필름·시트(완제품이 아님)
    if (kind in ("banner",None) or kind=="print" and re.search(r"(원단|필름\s*롤?)$",name)) and (group in PLASTICS or group=="coated_textile") and re.search(r"원단|필름|시트",name):
        kind="sheet_layered" if (group=="coated_textile" or re.search(r"직물|섬유|부직포|종이|펄프|판지|금속|알루미늄|호일|발포|폼|보강",(nu+" "+(inp.get("material") or "")).replace("이형필름",""))) else "sheet"
        terms=[]; group="plastic" if group=="coated_textile" else group
    heads_override=None
    question_key=None
    choice_prefixes=()
    answers=inp.get("classification_answers") or {}
    preferred_prefix=None
    # 가공 대상과 필름 자체를 구분하고, 필름 자체의 적층·보강 근거를 확인한다.
    film_name = name.replace("무인쇄", "").replace("비인쇄", "")
    if group in PLASTICS and re.search(r"필름\s*(?:롤)?$", name) and not re.search(r"인쇄|접착|점착", film_name):
        layered = re.search(r"직물|섬유|부직포|종이|펄프|판지|금속|알루미늄|호일|발포|폼|보강", (name+" "+(inp.get("material") or "")).replace("이형필름",""))
        kind = "sheet_layered" if layered else "sheet"
        terms=["롤 모양"] if "롤" in name else []
    if group in PLASTICS and kind in ("misc","ornament") and "장식" in use and re.search(r"장식.*(?:연결|부착)\s*고리", name) and not re.search(r"열쇠|키링",nu):
        kind="ornament"; terms=["장식용품","작은 조각상"]
    if kind=="bag" and "핸드백" in name and group=="leather" and re.search(r"페이턴트",inp.get("material") or ""):
        preferred_prefix="420221"; terms=["핸드백","페이턴트 레더"]
    if kind=="pouch" and "방수" in name and re.search(r"접어.*밀봉|밀봉\s*스틱",nu):
        kind="bag"; terms=[]
        preferred_prefix="42029"
    if kind=="case" and re.search(r"장신구|목걸이|반지|귀걸이",nu) and re.search(r"경첩|지퍼",name) and re.search(r"고정판|고정장치|전용\s*홈",name):
        heads_override=["4202"]; terms=["신변장식용품","케이스"]
        preferred_prefix="42029"
    if group in PLASTICS and (re.search(r"절구",name) and re.search(r"다지",nu) or
                              kind=="cutlery" and re.search(r"스푼|숟가락",name) and re.search(r"떠먹|식사|시식|음식|아이스크림",use)):
        kind="kitchen"; terms=["식탁용품","주방용품"]
        preferred_prefix="392410"
    if kind=="keyring" and not inp.get("material"):
        ring_material=re.search(r"(철강|철제|스테인리스|강철|아연|알루미늄)\s*(?:키링|열쇠고리)", name)
        if ring_material and re.search(r"장식|피규어|참\s*부착", name):
            ring_mats=find_materials(ring_material.group(1))
            if ring_mats:
                f["mats"]=ring_mats
                group=ring_mats[0][2]
    if use_c and kind=="bag" and "크로스백" in name and "핸드백" not in name and re.search(r"소지품", use):
        handbag=bool(re.search(r"(?:일상|외출).*핸드백", f["text"]))
        special=bool(re.search(r"방수\s*밀봉|밀봉\s*방수|공구\s*전용|접어\s*(?:봉합|밀봉)", f["text"]))
        answer=answers.get("bag_body")
        if not special and (answer=="handbag" or (handbag and answer is None)):
            preferred_prefix="42022"; terms=["핸드백"]
        elif not handbag and (answer=="special_container" or (special and answer is None)):
            preferred_prefix="42029"; terms=[]
        else:
            question_key="bag_body"
            choice_prefixes=("42022","42029")
    # 12/1 새 사례(개발용) 반영 ─ 관세율표 원칙에 따른 일반 규칙만
    # 방수 코팅(PVC·PU 도포) 직물 앞치마는 도포 직물 의류(6210)
    if kind=="apron" and group not in PLASTICS and re.search(r"방수|코팅|도포|염화비닐|PVC|PU",nu+" "+(inp.get("material") or "")):
        heads_override=["6210"]; terms=["의류"]; choice_prefixes=("62105","62104")
    # 플라스틱·실리콘 테이블 매트는 식탁용품(3924.10)
    if kind=="table_linen" and group in PLASTICS and re.search(r"매트",name) and not re.search(r"식탁보|테이블보",name):
        heads_override=["3924"]; kind="kitchen"; terms=["식탁용품"]; preferred_prefix="392410"
    # 전사·판박이 스티커(물·압력으로 옮겨 붙이는 것)는 전사지(4908)
    if re.search(r"전사|판박이|타투|문신",name) and kind in (None,"label","print","misc","sticker"):
        heads_override=["4908"]; kind="print"; terms=["전사지"]; preferred_prefix="4908"
    # 부직포 가방: 오래 쓰는 가방(4202.92) / 상품 포장·운반용 포대(6305.39) 둘 다 보여 줌, 포장·홍보 단서가 있으면 6305 먼저
    if kind in ("bag","shopping_bag") and re.search(r"부직포",name+" "+(inp.get("material") or "")) and not re.search(r"보냉|보온|단열|지갑|핸드백|파우치|필통|케이스",nu):
        heads_override=["4202","6305"]; kind="bag"; terms=["쇼핑백"]
        pack_cue=re.search(r"포장|운반|홍보|판촉|로고|일회용",nu) and not re.search(r"다회용|장바구니|접이식|오래",nu)
        choice_prefixes=("630539","42029") if pack_cue else ("42029","630539")
    # 플라스틱 쇼핑백: 일회용 비닐 봉투(3923.2) / 오래 쓰는 플라스틱 시트 가방(4202.92-1) 둘 다 보여 줌
    elif kind=="shopping_bag" and (group in PLASTICS or group=="coated_textile") and not re.search(r"보냉|보온|단열",nu):
        heads_override=["3923","4202"]
        durable=re.search(r"직물|타포린|적층|다회용|장바구니|오래|에코",nu)
        choice_prefixes=("4202921","39232") if durable else ("39232","4202921")
    # 가장자리만 붙는 플라스틱 봉인 시트는 점착 시트(3919)가 아니라 그 밖의 플라스틱 제품(3926.90)
    if kind=="label" and group in PLASTICS and re.search(r"가장자리만|테두리만|봉인용",nu):
        heads_override=["3926"]; kind="misc"; terms=[]; preferred_prefix="392690"
    # 완충재: 롤·시트로 감긴 기포 시트(에어캡)는 3921.1, 공기를 채운 주머니형 에어 쿠션은 포장용품(3923.90)
    if kind=="cushioning":
        if re.search(r"주머니|쿠션|베개|필로우",nu): heads_override=["3923"]; preferred_prefix="392390"
        else: heads_override=["3921"]; terms=["셀룰러"]; preferred_prefix="39211"
    # 아이스팩: 젤·냉매제가 든 것은 조제품(3824.99), 물만 넣은 플라스틱 팩은 플라스틱 제품(3926.90)
    if kind=="ice_pack" and group in PLASTICS:
        heads_override=["3926"]; preferred_prefix="392690"
    # 유리 뚜껑·마개는 유리 용기 마개(7010.20)
    if kind=="closure" and re.search(r"유리",inp.get("material") or ""):
        heads_override=["7010"]; terms=["마개","뚜껑"]; preferred_prefix="701020"
    # 바닥에 세우는 매장용 행거 스탠드·의류 진열대는 가구(9403)
    if kind=="hanger" and re.search(r"스탠드|바퀴",name) and not re.search(r"거치|문\s*상단|벽|걸이용",name):
        kind="furniture"; terms=["가구"]
    # 머리핀·헤어 집게는 빗·머리핀(9615)
    if re.search(r"헤어\s*(?:집게|핀|클립|롤)|머리\s*(?:핀|집게)|머리핀|헤어핀",name):
        heads_override=["9615"]; kind="misc"; terms=["머리핀","컬핀","헤어"]
    # 플라스틱(실리콘·PVC·비닐) 앞치마·턱받이는 플라스틱 의류 부속품(3926.20)
    if (kind=="apron" or re.search(r"턱받이",name)) and group in PLASTICS:
        heads_override=["3926"]; terms=["의류","의류 부속품"]; preferred_prefix="392620"
    # 판매·상품 포장용 투명 플라스틱 파우치는 가방(4202)이 아니라 포장용 봉투(3923)
    if kind in ("pouch","bag") and group in PLASTICS and re.search(r"포장",name+" "+use) and re.search(r"투명|지퍼",name) and not re.search(r"소지품|휴대",use):
        heads_override=["3923"]; kind="pack"; terms=["포대","봉투"]; preferred_prefix="39232"
    # 경첩식 보석·장신구 보관 상자는 4202.9 (판매 포장용 종이상자는 4819)
    if kind in ("box","pack") and re.search(r"보석|장신구|주얼리",nu) and re.search(r"경첩|보관",nu) and not re.search(r"판매",use):
        heads_override=["4202"]; terms=["케이스"]; preferred_prefix="42029"
    # 열수축 라벨(점착 아님)은 3919가 아니라 인쇄물(4911.99)
    if kind=="label" and re.search(r"수축|슈링크",name) and not re.search(r"점착|접착",nu):
        heads_override=["4911"]; kind="print"; terms=[]; preferred_prefix="491199"
    # 장신구·시계 보관 케이스는 4202.9 (안경 케이스는 4202.1)
    if kind=="case" and re.search(r"장신구|반지|목걸이|귀걸이|팔찌|시계",nu) and not re.search(r"안경",nu):
        heads_override=["4202"]; terms=["케이스"]; preferred_prefix="42029"
    # 공구·카메라·악기·장비 전용 케이스(외피+잠금·프레임)는 4202.1
    elif kind=="case" and re.search(r"공구|카메라|악기|장비",nu) and re.search(r"잠금|프레임|손잡이|폼|하드",nu):
        heads_override=["4202"]; terms=["슈트케이스","케이스"]; preferred_prefix="42021"
    # 내용(설명·그림·순서·정보)을 인쇄한 시트·판지는 원단이 아니라 인쇄물(4911)
    # 이름 끝이 '○○ 백'이면 가방 (기프트 백, 단열 백 등)
    if kind is None and re.search(r"(?:^|\s)백$",name): kind="bag"; terms=["단열가방"] if re.search(r"단열|보냉|보온",nu) else []
    if kind in (None,"sheet","sheet_layered","misc") and re.search(r"인쇄",name) and re.search(r"설명|그림|순서|정보|안내|문구|약품명|제품명",name) and not re.search(r"무인쇄|비인쇄",name) \
       and not re.search(r"백$|가방|파우치|봉투|상자|박스|컵|병|용기|밴드|스티커|라벨",name):
        heads_override=["4911"]; kind="print"; terms=[]
        if re.search(r"제품명|상품명|약품명|브랜드|광고|홍보|제품\s*설명|상품\s*설명",name): preferred_prefix="491110"
        elif re.search(r"교육|학습|안내",use) and not re.search(r"전시|장식|감상",use): preferred_prefix="491199"
        elif re.search(r"그림|사진|도안|일러스트",name): preferred_prefix="491191"
    if kind in ("print","postcard","calendar") and not f["mats"]: group="paper"   # 인쇄물은 재질이 없으면 종이로 봄
    # 광고·홍보용 인쇄물이면 물건 이름보다 인쇄물이 우선 (관세율표 4911.10)
    NOT_AD={"명함","카드","보증서","설명서","안내서","포토카드","트레이딩 카드"}  # 홍보용이라 해도 광고물(4911.10)이 아닌 인쇄물
    leaflet = kind=="print" and nouns and nouns[0][2] in LEAFLET
    advertising = (bool(AD.search(use)) if use else f["inferred_use"]=="advertising") if leaflet else bool(AD.search(nu))
    if advertising and (kind in (None,"print","stationery","textile","ornament")) and not (nouns and nouns[0][2] in NOT_AD) and \
       (f["mats"] and f["mats"][0][2] in ("paper","paperboard") or kind=="print"):
        kind="print"; terms=["광고 선전물","카탈로그"]+terms
    elif kind=="print" and nouns and nouns[0][2] in LEAFLET:
        heads_override=["4901"]; terms=["리플릿","소책자"]   # 광고가 아닌 안내 인쇄물은 제4901호
    # 포장·담는 용도의 플라스틱 케이스·병은 운반·포장용기(3923)
    if kind in ("case","tableware","tray") and re.search(r"포장|담[는아]|운반|판매용",nu) and \
       f["mats"] and f["mats"][0][2] in PLASTICS:
        kind="pack"; terms=["포장용기","상자","케이스"]+terms
        if re.search(r"컵",name) and not preferred_prefix: preferred_prefix="392390"   # 포장용 컵은 상자·케이스(3923.10)가 아닌 그 밖의 것
    # 알루미늄 호일 식품 용기(일회용 포함)는 운반용 용기(7612)가 아니라 식탁·주방용품(7615)
    if kind=="pack" and group=="aluminium" and re.search(r"호일|포일|쿠킹",nu) and re.search(r"식품|음식|조리|요리|국|탕",nu):
        kind="kitchen"; terms=["주방용품","식탁용품"]
    # 식품을 보관·조리하는 내열·밀폐 용기는 운반·포장용(3923)이 아니라 주방용품(3924)
    if kind=="pack" and group in PLASTICS and re.search(r"보관|전자레인지|오븐|밀폐|내열|조리",nu) and not re.search(r"배달|판매|출고|일회용|테이크아웃",nu):
        kind="kitchen"; terms=["주방용품","식탁용품"]
    if kind=="pack" and group in ("porcelain","ceramic") and re.search(r"식품|음식|도시락",nu) and re.search(r"보관|저장|도시락|식탁",nu):
        kind="kitchen"; terms=["주방용품","식탁용품"]
        if use_c and group=="porcelain" and not re.search(r"커피\s*세트|티\s*세트", name):
            dish=bool(re.search(r"공기|대접|접시|찬기", name))
            drinkware=bool(re.search(r"찻잔|머그|주전자", name))
            answer=answers.get("porcelain_vessel_form")
            if not drinkware and (answer=="bowl_or_dish" or (dish and answer is None)):
                preferred_prefix="6911102000"
            elif not dish and (answer=="other_tableware" or (drinkware and answer is None)):
                preferred_prefix="6911109000"
            else:
                question_key="porcelain_vessel_form"
                choice_prefixes=("6911102000","6911109000")
    if use_c and kind=="pack" and group in PLASTICS and re.search(r"일회용.*(?:식품|음식).*용기",name):
        table_service=bool(re.search(r"식탁.*(?:제공|섭취)|바로\s*(?:먹|제공)",use))
        transport=bool(re.search(r"판매|출고|배달|유통|테이크아웃",use))
        answer=answers.get("food_container_use")
        if not transport and (answer=="table_service" or (table_service and answer is None)):
            kind="kitchen"; terms=["식탁용품"]
            preferred_prefix="392410"
        elif not table_service and (answer=="transport_packaging" or (transport and answer is None)):
            heads_override=["3923"]
        else:
            heads_override=["3923","3924"]; terms=["용기","식탁용품"]
            question_key="food_container_use"
            choice_prefixes=("3923","392410")
    if kind in ("pack","box") and group in PLASTICS and re.search(r"보냉\s*(?:박스|상자)|아이스박스",name) and "단열" in name and re.search(r"보관",use) and not re.search(r"출고|배송|판매",use):
        kind="kitchen"; terms=["가정용품"]
    # 그림·캐릭터 장식용 스티커·데코 테이프는 표시용 라벨(4821·3919)이 아니라 인쇄물(4911)
    if kind in ("label","tape") and re.search(r"데코|장식|꾸미기|다꾸|캐릭터|그림",nu) and not re.search(r"바코드|표시|안내|경고|주의|정보",nu):
        heads_override=["4911"]; kind="print"; terms=[]
    # 12/7 펄프(제지용 펄프)로 만든 트레이 · 용기 · 접시는 몰드 펄프 제품(4823.70)이 우선 (관세청 결정 사례)
    if group=="pulp" and kind in ("tray","pack","tableware","closure") and preferred_prefix is None and not heads_override:
        preferred_prefix="482370"
    # 12/7 관세청 사례 29건 반영: 뜨개(편물) 모자는 6505.00-901x, 탁상용 작은 나무 진열 소품은 제94류 가구가 아닌 4420.90,
    # 볼체인(구슬 줄)에 장식만 단 열쇠고리는 철강 체인(7315.89)
    # 12/8 관세청 사례 24건 반영 ─ 관세율표 구조에 따른 일반 규칙만
    # 짚 · 종이 실 · 라피아 같은 스트립을 엮어 만든 모자는 직물 모자(6505)가 아니라 제6504호
    if kind=="headwear" and re.search(r"밀짚|짚|라피아|왕골|파나마|엮|꼰|스트립|종이\s*실|페이퍼",nu) and not heads_override:
        heads_override=["6504"]
    # 나무 식탁 · 주방용품: 열대산 목재라고 적지 않았으면 4419.20이 아니라 4419.90
    if group=="wood" and kind in ("tableware","kitchen","tray","cutlery","knife") and preferred_prefix is None and not heads_override \
       and not re.search(r"열대|티크|마호가니|메란티|사펠리|이로코",nu+" "+(inp.get("material") or "")):
        preferred_prefix="441990"
    elif kind=="headwear" and group=="paper" and re.search(r"파티|고깔|일회용|위생",nu) and not heads_override:
        heads_override=["6506","6504"]; preferred_prefix="650699"   # 엮지 않은 종이 모자는 그 밖의 재료 모자
    # 플라스틱 칼 · 수저는 식탁 · 주방용품(3924.10)
    if kind in ("knife","cutlery") and group in PLASTICS and preferred_prefix is None and not heads_override:
        preferred_prefix="392410"
    metal_group=group in ("steel","aluminium","copper","metal","zinc")
    # 칼: 버터 · 생선용 칼은 스푼 · 포크와 같은 8215, 그 밖에는 8211 (식탁용 / 그 밖의 고정 날 / 접이식 · 커터)
    if kind=="knife" and (metal_group or group is None) and not heads_override:
        if re.search(r"버터|생선",nu): kind="cutlery"; heads_override=["8215"]; terms=[]; preferred_prefix="821599"
        elif re.search(r"세트",name): preferred_prefix="821110"
        elif re.search(r"접이|접는|폴딩|커터|주머니",nu): preferred_prefix="821193"
        elif re.search(r"주방|식칼|과도|셰프|요리|조리|캠핑",nu): preferred_prefix="821192"
        else: preferred_prefix="821191"
    # 스푼 · 포크 · 젓가락을 묶은 세트는 낱개 코드가 아니라 세트(8215.20, 귀금속 도금이 있으면 8215.10)
    if kind=="cutlery" and metal_group and re.search(r"세트",name) and preferred_prefix is None and not heads_override:
        preferred_prefix="821510" if re.search(r"금도금|은도금|귀금속",nu) else "821520"
    # 티셔츠(편물): 면이면 6109.10, 합성섬유면 6109.90-30
    if kind=="tshirt" and not heads_override:
        fibre=[m[2] for m in f["mats"] if m[2]!="knit"]
        if fibre and fibre[0]=="cotton": preferred_prefix="6109101"
        elif fibre and fibre[0]=="synthetic": preferred_prefix="61099030"
    # 12/8 박람회 · 상담회 판촉물 (관세청 사례 18건 반영)
    # 뱃지 · 핀버튼: 비금속(卑金屬) 뱃지는 모조 신변장식용품 브로치(7117.19-4000), 플라스틱 · 천 등은 7117.90
    if kind=="badge" and not heads_override:
        preferred_prefix="7117194" if (metal_group or group is None) else "711790"
    # 자석 · 냉장고 마그넷: 겉이 플라스틱이어도 자석이 본질. 네오디뮴 등 금속 자석 8505.11, 고무 · 페라이트 자석 8505.19
    if kind=="magnet" and not heads_override:
        mtxt=nu+" "+(inp.get("material") or "")
        preferred_prefix="8505191" if re.search(r"페라이트|산화철",mtxt) else "850519" if re.search(r"고무|시트|종이",mtxt) else "8505119"
    # 양말: 면 6115.95, 합성섬유 6115.96, 그 밖의 섬유 6115.99
    if kind=="socks" and not heads_override:
        fibre=[m[2] for m in f["mats"] if m[2]!="knit"]
        preferred_prefix={"cotton":"611595","synthetic":"611596"}.get(fibre[0] if fibre else None, "611599" if fibre else None)
    # 수세미: 섬유 수세미는 청소용 포(6307.10), 철 수세미는 7323.10
    if kind=="scrubber" and not heads_override:
        if group=="steel": preferred_prefix="732310"
        elif group in TEXTILES or group is None: preferred_prefix="630710"
    # 마스크(얼굴 가리개): 수술용 · 보건용 · 비말차단용이라고 적지 않으면 그 밖의 안면마스크
    if kind=="textile" and nouns and nouns[0][2]=="마스크" and not re.search(r"팩|시트",name) and not heads_override:
        heads_override=["6307"]
        preferred_prefix="6307904010" if re.search(r"수술|덴탈",nu) else "6307904020" if re.search(r"보건|KF|황사|방역",nu) else "6307904030" if re.search(r"비말",nu) else "6307904090"
    # 지퍼백 · 비닐봉투: 플라스틱 포장대(3923.2). 폴리에틸렌이면 3923.21, 다른 플라스틱이라고 적으면 3923.29
    if kind=="poly_bag" and (group in PLASTICS or group is None) and not heads_override:
        mword=f["mats"][0][1] if f["mats"] else ""
        preferred_prefix="392329" if mword in ("PP","폴리프로필렌","PET","PVC","폴리염화비닐","PS","폴리스티렌","EVA") else "392321"
    if kind=="headwear" and re.search(r"편물|니트|뜨개|메리야스",nu) and preferred_prefix is None and not heads_override:
        preferred_prefix="650500901"
    if small_furniture and group=="wood" and preferred_prefix is None and not heads_override:
        heads_override=["4420"]; preferred_prefix="4420909020"
    if kind=="keyring" and re.search(r"볼\s*체인|구슬\s*줄",nu) and group in ("steel","stainless") and preferred_prefix is None and not heads_override:
        heads_override=["7315"]; preferred_prefix="731589"
    # 12/7 '비진공 · 진공 아님'이라고 적은 스테인리스 텀블러는 진공 용기(9617)가 아니라 식탁용품(7323.93)
    if kind=="tumbler" and group=="steel" and re.search(r"비진공|진공\s*(?:이\s*)?(?:아님|아닌)",nu) and not f["vacuum"] and not heads_override:
        kind="tableware"; heads_override=["7323"]; preferred_prefix="732393"
    if kind in ("tableware","tumbler","kitchen","pack","box","bottle_pack") and f["vacuum"]: kind="vacuum"; terms=["진공 플라스크","보온 도시락"]+terms
    mat_terms=[t for m in f["mats"][:2] for t in m[3]]
    if kind in ("sheet","sheet_layered"):
        first=[m for m in f["mats"] if m[2] in PLASTICS][:1]
        if first: mat_terms=list(first[0][3])
    heads=heads_override
    if use_c and kind and not heads:
        heads=headings_for(kind,group) if group else None
        if heads is None: heads=all_headings(kind)
    if heads:
        pool=[c for c in LEAVES if c[:4] in heads]
        base={h:100-10*i for i,h in enumerate(heads)}
    else:
        nt=[norm(t) for t in terms]
        pool=[c for c in LEAVES if any(t and t in PATHTXT[c] for t in nt)] if nt else []
        base={}
    scored=[]
    for c in pool:
        if bag_case and c.startswith("4202") and not c.startswith("42021"):
            continue
        if general_pouch and preferred_prefix is None and c.startswith("4202") and not c.startswith("42029"):
            continue
        s=base.get(c[:4],50)+leaf_score(c,terms,mat_terms,f["text"],sec,f["dims"])
        if not heads:
            s+=sum(8 for t in terms if norm(t) in PATH[c][0])
        scored.append((s,c))
    scored.sort(key=lambda x:(not (preferred_prefix and x[1].startswith(preferred_prefix)), -x[0],x[1]))
    if choice_prefixes:
        # 보류 시 구분할 분기마다 첫 후보를 먼저 보여 준다.
        alternatives = [next((entry for entry in scored if entry[1].startswith(prefix)), None) for prefix in choice_prefixes]
        alternatives = [entry for entry in alternatives if entry is not None]
        scored = alternatives + [entry for entry in scored if entry not in alternatives]
    return dict(nouns0=(nouns[0][2] if nouns else None),kind=kind,group=group,heads=heads,candidates=[c for s,c in scored[:top]],scores=dict((c,s) for s,c in scored),facts=f, question_key=question_key)

POSTER={"포스터"}
POSTER_CUE=r"홍보|광고|판촉|선전|매장|상품|제품|그림|사진|아트|일러스트|캐릭터|명화|풍경|인테리어|장식"
PAPER_DEFAULT={"냅킨","키친타월","티슈","휴지","메모지","포스트잇","메모 패드","메모패드","수첩","노트","다이어리","종이컵","시식컵"}   # 재질을 안 쓰면 종이로 본다 (직물 냅킨은 재질 '면' 등을 고르면 6302)

def decide(inp, use_c=True, long=False):
    """3단계: 대표 추천 또는 보류+질문."""
    r=search(inp,use_c,long)
    f=r["facts"]; kind=r["kind"]
    if use_c and r["nouns0"] in PAPER_DEFAULT and not f["mats"] and not inp.get("material"):
        return decide({**inp,"material":"종이"},use_c,long)
    # 12/1 짧은 이름 '포스터'만으로는 매장 홍보물(4911.10)인지 그림 인쇄물(4911.91)인지 모름 → 용도를 묻는다
    if use_c and kind=="print" and r["nouns0"] in POSTER and not f["explicit_use"] and not re.search(POSTER_CUE,f["text"]):
        cands=["4911100000","4911919000"]+[c for c in r["candidates"] if c not in ("4911100000","4911919000")]
        return dict(r,candidates=cands,held=True,question="용도(매장 홍보·광고용인지 그림·사진 장식용인지)",primary=None)
    if not kind:
        return dict(r,held=not r["candidates"],question="물품 종류·용도(무엇에 쓰는 물건인지)" if not r["candidates"] else None,primary=(r["candidates"] or [None])[0])
    if use_c and not f["mats"] and kind not in ("vacuum","print","postcard","calendar"):
        top=(r["candidates"] or [""])[0][:4]
        splits=len(all_headings(kind))>1 or any(w in lab for c in LEAVES if c[:4]==top for lab in PATH[c][1:] for w in MAT_WORDS)
        if splits: return dict(r,held=True,question="주된 재질",primary=None)
    cands=r["candidates"]
    if r["question_key"]:
        question, choices=CLASSIFICATION_QUESTIONS[r["question_key"]]
        return dict(r,held=True,question=question,primary=None,
                    answer_choices={**choices,"unknown":"둘 다 해당하거나 잘 모르겠음"})
    if use_c and kind=="print" and r["nouns0"] in LEAFLET and not f["explicit_use"]:
        return dict(r,held=True,question="용도(광고·홍보용인지 안내·설명용인지)",primary=None)
    if use_c and cands:
        best=cands[0]; bs=r["scores"][best]; top=best[:4]
        near=[c for c in LEAVES if c[:4]==top and r["scores"].get(c,-1e9)>=bs-3]
        # 고른 호 안에서 크기·용량 조건 줄이 대표와 엇비슷한데 그 수치가 없으면 보류
        for c in near:
            for raw in RAW[c][1:]:
                sc=size_cond(raw)
                if sc and not f["dims"][sc[0]]:
                    return dict(r,held=True,question="크기·용량(수치)",primary=None)
        # 국문판/외국어판으로 갈리는데 언어를 모르면 보류
        if any("국문판" in lab for c in near for lab in PATH[c][1:]) and not re.search(r"국문|한글|한국어|영문|영어|외국어|중국어|일본어|베트남어|다국어",f["text"]):
            # 채채 결정(11/30): 언어를 모르면 국문판·외국어판 두 코드를 함께 보여 주고 사람이 고름
            opts=[c for c in near if any("국문판" in lab for lab in PATH[c][1:])]
            sib=[c for c in LEAVES if opts and c[:6]==opts[0][:6] and c not in opts]
            return dict(r,held=True,question="인쇄 언어(국문/외국어)",primary=None,
                        options=[{"hsk10":c,"when":"국문으로 인쇄"} for c in opts[:1]]+[{"hsk10":c,"when":"외국어로 인쇄"} for c in sib[:1]])
    return dict(r,held=False,question=None,primary=(cands or [None])[0])
