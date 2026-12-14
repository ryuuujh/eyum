import type { MappedProduct } from '../adapters/product_api';
import type { Ingredient } from '../adapters/product_validator';
// @ts-expect-error -- Node.js 직접 실행 테스트를 위한 확장자 명시
import { eu_doc, eurlex_html, source_urls } from './source_urls.ts';

type IngredientCheck = { id: string; title: string; label: string; basis: string; url: string; row: string };
type Rows = readonly { key: string; text: string }[];
const annex = (n: string) => eurlex_html(eu_doc.eu_1169_consolidated) + '#anx_' + n;
const sg_article = (n: string) => source_urls.sg_food_regulations + '?ProvIds=pr' + n + '-';

// 원재료 줄·등록 성분·하위 구성 원료에서 단서를 찾는다. 주의 문구 자체나 무첨가 주장만으로 함유를 추정하지 않는다.
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();
const positive = (s: string) => s.replace(/(?:\b(?:sans|no|without)\s+[\p{L}-]+|\b[\p{L}]+[- ]free\b|[가-힣]+(?:\s*무첨가|프리))/gu,' ');
const aspartame_name = /아스파탐|아스파르탐|\baspartame\b/;
const aspartame_number = /\b(?:e|ins)\s*[:\-]?\s*(?:951|962)\b/;
const polyol = /\b(?:e|ins)\s*[:\-]?\s*(?:420|421|953|96[45678])\b|솔비톨|소르비톨|만니톨|이소말트(?!올리고)|말티톨|락티톨|자일리톨|에리스리톨|\b(?:sorbitol|mannitol|isomalt|maltitol|lactitol|xylitol|erythritol|érythritol)\b/;
const sulphite = /아황산|이산화황|무수아황산|\b(?:e|ins)\s*[:\-]?\s*22[0-8]\b|\b(?:meta|méta|bi|metabi|métabi|di)?sul(?:ph|f)ites?\b|sul(?:ph|f)ur dioxide|anhydride sulfureux|dioxyde de soufre/;
const colours: [string, RegExp][] = [
  ['102', /타르트라진|황색\s*제?\s*4호|\btartrazine\b|\bcolou?r\s*\(\s*102\s*\)|\bfd(?:\s*&\s*c)?\s*yellow\s*(?:no\.?|#)?\s*5\b/],
  ['104', /퀴놀린옐로우|\bquinoline yellow\b|jaune de quinoléine/],
  ['110', /황색\s*제?\s*5호|선셋옐로우|sunset yellow|jaune orangé s\b/],
  ['122', /아조루빈|카르모이신|\b(?:azorubine|carmoisine)\b/],
  ['124', /적색\s*제?\s*102호|폰소\s*4r|ponceau 4r\b|rouge cochenille a\b/],
  ['129', /적색\s*제?\s*40호|알루라레드|allura red|rouge allura/],
];
function has_colour(text: string, [number, name]: [string, RegExp]) {
  return name.test(text) || new RegExp('\\b(?:e|ins)\\s*[:\\-]?\\s*'+number+'\\b').test(text);
}
function flatten(items: readonly Ingredient[]): Ingredient[] {
  return items.flatMap(i => [i, ...flatten(i.children ?? [])]);
}

export function ingredient_law(country: 'fr'|'sg', product: MappedProduct, rows: Rows): { errors: string[]; checks: IngredientCheck[] } {
  const errors: string[] = [], checks: IngredientCheck[] = [];
  function check(id: string, title: string, label: string, basis: string, url: string, row='ingredients') {
    checks.push({id, title, label, basis, url, row});
  }
  const items = product.components.flatMap(c=>flatten(c.ingredients));
  const row = (key: string) => normalize(rows.find(r=>r.key===key)?.text ?? '');
  const ingredients = positive(row('ingredients'));
  const name = row('product_name');
  const declarations = rows.filter(r=>['product_name','ingredients','precaution','instructions','storage','packaging_claims'].includes(r.key)).map(r=>normalize(r.text));
  const source = items.map(i=>positive(normalize([i.name,i.name_en,i.ins_no ? 'INS '+i.ins_no : ''].join(' '))));
  const evidence = [...source,ingredients].join('\n');
  // 글루텐 함유 경고와 별개로, 저감 표시는 무함유 확인란의 20 mg/kg 한도를 일괄 적용하지 않는다.
  if (/\b(?:reduced[\s‑‐–-]+gluten|very low gluten|très faible teneur en gluten|faible teneur en gluten|low gluten)\b|글루텐\s*저감/.test(name+' '+row('packaging_claims'))) {
    const fr = country==='fr';
    check('reduced_gluten','글루텐 저감 표시',fr
      ? '특수 가공한 해당 곡물 원료, 판매 상태의 완제품 100 mg/kg 이하와 “très faible teneur en gluten” 문구를 확인했습니다. 귀리는 오염 방지와 20 mg/kg 이하가 필요합니다.'
      : '지정 곡물을 가공한 제품으로 판매 상태의 글루텐이 20 mg/kg 초과 100 mg/kg 이하임을 시험 자료와 대조하고 “reduced gluten” 문구를 확인했습니다.',
      fr?'EU 828/2014 부속서':'싱가포르 식품규정 250B',fr?eurlex_html(eu_doc.eu_828):sg_article('250B'),'product_name');
  }
  const additive = items.some(i=>i.is_additive || i.additive_function || i.ins_no);
  const aspartame = aspartame_number.test(evidence) || aspartame_name.test(evidence);
  const so2 = sulphite.test(evidence) || items.some(i=>i.allergens?.some(a=>sulphite.test(normalize(a))));

  if (country === 'fr') {
    if (so2) check('fr_sulphite','아황산류 총량과 강조',
      '섭취 상태 또는 지시대로 복원한 식품의 총 SO₂ 분석자료를 확인했습니다. 10 mg/kg 또는 10 mg/L 초과 시 해당 원료명과 알레르기 강조를 확인했습니다.',
      'EU 1169/2011 제21조·부속서 II 제12호',annex('II'));
    if (/대두유|콩기름|대두지방|말토덱스트린|덱스트로스|포도당시럽|어류젤라틴|락티톨|soy(?:a|bean)? oil|huile de soja|maltodextrin|dextrose|glucose syrup|sirop de glucose|fish gelatin|gélatine de poisson|lactitol/.test(evidence))
      check('fr_allergen_derivatives','원료 유래·가공 및 예외',
        '규격서에서 유래 원료와 공정을 대조했습니다. 대두유 완전 정제 여부, 곡류 유래 시럽·말토덱스트린의 기원, 어류 젤라틴 용도 등 부속서 II의 제외 조건과 최종 표시가 일치합니다.',
        'EU 1169/2011 부속서 II 제1·4·6·7호',annex('II'));
    if (additive) check('fr_additive_role','첨가물 주기능과 표시명',
      '부속서 VII C 대상 첨가물은 완제품에서의 주기능 뒤에 고유명 또는 E번호를 적었습니다. 이월·가공보조제, 변성전분 등 예외와 알레르기 유래 성분을 별도 확인했습니다.',
      'EU 1169/2011 제18·20·21조·부속서 VII C',annex('VII'));

    const sweet = aspartame || /(?:\b(?:e|ins)\s*[:\-]?\s*(?:950|952|954|955|957|959|960[a-d]?|961|969)\b|아세설팜|수크랄로스|사카린|스테비올배당체|\b(?:sucralose|saccharine?|ac[eé]sulfame|édulcorants?)\b)/.test(evidence)
      || items.some(i=>/감미료|sweetener|édulcorant/i.test(i.additive_function ?? ''));
    if (sweet) {
      const sugar_added = items.some(i=>[i.name,i.name_en].some(n=>/^(?:백설탕|갈색설탕|설탕|자당|포도당|과당|sugar|sucrose|glucose|fructose)$/.test(normalize(n ?? ''))));
      if (!/\bavec (?:sucres? et )?édulcorants?\b/.test(name))
        errors.push('프랑스 식품명에 감미료 동반 문구 필요 · avec édulcorant 또는 당류도 첨가한 경우 avec sucre et édulcorant (EU 1169/2011 부속서 III 2.1~2.2)');
      else if (sugar_added && !/\bavec sucres? et édulcorants?\b/.test(name))
        errors.push('프랑스 첨가 당류와 감미료를 식품명에 함께 표시하세요 (EU 1169/2011 부속서 III 2.2).');
    }
    if (aspartame) {
      const named = aspartame_name.test(ingredients);
      const numbered = /\be\s*(?:951|962)\b/.test(ingredients);
      if (!named && !numbered) errors.push('프랑스 원재료 줄에 아스파탐 또는 아스파탐·아세설팜염의 표시명과 E번호를 대조하세요 (EU 1169/2011 부속서 III 2.3).');
      else {
        const warning = named ? /\bcontient une source de phénylalanine\b/ : /\bcontient de l'aspartame\s*\(\s*source de phénylalanine\s*\)/;
        if (!declarations.some(t=>warning.test(t))) errors.push('프랑스 페닐알라닌 경고 누락 · '+(named ? 'Contient une source de phénylalanine' : 'Contient de l’aspartame (source de phénylalanine)')+' (EU 1169/2011 부속서 III 2.3)');
      }
    }
    if (polyol.test(evidence)) check('fr_polyols','폴리올 첨가 비율',
      '첨가 폴리올 합계와 감미료 사용 여부를 확인했습니다. 첨가량 10% 초과 시 과다 섭취의 완하 작용 경고를 표시했습니다.',
      'EU 1169/2011 부속서 III 2.1~2.4', annex('III'));

    // 이름·번호는 경고 바로 앞에서 찾는다. 원재료 줄에 한 번 등장한 사실로는 경고를 대신할 수 없다.
    const heads = declarations.flatMap(t=>[...t.matchAll(/([^.;!?:]*):\s*peut avoir des effets indésirables sur l'activité et l'attention chez les enfants\b/g)].map(m=>m[1]));
    const missing = colours.filter(c=>has_colour(evidence,c) && !heads.some(h=>has_colour(h,c))).map(([n])=>'E'+n);
    if (missing.length) check('fr_colour_warning','지정 색소 어린이 주의 문구',
      missing.join('·')+'의 이름 또는 E번호에 어린이 활동·주의력 경고가 연결됐는지 확인했습니다. 경고 생략 시 육제품 표식, 달걀 껍데기 표식·장식 또는 알코올 1.2% 초과 음료에 관한 예외 근거를 확인했습니다.',
      'EU 1333/2008 제24조·부속서 V',eurlex_html(eu_doc.eu_1333_colour_review)+'#anx_V');
  } else {
    if (so2) check('sg_sulphite','아황산류 총량과 표시',
      '직접 첨가·이월된 총 SO₂의 분석자료를 확인했습니다. 완제품 10 mg/kg 이상 시 원재료 줄에 표시했습니다.',
      '싱가포르 식품규정 5(4)(ea)(viii)·SFA 안내서 표 2',sg_article('5'));
    if (additive) check('sg_additive_role','첨가물명과 이월 판단',
      '직접 사용 및 완제품에서 기능하는 이월 첨가물의 명칭을 확인했습니다. 과민반응 유발 성분은 이월된 경우에도 포괄 명칭으로 생략하지 않았습니다.',
      '싱가포르 식품규정 5(4)(b)·(ea)',sg_article('5'));
    if (has_colour(evidence,colours[0]) && !colours[0][1].test(ingredients))
      check('sg_tartrazine','타르트라진 표시명',
        '원재료 줄에서 tartrazine, colour (102), colour (FD Yellow #5) 또는 동등한 표시를 확인했습니다.',
        '싱가포르 식품규정 5(4)(c)',sg_article('5'));
    if (aspartame && !declarations.some(t=>/\bphenylketonurics\s*[:,–—-]?\s*contains phenylalanine\b/.test(t))) {
      if (!declarations.some(t=>/\b(?:phenylalanine|pku|phenylketonuri(?:a|cs?))\b/.test(t)))
        errors.push('싱가포르 아스파탐 함유 식품에 페닐알라닌 경고 필요 · Phenylketonurics: contains phenylalanine 또는 동등 문구 (식품규정 5(4)(f))');
      else check('sg_aspartame','페닐알라닌 경고 동등성','페닐케톤뇨증 환자에게 페닐알라닌 함유를 알리는 동등 문구인지 확인했습니다.','싱가포르 식품규정 5(4)(f)',sg_article('5'));
    }
    if (/로[열얄][ ]?젤리|\broyal jelly\b/.test(evidence))
      check('sg_royal_jelly','로열젤리 경고 위치','식품의 일반명 바로 뒤에 천식·알레르기 환자 대상 경고 또는 동등한 문구가 있습니다.','싱가포르 식품규정 151A(2)',sg_article('151A'),'product_name');
    if (/\b(?:e|ins)\s*[:\-]?\s*(?:950|952|960[a-d]?)\b|아세설팜|사이클라메이트|스테비올배당체|acesulfame|cyclamate|steviol/.test(evidence))
      check('sg_sweetener_advice','지정 감미료 섭취 권고','음료·통조림 과일 등 해당 품목과 감미료 종류·농도를 대조하고 대상이면 어린이 섭취 권고를 표시했습니다.','SFA 라벨 가이드 (C)3 표 4(a)·4(b)',source_urls.sfa_amendment_briefing);
  }
  return {errors,checks};
}
