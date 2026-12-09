// 원재료 이름으로 알레르기 제안 (12/9 채채: "줄마다 하나하나 입력해야 해?") — 한국 표시 대상 22종 기준.
// 제안만 한다: 사람이 [넣기]를 눌러야 값이 들어가고, 그래도 확인은 사람이 한 것(확인됨)으로 남는다. 저장 · AI 호출 없음.
// 낱말이 겹치기만 하면 제안하므로 틀릴 수 있다(예: '땅콩버터향' → 땅콩). 실제 원료 사양서로 확인하는 게 원칙.
const RULES: [string, RegExp][] = [
  ['알류', /계란|달걀|난백|난황|전란|에그|egg/i],
  ['우유', /우유|유청|분유|치즈|버터|크림|카제인|유당|연유|요거트|요구르트|탈지|전지|milk|whey|cheese|butter|lactose|casein/i],
  ['메밀', /메밀|buckwheat/i],
  ['땅콩', /땅콩|피넛|peanut/i],
  ['대두', /대두|콩(?!나물)|간장|된장|고추장|두부|두유|레시틴|soy|soybean/i],
  ['밀', /밀(?!감|봉|키트)|소맥|글루텐|wheat|gluten/i],
  ['고등어', /고등어|mackerel/i],
  ['게', /(?<![가-힣])게(?![가-힣])|꽃게|대게|게살|crab/i],
  ['새우', /새우|shrimp|prawn/i],
  ['돼지고기', /돼지|돈육|포크|라드|pork|lard/i],
  ['복숭아', /복숭아|peach/i],
  ['토마토', /토마토|tomato/i],
  ['아황산류', /아황산|이산화황|메타중아황산|sulfite|sulphite/i],
  ['호두', /호두|walnut/i],
  ['닭고기', /닭|계육|치킨|chicken/i],
  ['쇠고기', /쇠고기|소고기|우육|비프|beef/i],
  ['오징어', /오징어|squid/i],
  ['조개류', /조개|(?<![가-힣])굴|굴소스|전복|홍합|바지락|가리비|오이스터|oyster|clam|mussel|scallop|abalone/i],
  ['잣', /(?<![가-힣])잣(?![가-힣])|잣가루|pine nut/i],
];

// 'Wheat Free'·'글루텐프리'·'유당 무첨가'처럼 빠졌다는 표시가 있으면 낱말만 보고 제안하면 반대로 들어간다 → 제안하지 않음(null).
// 'nonfat'(탈지)·'프리미엄'은 빠졌다는 뜻이 아니라 넣지 않는다
const FREE_WORD = /free|without|\bno\b|무첨가|불포함|미함유|무함유|프리(?!미엄)|(?<![가-힣])무(?=밀|글루텐|유당|대두|계란|달걀|우유)/i;

/** 원재료 한 줄(이름 · 영문명)에서 알레르기 후보. 하위 원료가 있으면 그 줄에서 따로 본다. null = 빠졌다는 표시가 있어 사람이 사양서로 확인 */
export function suggest_allergens(name: string, name_en = ''): string[] | null {
  const text = `${name} ${name_en}`;
  if (FREE_WORD.test(text)) return null;
  return RULES.filter(([, re]) => re.test(text)).map(([label]) => label);
}
