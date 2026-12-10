// 원재료 이름으로 알레르기 제안 (12/9 채채: "줄마다 하나하나 입력해야 해?") — 한국 표시 대상 22종 기준.
// 제안만 한다: 사람이 [넣기]를 눌러야 값이 들어가고, 그래도 확인은 사람이 한 것(확인됨)으로 남는다. 저장 · AI 호출 없음.
// 낱말이 겹치기만 하면 제안하므로 틀릴 수 있다(예: '땅콩버터향' → 땅콩). 실제 원료 사양서로 확인하는 게 원칙.
//
// 12/10 PR #50 리뷰(정현님): 메밀 → 메밀 · 밀, 땅콩 → 땅콩 · 대두로 제안되고, 제안이 없는 '난류'가 [나머지 모두 없음]으로 확정됐다.
// 사례를 하나씩 막지 않고 세 가지 규칙으로 바꾼다.
//  ① 긴 낱말 안에 든 짧은 낱말은 세지 않는다 (메밀 속 밀 · 땅콩 속 콩 · 밀크 속 밀)
//  ② 22종의 이름 자체(난류 · 알류 · 조개류 …)와 흔한 다른 이름을 모두 제안 낱말로 둔다
//  ③ 이름만으로 알 수 없는 줄은 null(직접 확인)을 돌려준다 — 화면이 제안도 '없음 일괄'도 하지 않고 사람이 그 줄을 직접 확인한다.
//     · 수출국에서만 표시 대상인 원료(참깨 · 견과 · 생선 · 겨자 · 셀러리 · 보리 · 귀리 등) — 22종 밖이라 제안할 이름이 없지만 '없음'으로 확정하면 안 된다
//     · 여러 원료가 섞인 가공 원료(소스 · 시즈닝 · 조미 · 믹스 · 향료 · 면 · 어묵 등)인데 제안 낱말이 하나도 없을 때
const RULES: [string, RegExp][] = [
  ['알류', /난류|알류|계란|달걀|난백|난황|전란|난각|메추리알|오리알|(?<![가-힣])알(?![가-힣])|에그|마요네즈|\beggs?\b|egg\s*(?:white|yolk|powder)|mayonnaise|albumen/gi],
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

// 알레르기 낱말이 들어 있지만 그 원료가 아닌 이름: 맞추기 전에 지우거나(→ '') 진짜 원료만 남긴다
const NOT_THAT: [RegExp, string][] = [
  [/(?:땅콩|피넛)\s*버터/g, '땅콩'], [/peanut\s*butter/gi, 'peanut'],                       // 땅콩버터는 우유가 아니다
  [/(?:코코아|카카오|시어|망고)\s*버터|버터\s*넛|(?:cocoa|cacao|shea)\s*butter|butter\s*nut/gi, ' '],
  [/(?:코코넛|쌀|귀리|오트)\s*(?:밀크|우유|크림)|(?:coconut|rice|oat)\s*(?:milk|cream)|cream\s*of\s*tartar/gi, ' '],
  [/(?:아몬드|캐슈)\s*(?:밀크|우유|버터)/g, '아몬드'], [/(?:almond|cashew)\s*(?:milk|butter)/gi, 'almond'],   // 견과는 아래 '직접 확인'으로 간다
  [/soy\s*milk|soya\s*milk/gi, 'soy'],
  [/(?:탈지|전지)\s*대두/g, '대두'],
  [/완두콩|강낭콩|병아리콩|커피콩|카카오콩|렌틸콩|렌즈콩|리마콩|동부콩|작두콩/g, ' '],
  [/(?:해바라기|유채)\s*레시틴|sunflower\s*lecithin/gi, ' '],
  [/밀감|밀봉|밀키트|밀랍|밀폐|밀키/g, ' '],
];

// 'Wheat Free'·'글루텐프리'·'유당 무첨가'처럼 빠졌다는 표시가 있으면 낱말만 보고 제안하면 반대로 들어간다 → 제안하지 않음(null).
// 'nonfat'(탈지)·'프리미엄'은 빠졌다는 뜻이 아니라 넣지 않는다
const FREE_WORD = /free|without|\bno\b|무첨가|불포함|미함유|무함유|프리(?!미엄)|(?<![가-힣])무(?=밀|글루텐|유당|대두|계란|달걀|우유)/i;

// 22종 밖이지만 수출국(EU · 싱가포르 등)에서 표시 대상이거나, 22종 중 어느 것인지 이름만으로 정할 수 없는 원료 → 직접 확인
const OTHER_ALLERGEN = new RegExp([
  '견과', '너트', '아몬드', '헤이즐넛', '캐슈', '피칸', '피스타치오', '마카다미아', '브라질넛', 'tree\\s*nut', '(?<!pea|coco|wal|ground|pine\\s?)nuts?\\b', 'almond', 'hazelnut', 'cashew', 'pecan', 'pistachio', 'macadamia',
  '참깨', '참기름', '들깨', '(?<![가-힣])깨(?![가-힣끗])', '깨소금', '깻', '타히니', 'sesame', 'tahini',
  '겨자', '머스타드', '머스터드', 'mustard', '셀러리', '샐러리', 'celery', '루핀', 'lupin',
  '생선', '어류', '어육', '연육', '멸치', '가다랑어', '가쓰오', '참치', '연어', '명태', '황태', '북어', '대구살', '꽁치', '정어리', '청어', '액젓', '젓갈', '어간장', '피시', '\\bfish', 'anchov', 'tuna', 'salmon', 'bonito', 'sardine',
  '갑각', '가재', '랍스터', '크릴', 'lobster', 'krill', 'crustacean', '연체', '문어', '낙지', '주꾸미', '쭈꾸미', '한치', '소라', '골뱅이', '달팽이', 'octopus', 'mollus',
  '보리', '맥아', '엿기름', '호밀', '귀리', '오트', '스펠트', 'barley', '\\bmalt(?:ed)?\\b', '\\brye\\b', '\\boats?\\b', 'spelt',
  '젤라틴', '콜라겐', '키토산', '글루코사민', '어유', '오메가', 'gelatin', 'collagen', 'chitosan', 'glucosamine', '\\bDHA\\b', '\\bEPA\\b',   // 돼지 · 소 · 생선 · 게 껍데기에서 올 수 있는 원료
  '콩나물',   // 대두 싹: 22종 표시 대상인지 원료 사양서로 확인
].join('|'), 'i');
// 여러 원료가 섞인 가공 원료: 제안 낱말이 하나도 없으면 속에 든 원료를 알 수 없다 → 직접 확인
const MIXED = new RegExp([
  '소스', '양념', '시즈닝', '조미', '스톡', '부용', '육수', '베이스', '믹스', '혼합', '복합', '가공품', '조제', '드레싱', '마요', '카레', '커리', '짜장',
  '스프(?!레이)', '향미유', '향료', '착향', '라면', '국수', '소면', '우동', '파스타', '스파게티', '마카로니', '누들', '만두', '어묵', '맛살', '소시지', '(?<![가-힣])햄(?![가-힣])',
  '빵', '과자', '쿠키', '비스킷', '크래커', '초콜릿', '초코', '튀김', '마가린', 'margarine',
  'sauce', 'seasoning', 'dressing', 'stock', 'broth', 'bouillon', '\\bmix', 'blend', 'flavou?r', 'curry', 'noodle', 'pasta', 'sausage', 'biscuit', 'cookie', 'cracker', 'chocolate', 'bread',
].join('|'), 'i');

/** 원재료 한 줄(이름 · 영문명)에서 알레르기 후보. 하위 원료가 있으면 그 줄에서 따로 본다.
 *  [] = 이름에 알레르기 낱말이 없음, null = 이름만으로 알 수 없어 사람이 사양서로 직접 확인(제안도 '없음 일괄'도 하지 않음) */
export function suggest_allergens(name: string, name_en = ''): string[] | null {
  const raw = `${name} ${name_en}`.normalize('NFKC');
  if (FREE_WORD.test(raw)) return null;
  const text = NOT_THAT.reduce((t, [re, to]) => t.replace(re, to), raw);
  // 낱말이 맞은 자리를 모두 모은 뒤, 다른 알레르기의 더 긴 낱말 안에 든 자리는 버린다
  const spans = RULES.flatMap(([label, re]) => [...text.matchAll(re)].map((m) => ({ label, start: m.index, end: m.index + m[0].length })));
  const kept = spans.filter((a) => !spans.some((b) => b.label !== a.label && b.start <= a.start && a.end <= b.end && b.end - b.start > a.end - a.start));
  if (OTHER_ALLERGEN.test(text)) return null;
  const hits = RULES.map(([label]) => label).filter((label) => kept.some((s) => s.label === label));
  if (!hits.length && MIXED.test(text)) return null;
  return hits;
}
