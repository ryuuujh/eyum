// 2026-12-13: FR 원재료 확인 — 원문(EU 1169/2011 제18조, 부속서 VII Part A·B·C) 대조 결과 중 혜윰 제품에 꼭 필요한 조건만 둔다(담당자 결정).
// 알레르기 표시(제21조·부속서 II)는 알레르기 줄 확인 fr_allergen_emphasis로 옮겼다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { output_checks, check_row_keys, split_output_checks } from '../services/output_checks.ts';

const fr = () => output_checks('fr', 'unit', { sg_nutrition_held: false });
const fr_ing = () => fr().find(x => x.id === 'fr_ingredient_names');

test('FR 원재료 확인: 원재료 줄 맨 앞, 필수, 제목', () => {
  const c = fr_ing();
  assert.equal(c.title, '원재료 표시 확인');
  assert.equal(c.required, true);
  assert.equal(check_row_keys.fr_ingredient_names, 'ingredients');
});

test('FR 원재료 확인: 꼭 필요한 4줄만, 혜윰 제품에 해당 없는 조건·체크 안내 없음', () => {
  const lines = fr_ing().label.split(' · ');
  const must = [
    /넣을 때의 무게가 많은 순서.*2% 미만/,      // 제18조 제1항 · 부속서 VII A 6
    /넣은 물.*5% 이하면 생략 가능/,             // A 1
    /범주명.*Part B 범주만/,                    // 제18조 제2항 · Part B
    /기능명 \+ 이름 또는 E 번호/,                // Part C
  ];
  assert.equal(lines.length, 4);
  must.forEach((re, i) => assert.match(lines[i], re));
  const all = fr_ing().label + fr_ing().note;
  for (const re of [/nano/, /arôme/, /hydrogénée/, /huiles végétales/, /가공보조제/, /앱이 자동 출력/, /모두 맞으면 체크/, /다르면 제품 관리/, /알레르기/]) assert.ok(!re.test(all), `없음: ${re}`);
  assert.match(fr_ing().note, /넣은 물 무게 = 완제품 무게 - 다른 원재료 무게 합계/);
  assert.equal(fr_ing().basis, 'EU 1169/2011 제18조 · 부속서 VII Part A·B·C · DGCCRF 표시 안내');
});

// 2026-12-13(담당자 결정): 알레르기는 원재료 칸 안에 표시 → 확인도 원재료 줄 [확인]에 붙는다.
test('FR 알레르기 표시 확인: 원재료 줄에 붙고, 제21조·부속서 II 조건과 14종을 보인다', () => {
  const c = fr().find(x => x.id === 'fr_allergen_emphasis');
  assert.ok(c && c.required);
  assert.equal(c.title, '알레르기 표시 확인');
  assert.equal(check_row_keys.fr_allergen_emphasis, 'ingredients');
  assert.ok(split_output_checks(fr(), ['product_name', 'ingredients', 'allergens']).rows.ingredients.map(x => x.id).includes('fr_allergen_emphasis'));
  const lines = c.label.split(' · ');
  assert.match(lines[0], /부속서 II 이름과 분명히 연결.*"sauce soja \(soja, blé\)"/);
  assert.match(lines[1], /굵게·밑줄.*앱이 강조한 이름이 맞는지 확인/);
  assert.match(lines[2], /여럿이면 각각 표시/);
  for (const w of ['글루텐 함유 곡류', '갑각류', '알', '어류', '땅콩', '대두', '우유(유당 포함)', '견과류 8종', '셀러리', '겨자', '참깨', '아황산류(섭취 상태에서 총 SO₂ 10 mg/kg 또는 10 mg/L 초과)', '루핀', '연체동물']) assert.ok(lines[3].includes(w), w);
  assert.match(c.note, /증류주\(에틸알코올 포함\) 제조용 곡물/);
  assert.equal(c.basis, 'EU 1169/2011 제21조 제1항 · 부속서 II');
  assert.ok(!output_checks('sg', 'unit', { sg_nutrition_held: false }).some(x => x.id === 'fr_allergen_emphasis'), 'SG에는 없음');
});
