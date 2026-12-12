// 2026-12-13: FR 원재료 확인 — 원문(EU 1169/2011 제18·20·21조, 부속서 II·VII Part A~D) 대조 결과를 한 확인에 모두 보인다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { output_checks, check_row_keys } from '../services/output_checks.ts';

const fr_ing = () => output_checks('fr', 'unit', { sg_nutrition_held: false }).find(x => x.id === 'fr_ingredient_names');

test('FR 원재료 확인: 원재료 줄 맨 앞, 필수, 제목', () => {
  const c = fr_ing();
  assert.equal(c.title, '원재료 표시 확인');
  assert.equal(c.required, true);
  assert.equal(check_row_keys.fr_ingredient_names, 'ingredients');
});

test('FR 원재료 확인: 원문에서 나온 조건을 빠짐없이 보인다', () => {
  const lines = fr_ing().label.split(' · ');
  const must = [
    /"Ingrédients" 제목/,                                   // 제18조 제1항
    /넣을 때의 무게가 많은 순서/,                             // 제18조 제1항
    /넣은 물.*5% 이하면 생략 가능/,                           // 부속서 VII A 1
    /2% 미만 원재료.*뒤에 기재 가능/,                          // A 6
    /범주명.*Part B 범주만/,                                  // 제18조 제2항 · Part B
    /huiles végétales \(colza, tournesol\).*hydrogénée/,     // A 8·9
    /기능명 \+ 이름 또는 E 번호.*주된 기능/,                    // Part C
    /"arôme\(s\)".*"arôme de fumée".*1334\/2008 제16조/,      // Part D
    /"\[nano\]"/,                                            // 제18조 제3항
    /부속서 II 이름과 분명히 연결.*강조/,                       // 제21조 제1항 (a)(b)
    /여러 개면 각각 표시|여럿이면 각각 표시/,                    // 제21조 제1항 셋째 문단
    /생략 가능.*이월 첨가물.*가공보조제.*복원용 물.*알레르기 원료에서 나온 것은 생략 불가/, // 제20조
  ];
  for (const re of must) assert.ok(lines.some(l => re.test(l)), String(re));
  assert.equal(lines.at(-1), '모두 맞으면 체크');
});

test('FR 원재료 확인: note에 물 계산·부속서 II 제외 예, 근거에 대조한 조항', () => {
  const c = fr_ing();
  assert.match(c.note, /넣은 물 무게 = 완제품 무게 - 다른 원재료 무게 합계/);
  assert.match(c.note, /증류주\(에틸알코올 포함\) 제조용 곡물/);
  for (const re of [/제18조/, /제20조/, /제21조/, /부속서 II/, /부속서 VII Part A·B·C·D/]) assert.match(c.basis, re);
});
