// 원재료 이름으로 알레르기 제안 (12/9 채채: "줄마다 하나하나 입력해야 해?") — 한국 표시 대상 22종 기준.
// 제안만 한다: 사람이 [넣기]를 눌러야 값이 들어가고, 그래도 확인은 사람이 한 것(확인됨)으로 남는다. 저장 · AI 호출 없음.
// 낱말이 겹치기만 하면 제안하므로 틀릴 수 있다(예: '땅콩버터향' → 땅콩). 실제 원료 사양서로 확인하는 게 원칙.
//
// 12/10 PR #50 3차: 꾸밈말 · 넓은 이름만 있는 줄(분말 · Starch · Oil)은 원료가 없으므로 '없음 일괄' 대상이 아니다 (known_free)
// 12/10 PR #50 리뷰(정현님): 메밀 → 메밀 · 밀, 땅콩 → 땅콩 · 대두로 제안되고, 제안이 없는 '난류'가 [나머지 모두 없음]으로 확정됐다.
// 사례를 하나씩 막지 않고 세 가지 규칙으로 바꾼다.
//  ① 긴 낱말 안에 든 짧은 낱말은 세지 않는다 (메밀 속 밀 · 땅콩 속 콩 · 밀크 속 밀)
//  ② 22종의 이름 자체(난류 · 알류 · 조개류 …)와 흔한 다른 이름을 모두 제안 낱말로 둔다
//  ③ 이름만으로 알 수 없는 줄은 null(직접 확인)을 돌려준다 — 화면이 제안도 '없음 일괄'도 하지 않고 사람이 그 줄을 직접 확인한다.
//     · 수출국에서만 표시 대상인 원료(참깨 · 견과 · 생선 · 겨자 · 셀러리 · 보리 · 귀리 등) — 22종 밖이라 제안할 이름이 없지만 '없음'으로 확정하면 안 된다
//     · 여러 원료가 섞인 가공 원료(소스 · 시즈닝 · 조미 · 믹스 · 향료 · 면 · 어묵 등)인데 제안 낱말이 하나도 없을 때
//
// 12/10 PR #50 재검토(정현님): '살균액란' · '귀리우유'가 [나머지 모두 없음]에 들어가 '없음'으로 저장됐다.
//  막을 낱말을 하나씩 늘리는 방식은 모르는 이름이 나올 때마다 샌다 → 방향을 뒤집는다.
//  ④ '없음 일괄' 대상([])은 이름 전체가 '알레르기가 없는 것으로 아는 원료 낱말'(SAFE)로만 이뤄진 줄뿐이다.
//     모르는 낱말이 한 글자라도 남으면 null(직접 확인). 모르는 이름이 '없음'으로 미리 확정되는 길이 없다
//  ⑤ 수출국 표시 대상(귀리 · 참깨 …)은 다른 낱말을 지우기 전의 원래 이름에서 찾는다 ('귀리우유'에서 우유가 아니라고 지울 때 귀리도 같이 지워졌음)
const RULES: [string, RegExp][] = [
  ['알류', /난류|알류|계란|달걀|난백|난황|전란|난각|난분|액란|건조란|가공란|유정란|무정란|구운란|훈제란|염지란|메추리란|란(?:백|황)|[가-힣]란(?:액|분말|분)(?![가-힣])|메추리알|오리알|(?<![가-힣])알(?![가-힣])|에그|마요네즈|\beggs?\b|egg\s*(?:white|yolk|powder)|mayonnaise|albumen|ovalbumin|lysozyme|라이소자임/gi],
  ['우유', /우유|유청|분유|치즈|버터|크림|카제인|유당|연유|요거트|요구르트|탈지유|전지유|유제품|유크림|유단백|유지방|밀크|milk|whey|cheese|butter|cream|lactose|casein|yogh?urt|dairy/gi],
  ['메밀', /메밀|buckwheat|soba/gi],
  ['땅콩', /땅콩|피넛|peanut|groundnut/gi],
  ['대두', /대두|콩|간장|된장|고추장|청국장|쌈장|춘장|두부|두유|유부|레시틴|낫토|템페|에다마메|soy|tofu|miso|edamame|lecithin/gi],
  ['밀', /밀|소맥|글루텐|빵가루|부침가루|튀김가루|세몰리나|듀럼|쿠스쿠스|세이탄|wheat|gluten|semolina|durum|couscous|seitan/gi],
  ['고등어', /고등어|mackerel/gi],
  ['게', /(?<![가-힣])게(?![가-힣])|꽃게|대게|홍게|킹크랩|게살|게장|crab/gi],
  ['새우', /새우|쉬림프|shrimp|prawn/gi],
  ['돼지고기', /돼지|돈육|돈지|돈골|돈피|포크|라드|베이컨|pork|lard|bacon|\bham\b/gi],
  ['복숭아', /복숭아|황도|백도|천도복숭아|peach|nectarine/gi],
  ['토마토', /토마토|케첩|케찹|tomato|ketchup/gi],
  ['아황산류', /아황산|이산화황|메타중아황산|sulfite|sulphite|sulfur\s*dioxide|sulphur\s*dioxide/gi],
  ['호두', /호두|walnut/gi],
  ['닭고기', /닭|계육|치킨|chicken/gi],
  ['쇠고기', /쇠고기|소고기|우육|우지|사골|비프|beef|tallow/gi],
  ['오징어', /오징어|squid|calamari/gi],
  ['조개류', /조개|패류|(?<![가-힣])굴(?!비)|굴소스|전복|홍합|바지락|가리비|재첩|꼬막|오이스터|oyster|clam|mussel|scallop|abalone/gi],
  ['잣', /(?<![가-힣])잣(?![가-힣])|잣가루|pine\s*nut/gi],
];

// 알레르기 낱말이 들어 있지만 그 원료가 아닌 이름: 제안 낱말을 맞추기 전에 지우거나(→ ' ') 진짜 원료만 남긴다.
//  여기서 지운다고 '없음'으로 보는 것은 아니다 — '없음 일괄' 대상인지는 아래 SAFE 낱말로 원래 이름을 따로 읽어 정한다
const NOT_THAT: [RegExp, string][] = [
  [/(?:땅콩|피넛)\s*버터/g, '땅콩'], [/peanut\s*butter/gi, 'peanut'],                       // 땅콩버터는 우유가 아니다
  [/(?:코코아|카카오|시어|망고)\s*버터|버터\s*넛|(?:cocoa|cacao|shea)\s*butter|butter\s*nut/gi, ' '],
  [/(?:코코넛|쌀|귀리|오트)\s*(?:밀크|우유|크림)|(?:coconut|rice|oat)\s*(?:milk|cream)|cream\s*of\s*tartar/gi, ' '],
  [/(?:아몬드|캐슈)\s*(?:밀크|우유|버터)/g, '아몬드'], [/(?:almond|cashew)\s*(?:milk|butter)/gi, 'almond'],   // 견과는 아래 '직접 확인'으로 간다
  [/soy\s*milk|soya\s*milk/gi, 'soy'],
  [/(?:탈지|전지)\s*대두/g, '대두'],
  [/완두콩|강낭콩|병아리콩|커피콩|카카오콩|렌틸콩|렌즈콩|리마콩|동부콩|작두콩/g, ' '],
  [/(?:해바라기|유채)\s*레시틴|sunflower\s*lecithin/gi, ' '],
  [/로커스트\s*콩\s*검|locust\s*bean\s*gum|carob\s*bean\s*gum/gi, ' '],
  [/밀감|밀봉|밀키트|밀랍|밀폐|밀키/g, ' '],
];

// 'Wheat Free'·'글루텐프리'·'유당 무첨가'처럼 빠졌다는 표시가 있으면 낱말만 보고 제안하면 반대로 들어간다 → 제안하지 않음(null).
// 'nonfat'(탈지)·'프리미엄'은 빠졌다는 뜻이 아니라 넣지 않는다
const FREE_WORD = /free|without|\bno\b|무첨가|불포함|미함유|무함유|(?<!파)프리(?!미엄|카)|(?<![가-힣])무(?=밀|글루텐|유당|대두|계란|달걀|우유)/i;

// 22종 밖이지만 수출국(EU · 싱가포르 등)에서 표시 대상이거나, 22종 중 어느 것인지 이름만으로 정할 수 없는 원료 → 직접 확인
const OTHER_ALLERGEN = new RegExp([
  '견과', '너트', '아몬드', '헤이즐넛', '캐슈', '피칸', '피스타치오', '마카다미아', '브라질넛', 'tree\\s*nut', '(?<!pea|coco|wal|ground|pine\\s?|do|dough|butter)nuts?\\b', 'almond', 'hazelnut', 'cashew', 'pecan', 'pistachio', 'macadamia',
  '참깨', '참기름', '들깨', '흑임자', '들기름', '(?<![가-힣])깨(?![가-힣끗])', '깨소금', '깻', '타히니', 'sesame', 'tahini',
  '겨자', '머스타드', '머스터드', 'mustard', '셀러리', '샐러리', 'celery', '루핀', 'lupin',
  '생선', '어류', '어육', '연육', '멸치', '가다랑어', '가쓰오', '참치', '연어', '명태', '황태', '북어', '대구살', '꽁치', '정어리', '청어', '액젓', '젓갈', '어간장', '피시', '\\bfish', 'anchov', 'tuna', 'salmon', 'bonito', 'sardine',
  '갑각', '가재', '랍스터', '크릴', 'lobster', 'krill', 'crustacean', '연체', '문어', '낙지', '주꾸미', '쭈꾸미', '한치', '소라', '골뱅이', '달팽이', 'octopus', 'mollus',
  '보리', '맥아', '엿기름', '호밀', '귀리', '오트', '스펠트', 'barley', '\\bmalt(?:ed)?\\b', '\\brye\\b', '\\boats?\\b', 'spelt',
  '젤라틴', '콜라겐', '키토산', '글루코사민', '어유', '오메가', 'gelatin', 'collagen', 'chitosan', 'glucosamine', '\\bDHA\\b', '\\bEPA\\b',   // 돼지 · 소 · 생선 · 게 껍데기에서 올 수 있는 원료
  '(?:건|건조|말린)\\s*(?:포도|살구|망고|자두|무화과|사과|대추|감|바나나|파인애플|크랜베리|블루베리|과일|과실)', '건과', '곶감', '건자두', 'dried\\s+(?:fruit|apricot|grape|mango|plum|fig|apple|date|banana|pineapple|cranberr|blueberr)', 'raisin', 'prune', 'sultana',   // 말린 과일: 아황산류를 쓴 것이 많다
  '콩나물',   // 대두 싹: 22종 표시 대상인지 원료 사양서로 확인
  '명란', '어란', '날치알', '연어알', '청어알', '캐비아', '캐비어', '알탕', '\\broe\\b', 'caviar',   // 생선 알: 가금류 알(알류)이 아니라 어류
].join('|'), 'i');
// 여러 원료가 섞인 가공 원료: 제안 낱말이 하나도 없으면 속에 든 원료를 알 수 없다 → 직접 확인
const MIXED = new RegExp([
  '소스', '양념', '시즈닝', '조미', '스톡', '부용', '육수', '베이스', '믹스', '혼합', '복합', '가공품', '조제', '드레싱', '마요', '카레', '커리', '짜장',
  '스프(?!레이)', '향미유', '향료', '착향', '라면', '국수', '소면', '우동', '파스타', '스파게티', '마카로니', '누들', '만두', '어묵', '맛살', '소시지', '(?<![가-힣])햄(?![가-힣])',
  '빵', '과자', '쿠키', '비스킷', '크래커', '초콜릿', '초코', '튀김', '마가린', 'margarine',
  'sauce', 'seasoning', 'dressing', 'stock', 'broth', 'bouillon', '\\bmix', 'blend', 'flavou?r', 'curry', 'noodle', 'pasta', 'sausage', 'biscuit', 'cookie', 'cracker', 'chocolate', 'bread',
].join('|'), 'i');

// ── 알레르기가 없는 것으로 아는 원료 낱말 (한국 22종 · EU 14종 기준) ──
// 여기 낱말(과 꾸밈말 · 원산지)만으로 이름 전체가 이뤄질 때만 '없음 일괄' 대상이다. 원료가 무엇인지 정해지지 않는 넓은 이름
// (식용유 · 전분 · 야채 · 유화제 · 산화방지제 · 향료 …)은 넣지 않는다 — 속 원료가 대두 · 밀 · 아황산일 수 있다
const SAFE_WORDS = [
  // 물 · 당 · 소금
  '정제수', '물', '얼음', '탄산수', '생수', '설탕', '백설탕', '황설탕', '흑설탕', '갈색설탕', '정백당', '백당', '원당', '사탕수수당', '사탕수수', '비정제당', '물엿', '올리고당', '프락토올리고당', '이소말토올리고당',
  '포도당', '과당', '액상과당', '결정과당', '꿀', '벌꿀', '아카시아꿀', '스테비아', '스테비올배당체', '효소처리스테비아', '수크랄로스', '에리스리톨', '자일리톨', '소르비톨', '소비톨', '말티톨', '알룰로스', '말토덱스트린', '덱스트린', '당밀',
  '소금', '정제소금', '정제염', '천일염', '식염', '죽염', '꽃소금', '암염', '해염', '염화나트륨', '염화칼륨', '염화칼슘', '염화마그네슘', '간수',
  // 곡물 · 전분 (밀 · 보리 · 귀리 · 메밀 · 대두는 위 규칙에서 걸린다)
  '쌀', '멥쌀', '찹쌀', '현미', '백미', '흑미', '옥수수', '감자', '고구마', '타피오카', '카사바', '수수', '기장', '녹두', '팥', '율무', '퀴노아', '옥수수전분', '감자전분', '고구마전분', '타피오카전분', '쌀전분',
  // 채소 · 해조
  '마늘', '양파', '대파', '쪽파', '실파', '파', '부추', '생강', '고추', '홍고추', '청고추', '청양고추', '풋고추', '건고추', '고춧가루', '고추가루', '파프리카', '피망', '당근', '무', '배추', '양배추', '적양배추', '시금치', '오이',
  '호박', '단호박', '애호박', '가지', '버섯', '표고버섯', '표고', '양송이버섯', '양송이', '새송이버섯', '새송이', '팽이버섯', '느타리버섯', '목이버섯', '송이버섯', '브로콜리', '상추', '고사리', '도라지', '연근', '우엉', '미나리', '숙주',
  '청경채', '케일', '비트', '김', '미역', '다시마', '파래', '톳',
  // 과일
  '사과', '배', '레몬', '라임', '오렌지', '귤', '감귤', '유자', '매실', '포도', '딸기', '바나나', '파인애플', '대추', '감', '블루베리', '자몽', '수박', '참외', '석류', '무화과', '체리', '크랜베리',
  // 향신
  '후추', '후춧가루', '흑후추', '백후추', '통후추', '계피', '시나몬', '강황', '울금', '바질', '오레가노', '파슬리', '로즈마리', '타임', '월계수잎', '월계수', '고수', '커민', '큐민', '정향', '팔각', '산초', '초피', '카다멈', '육두구', '넛맥',
  '바닐라', '민트', '페퍼민트', '사프란', '회향', '펜넬', '올스파이스', '칠리', '할라피뇨',
  // 식초 · 주정
  '사과식초', '현미식초', '주정식초', '주정', '발효주정', '에탄올', '에틸알코올',
  // 식품첨가물 (용도 이름은 아황산 · 대두가 들 수 있는 산화방지제 · 보존료 · 표백제 · 유화제를 빼고)
  '구연산', '무수구연산', '젖산', '사과산', '주석산', '푸마르산', '아디프산', '글루콘산', '빙초산', '초산', '아세트산', '인산', '아스코르브산', '아스코르빈산', '탄산수소나트륨', '베이킹소다', '탄산나트륨', '탄산칼슘', '탄산칼륨',
  '탄산마그네슘', '수산화나트륨', '수산화칼슘', '구연산나트륨', '구연산삼나트륨', '구연산칼륨', '젖산나트륨', '젖산칼슘', '초산나트륨', '인산나트륨', '인산칼륨', '인산칼슘', '제이인산칼륨', '제일인산칼륨', '제삼인산칼슘',
  '폴리인산나트륨', '메타인산나트륨', '피로인산나트륨', '산성피로인산나트륨', '소브산칼륨', '소르빈산칼륨', '소르빈산', '안식향산나트륨', '글루탐산나트륨', '글루타민산나트륨', '이노신산이나트륨', '구아닐산이나트륨',
  '리보뉴클레오티드이나트륨', '호박산이나트륨', '글리신', '알라닌', '잔탄검', '구아검', '카라기난', '펙틴', '한천', '젤란검', '아라비아검', '타라검', '셀룰로스', '셀룰로오스', '카복시메틸셀룰로스', '이산화규소', '글리세린',
  '캐러멜색소', '카라멜색소', '파프리카추출색소', '파프리카색소', '치자황색소', '치자청색소', '홍국색소', '홍국적색소', '비트레드', '안나토색소', '심황색소', '베타카로틴', '이산화탄소', '질소',
  // 기타
  '효모', '녹차', '홍차', '커피', '코코아', '카카오',
  // 알레르기 낱말(버터 · 콩 · 밀 · 밀크)이 들어 있지만 그 원료가 아닌 것으로 아는 이름
  '배즙', '무즙', '파채', '무채', '코코아버터', '카카오버터', '시어버터', '완두콩', '강낭콩', '병아리콩', '렌틸콩', '커피콩', '카카오콩', '밀감', '밀랍', '코코넛밀크', '코코넛크림', '로커스트콩검',
  // 원료가 정해진 기름
  '팜유', '팜올레인유', '팜핵유', '해바라기유', '해바라기씨유', '카놀라유', '채종유', '유채유', '올리브유', '포도씨유', '옥수수유', '옥배유', '미강유', '현미유', '코코넛오일', '코코넛유', '코코넛',
];
// 원료를 바꾸지 않는 꾸밈말 (가공 상태 · 재배 방법)
const SAFE_MOD = [
  '분말', '가루', '분', '농축액', '농축', '추출물', '추출액', '추출', '엑기스', '액', '즙', '과즙', '착즙액', '착즙', '퓨레', '페이스트', '시럽', '건조', '동결건조', '냉동', '볶음', '볶은', '구운', '다진', '분쇄', '정제', '가공', '살균', '멸균',
  '유기농', '무농약', '친환경', '생', '건', '채', '햇', '통', '과립', '조각', '플레이크', '후레이크', '원액',
];
const COUNTRY = '한국|대한민국|국내|국|수입|외국|중국|미국|호주|베트남|태국|인도|스페인|아르헨티나|브라질|캐나다|뉴질랜드|일본|독일|프랑스|이탈리아|터키|튀르키예|러시아|우크라이나|말레이시아|인도네시아|필리핀|페루|칠레|멕시코|이집트|네덜란드|벨기에|덴마크|폴란드|영국|그리스|파키스탄|미얀마|캄보디아';
const by_length = (a: string, b: string) => b.length - a.length;
const alt = (words: string[]) => [...words].sort(by_length).join('|');
const TAIL = `(?:${COUNTRY})산|원산지|등`;
const KNOWN_KO = new RegExp(`^(?:${alt([...SAFE_WORDS, ...SAFE_MOD])}|${TAIL}|비타민[A-Za-z]\\d*)+$`);
// 12/10 PR #50 3차(정현님): '분말' · 'Starch' · 'Oil'이 '없음'으로 저장됐다 — 꾸밈말(분말)과 넓은 이름(starch · oil)을 아는 낱말로 세어, 원료가 하나도 없는 이름이 통과했다.
//  → 아는 낱말을 '원료'와 '꾸밈말'로 나누고, 이름에 원료 낱말이 하나 이상 있어야 '없음 일괄' 대상이다. 가공 형태 · 넓은 이름만 있으면 직접 확인.
//  영어의 넓은 이름(oil · starch · gum · acid · syrup · color · vinegar)은 원료가 정해진 묶음(palm oil · corn starch · citric acid)으로만 안다
const ONLY_MOD_KO = new RegExp(`^(?:${alt(SAFE_MOD)}|${TAIL})+$`);
const EN_PHRASE = new RegExp(`\\b(?:${[
  '(?:palm(?: kernel)?|sunflower(?: seed)?|canola|rapeseed|olive|coconut|corn|maize|rice bran|grape ?seed) oil',
  '(?:corn|maize|potato|sweet potato|tapioca|cassava|rice) starch', '(?:glutinous rice|sweet rice|brown rice|rice|corn|maize|potato|tapioca|cassava) flour',
  '(?:xanthan|guar|gellan|arabic|tara) gum', 'gum arabic',
  '(?:citric|lactic|ascorbic|acetic|malic|tartaric|phosphoric) acid',
  '(?:corn|glucose|fructose|rice|sugar|cane|maple) syrup', '(?:caramel|paprika) colou?r', '(?:apple|rice|cider) vinegar',
].join('|')})\\b`, 'gi');
const PHRASE_TOKEN = 'knownphrase';
const SAFE_EN = new Set((PHRASE_TOKEN + ' water sugar salt rice corn maize potato tapioca cassava garlic onion scallion leek ginger pepper chili chilli paprika carrot cabbage radish spinach pumpkin mushroom shiitake'
  + ' kelp seaweed laver apple pear lemon lime orange grape strawberry banana pineapple cinnamon turmeric vanilla ethanol'
  + ' glutamate msg pectin carrageenan agar glucose fructose dextrose maltodextrin dextrin honey stevia'
  + ' yeast cocoa coffee coconut').split(' '));
const MOD_EN = new Set(('purified cane brown white sea glutinous sweet green red black monosodium sodium potassium calcium magnesium chloride carbonate bicarbonate citrate phosphate'
  + ' powder extract concentrate juice puree paste dried dehydrated frozen roasted ground minced organic refined of').split(' '));
/** 이름 전체가 '알레르기가 없는 것으로 아는 낱말'만으로 이뤄졌고, 그중 원료 낱말이 하나 이상 있는가. 낱말 하나라도 모르면 false */
function known_free(name: string): boolean {
  // 12/10 스스로 점검: 한 줄에 여러 원료를 적으면('설탕, 분말') 한쪽의 원료 낱말로 줄 전체가 통과했다 → 쉼표 · 빗금으로 나뉜 조각마다 원료 낱말이 있어야 한다
  // 12/10 PR #50 4차(정현님): 'Sugar and Flour'가 통과했다 — 'and'를 꾸밈말로 세고 flour를 아무 원료에나 붙는 말로 알았다.
  //  → 'and · 및 · 와/과'도 원료를 나누는 말이고, flour는 원료가 정해진 묶음(rice flour · corn flour)으로만 안다
  const parts = name.split(/[,，/·ㆍ+&]|\band\b|\bwith\b|\bor\b|(?<=[가-힣])\s*(?:및|또는|혹은)\s*(?=[가-힣A-Za-z])/i).filter((p) => /[가-힣A-Za-z]/.test(p));
  return parts.length > 0 && parts.every(named_free);
}
// 한 글자 원료(물 · 파 · 무 · 배 · 감 · 김)에 한 글자 꾸밈말만 붙은 낱말은 다른 말일 수 있다('생물') → 목록에 통째로 적힌 것만 안다
const ONE = (words: string[]) => words.filter((w) => w.length === 1).join('');
const TINY_KO = new RegExp(`^[${ONE(SAFE_MOD)}]*[${ONE(SAFE_WORDS)}][${ONE(SAFE_MOD)}]*$`);
const WHOLE_KO = new Set(SAFE_WORDS);
function named_free(name: string): boolean {
  const tokens = name.replace(/(?<![A-Za-z가-힣])[LD]-|\d'-/g, ' ').replace(EN_PHRASE, ` ${PHRASE_TOKEN} `).split(/[\s()[\]{}:;\-–~%.'"\d]+/).filter(Boolean);
  let named = false;
  for (const t of tokens) {
    if (/[가-힣]/.test(t)) {
      if (!KNOWN_KO.test(t)) return false;
      if (t.length > 1 && TINY_KO.test(t) && !WHOLE_KO.has(t)) return false;
      if (!ONLY_MOD_KO.test(t)) named = true;
      continue;
    }
    if (!/^[A-Za-z]+$/.test(t)) return false;
    const low = t.toLowerCase();
    const word = SAFE_EN.has(low) || MOD_EN.has(low) ? low : low.replace(/(?<=[a-z]{3})e?s$/, '');
    if (SAFE_EN.has(word)) named = true; else if (!MOD_EN.has(word)) return false;
  }
  return named;
}

/** 원재료 한 줄(이름 · 영문명)에서 알레르기 후보. 하위 원료가 있으면 그 줄에서 따로 본다.
 *  [] = 이름 전체가 알레르기가 없는 것으로 아는 원료 낱말(없음 일괄 대상),
 *  null = 이름만으로 알 수 없어 사람이 사양서로 직접 확인(제안도 '없음 일괄'도 하지 않음) */
export function suggest_allergens(name: string, name_en = ''): string[] | null {
  const raw = `${name} ${name_en}`.normalize('NFKC');
  if (FREE_WORD.test(raw)) return null;
  // 수출국 표시 대상은 다른 낱말을 지우기 전의 이름에서 찾는다 (귀리우유 · 오트밀크 · 아몬드버터)
  if (OTHER_ALLERGEN.test(raw)) return null;
  const clean = (v: string) => NOT_THAT.reduce((t, [re, to]) => t.replace(re, to), v.normalize('NFKC'));
  const text = clean(raw);
  // 낱말이 맞은 자리를 모두 모은 뒤, 다른 알레르기의 더 긴 낱말 안에 든 자리는 버린다
  const spans = RULES.flatMap(([label, re]) => [...text.matchAll(re)].map((m) => ({ label, start: m.index, end: m.index + m[0].length })));
  const kept = spans.filter((a) => !spans.some((b) => b.label !== a.label && b.start <= a.start && a.end <= b.end && b.end - b.start > a.end - a.start));
  const hits = RULES.map(([label]) => label).filter((label) => kept.some((s) => s.label === label));
  if (hits.length) return hits;
  if (MIXED.test(text)) return null;
  // 제안 낱말이 없을 때: 원료 이름(한글 이름이 있으면 그 이름, 없으면 영문 이름) 전체를 아는 낱말로 읽을 수 있을 때만 '없음 일괄' 대상
  // (지우기 전의 원래 이름으로 읽는다 — 합성어를 지워서 이름이 사라진 줄이 '없음'이 되지 않게)
  // 12/10 PR #50 5차(정현님): '설탕 / Sugar and Flour'가 '없음'이 됐다 — 한글 이름이 있으면 영문 이름은 보지 않았다.
  //  → 적힌 이름(한글 · 영문)을 모두 아는 낱말로 읽을 수 있어야 한다. 한쪽이라도 모르는 말이면 직접 확인
  const written = [name, name_en].filter((v) => /[가-힣A-Za-z]/.test(v));
  return written.length > 0 && written.every((v) => known_free(v.normalize('NFKC'))) ? [] : null;
}
