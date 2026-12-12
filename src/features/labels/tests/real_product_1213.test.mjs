// 2026-12-13 실제 제품(컵또떡·또떡GF, 팀 DB, 로그인 격리 창) FR 번역 확인에서 나온 두 가지를 고정한다(validation.md 2026-12-13).
//  1) 조리방법 번역문에 한글("le 떡", "poudre de 또떡")이 남았는데 uncertain=false로 통과 → 주의 문구 말고 다른 문구도 한글이 남으면 확인 필요.
//  2) "먹지 말고 조리 전에 제거하십시오" → "Ne mangez pas … et retirez-le" 를 절별 부정 검사가 막음(오탐) → 접속사로 이은 비부정 조각은 금지 동작으로 세지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error -- Node 시험에서 .ts 직접 import
import { validate_ai_response } from '../services/ai_translation.ts';
// @ts-expect-error -- Node 시험에서 .ts 직접 import
import { fr_elision_problems, negation_clause_problems, term_problems } from '../services/ai_checks.ts';

const COOK_KO = '1. 컵에 떡을 넣고 표시선까지 끓는 물 50 ml를 부어 주세요. 2. 잘 섞어 주세요. 3. 뚜껑을 덮고 전자레인지에서 700W로 1분간 조리해 주세요.';
const req = (id, source) => ({ country: 'fr', target_lang: 'fr', texts: [{ id, source, source_lang: 'ko' }], components: [] });
const answer = (id, text, back_ko) => ({ texts: [{ id, text, back_ko, uncertain: false, note: '' }], components: [] });

test('조리방법·보관 방법·제품명 번역문에 한글이 남으면 확인 필요(conflict)', () => {
  const bad = validate_ai_response(req('instructions', COOK_KO), answer('instructions', "1. Mettez le 떡 dans une tasse et ajoutez 50 ml d'eau bouillante jusqu'à la ligne indiquée. 2. Mélangez bien. 3. Couvrez et faites cuire au micro-ondes à 700W pendant 1 minute.", COOK_KO), 'm');
  assert.equal(bad.texts[0].conflict, true);
  assert.match(bad.texts[0].note, /한글이 남아/);
  const ok = validate_ai_response(req('instructions', COOK_KO), answer('instructions', "1. Mettez les bâtonnets de riz coréens dans une tasse et ajoutez 50 ml d'eau bouillante jusqu'à la ligne indiquée. 2. Mélangez bien. 3. Couvrez et faites cuire au micro-ondes à 700W pendant 1 minute.", COOK_KO), 'm');
  assert.equal(ok.texts[0].conflict, false, ok.texts[0].note);
  const st = validate_ai_response(req('storage', '직사광선을 피하고 서늘한 곳에 보관'), answer('storage', 'Conserver dans un endroit 서늘한.', ''), 'm');
  assert.match(st.texts[0].note, /한글이 남아/);
  const pn = validate_ai_response({ ...req('product_name', 'CUP-TOTTEOK'), texts: [{ id: 'product_name', source: 'CUP-TOTTEOK', source_lang: 'en' }] }, answer('product_name', 'CUP-또떡', ''), 'm');
  assert.match(pn.texts[0].note, /한글이 남아/);
  // 주의 문구는 원래대로 한 번만 적는다
  const pr = validate_ai_response(req('precaution', '개봉 후 즉시 드십시오.'), answer('precaution', 'Consommez le 떡 immédiatement après ouverture.', ''), 'm');
  assert.equal(pr.texts[0].note.split('한글이 남아').length - 1, 1);
});

test('부정 절을 접속사로 이은 번역("Ne mangez pas … et retirez-le")은 통과, 금지 동작이 바뀌면 그대로 차단', () => {
  const S = '글루텐 프리. 떡과 함께 들어 있는 산소흡수제는 먹지 말고 조리 전에 제거하십시오.';
  assert.deepEqual(negation_clause_problems(S, "Sans gluten. Ne mangez pas le sachet d'oxygène qui se trouve avec le tteok et retirez-le avant la cuisson."), []);
  assert.deepEqual(negation_clause_problems(S, 'Gluten-free. Do not eat the oxygen absorber packed with the tteok and remove it before cooking.'), []);
  // 금지 동작이 바뀜(먹지 말 것 → 제거하지 말 것): 계속 막는다
  assert.equal(negation_clause_problems(S, "Sans gluten. Mangez le sachet d'oxygène et ne le retirez pas avant la cuisson.").length, 1);
  // 둘 다 금지로 바뀜: 부정 개수가 달라 막는다
  assert.equal(negation_clause_problems(S, "Sans gluten. Ne mangez pas le sachet; ne le retirez pas avant la cuisson.").length, 1);
});

test('번역 지시문 v7: 한글을 남기지 않음(떡 = tteok), 고친 지적을 note에 옮겨 적지 않음', () => {
  const server = readFileSync(new URL('../server/ai_translate_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('Never leave Korean (Hangul) characters in any translated text'));
  assert.ok(server.includes('Do not copy findings you have fixed into note'));
  assert.ok(readFileSync(new URL('../services/ai_translation.ts', import.meta.url), 'utf8').includes("ai_prompt_version = 'labels-ai-prompt-v13'"));
});

test('개발 서버: 지시문·응답 형식 버전이 바뀌면 globalThis에 고정한 번역 엔진을 새로 만든다(예전 지시문 응답 방지)', () => {
  const server = readFileSync(new URL('../server/ai_translate_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('const core_version = `${ai_prompt_version}|${ai_schema_version}`'));
  assert.ok(server.includes('if (G.__labels_ai_core_v?.version !== core_version)'));
  assert.ok(!/__labels_ai_core\s*\?\?=/.test(server), '버전 없이 한 번만 만드는 고정은 없어야 함');
});

test('고정 용어(담당자 결정): 또떡 = Totteok, 떡 = rice cake(영어)·coréen을 붙인 설명형 이름(프랑스어), 떡볶이 = tteokbokki', () => {
  // 통과
  assert.deepEqual(term_problems('또떡 분말을 넣고 떡과 잘 섞어 주세요.', 'Add the Totteok powder and mix well with the rice cakes.', 'en'), []);
  assert.deepEqual(term_problems('또떡 분말을 넣고 떡과 잘 섞어 주세요.', 'Ajouter la poudre de Totteok et bien mélanger avec les bâtonnets de riz coréens.', 'fr'), []);
  assert.deepEqual(term_problems('떡과 잘 섞어 주세요.', 'Bien mélanger avec les gâteaux de riz coréens.', 'fr'), []);
  assert.deepEqual(term_problems('떡과 함께 들어 있는 산소흡수제', "l'absorbeur d'oxygène contenu avec les bâtonnets de riz", 'fr'), [], '다시 나올 때 coréen 생략');
  assert.deepEqual(term_problems('찹쌀떡', 'Tteok – gâteau de riz gluant coréen fourré à la pâte de haricots rouges', 'fr'), [], '이름 앞 Tteok – 허용');
  assert.deepEqual(term_problems('떡국떡', 'Tteok – tranches de riz coréennes pour soupe', 'fr'), []);
  assert.deepEqual(term_problems('또떡파우더B', 'Totteok Powder B', 'fr'), []);
  assert.deepEqual(term_problems('떡볶이떡 s', 'Tteokbokki rice cake s', 'en'), []);
  assert.deepEqual(term_problems('떡볶이떡 s', 'Tteok – bâtonnets de riz coréens s', 'fr'), []);
  assert.deepEqual(term_problems('떡볶이 소스', 'Tteokbokki sauce', 'en'), [], '떡볶이만 있으면 떡 규칙 없음');
  // 막음
  assert.match(term_problems('떡과 잘 섞어 주세요.', 'Mélanger avec le tteok.', 'fr').join(), /gâteau de riz/);
  assert.match(term_problems('떡과 잘 섞어 주세요.', 'Mix well with the rice cakes (tteok).', 'en').join(), /rice cake/, 'tteok 병기도 막음');
  assert.match(term_problems('떡과 잘 섞어 주세요.', 'Mélanger avec les rice cakes.', 'fr').join(), /gâteau de riz/, '프랑스어 라벨에 영어 rice cake');
  // 프랑스어 gâteau de riz 단독은 쌀푸딩 디저트로 읽혀 막는다
  assert.match(term_problems('떡과 잘 섞어 주세요.', 'Bien mélanger avec les gâteaux de riz.', 'fr').join(), /coréen/);
  assert.match(term_problems('떡볶이떡 s', 'Gâteau de riz pour tteokbokki s', 'fr').join(), /coréen/);
  assert.match(term_problems('떡을 넣고 떡과 섞어 주세요.', 'Mettez les bâtonnets de riz coréens et mélangez avec les gâteaux de riz.', 'fr').join(), /gâteau de riz 단독/, '한 번이라도 gâteau de riz 단독');
  assert.match(term_problems('떡을 넣고 떡과 섞어 주세요.', 'Mettez les bâtonnets de riz coréens et mélangez avec les rice cakes.', 'fr').join(), /rice cake/, '프랑스어 문장 안 영어 rice cake');
  assert.match(term_problems('떡과 잘 섞어 주세요.', 'Mélanger le tteok avec les bâtonnets de riz coréens.', 'fr').join(), /tteok 단독/, '이름 앞이 아닌 tteok');
  assert.match(term_problems('또떡 분말', 'Ttotteok powder', 'en').join(), /Totteok/);
  assert.deepEqual(term_problems('컵또떡', 'CUP-TOTTEOK', 'fr'), [], '제품명 대문자·붙임표');
});

test('고정 용어는 번역 검사(validate_ai_response)에서 조리방법·구성품 이름 모두 확인 필요로 바뀜', () => {
  const t = validate_ai_response(req('instructions', COOK_KO), answer('instructions', "1. Mettez le tteok dans une tasse et ajoutez 50 ml d'eau bouillante jusqu'à la ligne indiquée. 2. Mélangez bien. 3. Couvrez et faites cuire au micro-ondes à 700W pendant 1 minute.", COOK_KO), 'm');
  assert.equal(t.texts[0].conflict, true);
  assert.match(t.texts[0].note, /gâteau de riz/);
  const creq = { country: 'en', target_lang: 'en', texts: [], components: [{ ref: 'c1', name: '떡볶이떡 s', ingredients: [], cross_contact: null }] };
  const bad = validate_ai_response(creq, { texts: [], components: [{ ref: 'c1', name_text: 'tteokBokkiTteok s', name_back_ko: '떡볶이떡 s', ingredients: [], cross_contact: null }] }, 'm');
  assert.match(bad.components[0].name_conflict ?? '', /rice cake/);
  const ok = validate_ai_response(creq, { texts: [], components: [{ ref: 'c1', name_text: 'Tteokbokki rice cake s', name_back_ko: '떡볶이떡 s', ingredients: [], cross_contact: null }] }, 'm');
  assert.equal(ok.components[0].name_conflict, undefined);
});

test('번역 지시문 v9: 고정 용어 규칙(프랑스어 떡은 coréen을 붙인 설명형 이름)', () => {
  const server = readFileSync(new URL('../server/ai_translate_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('또떡 is a brand (also inside names such as 또떡파우더B) = "Totteok" in every language'));
  assert.ok(server.includes('떡 (generic) in English = "rice cake(s)"; never write "tteok" in English'));
  assert.ok(server.includes('In French never write the English words "rice cake", never write "gâteau de riz" alone'));
  assert.ok(server.includes('if any component name in the input contains 떡볶이, every 떡 in that input means tteokbokki sticks'));
  assert.ok(server.includes('Example: 컵에 떡을 넣고 → "Mettez les bâtonnets de riz coréens dans le gobelet"'));
  assert.ok(!server.includes('gâteau(x)'), '괄호 표기(gâteau(x))를 AI가 그대로 베껴 써서 쓰지 않음');
  assert.ok(server.includes('떡볶이떡 = "tteokbokki rice cake" in English, "Tteok – bâtonnets de riz coréens" in French'));
});

test('개발 서버: 의미 확인 엔진도 지시문·모델이 바뀌면 globalThis에 고정한 엔진을 새로 만든다', () => {
  const server = readFileSync(new URL('../server/meaning_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('const meaning_core_version = `${meaning_prompt_version}|${model_name ?? \'\'}|${instructions}`'));
  assert.ok(server.includes('if (G.__labels_meaning_core_v?.version !== meaning_core_version)'));
  assert.ok(!/__labels_meaning_core\s*\?\?=/.test(server), '버전 없이 한 번만 만드는 고정은 없어야 함');
});

test('프랑스어 모음 앞 축약 누락(le absorbeur)은 확인 필요, 맞는 축약과 축약하지 않는 낱말은 통과', () => {
  assert.match(fr_elision_problems("Ne pas manger le absorbeur d'oxygène.").join(), /le absorbeur/);
  assert.match(fr_elision_problems('Ajoutez 50 ml de eau bouillante.').join(), /de eau/);
  assert.deepEqual(fr_elision_problems("Ne pas manger l'absorbeur d'oxygène. Ajoutez 50 ml d'eau bouillante."), []);
  assert.deepEqual(fr_elision_problems('Le produit contient de la pâte de haricots rouges, le yaourt, le onze.'), [], 'h·y·축약하지 않는 낱말');
  assert.deepEqual(fr_elision_problems('Mélangez bien avant de manger.'), []);
  assert.deepEqual(fr_elision_problems('Ne le mangez pas ; retirez-le avant la cuisson.'), [], '명령형 뒤 대명사');
  // 번역 검사(validate_ai_response)에서 FR 문구에 적용
  const t = validate_ai_response(req('precaution', '개봉 후 즉시 드십시오.'), answer('precaution', 'Consommez immédiatement après ouverture. Ne mangez pas le absorbeur.', ''), 'm');
  assert.match(t.texts[0].note, /축약 누락/);
});

test('자동 재번역: 구성품 이름 충돌(name_conflict)도 확인 필요 사항으로 넘긴다', async () => {
  const { ai_findings } = await import('../server/ai_translate_core.ts');
  const creq = { country: 'fr', target_lang: 'fr', texts: [], components: [{ ref: 'c1', name: '떡볶이떡 s', ingredients: [], cross_contact: null }] };
  const bad = validate_ai_response(creq, { texts: [], components: [{ ref: 'c1', name_text: 'Tteokbokki Rice Cake s', name_back_ko: '떡볶이떡 s', ingredients: [], cross_contact: null }] }, 'm');
  assert.ok(bad.components[0].name_conflict);
  assert.ok(ai_findings(bad).some(f => f.startsWith('component name 떡볶이떡 s (Tteokbokki Rice Cake s)')));
  const ok = validate_ai_response(creq, { texts: [], components: [{ ref: 'c1', name_text: 'Tteok – bâtonnets de riz coréens s', name_back_ko: '떡볶이떡 s', ingredients: [], cross_contact: null }] }, 'm');
  assert.equal(ok.components[0].name_conflict, undefined);
  assert.deepEqual(ai_findings(ok).filter(f => f.startsWith('component name')), []);
});

test('번역 지시문 v13: 프랑스 라벨 구성품 이름도 프랑스어, 모음 앞 축약, 고정 용어 언어별, 떡볶이 구성품이 있으면 떡 = bâtonnets de riz, 괄호 표기 없음·예문', () => {
  const server = readFileSync(new URL('../server/ai_translate_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('Component names are written in the target language like every other text (French on a French label, never English there)'));
  assert.ok(server.includes("In French, always use elision before a word starting with a vowel or a mute h: l'absorbeur"));
});
