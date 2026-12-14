// node --conditions=react-server --import ./tests/ts_resolve_hook.mjs --test tests/pr50_review5_1210_test.mts
// 12/10 PR #50 5차(정현님 4차 재검토, 43a1f1f) 네 가지 + 같은 종류를 넓혀 본 확인. 가상 값만 (팀 DB · 실제 AI 호출 없음)
// ① 한글 · 영문 이름 모두 아는 낱말이어야 '없음' 대상 ② 이름의 숫자는 통째로 같아야 합침 ③ 구역 제목은 모양과 상관없이, 이름이 같을 때만 내 구역 · 완제품 값도 구성품 구역이면 보류
// ④ 사진: 상자 수는 묶음 수가 아님 · 표기는 제목 → 규격 이름표 → 수량 이름표 → 이름표 없는 줄 순서 · 용량도 견줌
import assert from 'node:assert/strict';
import test from 'node:test';

const { suggest_allergens: sa } = await import('@/features/products/allergen_suggest');
const CM = await import('@/features/products/component_match');
const { variant_title, blank_heavy_pieces } = await import('@/features/products/read_compare');
const { hold_unsupported_numbers: H } = await import('@/features/products/source_numbers');

test("① 한글 이름을 알아도 영문 이름에 모르는 말이 있으면 '없음 일괄' 대상이 아니다", () => {
  for (const [ko, en] of [['설탕', 'Sugar and Flour'], ['설탕', 'Flour'], ['정제수', 'Water and Seasoning'], ['소금', 'Salt Mix'], ['설탕', 'Sugar (contains flour)'], ['쌀가루', 'Flour'], ['설탕', 'Sugar, Starch'], ['물', 'Broth'],
    ['설탕', 'Sugar Blend'], ['소금', 'Seasoned Salt'], ['설탕', 'Sugar & Powder'], ['정제수', 'Stock'], ['설탕', 'Sugar Premix'], ['양파', 'Onion Extract Powder Mix']]) assert.notDeepEqual(sa(ko, en), [], `${ko} / ${en}`);
  for (const [ko, en] of [['설탕', 'Sugar'], ['쌀가루', 'Rice Flour'], ['정제수', 'Water'], ['정제수', 'Purified Water'], ['소금', 'Salt'], ['정제소금', 'Refined Salt'], ['설탕', ''], ['', 'Sugar'], ['양파', 'Onion'], ['마늘분말', 'Garlic Powder'],
    ['옥수수전분', 'Corn Starch'], ['고춧가루', 'Red Pepper Powder']]) assert.deepEqual(sa(ko, en), [], `${ko} / ${en}`);
});

test('② 두 이름에 적힌 숫자가 통째로 같지 않으면 자동으로 합치지 않는다', () => {
  for (const [en, ko] of [['Apple 12% Chili Sauce', '사과 2% 고추 소스'], ['Apple 2% Chili Sauce', '사과 12% 고추 소스'], ['Apple 20% Chili Sauce', '사과 2% 고추 소스'], ['Apple 2.5% Chili Sauce', '사과 2% 고추 소스'],
    ['Apple 2% Chili 5% Sauce', '사과 2% 고추 소스'], ['Apple Chili Sauce 30g', '사과 고추 소스 300g'], ['Apple Chili Sauce', '사과 2% 고추 소스'], ['Apple 2% Chili Sauce', '사과 고추 소스'], ['Apple 0.2% Chili Sauce', '사과 2% 고추 소스'],
    ['Sauce No.12', '소스 2번'], ['Sauce 2', '소스 12'], ['Sauce 21', '소스 12'], ['Apple 2 Chili 1 Sauce', '사과 12 고추 소스']]) assert.equal(CM.name_match_score(en, ko), -Infinity, `${en} ⇄ ${ko}`);
  for (const [en, ko] of [['Apple 2% Chili Sauce', '사과 2% 고추 소스'], ['Apple 2 % Chili Sauce', '사과 2% 고추 소스'], ['Apple 2.0% Chili Sauce', '사과 2% 고추 소스'], ['Apple Chili Sauce', '사과 고추 소스'], ['Totteok Powder B', '또떡파우더B'], ['Rice Cakes', '떡볶이떡-S']])
    assert.ok(CM.name_match_score(en, ko) >= 2, `${en} ⇄ ${ko}`);
});

const comp = (scope: string, value: string) => ({ key: 'component:c1:nutrition.fat_g', scope, label: '지방', value, evidence: '', current: null });
const lab = (value: string) => ({ key: 'product:p:label_nutrition', scope: '', label: '영양정보', value, evidence: '', current: null });
const hold = (c: unknown, src: string, o = {}) => (H([c] as never, src, { photo: false, components: ['조랭이떡', '대파 참깨 고명', '사과 고추 소스'], products: ['테스트 떡볶이'], ...o }) as { hold?: string }[])[0].hold;
const myheads = ['구성품: 조랭이떡', '[조랭이떡]', '조랭이떡', '■ 조랭이떡', '1. 조랭이떡', '시료명: 조랭이떡', '조랭이떡 시험성적서', '<조랭이떡>', '조랭이떡 (100g당)', '구성품 조랭이떡'];

test('③ 구역 제목은 모양이 서로 달라도, 내 이름이 들어 있기만 한 다른 이름이어도 다른 구역이다', () => {
  const others = ['구성품: 조랭이떡 전용 소스', '[가상 토핑]', '■ 가상 토핑', '2. 가상 토핑', '<가상 토핑>', '시료명: 가상 토핑', 'Sample: Topping', '【가상 토핑】', '- 가상 토핑 -', '조랭이떡 전용 소스', '[조랭이떡 전용 소스]', '구성품: 조랭이떡용 소스',
    '구성품: 조랭이떡 소스', '(가상 토핑)', '● 가상 토핑', '2) 가상 토핑', '구성품2: 가상 토핑', '== 가상 토핑 ==', '# 가상 토핑', '조랭이떡 토핑', '구성품: 미니 조랭이떡', '[조랭이떡 2]', '조랭이떡-B', '구성품: 조랭이떡B', '▶ 고명', '◆ 고명 (100g당)', '구성품 : 조랭이떡 & 소스'];
  for (const h of myheads) for (const o of others) for (const first of ['나트륨 170 mg', '']) for (const names of [true, false]) {
    const src = ['제품명: 테스트 떡볶이', '시험성적서 (100g당)', h, first, o, '지방 3 g'].filter(Boolean).join('\n');
    assert.ok(hold(comp('조랭이떡', '3 g'), src, names ? {} : { components: [], products: [] }), `${names ? '' : '이름 모름 | '}${src}`);
  }
  for (const o of others) assert.ok(hold(comp('조랭이떡', '3 g'), ['제품명: 테스트 떡볶이', '시험성적서 (100g당)', o, '지방 3 g'].join('\n')), o);
  // 내 구역 · 구역 없는 자료 · 흔한 제목('[시험 결과]')은 막지 않는다
  for (const h of myheads) for (const mid of [[], ['100g당'], ['[시험 결과]'], ['■ 영양성분'], ['항목 | 결과'], ['시험일: 2026-12-01'], ['1. 영양성분 분석 결과'], ['(100g당)'], ['의뢰인: 가상식품']])
    assert.equal(hold(comp('조랭이떡', '3 g'), ['제품명: 테스트 떡볶이', h, ...mid, '지방 3 g'].join('\n')), undefined, [h, ...mid].join(' / '));
  for (const src of ['제품명: 테스트 떡볶이\n[테스트 떡볶이]\n100g당\n지방 3 g', '[시험성적서]\n시료명: 조랭이떡\n100g당\n지방 3 g', '■ 테스트 떡볶이 구성품 시험\n구성품: 조랭이떡\n100g당\n지방 3 g', '100g당\n지방 3 g'])
    assert.equal(hold(comp('조랭이떡', '3 g'), src), undefined, src);
});

test('③ 완제품 표시 영양정보도 구성품 구역에 적힌 값이면 미리 선택하지 않는다', () => {
  for (const h of ['구성품: 대파 참깨 고명', '[대파 참깨 고명]', '대파 참깨 고명', '■ 대파 참깨 고명', '구성품: 가상 토핑', 'Component: Topping', '시료명: 대파 참깨 고명', '대파 참깨 고명 시험성적서', '2. 대파 참깨 고명', '구성품 1: 조랭이떡',
    '조랭이떡 (100g당)', '<사과 고추 소스>', '구성품: 조랭이떡 전용 소스', '- 대파 참깨 고명 -', '대파 참깨 고명 영양성분'])
    for (const mid of [['100g당'], [], ['100g당', '열량 50 kcal']]) { const src = ['제품명: 테스트 떡볶이', h, ...mid, '지방 3 g'].join('\n'); assert.ok(hold(lab('100g당 지방 3 g'), src), src); }
  for (const src of ['제품명: 테스트 떡볶이\n완제품 영양정보\n100g당\n지방 3 g', '제품명: 테스트 떡볶이\n100g당\n지방 3 g', '영양정보\n100g당\n지방 3 g', '[테스트 떡볶이]\n100g당\n지방 3 g', '시료명: 테스트 떡볶이\n100g당\n지방 3 g', '■ 영양성분\n100g당\n지방 3 g',
    '테스트 떡볶이 (조랭이떡, 소스 포함)\n100g당\n지방 3 g', '원재료: 조랭이떡, 대파 참깨 고명\n영양정보 100g당\n지방 3 g', '구성품: 조랭이떡\n100g당\n지방 1 g\n완제품: 테스트 떡볶이\n100g당\n지방 3 g', '구성품: 조랭이떡\n100g당\n지방 1 g\n[완제품]\n100g당\n지방 3 g',
    '구성품: 조랭이떡\n100g당\n지방 1 g\n■ 제품 전체\n100g당\n지방 3 g']) assert.equal(hold(lab('100g당 지방 3 g'), src), undefined, src);
});

const flow = (R: string, lines: string[]) => variant_title(blank_heavy_pieces(['[조각 1]', ...lines, '조리 설명: [판독 불가]', '포장 재질: [판독 불가]', '기타 표시: [판독 불가]', '', '[조각 2]', '구성품: 조랭이떡', '소비기한: 6개월'].join('\n')), [R], { photo: true });

test('④ 사진: 표 칸 · 이름표에 적힌 용량이 다르면 다른 규격 자료다', () => {
  const R = '단백질바 100g 3팩';
  for (const lines of [['단백질바 | 200g 3팩'], ['단백질바 | 200g | 3팩'], ['제품명 | 단백질바 200g 3팩'], ['단백질바', '규격: 200g 3팩'], ['단백질바', '내용량: 200g', '수량: 3팩'], ['단백질바: 200g 3팩'], ['단백질바\t200g 3팩'], ['단백질바 | 200 g × 3'],
    ['단백질바', '200g', '3팩'], ['단백질바 | 0.2kg 3팩'], ['단백질바 3팩', '중량: 200g'], ['단백질바 | 3팩 | 200g'], ['품명 | 단백질바', '규격 | 200g 3팩'], ['단백질바 3팩', '규격: 200g'], ['단백질바', '용량: 200g × 3팩'], ['단백질바 | 1kg 3팩']])
    assert.ok(flow(R, lines), lines.join(' / '));
  for (const lines of [['단백질바 | 100g 3팩'], ['단백질바 100g 3팩', '내용량: 300g'], ['단백질바 100g 3팩', '총 내용량 300g (100g × 3팩)'], ['단백질바', '규격: 100g 3팩'], ['단백질바 100g 3팩', '1회 제공량: 50g'], ['단백질바 100g 3팩', '1팩 100g'], ['단백질바 3팩', '내용량: 300g'],
    ['단백질바 | 100g × 3팩 | 300g'], ['단백질바 100g 3팩', '30g당 120kcal'], ['단백질바 100g 3팩', '나트륨 200mg']]) assert.equal(flow(R, lines), null, lines.join(' / '));
});

test('④ 사진: 상자 수 · 수량 칸 · 뒤에 덧붙은 수는 안쪽 포장 수와 같은 표기로 세지 않는다', () => {
  const R = '단백질바 100g 2팩';
  for (const lines of [['단백질바 100g 3팩 (2박스)'], ['단백질바 100g', '규격: 3팩', '수량: 2개'], ['단백질바 100g 3팩 2박스'], ['단백질바 100g 3팩 x 2 BOX'], ['단백질바 100g 3팩', '2박스'], ['단백질바 100g 3팩 (2 CTN)'], ['단백질바 100g', '구성: 3팩', '수량: 2'],
    ['단백질바 100g 3팩 / 2상자'], ['단백질바 100g', '포장 단위: 3팩', '수량: 2박스'], ['단백질바 100g 3팩 2case'], ['단백질바 100g 3팩', '수량: 2개'], ['단백질바 100g 3팩 (2카톤)'], ['단백질바 100g 3팩 2입'], ['단백질바 100g 3팩 (2세트)'], ['단백질바 | 100g 3팩 | 2박스'],
    ['단백질바 100g 3팩 × 2']]) assert.ok(flow(R, lines), lines.join(' / '));
  for (const lines of [['단백질바 100g 2팩 (16박스)'], ['단백질바 100g 2팩', '수량: 16개'], ['단백질바 100g', '규격: 2팩', '수량: 16개'], ['단백질바 100g 2팩 x 16'], ['단백질바 100g 2팩', '16팩/CTN'], ['단백질바 100g', '수량: 2팩'], ['단백질바 100g × 2 × 16팩'], ['단백질바 100g 2팩 (3박스)']])
    assert.equal(flow(R, lines), null, lines.join(' / '));
});
