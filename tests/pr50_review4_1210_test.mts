// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review4_1210_test.mts
// 12/10 PR #50 4차(정현님 3차 재검토, d79f7ce) 다섯 가지 + 100mL 기준 + 같은 종류를 넓혀 본 확인. 가상 값만 (팀 DB · 실제 AI 호출 없음)
// ① 'Sugar and Flour'처럼 이어 적은 이름은 조각마다 본다 · Flour는 원료가 정해져야 '없음' ② 한국어 이름의 영문 · 숫자(BBQ)도 견준다
// ③ 자료 한 건 화면에서도 영어 새 구성품은 미리 체크하지 않는다 ④ 규격 이름표가 아닌 칸의 숫자(1회 제공량: 2개)는 묶음 수가 아니다
// ⑤ 구성품 값은 늘 어느 구역에 적혔는지 본다 ⑥ 칸 이름에 적힌 기준(100mL당)으로 견준다
import assert from 'node:assert/strict';
import test from 'node:test';

const { suggest_allergens: sa } = await import('@/features/products/allergen_suggest');
const CM = await import('@/features/products/component_match');
const { variant_title, blank_heavy_pieces } = await import('@/features/products/read_compare');
const { hold_unsupported_numbers: H } = await import('@/features/products/source_numbers');

test("① 이어 적은 이름 · 넓은 이름 Flour는 '없음 일괄' 대상이 아니다", () => {
  for (const n of ['Sugar and Flour', 'Flour and Sugar', 'Sugar & Flour', 'Sugar, Flour', 'Sugar/Flour', 'Sugar with Flour', 'Sugar or Starch', 'Salt and Oil', 'Sugar + Powder', '설탕 및 분말', '설탕 또는 가루',
    'Flour', 'Mixed Flour', 'Sugar and Other', 'Sugar etc.', 'Sugar and Natural Flavor', 'Rice and Bean Flour', 'Sugar; Flour', 'Sugar (Flour)', 'Sugar and Flour Blend', 'Sugar-Flour', 'Sugar plus Flour', '설탕과 분말', '설탕 외',
    'Sugar w/ Flour', 'Sugar&Flour', 'Sugar and Batter', 'Rice Flour Mix', 'Premix']) assert.notDeepEqual(sa(n), [], n);
  for (const n of ['Sugar and Salt', 'Sugar & Salt', 'Rice Flour', 'Corn Flour', 'Glutinous Rice Flour', 'Potato Flour and Salt', '정제수', '설탕 및 소금', 'Water', '설탕', '쌀가루']) assert.deepEqual(sa(n), [], n);
});

test('② 한국어 이름에 든 영문 · 숫자가 영어 이름에 없으면 자동으로 합치지 않는다', () => {
  for (const [en, ko] of [['Apple Chili Sauce', 'BBQ 사과 고추 소스'], ['Sauce', 'XO 소스'], ['Chili Sauce', 'BBQ 고추 소스'], ['Apple Sauce', 'A1 사과 소스'], ['Powder', 'MSG 분말'], ['Apple Chili Sauce', '사과 고추 소스 2호'],
    ['Chili Sauce', 'HOT 고추 소스'], ['Cheese Powder', '치즈 분말 PLUS'], ['Sauce', '3번 소스'], ['Sauce', '소스(BBQ)'], ['Apple Chili Sauce', '사과 고추 소스 (Hot)'], ['Rice Cakes', '떡 500']])
    assert.equal(CM.name_match_score(en, ko), -Infinity, `${en} ⇄ ${ko}`);
  for (const [en, ko] of [['BBQ Apple Chili Sauce', 'BBQ 사과 고추 소스'], ['XO Sauce', 'XO 소스'], ['Totteok Powder B', '또떡파우더B'], ['Rice Cakes', '떡볶이떡-S'], ['Apple Chili Sauce', '사과 고추 소스'], ['Rice Cakes', '조랭이떡']])
    assert.ok(CM.name_match_score(en, ko) >= 2, `${en} ⇄ ${ko}`);
});

test('③ 영어 새 구성품은 한국어 구성품이 이미 있으면 어느 화면에서든 미리 체크하지 않는다', () => {
  const ch = (name: string) => ({ key: `component:new~${name}:amount`, scope: `${name} (새 구성품)`, label: '양', value: '25 g', evidence: '', current: null });
  const known = ['꿀 사과 고추 소스', '조랭이떡'];
  for (const n of ['Apple Chili Sauce', 'Sauce', 'Topping Mix', 'BBQ Sauce 2', 'Sauce-B', 'SAUCE', 'sauce pack']) assert.equal(CM.hold_unsure_new_components([ch(n)] as never, known)[0].hold, CM.NEW_COMPONENT_HOLD(n), n);
  // 새 제품(구성품 없음) · 한국어 이름 새 구성품 · 영어 이름뿐인 제품 · 이미 있는 구성품의 값 · 사람이 처리를 고른 것은 그대로
  assert.equal(CM.hold_unsure_new_components([ch('Apple Chili Sauce')] as never, [])[0].hold, undefined);
  assert.equal(CM.hold_unsure_new_components([ch('가상 소스')] as never, known)[0].hold, undefined);
  assert.equal(CM.hold_unsure_new_components([ch('Apple Chili Sauce')] as never, ['Rice Cakes'])[0].hold, undefined);
  assert.equal(CM.hold_unsure_new_components([{ ...ch('x'), key: 'component:c1:amount', scope: 'Sauce' }] as never, known)[0].hold, undefined);
  assert.equal(CM.hold_unsure_new_components([ch('Apple Chili Sauce')] as never, known, new Set(['Apple Chili Sauce']))[0].hold, undefined);
  // 여러 번 불러도 같은 결과이고, 사람이 고르면 앞서 붙은 보류가 풀린다
  const once = CM.hold_unsure_new_components([ch('Sauce')] as never, known);
  assert.deepEqual(CM.hold_unsure_new_components(once, known), once);
  const cts = [{ id: 'c1', name: '꿀 사과 고추 소스', current: () => '' }];
  assert.equal(CM.apply_component_choices([once], cts, { Sauce: '' }).files[0][0].hold, undefined);
  assert.equal(CM.apply_component_choices([once], cts, {}).files[0][0].hold, CM.NEW_COMPONENT_HOLD('Sauce'));
});

test('④ 사진: 규격 이름표가 아닌 칸 · 제목 뒤에 덧붙은 숫자는 등록된 묶음 수와 같은 표기로 세지 않는다', () => {
  const R = '단백질바 100g 2팩';
  const flow = (lines: string[]) => variant_title(blank_heavy_pieces(['[조각 1]', ...lines, '조리 설명: [판독 불가]', '포장 재질: [판독 불가]', '기타 표시: [판독 불가]', '', '[조각 2]', '구성품: 가상떡', '소비기한: 6개월'].join('\n')), [R], { photo: true });
  for (const extra of ['1회 제공량: 2개', '1일 섭취량: 2개', '하루 2개', '2개', '섭취량 | 2개', '1회 제공량 2개', '제공량: 2팩', '입수: 2개', '권장 섭취: 2개', 'Serving: 2 pcs', '2개씩 드세요', '보관: 2개월', '유통: 2 box', '박스당 2개', '2인분', '1박스 2팩', '2팩/CTN', '(2개 제공)', 'Servings 2'])
    for (const base of [['단백질바 100g 3팩'], ['단백질바 100g', '수량: 3팩'], ['단백질바 100g', '3팩'], ['단백질바 | 100g 3팩'], ['제품명: 단백질바 100g 3팩']]) {
      assert.ok(flow([...base, extra]), [...base, extra].join(' / '));
      assert.ok(flow([extra, ...base]), [extra, ...base].join(' / '));
    }
  for (const lines of [['단백질바 100g 2팩', '1회 제공량: 2개'], ['단백질바 100g 2팩', '1회 제공량: 3개'], ['단백질바 100g', '수량: 2팩', '1회 제공량: 3개'], ['단백질바 100g 2팩', '입수: 16개'], ['단백질바 100g', '2팩', '하루 3개'],
    ['단백질바 100g 2팩', '3개월 보관'], ['단백질바 | 100g 2팩', '1일 섭취량 | 3개'], ['단백질바 100g 2팩', '내용량: 200g (100g × 2팩)'], ['단백질바 100g', '구성: 2팩', '1회 3개 섭취'], ['단백질바 100g 2팩', '박스: 3팩'], ['단백질바 100g 2팩', '16팩/CTN']])
    assert.equal(flow(lines), null, lines.join(' / '));
});

const comp = (scope: string, value: string, label = '지방') => ({ key: 'component:c1:nutrition.fat_g', scope, label, value, evidence: '', current: null });
const hold = (c: unknown, src: string, o = {}) => (H([c] as never, src, { photo: false, components: ['조랭이떡', '대파 참깨 고명', '사과 고추 소스'], products: ['가상 떡볶이'], ...o }) as { hold?: string }[])[0].hold;
const heads = (a: string, b: string) => [[`구성품: ${a}`, `구성품: ${b}`], [a, b], [`[${a}]`, `[${b}]`], [`■ ${a}`, `■ ${b}`], [`시료명: ${a}`, `시료명: ${b}`], [`Sample: ${a}`, `Sample: ${b}`], [`1. ${a}`, `2. ${b}`], [`<${a}>`, `<${b}>`],
  [`${a} 시험성적서`, `${b} 시험성적서`], [`검체명 : ${a}`, `검체명 : ${b}`], [`- ${a} -`, `- ${b} -`], [`구성품 ${a}`, `구성품 ${b}`], [`${a} (100g당)`, `${b} (100g당)`], [`품목: ${a}`, `품목: ${b}`]];

test('⑤ 다른 구성품 구역에 적힌 값은, 그 영양소가 내 구역에 없어도 · 그 구성품 이름을 몰라도 근거가 아니다', () => {
  for (const other of ['대파 참깨 고명', '가상 토핑', 'Topping', '고명']) for (const [h1, h2] of heads('조랭이떡', other)) for (const first of ['나트륨 170 mg', '지방 0.5 g', '열량 200 kcal', '']) {
    const src = ['제품명: 가상 떡볶이', '시험성적서 (100g당)', h1, first, h2, '지방 3 g'].filter(Boolean).join('\n');
    assert.ok(hold(comp('조랭이떡', '3 g'), src), src);
    assert.ok(hold(comp('조랭이떡', '3 g'), src, { components: [], products: [] }), `이름 모름 | ${src}`);
  }
  // 내 구역의 값은 구역 순서와 상관없이 인정
  for (const [h1, h2] of heads('조랭이떡', '대파 참깨 고명')) {
    assert.equal(hold(comp('조랭이떡', '3 g'), ['제품명: 가상 떡볶이', '시험성적서 (100g당)', h1, '지방 3 g', h2, '나트륨 170 mg'].join('\n')), undefined, h1);
    assert.equal(hold(comp('조랭이떡', '3 g'), ['제품명: 가상 떡볶이', '시험성적서 (100g당)', h2, '나트륨 170 mg', h1, '지방 3 g'].join('\n')), undefined, `뒤 ${h1}`);
  }
  // 구역이 없는 보통 자료는 막지 않는다
  for (const src of ['제품명: 가상 떡볶이\n시험성적서 (100g당)\n지방 3 g', '시료명: 조랭이떡\n100g당\n지방 3 g', '제품명: 조랭이떡\n100g당\n열량 200 kcal\n지방 3 g', '검체명: 가상 떡볶이\n구성품: 조랭이떡\n100g당\n비고: 소스 별도\n지방 3 g',
    '조랭이떡 성적서\n의뢰인: 가상식품\n100g당\n지방 3 g', '100g당\n지방 3 g', '항목 | 조랭이떡 | 대파 참깨 고명\n지방 | 3 g | 1 g', '구성품: 조랭이떡\n원재료: 쌀, 대파 참깨 고명 조금\n100g당\n지방 3 g', '제품명: 가상 떡볶이 (조랭이떡 포함)\n100g당\n지방 3 g',
    '조랭이떡\n시험 결과\n시험일 2026-12-01\n100g당\n항목 | 결과\n지방 | 3 g'])
    assert.equal(hold(comp('조랭이떡', '3 g'), src), undefined, src);
});

test('⑥ 구성품 영양값의 기준은 칸 이름에 적힌 기준(100mL당)으로 견준다', () => {
  const s = (basis: string) => `구성품: 사과 고추 소스\n${basis}\n지방 3 g`;
  assert.equal(hold(comp('사과 고추 소스', '3 g', '100mL당 지방(g)'), s('100mL당')), undefined);
  assert.equal(hold(comp('사과 고추 소스', '3 g', '100g당 지방(g)'), s('100g당')), undefined);
  assert.ok(hold(comp('사과 고추 소스', '3 g', '100mL당 지방(g)'), s('100g당')));
  assert.ok(hold(comp('사과 고추 소스', '3 g', '지방(g)'), s('100mL당')));
  assert.ok(hold(comp('사과 고추 소스', '3 g', '100mL당 지방(g)'), s('1회 제공량(15mL)당')));
});
