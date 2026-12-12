// 2026-12-13: FR 제품명 확인 — 원문(EU 1169/2011 제2·7·13·15·17·22조, 부속서 VI Part A) 대조 결과를 한 확인에 모두 보인다.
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

test('FR 제품명 확인: 원문에서 나온 조건을 빠짐없이 보인다', () => {
  const lines = fr_name().label.split(' · ');
  const must = [
    /^프랑스어로 기재$/,                                   // 제15조
    /법정 명칭.*관용 명칭.*설명형 명칭/,                     // 제17조 제1항
    /비슷한 다른 식품과 구별/,                               // 제2조 제2항 (p)
    /상표·브랜드·고유 이름.*대신할 수 없음/,                  // 제17조 제4항
    /상태·처리.*surgelé/,                                   // 부속서 VI A 1
    /"décongelé"/,                                         // 부속서 VI A 2
    /"irradié" 또는 "traité par rayonnements ionisants"/,  // 부속서 VI A 3
    /바꾼 원재료.*75% 이상\(1\.2 mm 이상\)/,                 // 부속서 VI A 4
    /암시하지 않음/,                                        // 제7조 제1항 (d)
    /함량\(%\)/,                                            // 제22조 제1항 (a)
    /나라 이름.*원산지 줄/,                                  // 제7조 제1항 (a) · 제26조 제3항
    /"GF"만으로는 표시 불가/,                                // 규칙 828/2014
    /순중량.*같은 면/,                                      // 제13조 제5항
    /x-height\) 1\.2 mm 이상/,                              // 제13조 제2항
  ];
  for (const re of must) assert.ok(lines.some(l => re.test(l)), String(re));
  assert.equal(lines.at(-1), '모두 맞으면 체크');
});

test('FR 제품명 확인: 근거에 대조한 조항, note에 육류·수산 가공품 조건', () => {
  const c = fr_name();
  for (const re of [/제17조 제1·4항/, /제2조 제2항 \(n\)\(o\)\(p\)/, /제7조 제1항 \(a\)\(d\)/, /제13조 제2·5항/, /제15조/, /제22조 제1항 \(a\)/, /부속서 VI Part A/]) assert.match(c.basis, re);
  assert.match(c.note, /"viande reconstituée"·"poisson reconstitué"/);
});

test('SG 제품명 확인은 그대로', () => {
  const c = output_checks('sg', 'unit', { sg_nutrition_held: false }).find(x => x.id === 'food_name');
  assert.equal(c.title, '제품명 = 식품의 실체를 알 수 있는 명칭');
  assert.match(c.basis, /5\(4\)\(a\)/);
});
