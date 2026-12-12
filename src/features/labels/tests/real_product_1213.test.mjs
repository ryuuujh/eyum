// 2026-12-13 실제 제품(컵또떡·또떡GF, 팀 DB, 로그인 격리 창) FR 번역 확인에서 나온 두 가지를 고정한다(validation.md 2026-12-13).
//  1) 조리방법 번역문에 한글("le 떡", "poudre de 또떡")이 남았는데 uncertain=false로 통과 → 주의 문구 말고 다른 문구도 한글이 남으면 확인 필요.
//  2) "먹지 말고 조리 전에 제거하십시오" → "Ne mangez pas … et retirez-le" 를 절별 부정 검사가 막음(오탐) → 접속사로 이은 비부정 조각은 금지 동작으로 세지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error -- Node 시험에서 .ts 직접 import
import { validate_ai_response } from '../services/ai_translation.ts';
// @ts-expect-error -- Node 시험에서 .ts 직접 import
import { negation_clause_problems } from '../services/ai_checks.ts';

const COOK_KO = '1. 컵에 떡을 넣고 표시선까지 끓는 물 50 ml를 부어 주세요. 2. 잘 섞어 주세요. 3. 뚜껑을 덮고 전자레인지에서 700W로 1분간 조리해 주세요.';
const req = (id, source) => ({ country: 'fr', target_lang: 'fr', texts: [{ id, source, source_lang: 'ko' }], components: [] });
const answer = (id, text, back_ko) => ({ texts: [{ id, text, back_ko, uncertain: false, note: '' }], components: [] });

test('조리방법·보관 방법·제품명 번역문에 한글이 남으면 확인 필요(conflict)', () => {
  const bad = validate_ai_response(req('instructions', COOK_KO), answer('instructions', "1. Mettez le 떡 dans une tasse et ajoutez 50 ml d'eau bouillante jusqu'à la ligne indiquée. 2. Mélangez bien. 3. Couvrez et faites cuire au micro-ondes à 700W pendant 1 minute.", COOK_KO), 'm');
  assert.equal(bad.texts[0].conflict, true);
  assert.match(bad.texts[0].note, /한글이 남아/);
  const ok = validate_ai_response(req('instructions', COOK_KO), answer('instructions', "1. Mettez le tteok dans une tasse et ajoutez 50 ml d'eau bouillante jusqu'à la ligne indiquée. 2. Mélangez bien. 3. Couvrez et faites cuire au micro-ondes à 700W pendant 1 minute.", COOK_KO), 'm');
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
  assert.ok(readFileSync(new URL('../services/ai_translation.ts', import.meta.url), 'utf8').includes("ai_prompt_version = 'labels-ai-prompt-v7'"));
});

test('개발 서버: 지시문·응답 형식 버전이 바뀌면 globalThis에 고정한 번역 엔진을 새로 만든다(예전 지시문 응답 방지)', () => {
  const server = readFileSync(new URL('../server/ai_translate_server.ts', import.meta.url), 'utf8');
  assert.ok(server.includes('const core_version = `${ai_prompt_version}|${ai_schema_version}`'));
  assert.ok(server.includes('if (G.__labels_ai_core_v?.version !== core_version)'));
  assert.ok(!/__labels_ai_core\s*\?\?=/.test(server), '버전 없이 한 번만 만드는 고정은 없어야 함');
});
