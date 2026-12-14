// 2026-12-13: FR 제품명 확인 — 원문(EU 1169/2011 제2·7·13·15·17·22조, 부속서 VI Part A) 대조 결과 중
// 혜윰 제품에 꼭 필요한 조건은 본문에, 다른 확인과 겹치거나 드문 조건은 note(+)에 둔다(담당자 결정).
import test from 'node:test';
import assert from 'node:assert/strict';
import { output_checks, check_row_keys } from '../services/output_checks.ts';

const fr_name = (ctx = {}) => output_checks('fr', 'unit', { sg_nutrition_held: false, ...ctx }).find(x => x.id === 'food_name');

test('FR 제품명 확인: 제품명 줄에 붙고 필수', () => {
  const c = fr_name();
  assert.equal(c.title, '제품명(식품 명칭) 확인');
  assert.equal(c.required, true);
  assert.equal(check_row_keys.food_name, 'product_name');
});

test('FR 제품명 확인: 본문은 꼭 필요한 조건만("모두 맞으면 체크" 줄 없음)', () => {
  const lines = fr_name().label.split(' · ');
  assert.deepEqual(lines.map(l => l.slice(0, 12)), [
    '프랑스어로 기재',                // 제15조
    '명칭은 법정 명칭, 없으면',          // 제17조 제1항 · 제2조 제2항 (p)
    '상표·브랜드·고유 이름',            // 제17조 제4항
    '빼면 오해할 수 있는 상',           // 부속서 VI A 1
    '제품명과 순중량은 한 번',          // 제13조 제5항
  ].map(l => l.slice(0, 12)));
});

test('FR 제품명 확인: 겹치는 조건·드문 조건은 note에', () => {
  const n = fr_name().note;
  for (const re of [/원재료 함량\(%\)은 제품명 안·옆 또는 원재료 줄/, /주원료 원산지는 원산지 줄/, /글루텐 프리 표시 요건/, /금지 표현 확인/, /1\.2 mm 이상은 출력 때 앱이 측정/,
    /"décongelé"/, /"irradié" 또는 "traité par rayonnements ionisants"/, /75% 이상/, /"viande reconstituée"·"poisson reconstitué"/]) assert.match(n, re);
  const c = fr_name();
  for (const re of [/제17조 제1·4항/, /제2조 제2항 \(n\)\(o\)\(p\)/, /제13조 제2·5항/, /제15조/, /부속서 VI Part A/]) assert.match(c.basis, re);
});

test('SG 제품명 확인은 그대로', () => {
  const c = output_checks('sg', 'unit', { sg_nutrition_held: false }).find(x => x.id === 'food_name');
  assert.equal(c.title, '제품명 = 식품의 실체를 알 수 있는 명칭');
  assert.match(c.basis, /5\(4\)\(a\)/);
});
